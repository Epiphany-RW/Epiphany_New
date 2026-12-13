import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/** A filter toggle. Uses aria-pressed so screen readers hear the state. */
export function Chip({ active, className, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={!!active}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-medium transition-colors",
        active ? "border-gold bg-gold text-gold-foreground" : "border-border bg-card text-foreground hover:border-muted-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
