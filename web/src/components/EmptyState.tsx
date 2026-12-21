import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({ icon: Icon, title, children, action, className, level = 3 }: { /** Heading level: 1 when this is the whole page, 2 straight under the page title. */ level?: 1 | 2 | 3; icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  const Heading = `h${level}` as "h1" | "h2" | "h3";
  return (
    <div className={cn("rounded-xl border border-dashed border-border bg-card/40 px-6 py-8 text-center", className)}>
      {Icon && <Icon className="mx-auto mb-3 h-7 w-7 text-gold" aria-hidden="true" />}
      <Heading className={cn("font-semibold text-foreground", level === 1 && "text-xl")}>{title}</Heading>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
