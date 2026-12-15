import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Pencil, Store, X } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useStoreQuery } from "@/hooks/use-store";
import { TYPES } from "@/lib/constants";
import { fmtDay, fmtPhone } from "@/lib/format";
import { adminListUsers, adminRevokeOperator } from "@/lib/store";
import { AdminPage } from "./AdminShell";
import { OperatorForm } from "./OperatorForm";

export default function Operators() {
  const users = useStoreQuery(() => adminListUsers(), []);
  const [editing, setEditing] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  const ops = (users.data ?? []).filter((u) => u.operator);

  return (
    <AdminPage title="Operators" subtitle="Businesses that post on Epiphany. To make someone an operator, open their account in Users.">
      {dialog}
      {users.loading ? (
        <Loader2 className="h-6 w-6 animate-spin text-gold" aria-label="Loading" />
      ) : users.error ? (
        <LoadError title="Operators didn't load" message={users.error} onRetry={users.reload} />
      ) : ops.length === 0 ? (
        <EmptyState icon={Store} title="No operators yet">When someone becomes an operator, they show up here.</EmptyState>
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {ops.map((u) => {
            const o = u.operator!;
            return (
              <li key={u.id} className="min-w-0 rounded-xl border border-border bg-card p-4">
                {editing === u.id ? (
                  <OperatorForm userId={u.id} operator={o} onDone={() => setEditing(null)} />
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{o.business}</p>
                        <Link to={`/admin/users/${encodeURIComponent(u.id)}`} className="text-sm text-muted-foreground hover:text-gold hover:underline">{u.name}, {u.email}</Link>
                      </div>
                      {u.suspended && <Badge className="bg-destructive/25 text-red-800 dark:text-red-200 hover:bg-destructive/25">Suspended</Badge>}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {o.kinds.map((k) => <Badge key={k} variant="secondary">{TYPES[k].plural}</Badge>)}
                      {o.whatsapp && <Badge className="bg-whatsapp/20 text-emerald-700 dark:text-emerald-300 hover:bg-whatsapp/20">WhatsApp</Badge>}
                      {o.merchantCode && <Badge className="bg-gold/20 text-gold hover:bg-gold/20">MoMo {o.merchantCode}</Badge>}
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">{fmtPhone(o.phone)}. Operator since {fmtDay(o.since)}. {u.listingCount} listing{u.listingCount === 1 ? "" : "s"}.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => setEditing(u.id)}><Pencil aria-hidden="true" />Edit</Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-destructive/60 text-red-700 dark:text-red-300 hover:bg-destructive/15"
                        onClick={() =>
                          confirm({
                            title: `Revoke ${o.business}?`,
                            body: (
                              <>
                                <p>{u.name} stops being an operator: their business details are deleted and they can't post.</p>
                                <p>Their {u.listingCount} listing{u.listingCount === 1 ? " is" : "s are"} taken down. You can restore listings later from Listings. The account itself stays.</p>
                              </>
                            ),
                            confirmLabel: "Revoke operator",
                            destructive: true,
                            success: `Revoked ${o.business}`,
                            onConfirm: () => adminRevokeOperator(u.id),
                          })
                        }
                      >
                        <X aria-hidden="true" />Revoke
                      </Button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </AdminPage>
  );
}
