import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Loader2, Search, Ticket } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStoreQuery } from "@/hooks/use-store";
import { fmtDay, fmtRwf } from "@/lib/format";
import { adminCancelBooking, adminListBookings } from "@/lib/store";
import { AdminPage } from "./AdminShell";
import { ResultCount } from "./ResultCount";

const selectCls = "h-11 lg:h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold";

/** Filter value for bookings whose listing was deleted. */
const GONE = "deleted";

export default function Bookings() {
  const bookings = useStoreQuery(() => adminListBookings(), []);
  // Search and filters live in the URL so Back from a user or listing keeps them.
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const listing = params.get("listing") ?? "";
  const operator = params.get("operator") ?? "";
  const set = (k: string) => (v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const setQ = set("q"), setListing = set("listing"), setOperator = set("operator");
  const { confirm, dialog } = useConfirm();
  const all = useMemo(() => bookings.data ?? [], [bookings.data]);
  // A choice from the address that has no bookings stays in the menu, so a filter is never on without showing.
  const options = (of: [string, string][], picked: string): [string, string][] => {
    const m = new Map(of.filter(([id]) => id));
    if (picked && !m.has(picked)) m.set(picked, "No bookings for this one");
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  };
  const listings = options(all.map((b) => [b.listingExists ? b.listingId : "", b.title]), listing === GONE ? "" : listing);
  const gone = all.some((b) => !b.listingExists);
  const operators = options(all.map((b) => [b.operatorId ?? "", b.operatorName ?? "Operator"]), operator);
  const rows = all.filter((b) => {
    const n = q.trim().toLowerCase();
    return (!listing || (listing === GONE ? !b.listingExists : b.listingId === listing)) && (!operator || b.operatorId === operator) && (!n || `${b.code} ${b.name} ${b.title}`.toLowerCase().includes(n));
  });

  const cancelled = rows.filter((b) => b.cancelledAt).length;
  const clear = () => {
    const next = new URLSearchParams(params);
    for (const k of ["q", "listing", "operator"]) next.delete(k);
    setParams(next, { replace: true });
  };

  return (
    <AdminPage title="Bookings" subtitle="Every booking code issued on Epiphany. Payments happen between visitors and operators, not here.">
      {dialog}
      <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <label className="relative">
          <span className="sr-only">Search bookings</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code, name or listing" className="h-11 lg:h-10 pl-9" />
        </label>
        <label>
          <span className="sr-only">Listing</span>
          <select value={listing} onChange={(e) => setListing(e.target.value)} className={selectCls}>
            <option value="">All listings</option>
            {(gone || listing === GONE) && <option value={GONE}>Deleted listings</option>}
            {listings.map(([id, t]) => <option key={id} value={id}>{t}</option>)}
          </select>
        </label>
        <label>
          <span className="sr-only">Operator</span>
          <select value={operator} onChange={(e) => setOperator(e.target.value)} className={selectCls}>
            <option value="">All operators</option>
            {operators.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </select>
        </label>
      </div>

      {!!all.length && (
        <div className="mt-3">
          <ResultCount shown={rows.length} total={all.length} noun="booking" filtered={!!(q.trim() || listing || operator)} onClear={clear} extra={cancelled ? `${cancelled} cancelled` : undefined} />
        </div>
      )}

      {bookings.loading ? (
        <Loader2 className="mt-6 h-6 w-6 animate-spin text-gold" aria-label="Loading" />
      ) : bookings.error ? (
        <LoadError title="Bookings didn't load" message={bookings.error} onRetry={bookings.reload} className="mt-4" />
      ) : rows.length === 0 ? (
        <EmptyState icon={Ticket} title={all.length ? "No bookings match" : "No bookings yet"} className="mt-4">
          {all.length ? "Change the search or filters." : "When visitors register, plan a visit or order, their bookings show here."}
        </EmptyState>
      ) : (
        <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
          {rows.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
              <span className="w-20 font-mono font-bold text-gold max-sm:order-first">{b.code}</span>
              <div className="min-w-0 flex-1 basis-48 max-sm:order-1 max-sm:basis-full">
                {b.listingExists ? (
                  <Link to={`/admin/listings/${encodeURIComponent(b.listingId)}/edit`} className="line-clamp-2 break-words font-medium hover:text-gold hover:underline">{b.title}</Link>
                ) : (
                  <p className="line-clamp-2 break-words font-medium">{b.title} <span className="text-xs font-normal text-muted-foreground">(listing deleted)</span></p>
                )}
                <p className="text-sm text-muted-foreground">
                  {b.userId ? <Link to={`/admin/users/${encodeURIComponent(b.userId)}`} className="text-foreground hover:text-gold hover:underline">{b.name}</Link> : b.name}, {b.type === "item" ? `${b.qty} ordered` : `${b.qty} ${b.qty === 1 ? "person" : "people"}`}
                  {b.day && `, visit ${fmtDay(b.day)}`}
                  {b.fulfilment && (b.fulfilment === "pickup" ? ", pick up" : ", delivery")}
                  {b.total ? `, ${fmtRwf(b.total)}` : ""}
                  {b.operatorName && (
                    <>
                      . {b.operatorId ? <Link to={`/admin/users/${encodeURIComponent(b.operatorId)}`} className="hover:text-gold hover:underline">{b.operatorName}</Link> : b.operatorName}
                    </>
                  )}
                </p>
                {b.note && <p className="break-words text-sm text-muted-foreground">{b.fulfilment === "delivery" ? "Deliver to" : "Note"}: {b.note}</p>}
              </div>
              <span className="text-sm text-muted-foreground max-sm:ml-auto">{fmtDay(b.at)}</span>
              {b.cancelledAt ? (
                <Badge className="bg-destructive/20 text-red-700 dark:text-red-300 hover:bg-destructive/20 max-sm:order-2">Cancelled</Badge>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="border-destructive/60 text-red-700 dark:text-red-300 hover:bg-destructive/15 max-sm:order-2 max-sm:w-full"
                  onClick={() =>
                    confirm({
                      title: `Cancel booking ${b.code}?`,
                      body: (
                        <>
                          <p>{b.name}'s booking for "{b.title}" is marked cancelled. The code stops counting as a booking.</p>
                          <p>Epiphany doesn't hold payments, so if they paid the operator, the refund is between them. Let both know.</p>
                        </>
                      ),
                      confirmLabel: "Cancel booking",
                      cancelLabel: "Keep booking",
                      destructive: true,
                      success: `Booking ${b.code} cancelled`,
                      onConfirm: () => adminCancelBooking(b.id),
                    })
                  }
                >
                  Cancel
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
