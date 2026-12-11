import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { Layout, PageHeader } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { useUser } from "@/hooks/use-store";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { to: "/admin", label: "Overview", end: true },
  { to: "/admin/listings", label: "Listings" },
  { to: "/admin/review", label: "Review" },
  { to: "/admin/needs-photo", label: "Needs a photo" },
  { to: "/admin/users", label: "Users" },
  { to: "/admin/operators", label: "Operators" },
  { to: "/admin/bookings", label: "Bookings" },
  { to: "/admin/scraper", label: "Scraper" },
  { to: "/admin/import", label: "Import" },
];

/**
 * Frame for every admin page. Hiding these pages is only for convenience:
 * the database (row-level security, admin_stats) and the admin Edge
 * Function refuse the same actions for anyone who isn't an admin.
 */
export function AdminPage({ title, subtitle, actions, children }: { title: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const user = useUser();
  if (!user || user.role !== "admin" || user.suspended) {
    return (
      <Layout title="Admin">
        <div className="container py-16">
          <EmptyState icon={ShieldAlert} title="Admins only" action={<Button asChild variant="gold"><Link to="/home">Back to home</Link></Button>}>
            This part of Epiphany is for the Epiphany team.
          </EmptyState>
        </div>
      </Layout>
    );
  }
  return (
    <Layout title={`${title} | Admin`}>
      <PageHeader title={title} subtitle={subtitle}>
        {actions}
      </PageHeader>
      <nav aria-label="Admin sections" className="sticky top-16 z-30 border-b border-border bg-background/95 backdrop-blur">
        <ul className="container flex gap-1 overflow-x-auto py-2 [scrollbar-width:none]">
          {SECTIONS.map((s) => (
            <li key={s.to} className="shrink-0">
              <NavLink
                to={s.to}
                end={s.end}
                className={({ isActive }) =>
                  cn(
                    "inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium transition-colors",
                    isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
                  )
                }
              >
                {s.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="container py-6 md:py-8">{children}</div>
    </Layout>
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
