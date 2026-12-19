import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDown, ArrowUp, BarChart3, ChevronRight } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { useStoreQuery } from "@/hooks/use-store";
import { TYPES, TYPE_ORDER } from "@/lib/constants";
import { adminListingStats } from "@/lib/store";
import type { ListingStats, ListingType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AdminPage, StatTile } from "./AdminShell";
import { fmtN, fmtPct, RangePicker, useRange } from "./analytics-range";
import { fmtTripDay } from "@/lib/trip";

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

export default function Analytics() {
  const r = useRange();
  const navigate = useNavigate();
  const q = useStoreQuery(() => adminListingStats(r.fromIso, r.toIso), [r.fromIso, r.toIso]);
  const [type, setType] = useState<ListingType | "">("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "views", desc: true });

  const rows = useMemo(() => {
    const val = (s: ListingStats): number | string => (sort.key === "title" ? s.title.toLowerCase() : sort.key === "clicks" ? clicksOf(s) : s[sort.key] ?? -1);
    const list = (q.data ?? []).filter((s) => !type || s.type === type);
    return list.sort((a, b) => {
      const x = val(a), y = val(b);
      const c = x < y ? -1 : x > y ? 1 : 0;
      return (sort.desc ? -c : c) || b.views - a.views;
    });
  }, [q.data, type, sort]);

  const all = q.data ?? [];
  const sum = (f: (s: ListingStats) => number) => all.filter((s) => !type || s.type === type).reduce((n, s) => n + f(s), 0);
  const any = all.some((s) => s.views || clicksOf(s) || s.bookings);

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
    <AdminPage
      title="Analytics"
      subtitle={`Views and clicks on live listings, ${fmtTripDay(r.firstDay)} to ${fmtTripDay(r.today)} (Kigali days). Admins and owners viewing their own listings aren't counted.`}
      actions={<RangePicker days={r.days} setDays={r.setDays} />}
    >
      {q.loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading analytics">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-card" />)}</div>
          <div className="h-64 animate-pulse rounded-xl bg-card" />
        </div>
      ) : q.error ? (
        <LoadError title="Analytics didn't load" message={q.error} onRetry={q.reload} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Views" value={fmtN(sum((s) => s.views))} />
            <StatTile label="People who did anything" value={fmtN(sum((s) => s.uniqueVisitors))} sub="Browsers that viewed or tapped, per listing, added up" />
            <StatTile label="Clicks" value={fmtN(sum(clicksOf))} sub="Book, official site, directions, share, save, contact" />
            <StatTile label="Bookings" value={fmtN(sum((s) => s.bookings))} sub="Made on Epiphany" />
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Type
              <select value={type} onChange={(e) => setType(e.target.value as ListingType | "")} className="h-11 md:h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                <option value="">All</option>
                {TYPE_ORDER.map((t) => <option key={t} value={t}>{TYPES[t].plural}</option>)}
              </select>
            </label>
            <p className="text-sm text-muted-foreground" aria-live="polite">{rows.length} {rows.length === 1 ? "listing" : "listings"}</p>
          </div>

          {!any ? (
            <EmptyState icon={BarChart3} title="No views yet in this range">
              Views and clicks are counted from when the analytics update (0013) went live. Try a longer range, or check back once people have visited.
            </EmptyState>
          ) : rows.length === 0 ? (
            <EmptyState title="No listings of this type">Choose another type.</EmptyState>
          ) : (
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
                  {rows.map((s) => (
                    // The title is the link (keyboard and screen readers); the whole row also opens it on click.
                    <tr key={s.id} className="group cursor-pointer hover:bg-secondary/60" onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) navigate(`/admin/analytics/${encodeURIComponent(s.id)}${r.days === 30 ? "" : `?days=${r.days}`}`); }}>
                      <th scope="row" className="max-w-[320px] px-3 py-2 text-left font-normal">
                        <Link to={`/admin/analytics/${encodeURIComponent(s.id)}${r.days === 30 ? "" : `?days=${r.days}`}`} className="line-clamp-2 font-medium hover:underline">{s.title}</Link>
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
        </div>
      )}
    </AdminPage>
  );
}
