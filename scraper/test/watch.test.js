import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireLock } from "../src/lock.js";
import { Worker } from "../src/watch.js";
import { trimLog } from "../src/control.js";

const dir = () => mkdtempSync(join(tmpdir(), "lock-"));

test("a second run cannot take the lock while the first holds it", () => {
  const file = join(dir(), "scrape.lock");
  const a = acquireLock(file);
  assert.ok(a);
  assert.equal(acquireLock(file), null);
  a.release();
  assert.equal(existsSync(file), false);
  assert.ok(acquireLock(file));
});

test("a lock left by a dead process is taken over", () => {
  const file = join(dir(), "scrape.lock");
  writeFileSync(file, JSON.stringify({ pid: 999999, startedAt: Date.now() }));
  assert.ok(acquireLock(file, { isAlive: () => false }));
});

test("a very old lock is treated as stale", () => {
  const file = join(dir(), "scrape.lock");
  writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: Date.now() - 7 * 3600e3 }));
  assert.ok(acquireLock(file, { maxAgeMs: 6 * 3600e3 }));
});

// In-memory stand-in for the scrape_* tables (same methods as controlDb).
function fakeDb({ settings = {}, runs = [] } = {}) {
  const db = {
    settings: { interval_hours: 6, auto_live: true, provider: "xai", model: "grok-4.3", paused: false, ...settings },
    runs: runs.map((r) => ({ ...r })),
    finished: [],
    async getSettings() { return db.settings; },
    async nextQueuedRun() {
      return db.runs.filter((r) => r.status === "queued").sort((a, b) => a.requested_at.localeCompare(b.requested_at))[0] ?? null;
    },
    async claimRun(id, now) {
      const r = db.runs.find((x) => x.id === id && x.status === "queued");
      if (!r) return null;
      Object.assign(r, { status: "running", started_at: now.toISOString() });
      return { ...r };
    },
    async lastScheduleRun() {
      return db.runs.filter((r) => r.trigger === "schedule").sort((a, b) => b.requested_at.localeCompare(a.requested_at))[0] ?? null;
    },
    async createScheduleRun(now) {
      const r = { id: `s-${db.runs.length + 1}`, trigger: "schedule", source_id: null, status: "running", requested_at: now.toISOString(), started_at: now.toISOString() };
      db.runs.push(r);
      return { ...r };
    },
    async finishRun(id, fields) { Object.assign(db.runs.find((x) => x.id === id), fields); db.finished.push({ id, ...fields }); return []; },
    async failInterruptedRuns() {
      const stale = db.runs.filter((r) => r.status === "running");
      for (const r of stale) r.status = "failed";
      return stale;
    },
  };
  return db;
}

const T0 = new Date("2026-12-10T12:00:00Z");
const result = { summary: "run ok", counts: { pages: 3, found: 5, live: 2, pending: 1, updated: 1, failed_sources: 0 }, log: ["a: 3 page(s), 5 found"] };

test("worker picks up a queued manual run, runs that one source, and records ok with counts", async () => {
  const db = fakeDb({ runs: [
    { id: "s-old", trigger: "schedule", status: "ok", requested_at: "2026-12-10T11:00:00Z", started_at: "2026-12-10T11:00:00Z" },
    { id: "m-1", trigger: "manual", source_id: "kwita-izina", status: "queued", requested_at: "2026-12-10T11:59:00Z" },
  ] });
  const executed = [];
  const w = new Worker({ db, execute: async ({ run }) => { executed.push(run); return result; }, lockFile: join(dir(), "l"), log: () => {}, now: () => T0 });
  const t = await w.tick();
  assert.equal(t.run.id, "m-1");
  assert.equal(executed.length, 1);
  assert.equal(executed[0].source_id, "kwita-izina");
  const m = db.runs.find((r) => r.id === "m-1");
  assert.equal(m.status, "ok");
  assert.equal(m.started_at, T0.toISOString());
  assert.deepEqual([m.pages, m.found, m.live, m.pending, m.updated, m.failed_sources], [3, 5, 2, 1, 1, 0]);
  assert.equal(m.summary, "run ok");
  assert.deepEqual(m.log, ["a: 3 page(s), 5 found"]);
  assert.equal(db.runs.length, 2, "no scheduled run was due (last one 1 h ago)");
});

test("a cancelled run is skipped, and one cancelled between lookup and claim is never run", async () => {
  const db = fakeDb({ runs: [
    { id: "s-old", trigger: "schedule", status: "ok", requested_at: "2026-12-10T11:00:00Z" },
    { id: "m-1", trigger: "manual", status: "cancelled", requested_at: "2026-12-10T11:58:00Z" },
  ] });
  let n = 0;
  const w = new Worker({ db, execute: async () => { n++; return result; }, lockFile: join(dir(), "l"), log: () => {}, now: () => T0 });
  assert.equal((await w.tick()).run, null);
  // Race: the worker sees it queued, then an admin cancels it before the claim.
  db.runs.push({ id: "m-2", trigger: "manual", status: "queued", requested_at: "2026-12-10T11:59:00Z" });
  const realClaim = db.claimRun;
  db.claimRun = async (id, now) => { db.runs.find((r) => r.id === id).status = "cancelled"; return realClaim(id, now); };
  assert.equal((await w.tick()).run, null);
  assert.equal(n, 0);
  assert.equal(db.runs.find((r) => r.id === "m-2").status, "cancelled");
});

test("scheduled runs: due when interval_hours have passed since the last one, never while paused", async () => {
  const at = (h) => new Date(T0.getTime() + h * 3600e3);
  let clock = T0;
  const db = fakeDb({ settings: { interval_hours: 6 }, runs: [{ id: "s-1", trigger: "schedule", status: "ok", requested_at: T0.toISOString(), started_at: T0.toISOString() }] });
  const w = new Worker({ db, execute: async () => result, lockFile: join(dir(), "l"), log: () => {}, now: () => clock });
  clock = at(5.9);
  assert.equal((await w.tick()).run, null);
  db.settings.paused = true;
  clock = at(7);
  assert.equal((await w.tick()).run, null, "paused: no scheduled run");
  db.settings.paused = false;
  const t = await w.tick();
  assert.equal(t.run.trigger, "schedule");
  assert.equal(db.runs.at(-1).status, "ok");
  assert.equal(db.runs.at(-1).requested_at, at(7).toISOString());
  clock = at(8);
  assert.equal((await w.tick()).run, null, "the next one is 6 h after this one");
});

test("with no scheduled run yet, the first one starts straight away; manual runs still run while paused", async () => {
  const db = fakeDb();
  const w = new Worker({ db, execute: async () => result, lockFile: join(dir(), "l"), log: () => {}, now: () => T0 });
  assert.equal((await w.tick()).run.trigger, "schedule");
  const paused = fakeDb({ settings: { paused: true }, runs: [{ id: "m-1", trigger: "manual", status: "queued", requested_at: T0.toISOString() }] });
  const w2 = new Worker({ db: paused, execute: async () => result, lockFile: join(dir(), "l"), log: () => {}, now: () => T0 });
  assert.equal((await w2.tick()).run.id, "m-1");
});

test("a failing run is marked failed with the error, and the worker keeps going", async () => {
  const db = fakeDb({ runs: [{ id: "m-1", trigger: "manual", status: "queued", requested_at: T0.toISOString() }] });
  let n = 0;
  const lines = [];
  const w = new Worker({ db, execute: async () => { if (++n === 1) throw new Error("XAI_API_KEY is not set."); return result; }, lockFile: join(dir(), "l"), log: (l) => lines.push(l), now: () => T0 });
  await w.tick();
  const m = db.runs.find((r) => r.id === "m-1");
  assert.equal(m.status, "failed");
  assert.match(m.error, /XAI_API_KEY/);
  assert.equal((await w.tick()).run.status, "ok", "next tick: the scheduled run works");
  assert.ok(lines.some((l) => /failed: XAI_API_KEY/.test(l)));
});

test("runs never overlap: a tick during a run, or while another process holds the lock, does nothing", async () => {
  const lockFile = join(dir(), "l");
  let active = 0, maxActive = 0;
  const db = fakeDb();
  const w = new Worker({ db, execute: async () => { active++; maxActive = Math.max(maxActive, active); await new Promise((r) => setTimeout(r, 5)); active--; return result; }, lockFile, log: () => {}, now: () => T0 });
  const [a, b] = await Promise.all([w.tick(), w.tick()]);
  assert.equal(maxActive, 1);
  assert.equal(b.skipped, "busy");
  assert.ok(a.run);
  const other = acquireLock(lockFile);
  assert.equal((await new Worker({ db: fakeDb(), execute: async () => result, lockFile, log: () => {}, now: () => T0 }).tick()).skipped, "locked");
  other.release();
});

test("runs left 'running' by a stopped worker are marked failed on the first poll", async () => {
  const db = fakeDb({ runs: [{ id: "m-9", trigger: "manual", status: "running", requested_at: "2026-12-10T10:00:00Z" }, { id: "s-1", trigger: "schedule", status: "ok", requested_at: T0.toISOString() }] });
  const w = new Worker({ db, execute: async () => result, lockFile: join(dir(), "l"), log: () => {}, now: () => T0 });
  await w.tick();
  assert.equal(db.runs.find((r) => r.id === "m-9").status, "failed");
});

test("the run log is trimmed for the jsonb column", () => {
  const lines = Array.from({ length: 500 }, (_, i) => `line ${i} ` + "x".repeat(400));
  const t = trimLog(lines);
  assert.equal(t.length, 200);
  assert.ok(t.every((l) => l.length <= 300));
  assert.match(t.at(-1), /301 more lines not kept/);
});
