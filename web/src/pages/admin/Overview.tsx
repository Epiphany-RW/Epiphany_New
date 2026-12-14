import { Link } from "react-router-dom";
import { AlertTriangle, PlusCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStoreQuery } from "@/hooks/use-store";
import { TYPES, TYPE_ORDER } from "@/lib/constants";
import { fmtDate } from "@/lib/format";
import { adminStats } from "@/lib/store";
import { AdminPage, StatTile } from "./AdminShell";

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${Math.max(m, 1)} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return fmtDate(iso);
};

const RUN_WORD = { queued: "waiting to start", running: "running now", ok: "finished", failed: "failed", cancelled: "cancelled" } as const;

export default function Overview() {
  const { data: s, loading, error } = useStoreQuery(() => adminStats(), []);
  const pending = s ? TYPE_ORDER.reduce((n, t) => n + s.listings[t].pending, 0) : 0;

  return (
    <AdminPage
      title="Admin"
      subtitle="Everything on Epiphany, live from the database."
      actions={<Button asChild variant="gold"><Link to="/admin/listings/new"><PlusCircle aria-hidden="true" />New listing</Link></Button>}
    >
      {error ? (
        <p className="flex items-start gap-2 rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}
        </p>
      ) : loading || !s ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />)}
        </div>
      ) : (
        <div className="space-y-10">
          {pending > 0 && (
            <Link to="/admin/review" className="flex items-center justify-between gap-4 rounded-xl border border-gold/50 bg-gold/10 p-4 hover:bg-gold/15">
              <span><strong className="text-gold">{pending} waiting for review.</strong> The scraper only puts listings live on its own when everything checks out; these need you.</span>
              <span className="shrink-0 text-sm font-semibold text-gold">Review</span>
            </Link>
          )}

          <section aria-labelledby="ov-people">
            <h2 id="ov-people" className="mb-3 text-lg font-semibold">People</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatTile label="Accounts" value={s.users} sub={`${s.admins} admin${s.admins === 1 ? "" : "s"}`} to="/admin/users" />
              <StatTile label="Operators" value={s.operators} to="/admin/operators" />
              <StatTile label="Suspended" value={s.suspended} tone={s.suspended ? "attention" : undefined} to="/admin/users?filter=suspended" />
              <StatTile label="Saved for later" value={s.saved} sub="Listings saved by visitors" />
            </div>
          </section>

          <section aria-labelledby="ov-activity">
            <h2 id="ov-activity" className="mb-3 text-lg font-semibold">Activity</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatTile label="Bookings" value={s.bookings} sub={`${s.bookings7d} in the last 7 days`} to="/admin/bookings" />
              <StatTile label="Events this week" value={s.eventsThisWeek} sub={`${s.eventsThisMonth} in the next 30 days`} />
              <StatTile
                label="Scraped, last 24 hours"
                value={s.scraped24h}
                sub={s.lastRun ? `Last run ${ago(s.lastRun.at)}, ${RUN_WORD[s.lastRun.status]}` : s.lastScrapedAt ? `Last import ${ago(s.lastScrapedAt)}` : "No runs yet"}
                to="/admin/scraper"
              />
              <StatTile label="Waiting for review" value={pending} tone={pending ? "attention" : undefined} to="/admin/review" />
            </div>
          </section>

          <section aria-labelledby="ov-listings">
            <h2 id="ov-listings" className="mb-3 text-lg font-semibold">Listings</h2>
            {/* Phones: one card per type, every status visible (the table doesn't fit). */}
            <ul className="grid gap-3 md:hidden">
              {TYPE_ORDER.map((t) => {
                const r = s.listings[t];
                const cells: [string, number, string | null][] = [
                  ["Live", r.live, null],
                  ["Waiting for review", r.pending, r.pending ? "/admin/review" : null],
                  ["Needs a photo", r.needs_photo, r.needs_photo ? `/admin/listings?type=${t}&status=needs_photo` : null],
                  ["Taken down", r.removed, null],
                  ["Needs fixes", r.other, null],
                ];
                return (
                  <li key={t} className="rounded-xl border border-border bg-card p-4">
                    <Link to={`/admin/listings?type=${t}`} className="inline-flex min-h-11 items-center font-semibold hover:text-gold hover:underline">{TYPES[t].plural}</Link>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm tabular-nums">
                      {cells.map(([label, n, to]) => (
                        <div key={label} className="flex items-baseline justify-between gap-2">
                          <dt className="text-muted-foreground">{label}</dt>
                          <dd className={label === "Waiting for review" && n ? "font-semibold text-gold" : "font-medium"}>
                            {to ? <Link to={to} className="hover:underline">{n}</Link> : n}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
              <table className="w-full min-w-[420px] text-left text-sm">
                <caption className="sr-only">Listings by type and status</caption>
                <thead className="bg-card text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">Type</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Live</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Waiting for review</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Needs a photo</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Taken down</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Needs fixes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border tabular-nums">
                  {TYPE_ORDER.map((t) => {
                    const r = s.listings[t];
                    return (
                      <tr key={t}>
                        <th scope="row" className="px-4 py-3 font-medium">
                          <Link to={`/admin/listings?type=${t}`} className="hover:text-gold hover:underline">{TYPES[t].plural}</Link>
                        </th>
                        <td className="px-4 py-3 text-right">{r.live}</td>
                        <td className={`px-4 py-3 text-right ${r.pending ? "font-semibold text-gold" : ""}`}>{r.pending}</td>
                        <td className="px-4 py-3 text-right">{r.needs_photo ? <Link to={`/admin/listings?type=${t}&status=needs_photo`} className="hover:text-gold hover:underline">{r.needs_photo}</Link> : 0}</td>
                        <td className="px-4 py-3 text-right">{r.removed}</td>
                        <td className="px-4 py-3 text-right">{r.other}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </AdminPage>
  );
}
