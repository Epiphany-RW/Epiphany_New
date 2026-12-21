import { useEffect, useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Bookmark, CalendarCheck, ChevronRight, Eye, Inbox, LogOut, Mail, MessageCircle, Pencil, Phone, PlusCircle, ShieldCheck, Smartphone, Store, Ticket, Trash2 } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { Layout, PageHeader } from "@/components/Layout";
import { ListingImage } from "@/components/ListingImage";
import { LiveStatus } from "@/components/LiveStatus";
import { LoadError } from "@/components/LoadError";
import { SavedList } from "@/components/SavedList";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { signingOut, useStoreQuery, useUser } from "@/hooks/use-store";
import { CONTACT_EMAIL, ownerStatus, TYPES } from "@/lib/constants";
import { fmtDay, fmtPhone, fmtRwf, initials } from "@/lib/format";
import { useAutoRefresh } from "@/lib/live";
import { cancelMyBooking, deleteListing, listBookingsForMyListings, listMyBookings, listMyListings, listSaved, ownerListingStats, signOut } from "@/lib/store";
import type { Booking, OwnerListingStats } from "@/lib/types";
import { cn } from "@/lib/utils";

const fmtCount = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** "2 people, Sat 12 Dec, pick up, RWF 10,000" */
function bookingLine(b: Booking) {
  return [
    b.type === "item" ? `${b.qty} ordered` : `${b.qty} ${b.qty === 1 ? "person" : "people"}`,
    b.day && fmtDay(b.day),
    b.fulfilment && (b.fulfilment === "pickup" ? "pick up" : "delivery"),
    b.total ? fmtRwf(b.total) : "",
  ].filter(Boolean).join(", ");
}

export default function Account() {
  const user = useUser()!;
  const navigate = useNavigate();
  const op = user.operator;
  const bookings = useStoreQuery(() => listMyBookings(user.id), [user.id]);
  const listings = useStoreQuery(() => (op ? listMyListings(user.id) : Promise.resolve([])), [user.id, !!op]);
  const incoming = useStoreQuery(() => (op ? listBookingsForMyListings(user.id) : Promise.resolve([])), [user.id, !!op]);
  const saved = useStoreQuery(() => listSaved(user.id), [user.id]);
  // Bookings, and an admin's decisions on listings, happen elsewhere: read again when the person comes back to the tab.
  useAutoRefresh(null);
  // Views and clicks in the last 30 days. The list still shows if these can't load.
  const stats = useStoreQuery(
    () => (op ? ownerListingStats(new Date(Date.now() - 30 * 864e5).toISOString(), new Date().toISOString()).then((r) => new Map(r.map((x) => [x.id, x]))) : Promise.resolve(new Map<string, OwnerListingStats>())),
    [user.id, !!op],
  );
  const { hash } = useLocation();
  const { confirm, dialog } = useConfirm();

  // /account#saved (from "See saved") jumps to the list once it has loaded.
  useEffect(() => {
    if (hash === "#saved" && !saved.loading) document.getElementById("saved")?.scrollIntoView({ block: "start" });
  }, [hash, saved.loading]);

  // Bookings people made on my listings, grouped by listing, newest first.
  const byListing = useMemo(() => {
    const groups = new Map<string, { title: string; listingId: string; items: Booking[] }>();
    for (const b of incoming.data ?? []) {
      const key = b.listingId || `gone-${b.title}`;
      const g = groups.get(key) ?? { title: b.title, listingId: b.listingId, items: [] };
      g.items.push(b);
      groups.set(key, g);
    }
    return [...groups.values()];
  }, [incoming.data]);

  const out = async () => {
    // No flash of the sign-in page while the account page unmounts.
    signingOut.current = true;
    await signOut();
    navigate("/", { replace: true });
    window.setTimeout(() => (signingOut.current = false), 0);
  };

  const askCancel = (b: Booking) =>
    confirm({
      title: `Cancel booking ${b.code}?`,
      body: (
        <>
          <p>Your booking for "{b.title}" is cancelled straight away and the code stops working.</p>
          <p>Epiphany doesn't hold payments. If you already paid, ask the organiser about a refund.</p>
        </>
      ),
      confirmLabel: "Cancel booking",
      cancelLabel: "Keep booking",
      destructive: true,
      success: `Booking ${b.code} cancelled`,
      onConfirm: () => cancelMyBooking(b.id),
    });

  const askDelete = (id: string, title: string) => {
    const waiting = (incoming.data ?? []).filter((b) => b.listingId === id && !b.cancelledAt).length;
    confirm({
      title: `Delete "${title || "Untitled"}"?`,
      body: (
        <>
          <p>It disappears from Epiphany for good. This can't be undone.</p>
          {waiting > 0 ? (
            <p><strong>{fmtCount(waiting, "booking")} for it will leave your account page.</strong> Note down the names and codes first, so you can still honour them or let people know.</p>
          ) : !incoming.data ? (
            <p>We couldn't check its bookings just now. If people have booked, those leave your account page too, so note down the names and codes first.</p>
          ) : null}
        </>
      ),
      confirmLabel: "Delete listing",
      destructive: true,
      success: "Listing deleted",
      onConfirm: () => deleteListing(id),
    });
  };

  return (
    <Layout title="My account">
      {dialog}
      <PageHeader
        title={
          <span className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gold text-xl font-bold text-gold-foreground md:h-16 md:w-16">{initials(user.name)}</span>
            <span className="min-w-0">
              <span className="block truncate">{user.name}</span>
              <span className="mt-1 flex flex-wrap items-center gap-2 text-sm font-normal text-white/85 md:text-base">
                <span className="min-w-0 break-all">{user.email}</span>
                {user.role === "admin" && <Badge className="bg-gold text-gold-foreground hover:bg-gold">Admin</Badge>}
                {op && <Badge className="bg-white/15 hover:bg-white/15">Operator</Badge>}
                {user.isTest && <Badge variant="outline" className="border-white/40 text-white">Test account</Badge>}
              </span>
            </span>
          </span>
        }
      />

      {user.suspended && (
        <div className="border-b border-destructive/40 bg-destructive/15">
          <p className="container py-3 text-sm">
            <strong>Your account is suspended.</strong> You can browse, but you can't post or book right now.{" "}
            {CONTACT_EMAIL ? (
              <>If you think this is a mistake, email <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-gold underline">{CONTACT_EMAIL}</a>.</>
            ) : (
              "Contact Epiphany if you think this is a mistake."
            )}
          </p>
        </div>
      )}
      <div className="container grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:py-12">
        <div className="min-w-0 space-y-10">
          <LiveStatus className="-mb-8 -mt-4" />
          <section aria-labelledby="bookings">
            <h2 id="bookings" className="text-xl font-bold tracking-tight">My bookings</h2>
            {bookings.loading ? (
              <div className="mt-4 h-20 animate-pulse rounded-xl bg-muted" />
            ) : bookings.error ? (
              <LoadError title="Your bookings didn't load" message={bookings.error} onRetry={bookings.reload} className="mt-4" />
            ) : bookings.data?.length ? (
              <ul className="mt-4 space-y-3">
                {bookings.data.map((b) => {
                  const inner = (
                    <>
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-secondary">
                        <CalendarCheck className="h-5 w-5 text-gold" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 break-words font-semibold">{b.title}</span>
                        <span className="block text-sm text-muted-foreground">{bookingLine(b)}</span>
                        {!b.listingId && <span className="block text-xs text-muted-foreground">This listing is no longer on Epiphany.</span>}
                      </span>
                      {/* Phones: the code goes under the title instead (below), so the title gets the full width. */}
                      <span className="hidden text-right sm:block">
                        <span className="block text-xs text-muted-foreground">Code</span>
                        <span className={b.cancelledAt ? "font-mono font-bold text-muted-foreground line-through" : "font-mono font-bold text-gold"}>{b.code}</span>
                        {b.cancelledAt && <span className="block text-xs text-red-700 dark:text-red-300">Cancelled</span>}
                      </span>
                    </>
                  );
                  return (
                    <li key={b.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center">
                      {b.listingId ? (
                        <Link to={`/listing/${encodeURIComponent(b.listingId)}`} className="flex min-w-0 flex-1 items-center gap-4 rounded-lg hover:text-gold">
                          {inner}
                          <ChevronRight className="hidden h-4 w-4 text-muted-foreground sm:block" aria-hidden="true" />
                        </Link>
                      ) : (
                        <div className="flex min-w-0 flex-1 items-center gap-4">{inner}</div>
                      )}
                      <div className="flex min-h-11 items-center justify-between gap-3 border-t border-border pt-2 sm:contents">
                      <p className="text-sm text-muted-foreground sm:hidden">
                        Code <span className={cn("font-mono text-base font-bold", b.cancelledAt ? "line-through" : "text-gold")}>{b.code}</span>
                        {b.cancelledAt && <span className="ml-2 text-red-700 dark:text-red-300">Cancelled</span>}
                      </p>
                      {!b.cancelledAt && (
                        <Button type="button" variant="ghost" size="sm" className="-mr-2 min-h-11 text-red-700 dark:text-red-300 hover:bg-destructive/15 hover:text-red-800 dark:hover:text-red-200 sm:mr-0" onClick={() => askCancel(b)} aria-label={`Cancel booking ${b.code}`}>
                          Cancel
                        </Button>
                      )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState icon={Ticket} title="No bookings yet" className="mt-4" action={<Button asChild variant="gold"><Link to="/explore">Find something to do</Link></Button>}>
                When you register for an event, plan a visit or order something, your booking code shows here.
              </EmptyState>
            )}
          </section>

          <section aria-labelledby="saved" className="scroll-mt-24">
            <h2 id="saved" className="text-xl font-bold tracking-tight">Saved for later</h2>
            {saved.loading ? (
              <div className="mt-4 h-20 animate-pulse rounded-xl bg-muted" />
            ) : saved.error ? (
              <LoadError title="Your saved list didn't load" message={saved.error} onRetry={saved.reload} className="mt-4" />
            ) : saved.data?.length ? (
              <SavedList items={saved.data} userId={user.id} className="mt-4" />
            ) : (
              <EmptyState icon={Bookmark} title="Nothing saved yet" className="mt-4" action={<Button asChild variant="outline"><Link to="/explore?type=place">Browse places</Link></Button>}>
                Tap "Save for later" on a place to keep it here with directions.
              </EmptyState>
            )}
          </section>

          {op && (
            <section aria-labelledby="incoming">
              <h2 id="incoming" className="text-xl font-bold tracking-tight">Bookings for my listings</h2>
              <p className="mt-1 text-sm text-muted-foreground">People who registered, planned a visit or ordered. Ask for their code when they arrive or when you hand over.</p>
              {incoming.loading ? (
                <div className="mt-4 h-20 animate-pulse rounded-xl bg-muted" />
              ) : incoming.error ? (
                <LoadError title="Bookings for your listings didn't load" message={incoming.error} onRetry={incoming.reload} className="mt-4" />
              ) : byListing.length ? (
                <div className="mt-4 space-y-4">
                  {byListing.map((g) => {
                    const active = g.items.filter((b) => !b.cancelledAt);
                    const n = active.reduce((sum, b) => sum + b.qty, 0);
                    return (
                      <section key={g.listingId || g.title} className="rounded-xl border border-border bg-card" aria-label={g.title}>
                        <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
                          <h3 className="min-w-0 break-words font-semibold">
                            {g.listingId ? <Link to={`/listing/${encodeURIComponent(g.listingId)}`} className="hover:text-gold hover:underline">{g.title}</Link> : g.title}
                          </h3>
                          <span className="text-sm text-muted-foreground">
                            {n} {g.items[0].type === "item" ? "ordered" : n === 1 ? "person" : "people"}
                          </span>
                        </header>
                        <ul className="divide-y divide-border">
                          {g.items.map((b) => (
                            <li key={b.id} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-4">
                              <span className={b.cancelledAt ? "w-20 font-mono font-bold text-muted-foreground line-through" : "w-20 font-mono font-bold text-gold"}>{b.code}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block font-medium">{b.name}</span>
                                <span className="block text-muted-foreground">{bookingLine(b)}{b.note ? `. ${b.fulfilment === "delivery" ? "Deliver to" : "Note"}: ${b.note}` : ""}</span>
                              </span>
                              <span className="text-muted-foreground">{b.cancelledAt ? <span className="text-red-700 dark:text-red-300">Cancelled</span> : `Booked ${fmtDay(b.at)}`}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              ) : (
                <EmptyState icon={Inbox} title="No bookings yet" className="mt-4">
                  When someone registers, plans a visit or orders from one of your listings, their name and code show here.
                </EmptyState>
              )}
            </section>
          )}

          {op && (
            <section aria-labelledby="listings">
              <div className="flex items-center justify-between gap-4">
                <h2 id="listings" className="text-xl font-bold tracking-tight">My listings</h2>
                <Button asChild variant="gold" size="sm" className="min-h-11"><Link to="/post"><PlusCircle aria-hidden="true" />Post a listing</Link></Button>
              </div>
              {listings.loading ? (
                <div className="mt-4 h-20 animate-pulse rounded-xl bg-muted" />
              ) : listings.error ? (
                <LoadError title="Your listings didn't load" message={listings.error} onRetry={listings.reload} className="mt-4" />
              ) : listings.data?.length ? (
                <ul className="mt-4 space-y-3">
                  {listings.data.map((l) => {
                    const st = ownerStatus(l);
                    const down = st.key === "removed";
                    const reason = down
                      ? "Epiphany took this down. You can't edit it; contact us if you think it's a mistake."
                      : st.key === "pending"
                        ? l.flags?.[0] ?? "A person checks it shortly."
                        : st.key !== "live"
                          ? l.lastFixes?.[0] ?? null
                          : null;
                    return (
                      <li key={l.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3 sm:flex-nowrap sm:gap-4">
                        <ListingImage listing={l} className="h-16 w-20 shrink-0 rounded-lg" alt="" sizes="80px" />
                        <div className="min-w-0 flex-1 basis-40">
                          <p className="line-clamp-2 break-words font-semibold">{l.title || "Untitled"}</p>
                          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                            <Badge className={st.cls}>{st.label}</Badge>
                            {TYPES[l.type].label}
                          </p>
                          {reason && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{reason}</p>}
                          {st.key === "live" && stats.error && <p className="mt-1 text-xs text-muted-foreground">Views and taps didn't load.</p>}
                          {st.key === "live" && stats.data && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {(() => {
                                const v = stats.data.get(l.id)?.views ?? 0;
                                const c = stats.data.get(l.id)?.clicks ?? 0;
                                return `Seen ${fmtCount(v, "time")}. ${fmtCount(c, "tap")} on Book, Order, WhatsApp, Directions, Share or Save (last 30 days).`;
                              })()}
                            </p>
                          )}
                        </div>
                        <div className="ml-auto flex shrink-0 gap-1">
                          <Button asChild variant="ghost" size="sm" className="min-h-11">
                            <Link to={`/listing/${encodeURIComponent(l.id)}`}><Eye aria-hidden="true" />View</Link>
                          </Button>
                          {!down && (
                            <Button asChild variant="outline" size="sm" className="min-h-11">
                              <Link to={`/post?edit=${encodeURIComponent(l.id)}`}><Pencil aria-hidden="true" />{st.key === "live" || st.key === "pending" ? "Edit" : "Fix"}</Link>
                            </Button>
                          )}
                          {!down && (
                            <Button type="button" variant="ghost" size="sm" className="min-h-11 text-red-700 dark:text-red-300 hover:bg-destructive/15 hover:text-red-800 dark:hover:text-red-200" onClick={() => askDelete(l.id, l.title)} aria-label={`Delete ${l.title || "untitled listing"}`}>
                              <Trash2 aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState title="Nothing posted yet" className="mt-4">Post an event, a place or something to sell. It's usually live within a minute; some wait for a quick review.</EmptyState>
              )}
            </section>
          )}
        </div>

        <aside className="space-y-4">
          {op ? (
            <section aria-labelledby="op-card" className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="op-card" className="font-semibold">{op.business}</h2>
                  <p className="text-sm text-muted-foreground">Posts {op.kinds.map((k) => TYPES[k].plural.toLowerCase()).join(", ")}</p>
                </div>
                <Button asChild variant="ghost" size="sm" className="min-h-11"><Link to="/account/operator"><Pencil aria-hidden="true" />Edit</Link></Button>
              </div>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center gap-2"><Phone className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{fmtPhone(op.phone)}</li>
                <li className="flex items-center gap-2"><MessageCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{op.whatsapp ? `WhatsApp on ${fmtPhone(op.whatsapp)}` : "WhatsApp off"}</li>
                <li className="flex items-center gap-2"><Smartphone className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{op.merchantCode ? `MoMo merchant code ${op.merchantCode}` : "No MoMo merchant code"}</li>
              </ul>
            </section>
          ) : (
            <section aria-labelledby="become" className="dark brand-band relative overflow-hidden rounded-xl bg-primary p-5 text-primary-foreground">
              <div className="rw-pattern pointer-events-none absolute inset-0" aria-hidden="true" />
              <div className="relative">
                <Store className="h-6 w-6 text-gold" aria-hidden="true" />
                <h2 id="become" className="mt-3 text-lg font-semibold">Run events, a place or a shop?</h2>
                <p className="mt-1 text-sm text-white/90">Become an operator to post on Epiphany. People reach you on WhatsApp or pay you with MoMo. Free.</p>
                <Button asChild variant="gold" className="mt-4 w-full"><Link to="/account/operator">Become an operator</Link></Button>
              </div>
            </section>
          )}

          {user.role === "admin" && (
            <section aria-labelledby="admin-card" className="rounded-xl border border-border bg-card p-5">
              <h2 id="admin-card" className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4 text-gold" aria-hidden="true" />Admin</h2>
              <p className="mt-1 text-sm text-muted-foreground">Listings, the review queue, accounts, operators and bookings.</p>
              {__ADMIN_SITE__ ? (
                <Button asChild variant="outline" className="mt-4 w-full"><Link to="/admin">Open admin</Link></Button>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">Admin is on its own private site. Use your bookmark.</p>
              )}
            </section>
          )}

          <section aria-labelledby="acct" className="rounded-xl border border-border bg-card p-5">
            <h2 id="acct" className="font-semibold">Account</h2>
            <ul className="mt-3 space-y-1 text-sm">
              <li><Link to="/privacy" className="inline-flex min-h-11 items-center text-muted-foreground hover:text-foreground">Privacy policy</Link></li>
              {CONTACT_EMAIL && (
                <li>
                  <a href={`mailto:${CONTACT_EMAIL}`} className="inline-flex min-h-11 items-center gap-2 text-muted-foreground hover:text-foreground">
                    <Mail className="h-4 w-4" aria-hidden="true" />Contact Epiphany
                  </a>
                </li>
              )}
              {user.consentAt && <li className="text-muted-foreground">Agreed to the privacy policy on {fmtDay(user.consentAt)}</li>}
            </ul>
            <Button variant="outline" className="mt-4 w-full" onClick={out}><LogOut aria-hidden="true" />Sign out</Button>
          </section>
        </aside>
      </div>
    </Layout>
  );
}
