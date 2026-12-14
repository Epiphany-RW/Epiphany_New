import { useSearchParams } from "react-router-dom";
import { kigaliIso, todayKigali } from "@/lib/format";
import { addDays } from "@/lib/trip";
import { cn } from "@/lib/utils";

export const RANGES = [7, 30, 90] as const;
export type RangeDays = (typeof RANGES)[number];

/**
 * The date range for the analytics pages, in the URL (?days=30) so Back and
 * the drill-down keep it. Whole Kigali days: today and the days before it.
 */
export function useRange() {
  const [params, setParams] = useSearchParams();
  const n = Number(params.get("days"));
  const days: RangeDays = (RANGES as readonly number[]).includes(n) ? (n as RangeDays) : 30;
  const today = todayKigali();
  const firstDay = addDays(today, -(days - 1));
  const fromIso = kigaliIso(firstDay)!;
  const toIso = kigaliIso(addDays(today, 1))!;
  const setDays = (d: RangeDays) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (d === 30) next.delete("days");
      else next.set("days", String(d));
      return next;
    }, { replace: true });
  return { days, firstDay, today, fromIso, toIso, setDays };
}

/** 7 / 30 / 90 days, as toggle buttons (the pressed one is the range in use). */
export function RangePicker({ days, setDays }: { days: RangeDays; setDays: (d: RangeDays) => void }) {
  return (
    <div role="group" aria-label="Date range (Kigali days)" className="inline-flex rounded-lg border border-border bg-card p-1">
      {RANGES.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={days === d}
          onClick={() => setDays(d)}
          className={cn("min-h-9 rounded-md px-3 text-sm font-medium", days === d ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          {d} days
        </button>
      ))}
    </div>
  );
}

export const fmtN = (n: number) => n.toLocaleString("en-US");
export const fmtPct = (r: number | null) => (r == null ? "–" : `${(r * 100).toFixed(r < 0.1 ? 1 : 0)}%`);
