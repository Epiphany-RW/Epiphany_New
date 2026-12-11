import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Bookmark, CalendarCheck, ChevronRight, LogOut, MessageCircle, Pencil, Phone, PlusCircle, ShieldCheck, Smartphone, Store, Ticket } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { Layout, PageHeader } from "@/components/Layout";
import { ListingImage } from "@/components/ListingImage";
import { SavedList } from "@/components/SavedList";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useStoreQuery, useUser } from "@/hooks/use-store";
import { TYPES } from "@/lib/constants";
import { fmtDay, fmtPhone, fmtRwf, initials } from "@/lib/format";
import { listMyBookings, listMyListings, listSaved, signOut } from "@/lib/store";

export default function Account() {
  const user = useUser()!;
  const navigate = useNavigate();
  const bookings = useStoreQuery(() => listMyBookings(user.id), [user.id]);
  const listings = useStoreQuery(() => listMyListings(user.id), [user.id]);
  const saved = useStoreQuery(() => listSaved(user.id), [user.id]);
  const op = user.operator;
  const { hash } = useLocation();

  // /account#saved (from "See saved") jumps to the list once it has loaded.
  useEffect(() => {
    if (hash === "#saved" && !saved.loading) document.getElementById("saved")?.scrollIntoView({ block: "start" });
  }, [hash, saved.loading]);

  const out = async () => {
    await signOut();
    navigate("/", { replace: true });
  };

  return (
    <Layout title="My account">
      <PageHeader
        title={
          <span className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gold text-xl font-bold text-gold-foreground md:h-16 md:w-16">{initials(user.name)}</span>
            <span className="min-w-0">
              <span className="block truncate">{user.name}</span>
              <span className="mt-1 flex flex-wrap items-center gap-2 text-sm font-normal text-white/85 md:text-base">
                {user.email}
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
          <p className="container py-3 text-sm"><strong>Your account is suspended.</strong> You can browse, but you can't post or book right now. Contact Epiphany if you think this is a mistake.</p>
        </div>
      )}
      <div className="container grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:py-12">
        <div className="space-y-10">
          <section aria-labelledby="bookings">
            <h2 id="bookings" className="text-xl font-bold tracking-tight">My bookings</h2>
            {bookings.loading ? (
              <div className="mt-4 h-20 animate-pulse rounded-xl bg-muted" />
            ) : bookings.data?.length ? (
              <ul className="mt-4 space-y-3">
                {bookings.data.map((b) => (
                  <li key={b.id}>
                    <Link to={`/listing/${encodeURIComponent(b.listingId)}`} className="flex items-center gap-4 rounded-xl border border-border bg-card p-4 hover:border-primary/60">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-secondary">
                        <CalendarCheck className="h-5 w-5 text-gold" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{b.title}</span>
                        <span className="block text-sm text-muted-foreground">
                          {b.type === "item" ? `${b.qty} ordered` : `${b.qty} ${b.qty === 1 ? "person" : "people"}`}
                          {b.day && `, ${fmtDay(b.day)}`}
                          {b.fulfilment && `, ${b.fulfilment === "pickup" ? "pick up" : "delivery"}`}
                          {b.total ? `, ${fmtRwf(b.total)}` : ""}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block text-xs text-muted-foreground">Code</span>
                        <span className={b.cancelledAt ? "font-mono font-bold text-muted-foreground line-through" : "font-mono font-bold text-gold"}>{b.code}</span>
                        {b.cancelledAt && <span className="block text-xs text-red-300">Cancelled</span>}
                      </span>
                      <ChevronRight className="hidden h-4 w-4 text-muted-foreground sm:block" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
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
              <p className="mt-4 rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-200" role="alert">{saved.error}</p>
            ) : saved.data?.length ? (
              <SavedList items={saved.data} userId={user.id} className="mt-4" />
            ) : (
              <EmptyState icon={Bookmark} title="Nothing saved yet" className="mt-4" action={<Button asChild variant="outline"><Link to="/explore?type=place">Browse places</Link></Button>}>
                Tap "Save for later" on a place to keep it here with directions.
              </EmptyState>
            )}
          </section>

          {op && (
            <section aria-labelledby="listings">
              <div className="flex items-center justify-between gap-4">
                <h2 id="listings" className="text-xl font-bold tracking-tight">My listings</h2>
                <Button asChild variant="gold" size="sm"><Link to="/post"><PlusCircle aria-hidden="true" />Post a listing</Link></Button>
              </div>
              {listings.data?.length ? (
                <ul className="mt-4 space-y-3">
                  {listings.data.map((l) => (
                    <li key={l.id} className="flex items-center gap-4 rounded-xl border border-border bg-card p-3">
                      <ListingImage listing={l} className="h-16 w-20 shrink-0 rounded-lg" alt="" sizes="80px" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{l.title || "Untitled"}</p>
                        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                          {l.status === "live" ? (
                            <Badge className="bg-success/20 text-emerald-300 hover:bg-success/20">Live</Badge>
                          ) : (
                            <Badge className="bg-destructive/20 text-red-300 hover:bg-destructive/20">Needs fixes</Badge>
                          )}
                          {TYPES[l.type].label}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        {l.status === "live" && (
                          <Button asChild variant="ghost" size="sm"><Link to={`/listing/${encodeURIComponent(l.id)}`}>View</Link></Button>
                        )}
                        <Button asChild variant="outline" size="sm">
                          <Link to={`/post?edit=${encodeURIComponent(l.id)}`}><Pencil aria-hidden="true" />{l.status === "live" ? "Edit" : "Fix"}</Link>
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title="Nothing posted yet" className="mt-4">Post an event, a place or something to sell. It goes live as soon as it passes the automatic check.</EmptyState>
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
                <Button asChild variant="ghost" size="sm"><Link to="/account/operator"><Pencil aria-hidden="true" />Edit</Link></Button>
              </div>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center gap-2"><Phone className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{fmtPhone(op.phone)}</li>
                <li className="flex items-center gap-2"><MessageCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{op.whatsapp ? `WhatsApp on ${fmtPhone(op.whatsapp)}` : "WhatsApp off"}</li>
                <li className="flex items-center gap-2"><Smartphone className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{op.merchantCode ? `MoMo merchant code ${op.merchantCode}` : "No MoMo merchant code"}</li>
              </ul>
            </section>
          ) : (
            <section aria-labelledby="become" className="relative overflow-hidden rounded-xl bg-primary p-5 text-primary-foreground">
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
              <li><Link to="/privacy" className="text-muted-foreground hover:text-foreground">Privacy policy</Link></li>
              {user.consentAt && <li className="text-muted-foreground">Agreed to the privacy policy on {fmtDay(user.consentAt)}</li>}
            </ul>
            <Button variant="outline" className="mt-4 w-full" onClick={out}><LogOut aria-hidden="true" />Sign out</Button>
          </section>
        </aside>
      </div>
    </Layout>
  );
}
