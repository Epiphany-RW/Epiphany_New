import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDown, ArrowUp, BarChart3, ChevronRight, Lightbulb } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { Button } from "@/components/ui/button";
import { useStoreQuery } from "@/hooks/use-store";
import { TYPES, TYPE_ORDER } from "@/lib/constants";
import { kigaliIso } from "@/lib/format";
import { adminListingStats, adminSiteAnalytics } from "@/lib/store";
import { addDays, fmtTripDay } from "@/lib/trip";
import type { ListingStats, ListingType, SiteAnalytics } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AdminPage, StatTile } from "./AdminShell";
import { Breakdown, Change, DEVICE_LABEL, KIND_LABEL, REF_LABEL, TrendChart } from "./analytics-charts";
import { fmtN, fmtPct, RangePicker, useRange } from "./analytics-range";

type SortKey = "views" | "uniqueVisitors" | "clicks" | "bookClicks" | "bookings" | "conversion" | "title";
const clicksOf = (s: ListingStats) => s.bookClicks + s.officialLink + s.directions + s.shares + s.saves + s.contact;
const COLS: { key: SortKey; label: string; title?: string }[] = [
  { key: "views", label: "Views" },
  { key: "uniqueVisitors", label: "People", title: "Different browsers that viewed it or tapped a button on it" },
  { key: "clicks", label: "Clicks", title: "Book, official site, directions, share, save and contact" },
  { key: "bookClicks", label: "Book clicks" },
  { key: "bookings", label: "Bookings", title: "Bookings made on Epiphany in the range" },
  { key: "conversion", label: "Conversion", title: "Bookings per person" },
];
const TREND = [
  { key: "visitors", label: "Visitors", word: "visitors" },
  { key: "views", label: "Views", word: "views" },
  { key: "clicks", label: "Clicks", word: "clicks" },
  { key: "signups", label: "New accounts", word: "new accounts" },
  { key: "bookings", label: "Bookings", word: "bookings" },
] as const;

export default function Analytics() {
  const r = useRange();
  // The same number of days just before, for "up 40% on the 30 days before".
  const prevFrom = kigaliIso(addDays(r.firstDay, -r.days))!;
  const q = useStoreQuery(
    () => Promise.all([adminSiteAnalytics(r.fromIso, r.toIso), adminSiteAnalytics(prevFrom, r.fromIso), adminListingStats(r.fromIso, r.toIso)]),
    [r.fromIso, r.toIso, prevFrom],
  );

  return (
    <AdminPage
      title="Analytics"
      subtitle={`What people did on Epiphany, ${fmtTripDay(r.firstDay)} to ${fmtTripDay(r.today)} (Kigali days). Admins, and owners viewing their own listings, aren't counted.`}
      actions={<RangePicker days={r.days} setDays={r.setDays} />}
    >
      {q.loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading analytics">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-card" />)}</div>
          <div className="h-72 animate-pulse rounded-xl bg-card" />
        </div>
      ) : q.error ? (
        <LoadError title="Analytics didn't load" message={q.error} onRetry={q.reload} />
      ) : (
        <Dashboard site={q.data![0]} prev={q.data![1]} stats={q.data![2]} days={r.days} />
      )}
    </AdminPage>
  );
}

function Dashboard({ site, prev, stats, days }: { site: SiteAnalytics; prev: SiteAnalytics; stats: ListingStats[]; days: number }) {
  const t = site.totals;
  const p = prev.totals;
  const any = t.views + t.clicks + t.bookings + t.signups > 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Visitors" value={fmtN(t.visitors)} sub={<><Change now={t.visitors} before={p.visitors} days={days} /><br />{fmtN(t.newVisitors)} new, {fmtN(t.signedIn)} signed in</>} />
        <StatTile label="Listing views" value={fmtN(t.views)} sub={<><Change now={t.views} before={p.views} days={days} /><br />{fmtN(t.listingsSeen)} different listings seen</>} />
        <StatTile label="New accounts" value={fmtN(t.signups)} sub={<Change now={t.signups} before={p.signups} days={days} />} />
        <StatTile label="Bookings" value={fmtN(t.bookings)} sub={<><Change now={t.bookings} before={p.bookings} days={days} /><br />Made on Epiphany</>} />
      </div>

      {!any ? (
        <EmptyState icon={BarChart3} title="Nothing yet in this range">
          Numbers appear once people visit listings. Try a longer range.
        </EmptyState>
      ) : (
        <>
          <Insights site={site} stats={stats} />

          <TrendChart days={site.daily} metrics={TREND.map((m) => (m.key === "visitors" ? { ...m, total: t.visitors } : m))} />

          <div className="grid gap-6 lg:grid-cols-2">
            <Funnel t={t} />
            <Breakdown
              title="What people tapped"
              note="Buttons on listing pages, all taps counted"
              rows={site.kinds.filter((k) => k.key !== "view").map((k) => ({ key: k.key, label: KIND_LABEL[k.key] ?? k.key, count: k.count }))}
              empty="No taps yet. People are looking but not yet clicking through."
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Breakdown
              title="Where visitors came from"
              note="Each visitor counted once per source"
              rows={site.referrers.map((x) => ({ key: x.key, label: REF_LABEL[x.key] ?? x.key, count: x.count }))}
              unit="visitors"
            />
            <Breakdown
              title="Devices"
              note="Each visitor counted once per device"
              rows={site.devices.map((x) => ({ key: x.key, label: DEVICE_LABEL[x.key] ?? x.key, count: x.count }))}
              unit="visitors"
            />
          </div>
        </>
      )}

      <ListingTable stats={stats} days={days} />
    </div>
  );
}

/** From visiting to booking: each step as a share of all visitors. */
function Funnel({ t }: { t: SiteAnalytics["totals"] }) {
  const steps = [
    { label: "Visited a listing", n: t.visitors },
    { label: "Tapped a button (book, site, directions, share, save, contact)", n: t.clickers },
    { label: "Tapped Book", n: t.bookClickers },
    { label: "Booked on Epiphany", n: t.bookings },
  ];
  const base = Math.max(1, t.visitors);
  return (
    <section className="rounded-xl border border-border bg-card p-4 md:p-5" aria-labelledby="funnel-h">
      <h2 id="funnel-h" className="font-semibold">From looking to booking</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">Each step compared with all visitors. The last step counts bookings.</p>
      <ol className="mt-3 space-y-3">
        {steps.map((s, i) => (
          <li key={s.label}>
            <div className="flex justify-between gap-2 text-sm">
              <span className="min-w-0"><span className="text-muted-foreground">{i + 1}.</span> {s.label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{fmtN(s.n)} ({Math.round(Math.min(1, s.n / base) * 100)}%)</span>
            </div>
            <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(1, s.n / base) * 100}%` }} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A few plain sentences worked out from the numbers above: what stands out and what to do about it. */
function Insights({ site, stats }: { site: SiteAnalytics; stats: ListingStats[] }) {
  const t = site.totals;
  const notes: string[] = [];
  const top = [...stats].sort((a, b) => b.views - a.views)[0];
  if (top && top.views > 0) notes.push(`Most viewed: ${top.title}, with ${fmtN(top.views)} ${top.views === 1 ? "view" : "views"} from ${fmtN(top.uniqueVisitors)} ${top.uniqueVisitors === 1 ? "person" : "people"}.`);
  const busiest = [...site.daily].sort((a, b) => b.visitors - a.visitors)[0];
  if (busiest && busiest.visitors > 1) notes.push(`Busiest day: ${fmtTripDay(busiest.day)}, with ${fmtN(busiest.visitors)} visitors.`);
  const phone = site.devices.find((d) => d.key === "phone")?.count ?? 0;
  const devTotal = site.devices.reduce((n, d) => n + d.count, 0);
  if (devTotal >= 5) notes.push(`${Math.round((phone / devTotal) * 100)}% of visitors were on a phone.`);
  const known = site.referrers.filter((x) => x.key !== "direct").reduce((n, x) => n + x.count, 0);
  const refTotal = site.referrers.reduce((n, x) => n + x.count, 0);
  if (refTotal >= 5 && known / refTotal < 0.2) {
    notes.push("Almost every visit shows as direct, so we can't tell which channel works. Add ?utm_source=whatsapp (or instagram) to links you share.");
  }
  if (t.visitors >= 10 && t.clickers === 0) notes.push("People are looking but nobody has tapped Book, directions or share yet.");
  else if (t.visitors >= 10) notes.push(`${fmtPct(t.clickers / t.visitors)} of visitors tapped a button on a listing.`);
  if (!notes.length) return null;
  return (
    <section className="rounded-xl border border-border bg-card p-4 md:p-5" aria-labelledby="insights-h">
      <h2 id="insights-h" className="flex items-center gap-2 font-semibold"><Lightbulb className="h-4 w-4 text-gold" aria-hidden="true" />What stands out</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
        {notes.map((n) => <li key={n}>{n}</li>)}
      </ul>
    </section>
  );
}

function ListingTable({ stats, days }: { stats: ListingStats[]; days: number }) {
  const navigate = useNavigate();
  const [type, setType] = useState<ListingType | "">("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "views", desc: true });
  const rows = useMemo(() => {
    const val = (s: ListingStats): number | string => (sort.key === "title" ? s.title.toLowerCase() : sort.key === "clicks" ? clicksOf(s) : s[sort.key] ?? -1);
    return stats.filter((s) => !type || s.type === type).sort((a, b) => {
      const x = val(a), y = val(b);
      const c = x < y ? -1 : x > y ? 1 : 0;
      return (sort.desc ? -c : c) || b.views - a.views;
    });
  }, [stats, type, sort]);
  // Listings nobody has opened only add rows of zeros: tucked away until asked for.
  const [showAll, setShowAll] = useState(false);
  const active = rows.filter((s) => s.views || clicksOf(s) || s.bookings);
  const shown = showAll ? rows : active;
  const href = (id: string) => `/admin/analytics/${encodeURIComponent(id)}${days === 30 ? "" : `?days=${days}`}`;

  const head = (c: { key: SortKey; label: string; title?: string }, className?: string) => {
    const on = sort.key === c.key;
    return (
      <th key={c.key} scope="col" aria-sort={on ? (sort.desc ? "descending" : "ascending") : "none"} className={cn("px-3 py-2 font-medium", className)}>
        <button
          type="button"
          title={c.title}
          onClick={() => setSort((s) => ({ key: c.key, desc: s.key === c.key ? !s.desc : c.key !== "title" }))}
          className={cn("inline-flex min-h-11 items-center gap-1 rounded hover:text-foreground", on && "text-foreground")}
        >
          {c.label}
          {on && (sort.desc ? <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />)}
        </button>
      </th>
    );
  };

  return (
    <section aria-labelledby="listings-h" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="listings-h" className="font-semibold">Listings</h2>
          <p className="text-sm text-muted-foreground" aria-live="polite">{fmtN(active.length)} of {fmtN(rows.length)} had visits, taps or bookings. Open one for its own trend.</p>
        </div>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Type
          <select value={type} onChange={(e) => setType(e.target.value as ListingType | "")} className="h-11 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold md:h-10">
            <option value="">All</option>
            {TYPE_ORDER.map((ty) => <option key={ty} value={ty}>{TYPES[ty].plural}</option>)}
          </select>
        </label>
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No listings of this type">Choose another type.</EmptyState>
      ) : shown.length === 0 ? null : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[720px] text-sm">
            <caption className="sr-only">Listings by {COLS.find((c) => c.key === sort.key)?.label ?? "title"}. Column headings sort the table.</caption>
            <thead className="bg-card text-left text-muted-foreground">
              <tr>
                {head({ key: "title", label: "Listing" })}
                {COLS.map((c) => head(c, "text-right"))}
                <td className="w-8" aria-hidden="true" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((s) => (
                // The title is the link (keyboard and screen readers); the whole row also opens it on click.
                <tr key={s.id} className="group cursor-pointer hover:bg-secondary/60" onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) navigate(href(s.id)); }}>
                  <th scope="row" className="max-w-[320px] px-3 py-2 text-left font-normal">
                    <Link to={href(s.id)} className="line-clamp-2 font-medium hover:underline">{s.title}</Link>
                    <span className="text-xs text-muted-foreground">{TYPES[s.type].label}</span>
                  </th>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtN(s.views)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtN(s.uniqueVisitors)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtN(clicksOf(s))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtN(s.bookClicks)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtN(s.bookings)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtPct(s.conversion)}</td>
                  <td className="pr-3 text-muted-foreground group-hover:text-foreground" aria-hidden="true"><ChevronRight className="h-4 w-4" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {active.length < rows.length && (
        <Button type="button" variant="outline" className="min-h-11" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Hide listings with no activity" : `Show ${fmtN(rows.length - active.length)} with no activity`}
        </Button>
      )}
    </section>
  );
}
