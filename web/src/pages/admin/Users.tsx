import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, Loader2, Search } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useStoreQuery } from "@/hooks/use-store";
import { fmtDay, initials } from "@/lib/format";
import { adminListUsers, backendMode } from "@/lib/store";
import type { AdminUser } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AdminPage } from "./AdminShell";
import { CreateUserDialog } from "./CreateUserDialog";
import { ResultCount } from "./ResultCount";

export function UserBadges({ u }: { u: AdminUser | { role: string; operator: unknown; suspended?: boolean; isTest?: boolean } }) {
  return (
    <>
      {u.role === "admin" && <Badge className="bg-gold text-gold-foreground hover:bg-gold">Admin</Badge>}
      {!!u.operator && <Badge className="bg-primary/15 text-primary dark:bg-primary/30 dark:text-foreground hover:bg-primary/15">Operator</Badge>}
      {u.suspended && <Badge className="bg-destructive/25 text-red-800 dark:text-red-200 hover:bg-destructive/25">Suspended</Badge>}
      {"profileMissing" in u && u.profileMissing && <Badge className="bg-amber-400/20 text-amber-800 dark:text-amber-200 hover:bg-amber-400/20">Profile missing</Badge>}
      {u.isTest && <Badge variant="outline">Test</Badge>}
    </>
  );
}

/** Cancelled bookings don't count, as on the Overview. */
const activeBookings = (u: AdminUser) => u.bookingCount - (u.cancelledCount ?? 0);

type Filter = "all" | "admin" | "operator" | "suspended";

export default function Users() {
  const users = useStoreQuery(() => adminListUsers(), []);
  // Search and filter live in the URL (/admin/users?filter=suspended from the Overview).
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const f0 = params.get("filter");
  const filter: Filter = f0 === "admin" || f0 === "operator" || f0 === "suspended" ? f0 : "all";
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v && v !== "all") next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const setQ = (v: string) => set("q", v);
  const setFilter = (v: Filter) => set("filter", v);
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (users.data ?? [])
      .filter((u) => filter === "all" || (filter === "admin" ? u.role === "admin" : filter === "operator" ? !!u.operator : !!u.suspended))
      .filter((u) => !n || `${u.name} ${u.email} ${u.operator?.business ?? ""}`.toLowerCase().includes(n));
  }, [users.data, q, filter]);
  const filtered = !!q.trim() || filter !== "all";
  const clear = () => {
    const next = new URLSearchParams(params);
    next.delete("q");
    next.delete("filter");
    setParams(next, { replace: true });
  };
  const missing = (users.data ?? []).filter((u) => u.profileMissing).length;
  const showSignIn = (users.data ?? []).some((u) => u.lastSignInAt !== undefined);

  return (
    <AdminPage
      title="Users"
      subtitle="Every account on Epiphany. Open one to change its role, suspend it or delete it."
      actions={<CreateUserDialog />}
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">Search users</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or business" className="h-11 lg:h-10 pl-9" />
        </label>
        <div className="flex gap-1 overflow-x-auto" role="group" aria-label="Show">
          {(["all", "admin", "operator", "suspended"] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={cn("min-h-11 min-w-11 shrink-0 rounded-lg px-3 text-sm font-medium capitalize", filter === f ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60")}
            >
              {f === "all" ? "All" : f === "admin" ? "Admins" : f === "operator" ? "Operators" : "Suspended"}
            </button>
          ))}
        </div>
      </div>

      {users.loading ? (
        <Loader2 className="mt-6 h-6 w-6 animate-spin text-gold" aria-label="Loading" />
      ) : users.error ? (
        <LoadError title="Accounts didn't load" message={users.error} onRetry={users.reload} className="mt-4" />
      ) : (
        <>
          <div className="mt-3"><ResultCount shown={rows.length} total={users.data?.length ?? 0} noun="account" filtered={filtered} onClear={clear} /></div>
          {backendMode === "supabase" && !showSignIn && !!users.data?.length && (
            <p className="mt-2 rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-sm">The admin server function isn't answering, so this list comes straight from the database. Last sign-ins aren't shown, and an account without a profile wouldn't be listed.</p>
          )}
          {missing > 0 && (
            <p className="mt-2 rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-sm">
              {missing === 1
                ? "1 account has no profile, so that person can sign in but not book or post. Open it to repair it. The Overview doesn't count it until then."
                : `${missing} accounts have no profile, so those people can sign in but not book or post. Open each one to repair it. The Overview doesn't count them until then.`}
            </p>
          )}
          {rows.length === 0 && <EmptyState title="No accounts match" className="mt-4">Try another search, or clear the filters to see everyone.</EmptyState>}
          <ul className={cn("mt-2 divide-y divide-border rounded-xl border border-border", !rows.length && "hidden")}>
            {rows.map((u) => (
              <li key={u.id}>
                <Link to={`/admin/users/${encodeURIComponent(u.id)}`} className="flex items-center gap-3 p-3 hover:bg-card/70 md:gap-4">
                  <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold", u.suspended ? "bg-secondary text-muted-foreground" : "bg-primary text-primary-foreground")}>
                    {initials(u.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{u.name}</span>
                      <UserBadges u={u} />
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">{u.email}</span>
                  </span>
                  <span className="hidden shrink-0 text-right text-sm text-muted-foreground md:block">
                    <span className="block">Joined {fmtDay(u.createdAt)}</span>
                    {showSignIn && <span className="block text-xs">{u.lastSignInAt ? `Last sign-in ${fmtDay(u.lastSignInAt)}` : "Never signed in"}</span>}
                  </span>
                  <span className="hidden w-28 shrink-0 text-right text-sm tabular-nums sm:block">
                    <span className="block">{u.listingCount} listing{u.listingCount === 1 ? "" : "s"}</span>
                    <span className="block text-muted-foreground">{activeBookings(u)} booking{activeBookings(u) === 1 ? "" : "s"}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </AdminPage>
  );
}
