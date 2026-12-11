// The scraper worker (npm run scrape:watch). Every minute it:
//   1. runs the oldest queued manual run from the admin panel (one source or all), if any;
//   2. otherwise starts a scheduled run when interval_hours have passed since the
//      last one, unless the schedule is paused.
// One run at a time (lock file), one summary line per run, and a failed run
// never stops the loop. Each run is marked running -> ok/failed in scrape_runs.
import { acquireLock } from "./lock.js";
import { trimLog } from "./control.js";

export class Worker {
  /**
   * @param {{db: ReturnType<typeof import("./control.js").controlDb>,
   *   execute: (ctx:{run:object, settings:object}) => Promise<{summary:string, counts?:object, log?:string[]}>,
   *   lockFile: string, log?: Function, now?: () => Date, pollMs?: number}} opts
   */
  constructor({ db, execute, lockFile, log = console.log, now = () => new Date(), pollMs = 60_000 }) {
    Object.assign(this, { db, execute, lockFile, log, now, pollMs });
    this.running = false;
    this.recovered = false;
    this.timer = null;
  }

  /** Is a scheduled run due? */
  async scheduleDue(settings) {
    if (settings.paused) return false;
    const last = await this.db.lastScheduleRun();
    if (!last) return true;
    const at = new Date(last.started_at || last.requested_at).getTime();
    return this.now().getTime() - at >= settings.interval_hours * 3600e3;
  }

  /** One poll. Returns the run it executed (or null) and why it did nothing. */
  async tick() {
    const stamp = () => this.now().toISOString();
    if (this.running) return { run: null, skipped: "busy" };
    const lock = acquireLock(this.lockFile);
    if (!lock) { this.log(`${stamp()} skipped: another scraper run holds ${this.lockFile}`); return { run: null, skipped: "locked" }; }
    this.running = true;
    this.lock = lock;
    let run = null;
    try {
      if (!this.recovered) {
        const stale = await this.db.failInterruptedRuns(this.now());
        if (stale?.length) this.log(`${stamp()} marked ${stale.length} interrupted run(s) as failed`);
        this.recovered = true;
      }
      const settings = await this.db.getSettings();
      const queued = await this.db.nextQueuedRun();
      if (queued) run = await this.db.claimRun(queued.id, this.now()); // null if cancelled meanwhile
      if (!run && (await this.scheduleDue(settings))) run = await this.db.createScheduleRun(this.now());
      if (!run) return { run: null, skipped: "nothing to do" };

      const what = `${run.trigger} run ${run.id}${run.source_id ? ` (source ${run.source_id})` : ""}`;
      this.log(`${stamp()} starting ${what}`);
      try {
        const res = await this.execute({ run, settings });
        const c = res.counts || {};
        await this.db.finishRun(run.id, {
          status: "ok", finished_at: this.now().toISOString(), summary: res.summary,
          pages: c.pages ?? null, found: c.found ?? null, live: c.live ?? null, pending: c.pending ?? null,
          updated: c.updated ?? null, failed_sources: c.failed_sources ?? null, log: trimLog(res.log || []),
        });
        this.log(`${stamp()} ${what}: ${res.summary}`);
        return { run: { ...run, status: "ok" } };
      } catch (e) {
        await this.db.finishRun(run.id, { status: "failed", finished_at: this.now().toISOString(), error: String(e.message).slice(0, 1000) });
        this.log(`${stamp()} ${what} failed: ${e.message}`);
        return { run: { ...run, status: "failed" } };
      }
    } catch (e) {
      // Supabase unreachable and the like: try again at the next poll.
      this.log(`${stamp()} worker error: ${e.message}`);
      return { run, skipped: "error" };
    } finally {
      this.running = false;
      this.lock = null;
      lock.release();
    }
  }

  /** Poll now, then every pollMs after each poll ends. */
  start() {
    const loop = async () => {
      await this.tick();
      if (!this.stopped) this.timer = setTimeout(loop, this.pollMs);
    };
    loop();
    return this;
  }

  /** Stop polling and give up the lock (a run cut short by SIGTERM must not leave it behind). */
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.lock?.release();
  }
}
