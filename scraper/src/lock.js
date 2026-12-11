// A lock file so two scraper runs never overlap (the watcher, cron, systemd or a manual run).
import { writeFileSync, readFileSync, unlinkSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const pidAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
};

/**
 * @returns {{release(): void} | null} null when another live, recent run holds the lock.
 */
export function acquireLock(file, { isAlive = pidAlive, maxAgeMs = 6 * 3600e3, now = Date.now } = {}) {
  mkdirSync(dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: now() }), { flag: "wx" });
      let released = false;
      return { release() { if (!released) { released = true; try { unlinkSync(file); } catch { /* already gone */ } } } };
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let held = null;
      try { held = JSON.parse(readFileSync(file, "utf8")); } catch { /* unreadable: treat as stale */ }
      const stale = !held || !isAlive(held.pid) || now() - held.startedAt > maxAgeMs;
      if (!stale) return null;
      try { unlinkSync(file); } catch { /* someone else cleaned it */ }
    }
  }
  return null;
}
