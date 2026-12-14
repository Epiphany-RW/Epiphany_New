import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, Loader2, Search } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useStoreQuery } from "@/hooks/use-store";
import { fmtDay, initials } from "@/lib/format";
import { adminListUsers } from "@/lib/store";
import type { AdminUser } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AdminPage } from "./AdminShell";
import { CreateUserDialog } from "./CreateUserDialog";

export function UserBadges({ u }: { u: AdminUser | { role: string; operator: unknown; suspended?: boolean; isTest?: boolean } }) {
  return (
    <>
      {u.role === "admin" && <Badge className="bg-gold text-gold-foreground hover:bg-gold">Admin</Badge>}
      {!!u.operator && <Badge className="bg-primary/30 text-sky-800 dark:text-sky-200 hover:bg-primary/30">Operator</Badge>}
      {u.suspended && <Badge className="bg-destructive/25 text-red-800 dark:text-red-200 hover:bg-destructive/25">Suspended</Badge>}
      {u.isTest && <Badge variant="outline">Test</Badge>}
    </>
  );
}

type Filter = "all" | "admin" | "operator" | "suspended";

export default function Users() {
  const [reload, setReload] = useState(0);
  const users = useStoreQuery(() => adminListUsers(), [reload]);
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
  const showSignIn = (users.data ?? []).some((u) => u.lastSignInAt !== undefined);

  return (
    <AdminPage
      title="Users"
      subtitle="Every account on Epiphany. Open one to change its role, suspend it or delete it."
      actions={<CreateUserDialog onCreated={() => setReload((n) => n + 1)} />}
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">Search users</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or business" className="h-10 pl-9" />
        </label>
        <div className="flex gap-1 overflow-x-auto" role="group" aria-label="Show">
          {(["all", "admin", "operator", "suspended"] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={cn("min-h-10 shrink-0 rounded-lg px-3 text-sm font-medium capitalize", filter === f ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60")}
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
      ) : rows.length === 0 ? (
        <EmptyState title="No accounts match" className="mt-4">Try another search.</EmptyState>
      ) : (
        <>
          <p className="mt-4 text-sm text-muted-foreground">{rows.length} account{rows.length === 1 ? "" : "s"}</p>
          <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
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
                    <span className="block text-muted-foreground">{u.bookingCount} booking{u.bookingCount === 1 ? "" : "s"}</span>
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
