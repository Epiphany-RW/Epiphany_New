import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Ban, Loader2, MessageCircle, Phone, ShieldCheck, ShieldOff, Smartphone, Store, Trash2, UserCheck, Wrench } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { ListingImage } from "@/components/ListingImage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useStoreQuery, useUser } from "@/hooks/use-store";
import { ownerStatus, TYPES } from "@/lib/constants";
import { fmtDay, fmtPhone, fmtRwf, initials } from "@/lib/format";
import {
  adminDeleteUser, adminListUsers, adminRepairProfile, adminRevokeOperator, adminSetRole, adminSetSuspended, listMyBookings, listMyListings,
} from "@/lib/store";
import { cn } from "@/lib/utils";
import { AdminPage } from "./AdminShell";
import { OperatorForm } from "./OperatorForm";
import { UserBadges } from "./Users";

export default function UserDetail() {
  const { id = "" } = useParams();
  const me = useUser();
  const navigate = useNavigate();
  const users = useStoreQuery(() => adminListUsers(), []);
  const listings = useStoreQuery(() => listMyListings(id), [id]);
  const bookings = useStoreQuery(() => listMyBookings(id), [id]);
  const [editingOp, setEditingOp] = useState(false);
  const { confirm, dialog } = useConfirm();
  const u = users.data?.find((x) => x.id === id);
  const self = me?.id === id;

  if (users.loading) {
    return <AdminPage title="User" back="/admin/users"><Loader2 className="h-6 w-6 animate-spin text-gold" aria-label="Loading" /></AdminPage>;
  }
  if (users.error) {
    return (
      <AdminPage title="User" back="/admin/users">
        <LoadError title="This account didn't load" message={users.error} onRetry={users.reload} />
      </AdminPage>
    );
  }
  if (!u) {
    return (
      <AdminPage title="User" back="/admin/users">
        <EmptyState title="That account doesn't exist" action={<Button asChild variant="gold"><Link to="/admin/users">All users</Link></Button>}>
          It may have been deleted.
        </EmptyState>
      </AdminPage>
    );
  }

  const isAdmin = u.role === "admin";
  const roleChange = () =>
    confirm({
      title: isAdmin ? `Remove admin from ${u.name}?` : `Make ${u.name} an admin?`,
      body: isAdmin
        ? <p>They keep their account, bookings and listings, but lose access to this admin area.</p>
        : <p>Admins can see and change everything on Epiphany: every listing, account and booking. Only do this for people on the Epiphany team.</p>,
      confirmLabel: isAdmin ? "Remove admin" : "Make admin",
      destructive: isAdmin,
      success: isAdmin ? `${u.name} is no longer an admin` : `${u.name} is now an admin`,
      onConfirm: async () => {
        await adminSetRole(u.id, isAdmin ? "user" : "admin");
      },
    });
  const repair = () =>
    confirm({
      title: `Repair ${u.name}'s account?`,
      body: <p>This adds the missing profile, as a regular account. Their sign-in stays the same, and they can book straight away.</p>,
      confirmLabel: "Repair account",
      success: "Account repaired",
      onConfirm: () => adminRepairProfile(u.id),
    });
  const suspend = () =>
    confirm({
      title: u.suspended ? `Unsuspend ${u.name}?` : `Suspend ${u.name}?`,
      body: u.suspended
        ? <p>They can post and book again straight away.</p>
        : <p>They can still sign in and browse, but can't post, edit listings or book. Their live listings stay up; take them down separately if needed.</p>,
      confirmLabel: u.suspended ? "Unsuspend" : "Suspend",
      destructive: !u.suspended,
      success: u.suspended ? `${u.name} is unsuspended` : `${u.name} is suspended`,
      onConfirm: () => adminSetSuspended(u.id, !u.suspended),
    });
  const revoke = () =>
    confirm({
      title: `Remove operator status from ${u.operator?.business ?? u.name}?`,
      body: (
        <>
          <p>Their business details are deleted and they can't post any more.</p>
          <p>Their {u.listingCount} listing{u.listingCount === 1 ? " is" : "s are"} taken down (you can restore them later). Their account and bookings stay.</p>
        </>
      ),
      confirmLabel: "Remove operator status",
      destructive: true,
      success: "Operator status removed",
      onConfirm: () => adminRevokeOperator(u.id),
    });
  const del = () =>
    confirm({
      title: `Delete ${u.name}'s account?`,
      body: (
        <>
          <p>This can't be undone. It deletes:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>the account and sign-in ({u.email})</li>
            {u.operator && <li>their operator details ({u.operator.business})</li>}
            <li>their {u.bookingCount} booking{u.bookingCount === 1 ? "" : "s"} and their saved list</li>
          </ul>
          <p>Their {u.listingCount} listing{u.listingCount === 1 ? " is" : "s are"} taken down and kept without an owner, so you can still review or delete {u.listingCount === 1 ? "it" : "them"}.</p>
        </>
      ),
      confirmLabel: "Delete account",
      destructive: true,
      success: "Account deleted",
      onConfirm: async () => {
        await adminDeleteUser(u.id);
        navigate("/admin/users", { replace: true });
      },
    });

  return (
    <AdminPage title={u.name} subtitle={u.email} back="/admin/users">
      {dialog}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-8">
          <section className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary text-lg font-bold text-primary-foreground">{initials(u.name)}</span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><UserBadges u={u} />{!isAdmin && !u.operator && !u.suspended && !u.profileMissing && <span className="text-sm text-muted-foreground">Visitor</span>}</div>
              <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
                <div><dt className="text-muted-foreground">Joined</dt><dd>{fmtDay(u.createdAt)}</dd></div>
                <div><dt className="text-muted-foreground">Last sign-in</dt><dd>{u.lastSignInAt ? fmtDay(u.lastSignInAt) : u.lastSignInAt === null ? "Never" : "Not available"}</dd></div>
                <div><dt className="text-muted-foreground">Listings</dt><dd className="tabular-nums">{u.listingCount}</dd></div>
                <div><dt className="text-muted-foreground">Bookings</dt><dd className="tabular-nums">{u.bookingCount - (u.cancelledCount ?? 0)}{u.cancelledCount ? <span className="text-muted-foreground">, plus {u.cancelledCount} cancelled</span> : null}</dd></div>
              </dl>
              {u.consentAt && <p className="mt-2 text-xs text-muted-foreground">Agreed to the privacy policy on {fmtDay(u.consentAt)}</p>}
            </div>
          </section>

          {u.profileMissing && (
            <section aria-labelledby="ud-fix" className="rounded-xl border border-gold/50 bg-gold/10 p-4">
              <h2 id="ud-fix" className="font-semibold">This account has no profile</h2>
              <p className="mt-1 text-sm">They can sign in, but can't book, save or post, and the Overview doesn't count them. Repairing adds a regular profile and changes nothing else.</p>
              <Button variant="gold" className="mt-3" onClick={repair}><Wrench aria-hidden="true" />Repair account</Button>
            </section>
          )}

          {!u.profileMissing && <section aria-labelledby="ud-op">
            <div className="flex items-center justify-between gap-3">
              <h2 id="ud-op" className="text-lg font-semibold">Operator</h2>
              {u.operator && !editingOp && <Button size="sm" variant="outline" onClick={() => setEditingOp(true)}>Edit details</Button>}
            </div>
            <div className="mt-3 rounded-xl border border-border bg-card p-4">
              {editingOp ? (
                <OperatorForm userId={u.id} operator={u.operator} onDone={() => setEditingOp(false)} />
              ) : u.operator ? (
                <>
                  <p className="font-semibold">{u.operator.business}</p>
                  <p className="text-sm text-muted-foreground">Posts {u.operator.kinds.map((k) => TYPES[k].plural.toLowerCase()).join(", ")}. Since {fmtDay(u.operator.since)}.</p>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    <li className="flex items-center gap-2"><Phone className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{fmtPhone(u.operator.phone)}</li>
                    <li className="flex items-center gap-2"><MessageCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{u.operator.whatsapp ? `WhatsApp ${fmtPhone(u.operator.whatsapp)}` : "No WhatsApp"}</li>
                    <li className="flex items-center gap-2"><Smartphone className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{u.operator.merchantCode ? `MoMo ${u.operator.merchantCode}` : "No MoMo code"}</li>
                  </ul>
                </>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">Not an operator.</p>
                  <Button size="sm" variant="outline" onClick={() => setEditingOp(true)}><Store aria-hidden="true" />Make operator</Button>
                </div>
              )}
            </div>
          </section>}

          <section aria-labelledby="ud-listings">
            <h2 id="ud-listings" className="text-lg font-semibold">Listings</h2>
            {listings.error ? (
              <LoadError title="Their listings didn't load" message={listings.error} onRetry={listings.reload} className="mt-3" />
            ) : listings.loading ? (
              <Loader2 className="mt-3 h-5 w-5 animate-spin text-gold" aria-label="Loading listings" />
            ) : listings.data?.length ? (
              <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
                {listings.data.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
                    <ListingImage listing={l} className="h-10 w-14 shrink-0 rounded-md" alt="" sizes="56px" />
                    <Link to={`/admin/listings/${encodeURIComponent(l.id)}/edit`} className="min-w-0 flex-1 basis-40 break-words font-medium hover:text-gold hover:underline">{l.title || "Untitled"}</Link>
                    <Badge className={cn("shrink-0", ownerStatus(l).cls)}>{ownerStatus(l).label}</Badge>
                    <Button asChild size="sm" variant="outline" className="max-sm:ml-auto"><Link to={`/admin/listings/${encodeURIComponent(l.id)}/edit`}>Edit</Link></Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No listings.</p>
            )}
          </section>

          <section aria-labelledby="ud-bookings">
            <h2 id="ud-bookings" className="text-lg font-semibold">Bookings</h2>
            {bookings.error ? (
              <LoadError title="Their bookings didn't load" message={bookings.error} onRetry={bookings.reload} className="mt-3" />
            ) : bookings.loading ? (
              <Loader2 className="mt-3 h-5 w-5 animate-spin text-gold" aria-label="Loading bookings" />
            ) : bookings.data?.length ? (
              <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
                {bookings.data.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm">
                    <span className="font-mono font-semibold text-gold">{b.code}</span>
                    <span className="line-clamp-2 min-w-0 flex-1 break-words max-sm:order-last max-sm:basis-full">{b.title}</span>
                    <span className="text-muted-foreground max-sm:ml-auto">{fmtDay(b.at)}{b.total ? `, ${fmtRwf(b.total)}` : ""}</span>
                    {b.cancelledAt && <span className="text-red-700 dark:text-red-300">Cancelled</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No bookings.</p>
            )}
            <Link to="/admin/bookings" className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-gold hover:underline">All bookings</Link>
          </section>
        </div>

        <aside aria-label="Account actions" className="space-y-3">
          <div className="space-y-2 rounded-xl border border-border bg-card p-4">
            <h2 className="font-semibold">Actions</h2>
            {self ? (
              <p className="text-sm text-muted-foreground">This is your own account. You can't change your own role, suspend or delete yourself; another admin has to.</p>
            ) : u.profileMissing ? (
              <p className="text-sm text-muted-foreground">Repair the account first. Then you can change its role or suspend it.</p>
            ) : (
              <>
                <Button variant="outline" className="w-full justify-start" onClick={roleChange}>
                  {isAdmin ? <ShieldOff aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}{isAdmin ? "Remove admin" : "Make admin"}
                </Button>
                <Button variant="outline" className="w-full justify-start" onClick={suspend}>
                  {u.suspended ? <UserCheck aria-hidden="true" /> : <Ban aria-hidden="true" />}{u.suspended ? "Unsuspend" : "Suspend"}
                </Button>
              </>
            )}
            {u.operator && !self && (
              <Button variant="outline" className="w-full justify-start" onClick={revoke}><Store aria-hidden="true" />Remove operator status</Button>
            )}
          </div>
          {!self && (
            <div className="space-y-2 rounded-xl border border-destructive/40 p-4">
              <h2 className="font-semibold text-red-800 dark:text-red-200">Delete account</h2>
              <p className="text-sm text-muted-foreground">Deletes the account, bookings and saved list for good. Listings are taken down, not deleted.</p>
              <Button variant="destructive" className="w-full" onClick={del}><Trash2 aria-hidden="true" />Delete account</Button>
            </div>
          )}
        </aside>
      </div>
    </AdminPage>
  );
}
