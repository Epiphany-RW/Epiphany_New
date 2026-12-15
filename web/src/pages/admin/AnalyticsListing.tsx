import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ExternalLink, Users as UsersIcon } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { Button } from "@/components/ui/button";
import { useMediaQuery, useStoreQuery } from "@/hooks/use-store";
import { TYPES } from "@/lib/constants";
import { fmtDateTime } from "@/lib/format";
import { publicListingUrl } from "@/lib/site";
import { adminListingBreakdown, adminListingDaily, adminListingPeople, adminListingStats } from "@/lib/store";
import { daysBetween, fmtTripDay } from "@/lib/trip";
import type { DeviceKind, ListingBreakdown, ListingDay, ListingEventKind, ListingPerson, ListingStats } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AdminPage, StatTile } from "./AdminShell";
import { fmtN, fmtPct, RangePicker, useRange } from "./analytics-range";

const KIND_LABEL: Record<ListingEventKind, string> = {
  view: "Views", book_click: "Book clicks", official_link: "Official site", directions: "Directions", share: "Shares", save: "Saves", contact: "Contact",
};
const DEVICE_LABEL: Record<DeviceKind, string> = { phone: "Phone", tablet: "Tablet", desktop: "Computer" };
const REF_LABEL: Record<string, string> = { home: "Home page", explore: "Explore", search: "Search", map: "Map", trip: "A trip plan", share: "Shared link", direct: "Direct or unknown", google: "Google", whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook", x: "X (Twitter)" };

export default function AnalyticsListing() {
  const { id = "" } = useParams();
  const r = useRange();
  const q = useStoreQuery(
    () => Promise.all([adminListingStats(r.fromIso, r.toIso), adminListingDaily(id, r.fromIso, r.toIso), adminListingBreakdown(id, r.fromIso, r.toIso), adminListingPeople(id, r.fromIso, r.toIso)]),
    [id, r.fromIso, r.toIso],
  );
  const back = `/admin/analytics${r.days === 30 ? "" : `?days=${r.days}`}`;
  const stats = q.data?.[0].find((s) => s.id === id) ?? null;
  const title = stats?.title ?? "Listing analytics";

  return (
    <AdminPage
      title={title}
      subtitle={`${stats ? `${TYPES[stats.type].label}. ` : ""}${fmtTripDay(r.firstDay)} to ${fmtTripDay(r.today)}, Kigali days.`}
      back={back}
      actions={
        <>
          <RangePicker days={r.days} setDays={r.setDays} />
          <Button asChild variant="outline" size="sm" className="min-h-10">
            <a href={publicListingUrl(id)} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />Open on the live site</a>
          </Button>
        </>
      }
    >
      {q.loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-card" />)}</div>
          <div className="h-72 animate-pulse rounded-xl bg-card" />
        </div>
      ) : q.error ? (
        <LoadError message={q.error} onRetry={q.reload} />
      ) : !stats ? (
        <EmptyState title="No numbers for this listing">It isn't live, or it was deleted. Only live listings are counted.</EmptyState>
      ) : (
        <Detail stats={stats} daily={q.data![1]} breakdown={q.data![2]} people={q.data![3]} range={daysBetween(r.firstDay, r.today)} />
      )}
    </AdminPage>
  );
}

function Detail({ stats: s, daily, breakdown, people, range }: { stats: ListingStats; daily: ListingDay[]; breakdown: ListingBreakdown; people: ListingPerson[]; range: string[] }) {
  const clicks = s.bookClicks + s.officialLink + s.directions + s.shares + s.saves + s.contact;
  // Every day in the range, zero where nothing happened.
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const days = range.map((d) => byDay.get(d) ?? { day: d, views: 0, clicks: 0 });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Views" value={fmtN(s.views)} />
        <StatTile label="People who did anything" value={fmtN(s.uniqueVisitors)} sub={`Viewed or tapped. ${fmtN(s.signedInVisitors)} signed in`} />
        <StatTile label="Clicks" value={fmtN(clicks)} />
        <StatTile label="Bookings" value={fmtN(s.bookings)} sub={`Conversion ${fmtPct(s.conversion)}`} />
      </div>

      <DailyChart days={days} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Breakdown title="Clicks by kind" rows={(["book_click", "official_link", "directions", "share", "save", "contact"] as const).map((k) => ({
          key: k, label: KIND_LABEL[k], count: { book_click: s.bookClicks, official_link: s.officialLink, directions: s.directions, share: s.shares, save: s.saves, contact: s.contact }[k],
        }))} />
        <Breakdown title="Where visitors came from" rows={breakdown.referrers.map((x) => ({ key: x.key, label: REF_LABEL[x.key] ?? x.key, count: x.count }))} empty="No views in this range." />
        <Breakdown title="Devices" rows={breakdown.devices.map((x) => ({ key: x.key, label: DEVICE_LABEL[x.key] ?? x.key, count: x.count }))} empty="No views in this range." />
      </div>

      <People people={people} anonymous={breakdown.anonymousVisitors} />
    </div>
  );
}

/** "16 Nov" for a Kigali day (YYYY-MM-DD), for the chart's x axis. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDay = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/** Largest "nice" number (1, 2 or 5 times a power of ten) at or above n, for the axis top. */
function niceMax(n: number) {
  if (n <= 4) return Math.max(1, n);
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 5, 10].map((m) => m * p).find((v) => v >= n)!;
}

/** One measure per day as bars, with labelled axes, values on hover or focus, and the same numbers as a table. */
function DailyChart({ days }: { days: ListingDay[] }) {
  const [metric, setMetric] = useState<"views" | "clicks">("views");
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const top = niceMax(Math.max(0, ...days.map((d) => d[metric])));
  const ticks = top <= 4 ? Array.from({ length: top + 1 }, (_, i) => i) : [0, top / 2, top];
  const word = metric === "views" ? "views" : "clicks";
  // Phones: first, middle and last day only, so the labels never run together.
  const wide = useMediaQuery("(min-width: 640px)");
  const labelEvery = days.length <= 7 ? 1 : days.length <= 30 ? 7 : 14;
  const mid = Math.floor((days.length - 1) / 2);
  const labelled = (i: number) => (wide ? (days.length - 1 - i) % labelEvery === 0 : i === 0 || i === days.length - 1 || (days.length > 4 && i === mid));
  const a = active != null ? days[active] : null;

  return (
    <section aria-labelledby="daily-h" className="rounded-xl border border-border bg-card p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="daily-h" className="font-semibold">{metric === "views" ? "Views" : "Clicks"} per day</h2>
        <div className="flex flex-wrap gap-2">
          <div role="group" aria-label="Measure" className="inline-flex rounded-lg border border-border p-1">
            {(["views", "clicks"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={metric === m} onClick={() => setMetric(m)} className={cn("min-h-9 rounded-md px-3 text-sm font-medium capitalize", metric === m ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>{m}</button>
            ))}
          </div>
          <Button type="button" variant="outline" size="sm" className="min-h-11" aria-pressed={asTable} onClick={() => setAsTable((t) => !t)}>{asTable ? "Show chart" : "Show as table"}</Button>
        </div>
      </div>

      {asTable ? (
        <div className="mt-4 max-h-96 overflow-y-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Views and clicks per Kigali day</caption>
            <thead className="sticky top-0 bg-card text-left text-muted-foreground">
              <tr><th scope="col" className="py-2 font-medium">Day</th><th scope="col" className="py-2 text-right font-medium">Views</th><th scope="col" className="py-2 text-right font-medium">Clicks</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {days.map((d) => (
                <tr key={d.day}><th scope="row" className="py-1.5 text-left font-normal">{fmtTripDay(d.day)}</th><td className="py-1.5 text-right tabular-nums">{fmtN(d.views)}</td><td className="py-1.5 text-right tabular-nums">{fmtN(d.clicks)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <p className="mt-2 h-5 text-sm tabular-nums text-muted-foreground" aria-live="polite">
            {a ? <><span className="font-semibold text-foreground">{fmtN(a[metric])} {word}</span> on {fmtTripDay(a.day)}</> : "Point at or tab to a bar for its number."}
          </p>
          <div className="mt-2 flex gap-2">
            {/* y axis */}
            <div className="relative h-48 w-8 shrink-0 text-right text-xs tabular-nums text-muted-foreground md:h-56" aria-hidden="true">
              {ticks.map((t) => <span key={t} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${(t / top) * 100}%` }}>{fmtN(t)}</span>)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="relative h-48 md:h-56" onMouseLeave={() => setActive(null)}>
                {ticks.map((t) => <div key={t} className="absolute inset-x-0 border-t border-border" style={{ bottom: `${(t / top) * 100}%` }} aria-hidden="true" />)}
                <ol className="absolute inset-0 flex items-end gap-[2px]" aria-label={`${metric === "views" ? "Views" : "Clicks"} per day`}>
                  {days.map((d, i) => (
                    <li key={d.day} className="flex h-full min-w-0 flex-1 items-end">
                      <button
                        type="button"
                        className="group flex h-full w-full items-end rounded-t outline-none focus-visible:ring-2 focus-visible:ring-gold"
                        onMouseEnter={() => setActive(i)}
                        onFocus={() => setActive(i)}
                        onBlur={() => setActive(null)}
                        aria-label={`${fmtTripDay(d.day)}: ${fmtN(d[metric])} ${word}`}
                      >
                        <span
                          className={cn("block w-full rounded-t-[4px] bg-primary transition-opacity", active != null && active !== i && "opacity-50")}
                          style={{ height: d[metric] ? `max(2px, ${(d[metric] / top) * 100}%)` : 0 }}
                        />
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
              {/* x axis */}
              <div className="relative mt-1 h-5 text-xs text-muted-foreground" aria-hidden="true">
                {days.map((d, i) =>
                  labelled(i) ? (
                    <span key={d.day} className="absolute whitespace-nowrap" style={{ left: `${((i + 0.5) / days.length) * 100}%`, transform: i === days.length - 1 ? "translateX(-100%)" : i === 0 ? "none" : "translateX(-50%)" }}>
                      {shortDay(d.day)}
                    </span>
                  ) : null,
                )}
              </div>
              <p className="mt-1 text-center text-xs text-muted-foreground">Day (Kigali time)</p>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function Breakdown({ title, rows, empty = "Nothing yet." }: { title: string; rows: { key: string; label: string; count: number }[]; empty?: string }) {
  const total = rows.reduce((n, x) => n + x.count, 0);
  const sorted = [...rows].sort((a, b) => b.count - a.count);
  return (
    <section className="rounded-xl border border-border bg-card p-4 md:p-5" aria-label={title}>
      <h2 className="font-semibold">{title}</h2>
      {total === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {sorted.map((x) => (
            <li key={x.key}>
              <div className="flex justify-between gap-2 text-sm">
                <span className="truncate">{x.label}</span>
                <span className="tabular-nums text-muted-foreground">{fmtN(x.count)} <span className="sr-only">of {fmtN(total)}</span>({Math.round((x.count / total) * 100)}%)</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                <div className="h-full rounded-full bg-primary" style={{ width: `${(x.count / total) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function People({ people, anonymous }: { people: ListingPerson[]; anonymous: number }) {
  return (
    <section aria-labelledby="people-h" className="rounded-xl border border-border bg-card p-4 md:p-5">
      <h2 id="people-h" className="flex items-center gap-2 font-semibold"><UsersIcon className="h-4 w-4 text-gold" aria-hidden="true" />Who viewed or clicked</h2>
      <p className="mt-1 text-sm text-muted-foreground">Signed-in people only, most recent first.{people.length >= 500 && " Only the latest 500 are listed."}</p>
      {people.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No signed-in visitors in this range.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 font-medium">Person</th>
                <th scope="col" className="py-2 font-medium">What they did</th>
                <th scope="col" className="py-2 text-right font-medium">Last seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {people.map((p) => (
                <tr key={p.userId}>
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    <Link to={`/admin/users/${encodeURIComponent(p.userId)}`} className="font-medium hover:underline">{p.name || "No name"}</Link>
                    <span className="block text-xs text-muted-foreground">{p.email}</span>
                  </th>
                  <td className="py-2 pr-3 text-muted-foreground">
                    {(Object.keys(KIND_LABEL) as ListingEventKind[]).filter((k) => p.counts[k]).map((k) => `${KIND_LABEL[k]} ${p.counts[k]}`).join(", ")}
                  </td>
                  <td className="whitespace-nowrap py-2 text-right tabular-nums text-muted-foreground">{fmtDateTime(p.lastSeen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 border-t border-border pt-3 text-sm">
        Anonymous visitors: <span className="font-semibold tabular-nums">{fmtN(anonymous)}</span>
        <span className="text-muted-foreground"> (not signed in; counted by browser, never named)</span>
      </p>
    </section>
  );
}
