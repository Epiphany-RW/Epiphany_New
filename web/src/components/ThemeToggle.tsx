import { useEffect, useId, useRef, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { setThemeChoice, type ThemeChoice, useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const OPTIONS: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

/**
 * Light / Dark / System as real radio buttons (arrow keys move between them).
 * `stacked`: one per line, for the header menu; otherwise side by side.
 */
export function ThemeChoices({ stacked, className, onPicked }: { stacked?: boolean; className?: string; onPicked?: () => void }) {
  const { choice } = useTheme();
  const name = useId();
  return (
    <fieldset className={className}>
      <legend className={stacked ? "px-2 pb-1 text-xs font-medium text-muted-foreground" : "sr-only"}>Theme</legend>
      <div className={stacked ? "flex flex-col gap-0.5" : "grid grid-cols-3 gap-1 rounded-lg bg-secondary/60 p-1"}>
        {OPTIONS.map(({ value, label, icon: Icon }) => (
          <label
            key={value}
            className={cn(
              "flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold",
              stacked ? "pr-6" : "justify-center px-1 text-xs",
              choice === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <input
              type="radio"
              name={name}
              value={value}
              checked={choice === value}
              onChange={() => {
                setThemeChoice(value);
                onPicked?.();
              }}
              className="sr-only"
            />
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Header button that opens the theme choices. Escape or a click outside closes it. */
export function ThemeMenu({ className }: { className?: string }) {
  const { theme, choice } = useTheme();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    // Focus the chosen option so arrow keys work straight away.
    box.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const Icon = choice === "system" ? Monitor : theme === "light" ? Sun : Moon;
  return (
    <div ref={box} className={cn("relative", className)}>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Theme: ${OPTIONS.find((o) => o.value === choice)?.label}. Change theme`}
        className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-foreground/90 hover:bg-secondary hover:text-foreground"
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </button>
      {open && (
        <div
          id={panelId}
          className="absolute right-0 top-full z-50 mt-2 w-44 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-xl"
          // Tabbing out closes it. (A click inside blurs to nothing first, so only close when focus lands somewhere else.)
          onBlur={(e) => {
            const to = e.relatedTarget as Node | null;
            if (to && !e.currentTarget.contains(to) && to !== button.current) setOpen(false);
          }}
        >
          <ThemeChoices stacked onPicked={() => undefined} />
        </div>
      )}
    </div>
  );
}
