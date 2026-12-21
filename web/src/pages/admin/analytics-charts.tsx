import { useState } from "react";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMediaQuery } from "@/hooks/use-store";
import { fmtTripDay } from "@/lib/trip";
import type { DeviceKind, ListingEventKind } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtN } from "./analytics-range";

export const KIND_LABEL: Record<ListingEventKind, string> = {
  view: "Views", book_click: "Book clicks", official_link: "Official site", directions: "Directions", share: "Shares", save: "Saves", contact: "Contact",
};
export const DEVICE_LABEL: Record<DeviceKind, string> = { phone: "Phone", tablet: "Tablet", desktop: "Computer" };
export const REF_LABEL: Record<string, string> = { home: "Home page", explore: "Explore", search: "Search", map: "Map", trip: "A trip plan", share: "Shared link", direct: "Direct or unknown", google: "Google", whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook", x: "X (Twitter)" };

/** "16 Nov" for a Kigali day (YYYY-MM-DD), for the chart's x axis. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDay = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/** Largest "nice" number (1, 2 or 5 times a power of ten) at or above n, for the axis top. */
function niceMax(n: number) {
  if (n <= 4) return Math.max(1, n);
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 5, 10].map((m) => m * p).find((v) => v >= n)!;
}

export interface Metric<K extends string> {
  key: K;
  /** Button and heading: "Visitors". */
  label: string;
  /** In sentences: "visitors". */
  word: string;
  /** The range's own total, when adding up the days would count people twice. */
  total?: number;
}

/**
 * One measure per Kigali day as bars (one series, so no legend), with a measure
 * switch, labelled axes, the value on hover or focus, and the same numbers as a table.
 */
export function TrendChart<K extends string>({ days, metrics, title = "per day" }: { days: ({ day: string } & Record<K, number>)[]; metrics: Metric<K>[]; title?: string }) {
  const [key, setKey] = useState<K>(metrics[0].key);
  const metric = metrics.find((m) => m.key === key) ?? metrics[0];
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const top = niceMax(Math.max(0, ...days.map((d) => d[key])));
  const ticks = top <= 4 ? Array.from({ length: top + 1 }, (_, i) => i) : [0, top / 2, top];
  // Phones: first, middle and last day only, so the labels never run together.
  const wide = useMediaQuery("(min-width: 640px)");
  const labelEvery = days.length <= 7 ? 1 : days.length <= 30 ? 7 : 14;
  const mid = Math.floor((days.length - 1) / 2);
  const labelled = (i: number) => (wide ? (days.length - 1 - i) % labelEvery === 0 : i === 0 || i === days.length - 1 || (days.length > 4 && i === mid));
  const a = active != null ? days[active] : null;
  const total = metric.total ?? days.reduce((n, d) => n + d[key], 0);

  return (
    <section aria-labelledby="trend-h" className="rounded-xl border border-border bg-card p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="trend-h" className="font-semibold">{metric.label} {title}</h2>
        <div className="flex flex-wrap gap-2">
          {metrics.length > 1 && (
            <div role="group" aria-label="Measure" className="inline-flex flex-wrap rounded-lg border border-border p-1">
              {metrics.map((m) => (
                <button key={m.key} type="button" aria-pressed={key === m.key} onClick={() => setKey(m.key)} className={cn("min-h-9 rounded-md px-3 text-sm font-medium", key === m.key ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>{m.label}</button>
              ))}
            </div>
          )}
          <Button type="button" variant="outline" size="sm" className="min-h-11" aria-pressed={asTable} onClick={() => setAsTable((t) => !t)}>{asTable ? "Show chart" : "Show as table"}</Button>
        </div>
      </div>

      {asTable ? (
        <div className="mt-4 max-h-96 overflow-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Numbers per Kigali day</caption>
            <thead className="sticky top-0 bg-card text-left text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 font-medium">Day</th>
                {metrics.map((m) => <th key={m.key} scope="col" className="py-2 pl-3 text-right font-medium">{m.label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {days.map((d) => (
                <tr key={d.day}>
                  <th scope="row" className="whitespace-nowrap py-1.5 text-left font-normal">{fmtTripDay(d.day)}</th>
                  {metrics.map((m) => <td key={m.key} className="py-1.5 pl-3 text-right tabular-nums">{fmtN(d[m.key])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <p className="mt-2 min-h-5 text-sm tabular-nums text-muted-foreground" aria-live="polite">
            {a ? <><span className="font-semibold text-foreground">{fmtN(a[key])} {metric.word}</span> on {fmtTripDay(a.day)}</> : <>{fmtN(total)} {metric.word} in this range. Point at or tab to a bar for its day.</>}
          </p>
          <div className="mt-2 flex gap-2">
            {/* y axis */}
            <div className="relative h-48 w-8 shrink-0 text-right text-xs tabular-nums text-muted-foreground md:h-56" aria-hidden="true">
              {ticks.map((t) => <span key={t} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${(t / top) * 100}%` }}>{fmtN(t)}</span>)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="relative h-48 md:h-56" onMouseLeave={() => setActive(null)}>
                {ticks.map((t) => <div key={t} className="absolute inset-x-0 border-t border-border" style={{ bottom: `${(t / top) * 100}%` }} aria-hidden="true" />)}
                <ol className={cn("absolute inset-0 flex items-end", days.length > 60 ? "gap-px" : "gap-[2px]")} aria-label={`${metric.label} per day`}>
                  {days.map((d, i) => (
                    <li key={d.day} className="flex h-full min-w-0 flex-1 items-end">
                      <button
                        type="button"
                        className="group flex h-full w-full items-end rounded-t outline-none focus-visible:ring-2 focus-visible:ring-gold"
                        onMouseEnter={() => setActive(i)}
                        onFocus={() => setActive(i)}
                        onBlur={() => setActive(null)}
                        onClick={() => setActive(i)}
                        aria-label={`${fmtTripDay(d.day)}: ${fmtN(d[key])} ${metric.word}`}
                      >
                        <span
                          className={cn("block w-full rounded-t-[4px] bg-primary transition-opacity", active != null && active !== i && "opacity-50")}
                          style={{ height: d[key] ? `max(2px, ${(d[key] / top) * 100}%)` : 0 }}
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

/** Share of a whole, largest first: label, count, percent and a thin bar. */
export function Breakdown({ title, rows, empty = "Nothing yet.", note, unit }: { title: string; rows: { key: string; label: string; count: number }[]; empty?: string; note?: string; unit?: string }) {
  const total = rows.reduce((n, x) => n + x.count, 0);
  const sorted = [...rows].filter((x) => x.count > 0).sort((a, b) => b.count - a.count);
  return (
    <section className="rounded-xl border border-border bg-card p-4 md:p-5" aria-label={title}>
      <h2 className="font-semibold">{title}</h2>
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
      {total === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {sorted.map((x) => (
            <li key={x.key}>
              <div className="flex justify-between gap-2 text-sm">
                <span className="truncate">{x.label}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{fmtN(x.count)}{unit ? ` ${unit}` : ""} <span className="sr-only">of {fmtN(total)}</span>({Math.round((x.count / total) * 100)}%)</span>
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

/** "Up 40% on the 30 days before", in words and an arrow (never color alone). */
export function Change({ now, before, days }: { now: number; before: number; days: number }) {
  const span = `the ${days} days before`;
  // Zero before can also mean "not counted yet" (tracking began 14 Dec 2026), so claim no rise.
  if (before === 0) return <span>None recorded in {span}</span>;
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return <span className="inline-flex items-center gap-1"><Minus className="h-3 w-3" aria-hidden="true" />Same as {span}</span>;
  const Icon = pct > 0 ? ArrowUp : ArrowDown;
  return (
    <span className="inline-flex items-center gap-1">
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {pct > 0 ? "Up" : "Down"} {Math.abs(pct)}% on {span} ({fmtN(before)})
    </span>
  );
}
