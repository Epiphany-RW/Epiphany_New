import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtTime } from "@/lib/format";
import { type LiveState, useLive } from "@/lib/live";
import { cn } from "@/lib/utils";

const at = (ms: number) => fmtTime(new Date(ms).toISOString());

function words(s: LiveState): string {
  if (s.missing) return "Part of this page didn't load.";
  if (s.failed && s.updatedAt) return `Couldn't refresh. Showing what loaded at ${at(s.updatedAt)}.`;
  return s.updatedAt ? `Updated ${at(s.updatedAt)}` : "Loading";
}

/** "Updated 14:05" and a Refresh button, for pages that use useAutoRefresh. Nothing on pages without data. */
export function LiveStatus({ className }: { className?: string }) {
  const live = useLive();
  if (!live.count) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground", className)}>
      <span title={live.failed ?? "Kigali time"} className={cn("tabular-nums", live.failed && "text-amber-800 dark:text-amber-300")}>{words(live)}</span>
      <Button type="button" variant="ghost" size="sm" className="min-h-11 px-2 text-xs md:min-h-9" onClick={() => void live.refresh()} aria-disabled={live.refreshing}>
        <RotateCw className={cn(live.refreshing && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
        Refresh
      </Button>
      {/* Screen readers hear the result of a refresh they asked for, not the quiet ones. */}
      <span className="sr-only" role="status">{live.said ? words(live.said) : ""}</span>
    </div>
  );
}
