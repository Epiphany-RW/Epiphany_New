import { Button } from "@/components/ui/button";

/** "Showing 2 of 14 accounts" with a way back to the full list, so a filter left in the address never looks like missing data. */
export function ResultCount({ shown, total, noun, filtered, onClear, extra }: { shown: number; total: number; noun: string; filtered: boolean; onClear: () => void; extra?: string }) {
  const all = `${total} ${noun}${total === 1 ? "" : "s"}`;
  return (
    <span className="flex min-h-11 flex-wrap items-center gap-x-3 text-sm text-muted-foreground md:min-h-9">
      <span role="status">
        {filtered ? `Showing ${shown} of ${all}` : all}
        {extra && `, ${extra}`}
      </span>
      {filtered && <Button type="button" size="sm" variant="outline" className="min-h-11 md:min-h-9" onClick={onClear}>Clear filters</Button>}
    </span>
  );
}
