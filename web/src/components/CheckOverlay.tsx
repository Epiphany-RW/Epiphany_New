import { Check, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export const CHECK_STEPS = [
  "Reading the title and description",
  "Looking at the photo",
  "Checking the date, price and place",
  "Checking for spam, scams and things we don't allow",
];

/** The "automatic check" screen shown while a listing is reviewed. */
export function CheckOverlay({ open, step, note }: { open: boolean; step: number; note?: string }) {
  return (
    <Dialog open={open}>
      <DialogContent
        className="max-w-sm rounded-2xl border-border bg-card [&>button]:hidden"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="flex flex-col items-center text-center">
          <span className="relative flex h-16 w-16 items-center justify-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-gold/20" aria-hidden="true" />
            <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-gold/15">
              <Loader2 className="h-7 w-7 animate-spin text-gold" aria-hidden="true" />
            </span>
          </span>
          <DialogTitle className="mt-4 text-xl">Checking your listing</DialogTitle>
          <DialogDescription className="mt-1">This takes a few seconds.</DialogDescription>
        </div>
        <ol className="mt-4 space-y-3" aria-live="polite">
          {CHECK_STEPS.map((s, i) => {
            const done = i < step, active = i === step;
            return (
              <li key={s} className={cn("flex items-center gap-3 text-sm transition-opacity", i > step && "opacity-40")}>
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
                    done ? "border-success bg-success text-success-foreground" : active ? "border-gold" : "border-border",
                  )}
                >
                  {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : active ? <Loader2 className="h-3.5 w-3.5 animate-spin text-gold" aria-hidden="true" /> : null}
                </span>
                <span className={done ? "text-foreground" : "text-muted-foreground"}>
                  {s}
                  {done && <span className="sr-only">, done</span>}
                </span>
              </li>
            );
          })}
        </ol>
        {note && <p className="mt-4 rounded-lg bg-background/60 px-3 py-2 text-xs text-muted-foreground">{note}</p>}
      </DialogContent>
    </Dialog>
  );
}
