import { AlertTriangle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Something didn't load: says so (not "nothing here") and offers to try again. */
export function LoadError({ title = "This didn't load", message, onRetry, className }: { title?: string; message?: string | null; onRetry: () => void; className?: string }) {
  return (
    <div className={cn("rounded-xl border border-destructive/40 bg-destructive/10 px-5 py-6 text-center", className)} role="alert">
      <AlertTriangle className="mx-auto mb-2 h-6 w-6 text-red-700 dark:text-red-300" aria-hidden="true" />
      <h3 className="font-semibold text-foreground">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{message || "Check your connection and try again."}</p>
      <Button type="button" variant="outline" className="mt-4 min-h-11" onClick={onRetry}>
        <RotateCw aria-hidden="true" />
        Try again
      </Button>
    </div>
  );
}
