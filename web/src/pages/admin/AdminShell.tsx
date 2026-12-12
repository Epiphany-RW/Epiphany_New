import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { useUser } from "@/hooks/use-store";
import { cn } from "@/lib/utils";
import { AdminFrame, AdminHeading } from "./AdminFrame";

/**
 * Frame for every admin page: the admin site's own layout (AdminFrame).
 * Hiding these pages is only for convenience: the database (row-level
 * security, admin_stats) and the admin Edge Function refuse the same actions
 * for anyone who isn't an admin.
 */
/** back: on child pages, the /admin page to return to when there's no history (see AdminHeading). */
export function AdminPage({ title, subtitle, actions, children, back }: { title: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; back?: string }) {
  const user = useUser();
  if (!user || user.role !== "admin" || user.suspended) {
    return (
      <AdminFrame title="No access">
        <div className="px-4 py-16 md:px-8">
          <EmptyState icon={ShieldAlert} title="Admins only">This site is for the Epiphany team.</EmptyState>
        </div>
      </AdminFrame>
    );
  }
  return (
    <AdminFrame title={title}>
      <AdminHeading title={title} subtitle={subtitle} back={back}>{actions}</AdminHeading>
      <div className="px-4 py-6 md:px-8 md:py-8">{children}</div>
    </AdminFrame>
  );
}

/** A number with a label. `tone` marks the ones that need attention. */
export function StatTile({ label, value, sub, to, tone }: { label: string; value: ReactNode; sub?: ReactNode; to?: string; tone?: "attention" }) {
  const inner = (
    <>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-3xl font-bold tabular-nums tracking-tight", tone === "attention" && "text-gold")}>{value}</dd>
      {sub && <dd className="mt-1 text-xs text-muted-foreground">{sub}</dd>}
    </>
  );
  const cls = "block rounded-xl border border-border bg-card p-4";
  return to ? (
    <div>
      <Link to={to} className={cn(cls, "hover:border-primary/60")}><dl>{inner}</dl></Link>
    </div>
  ) : (
    <dl className={cls}>{inner}</dl>
  );
}
