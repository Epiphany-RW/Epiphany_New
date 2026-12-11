import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle, Bookmark, CalendarDays, Clock, ExternalLink, Globe, MapPin, MessageCircle, Navigation, Package, Share2,
  ImageOff, ShieldCheck, Truck, Users, Wallet,
} from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import { toast } from "sonner";
import { actionLabel, BookingPanel, directionsUrl, mapsUrl, waUrl } from "@/components/BookingPanel";
import { EmptyState } from "@/components/EmptyState";
import { Layout } from "@/components/Layout";
import { ListingImage } from "@/components/ListingImage";
import { OsmMap } from "@/components/OsmMap";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery, usePosition, useStoreQuery, useUser } from "@/hooks/use-store";
import { CATEGORY_ICON, TYPES } from "@/lib/constants";
import { eventEndMs, fmtKm, fmtLongDay, fmtPrice, fmtStart, fmtTime, fmtWhen, hasStartTime, initials, isMultiDay, km } from "@/lib/format";
import { adminRemovePhoto, getListing, isSaved, listMyBookings, toggleSaved } from "@/lib/store";
import type { Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

function Fact({ icon: Icon, main, sub }: { icon: typeof Clock; main: ReactNode; sub?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-gold">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 pt-0.5">
        <p className="font-medium leading-tight">{main}</p>
        {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
      </div>
    </li>
  );
}

function priceText(l: Listing) {
  if (l.type === "place") return l.priceRange || "Check prices with the place";
  if (l.price === 0) return "Free";
  if (l.price != null && l.price > 0) return l.type === "event" ? `${fmtPrice(l.price)} per ticket` : fmtPrice(l.price);
  return l.type === "event" ? "Price TBA" : "Ask the organiser";
}

export default function ListingDetail() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const user = useUser();
  const { pos } = usePosition();
  const desktop = useMediaQuery("(min-width: 1024px)");
  const { data: l, loading } = useStoreQuery(() => getListing(id), [id]);
  const bookings = useStoreQuery(() => (user ? listMyBookings(user.id) : Promise.resolve([])), [user?.id]);
  const saved = useStoreQuery(() => (user ? isSaved(user.id, id) : Promise.resolve(false)), [user?.id, id]);
  const [sheet, setSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const autoSaved = useRef(false);
  const { confirm, dialog } = useConfirm();

  const toggleSave = async (opts: { onlyAdd?: boolean } = {}) => {
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(`${pathname}?save=1`)}`);
      return;
    }
    if (opts.onlyAdd && (await isSaved(user.id, id))) {
      toast.success("Already in your saved list");
      return;
    }
    setSaving(true);
    try {
      const now = await toggleSaved(user.id, id);
      if (now) toast.success("Saved for later", { description: "Find it on your home page and in your account.", action: { label: "See saved", onClick: () => navigate("/account#saved") } });
      else toast("Removed from your saved list");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  // Coming back from sign-in with ?book=1 opens the booking form.
  useEffect(() => {
    // Coming back from sign-in with ?save=1 saves it, once.
    if (params.get("save") && user && l) {
      if (!autoSaved.current) {
        autoSaved.current = true;
        void toggleSave({ onlyAdd: true });
      }
      const next = new URLSearchParams(params);
      next.delete("save");
      setParams(next, { replace: true });
    }
    if (params.get("book") && user && l && l.status === "live" && l.operator) {
      if (!desktop) setSheet(true);
      else document.getElementById("book-box")?.focus();
      const next = new URLSearchParams(params);
      next.delete("book");
      setParams(next, { replace: true });
    }
    if (params.get("new") && l) {
      toast.success("Your listing is live", { description: "Share the link so people can find it." });
      const next = new URLSearchParams(params);
      next.delete("new");
      setParams(next, { replace: true });
    }
    // toggleSave is recreated each render; the ref stops a second save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, user, l, desktop, setParams]);

  if (loading) {
    return (
      <Layout back hideBottomNav bottomPad="pb-24 lg:pb-0">
        <div className="container py-6" aria-busy="true">
          <div className="aspect-[16/9] animate-pulse rounded-2xl bg-muted lg:w-2/3" />
          <div className="mt-6 h-8 w-2/3 animate-pulse rounded bg-muted" />
        </div>
      </Layout>
    );
  }

  const isOwner = !!(user && l && l.ownerId === user.id);
  if (!l || (l.status !== "live" && !isOwner && user?.role !== "admin")) {
    return (
      <Layout back title="Listing not found">
        <div className="container py-16">
          <EmptyState icon={AlertTriangle} title="This listing isn't available" action={<Button asChild variant="gold"><Link to="/explore">Explore what's on</Link></Button>}>
            It may have ended or been taken down.
          </EmptyState>
        </div>
      </Layout>
    );
  }

  const t = TYPES[l.type];
  const CatIcon = CATEGORY_ICON[l.category] ?? t.icon;
  const myBooking = bookings.data?.find((b) => b.listingId === l.id && !b.cancelledAt);
  const dist = pos && l.location?.lat != null ? fmtKm(km(pos, { lat: l.location.lat, lng: l.location.lng! })) + " from you" : null;
  const dirs = mapsUrl(l);
  const live = l.status === "live";
  // A one-off event closes at its start; a multi-day one stays open until it ends.
  const started = l.type === "event" && l.date ? new Date(l.date).getTime() < Date.now() : false;
  const ended = l.type === "event" && l.date ? (l.endsAt ? eventEndMs(l) < Date.now() : started) : false;
  const multi = isMultiDay(l);
  const canBook = live && !ended;
  const label = actionLabel(l);
  // Places with no operator never receive a booking, so a code would mean
  // nothing. Offer directions and "Save for later" instead.
  const bookable = !!l.operator;
  const route = directionsUrl(l);

  const startBooking = () => {
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(`${pathname}?book=1`)}`);
      return;
    }
    if (desktop) document.getElementById("book-box")?.focus();
    else setSheet(true);
  };
  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: l.title, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied");
      }
    } catch {
      /* closed the share sheet */
    }
  };

  const summary = (
    <div>
      <p className="text-xl font-bold">{l.type === "place" && !l.priceRange ? "Plan your visit" : priceText(l)}</p>
      <p className="text-sm text-muted-foreground">
        {l.type === "event" && l.date ? (multi || l.endsAt ? fmtWhen(l) : `${fmtLongDay(l.date)}, ${fmtStart(l.date)}`) : l.type === "place" ? "Pick a day and how many people" : l.stock ? `${l.stock} in stock` : t.label}
      </p>
    </div>
  );

  return (
    <Layout title={l.title} back hideBottomNav bottomPad="pb-28 lg:pb-0">
      {dialog}
      {!live && (
        <div className="border-b border-destructive/40 bg-destructive/15">
          <div className="container flex flex-col gap-3 py-3 text-sm sm:flex-row sm:items-center">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-300" aria-hidden="true" />
            <p className="flex-1">
              {l.status === "pending" ? (
                <>
                  <strong>Waiting for review.</strong> An admin will look at this shortly. Only you and admins can see it until then.
                  {!!l.flags?.length && <span className="mt-1 block text-red-100/90">The automatic check said: {l.flags.join(" ")}</span>}
                </>
              ) : l.status === "needs_photo" ? (
                <><strong>Needs a photo.</strong> It stays hidden until a photo is added.</>
              ) : (
                <><strong>Not live.</strong> {l.lastFixes?.length ? l.lastFixes.join(" ") : "Only you can see this."}</>
              )}
            </p>
            {isOwner && <Button asChild size="sm" variant="gold"><Link to={`/post?edit=${encodeURIComponent(l.id)}`}>{l.status === "pending" ? "Edit" : "Fix and resubmit"}</Link></Button>}
          </div>
        </div>
      )}

      <div className="lg:container lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10 lg:py-8">
        <article className="min-w-0">
          <figure>
            <ListingImage listing={l} eager sizes="(min-width: 1024px) 60vw, 100vw" className="aspect-[4/3] w-full sm:aspect-[16/9] lg:rounded-2xl" alt={l.title} />
            {l.photoCredit && <PhotoCredit c={l.photoCredit} />}
          </figure>

          <div className="container space-y-8 py-6 lg:px-0">
            <header>
              <div className="flex items-start justify-between gap-3">
                <p className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-medium">
                  <CatIcon className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                  {t.label}, {l.category}
                </p>
                {__ADMIN_SITE__ && user?.role === "admin" && (
                  <>
                    <Button asChild variant="outline" size="sm" className="ml-auto">
                      <Link to={`/admin/listings/${encodeURIComponent(l.id)}/edit`}>Edit as admin</Link>
                    </Button>
                    {l.image && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="border-destructive/60 text-red-300 hover:bg-destructive/15"
                        onClick={() =>
                          confirm({
                            title: "Remove this photo?",
                            body: (
                              <>
                                <p>For takedown requests. The photo{l.photoCredit ? ` and its credit (${l.photoCredit.author})` : ""} come off "{l.title}" straight away.</p>
                                <p>A listing can't be live without a photo, so it moves to Admin, Needs a photo, until someone adds one.</p>
                              </>
                            ),
                            confirmLabel: "Remove photo",
                            destructive: true,
                            success: "Photo removed. The listing is in Needs a photo.",
                            onConfirm: () => adminRemovePhoto(l.id),
                          })
                        }
                      >
                        <ImageOff aria-hidden="true" />Remove photo
                      </Button>
                    )}
                  </>
                )}
                <Button type="button" variant="ghost" size="sm" onClick={share}>
                  <Share2 aria-hidden="true" /> Share
                </Button>
              </div>
              <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight md:text-4xl">{l.title}</h1>
            </header>

            <ul className="grid gap-4 sm:grid-cols-2">
              {l.type === "event" && l.date && (
                <Fact
                  icon={CalendarDays}
                  main={multi ? `${new Date(l.date).getFullYear() === new Date(l.endsAt!).getFullYear() ? fmtLongDay(l.date).replace(/ \d{4}$/, "") : fmtLongDay(l.date)} to ${fmtLongDay(l.endsAt!)}` : fmtLongDay(l.date)}
                  sub={[
                    multi
                      ? `${Math.round((new Date(l.endsAt!).setHours(12) - new Date(l.date).setHours(12)) / 864e5) + 1} days${hasStartTime(l.date) ? `, starts ${fmtStart(l.date)}` : ""}`
                      : hasStartTime(l.date)
                        ? `Starts ${fmtStart(l.date)}${l.endsAt && hasStartTime(l.endsAt) ? `, ends ${fmtTime(l.endsAt)}` : ""}`
                        : "Start time not announced yet",
                    ended ? "This event has ended." : started && multi ? "On now." : "",
                  ].filter(Boolean).join(". ")}
                />
              )}
              {l.location?.name && (
                <Fact
                  icon={MapPin}
                  main={l.location.name}
                  sub={
                    <>
                      {dist && <>{dist}. </>}
                      {(route ?? dirs) && <a href={(route ?? dirs)!} target="_blank" rel="noopener noreferrer" className="font-medium text-gold hover:underline">Directions</a>}
                    </>
                  }
                />
              )}
              <Fact
                icon={Wallet}
                main={priceText(l)}
                sub={l.price && l.price > 0 ? (l.operator?.merchantCode ? "Pay the operator with MoMo" : "Pay the operator directly") : l.type === "place" && l.priceRange ? "Typical price per person" : l.type === "event" && l.price == null ? "Not announced yet. Check with the organiser." : undefined}
              />
              {l.type === "place" && <Fact icon={Clock} main={l.hours || "Opening hours not listed"} sub={l.hours ? "Opening hours" : "Check with the place before you go"} />}
              {l.type === "event" && <Fact icon={Users} main={l.capacity ? `${l.capacity} places` : "No set limit"} sub="Capacity" />}
              {l.type === "item" && <Fact icon={Package} main={l.stock ? `${l.stock} in stock` : "Ask about stock"} sub="Availability" />}
              {l.type === "item" && (l.delivery || l.pickup) && (
                <Fact icon={Truck} main={[l.pickup && "Pick up", l.delivery && "Delivery"].filter(Boolean).join(" or ")} sub="How you get it" />
              )}
            </ul>

            <section aria-labelledby="about">
              <h2 id="about" className="text-lg font-semibold">About</h2>
              <p className="mt-2 max-w-prose whitespace-pre-line leading-relaxed text-foreground/90">{l.description}</p>
            </section>

            <section aria-labelledby="host">
              <h2 id="host" className="text-lg font-semibold">{!l.operator ? "Listed by" : l.type === "item" ? "Seller" : l.type === "place" ? "Run by" : "Organiser"}</h2>
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4">
                {l.operator ? (
                  <>
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">{initials(l.operator.name)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{l.operator.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {[l.operator.whatsapp && "Replies on WhatsApp", l.operator.merchantCode && "Accepts MoMo Pay"].filter(Boolean).join(". ") || "Operator on Epiphany"}
                      </p>
                    </div>
                    {l.operator.whatsapp && (
                      <Button asChild variant="whatsapp">
                        <a href={waUrl(l.operator.whatsapp, `Hi, I saw "${l.title}" on Epiphany.`)} target="_blank" rel="noopener noreferrer">
                          <MessageCircle aria-hidden="true" /> WhatsApp
                        </a>
                      </Button>
                    )}
                  </>
                ) : l.source === "scraped" ? (
                  <>
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary"><Globe className="h-5 w-5 text-gold" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{l.sourceName || "Found on the web"}</p>
                      <p className="text-sm text-muted-foreground">The organiser isn't on Epiphany yet.</p>
                    </div>
                    {l.sourceUrl && (
                      <Button asChild variant="outline"><a href={l.sourceUrl} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" /> Source</a></Button>
                    )}
                  </>
                ) : (
                  <>
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary"><ShieldCheck className="h-5 w-5 text-success" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">Added by Epiphany</p>
                      <p className="text-sm text-muted-foreground">A real place, not run on Epiphany. Check hours and prices with them before you go.</p>
                    </div>
                  </>
                )}
              </div>
            </section>

            {l.location?.lat != null && l.location.lng != null && (
              <section aria-labelledby="where">
                <div className="flex items-end justify-between">
                  <h2 id="where" className="text-lg font-semibold">Location</h2>
                  {dirs && (
                    <a href={dirs} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-gold hover:underline">
                      <Navigation className="h-4 w-4" aria-hidden="true" /> Open in Google Maps
                    </a>
                  )}
                </div>
                <OsmMap
                  className="mt-3 h-64 rounded-xl border border-border md:h-72"
                  center={{ lat: l.location.lat, lng: l.location.lng }}
                  zoom={14}
                  pins={[{ id: l.id, lat: l.location.lat, lng: l.location.lng, type: l.type, title: l.title }]}
                  me={pos}
                  label={`Map showing ${l.title}`}
                  scrollFriendly
                />
              </section>
            )}
          </div>
        </article>

        {/* Desktop: sticky booking box. */}
        <aside className="hidden lg:block" aria-label={bookable ? label : "Plan your visit"}>
          {!bookable ? (
            <div className="sticky top-24 rounded-2xl border border-border bg-card p-6 shadow-xl">
              <p className="text-xl font-bold">Plan your visit</p>
              {l.location?.name && <p className="text-sm text-muted-foreground">{l.location.name}{dist && `, ${dist}`}</p>}
              <div className="my-5 h-px bg-border" />
              <VisitActions route={route} saved={!!saved.data} saving={saving} onSave={() => void toggleSave()} stacked />
              <p className="mt-4 text-sm text-muted-foreground">
                {l.title} doesn't take bookings through Epiphany. Check opening hours and prices with them before you go.
              </p>
            </div>
          ) : (
          <div id="book-box" tabIndex={-1} className="sticky top-24 rounded-2xl border border-border bg-card p-6 shadow-xl outline-none focus-visible:ring-2 focus-visible:ring-gold">
            {summary}
            <div className="my-5 h-px bg-border" />
            {!canBook ? (
              <p className="text-sm text-muted-foreground">{ended ? "This event has ended." : "Booking opens when this listing is live."}</p>
            ) : myBooking ? (
              <BookedNote code={myBooking.code} done={t.done} />
            ) : user ? (
              desktop && <BookingPanel listing={l} user={user} />
            ) : (
              <SignInToBook label={label} onClick={startBooking} />
            )}
          </div>
          )}
        </aside>
      </div>

      {/* Mobile: fixed action bar and booking sheet. */}
      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur lg:hidden">
        {!bookable ? (
          <div className="container py-3">
            <VisitActions route={route} saved={!!saved.data} saving={saving} onSave={() => void toggleSave()} />
          </div>
        ) : (
        <div className="container flex items-center justify-between gap-4 py-3">
          {summary}
          {myBooking ? (
            <Button asChild variant="outline" size="lg"><Link to="/account">Code {myBooking.code}</Link></Button>
          ) : (
            <Button variant="gold" size="lg" onClick={startBooking} disabled={!canBook}>{ended ? "Ended" : label}</Button>
          )}
        </div>
        )}
      </div>
      {user && bookable && (
        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetContent side="bottom" className="max-h-[92vh] overflow-y-auto rounded-t-2xl border-border bg-card pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <SheetHeader className="mb-4 text-left">
              <SheetTitle>{label}</SheetTitle>
              <SheetDescription className="line-clamp-1">{l.title}</SheetDescription>
            </SheetHeader>
            <BookingPanel listing={l} user={user} onClose={() => setSheet(false)} />
          </SheetContent>
        </Sheet>
      )}
    </Layout>
  );
}

/**
 * No operator: directions first, "Save for later" second. Stacked in the
 * desktop box; side by side in the phone bar, directions under the thumb.
 */
function VisitActions({ route, saved, saving, onSave, stacked }: { route: string | null; saved: boolean; saving: boolean; onSave: () => void; stacked?: boolean }) {
  const go = route && (
    <Button asChild variant="gold" size="lg" className={stacked ? "w-full" : "min-w-0 flex-1"}>
      <a href={route} target="_blank" rel="noopener noreferrer">
        <Navigation aria-hidden="true" /> Get directions
      </a>
    </Button>
  );
  const keep = (
    <Button
      type="button"
      variant="outline"
      size="lg"
      className={cn(stacked || !route ? "w-full" : "shrink-0", saved && "border-gold/60 text-gold hover:text-gold")}
      onClick={onSave}
      disabled={saving}
    >
      <Bookmark className={cn(saved && "fill-current")} aria-hidden="true" />
      {saved ? "Saved" : "Save for later"}
    </Button>
  );
  return stacked ? <div className="flex flex-col gap-3">{go}{keep}</div> : <div className="flex gap-3">{keep}{go}</div>;
}

function SignInToBook({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <div className="space-y-3">
      <Button variant="gold" size="lg" className="w-full" onClick={onClick}>{label}</Button>
      <p className="text-center text-sm text-muted-foreground">You'll sign in first, then come straight back here.</p>
    </div>
  );
}

function BookedNote({ code, done }: { code: string; done: string }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">You've {done}. Your code:</p>
      <p className="font-mono text-2xl font-bold tracking-wider text-gold">{code}</p>
      <Button asChild variant="outline" className="w-full"><Link to="/account">See my bookings</Link></Button>
    </div>
  );
}

/** "Photo: author, via source". Wikimedia credits keep their licence link; others link back to the page the photo came from. */
function PhotoCredit({ c }: { c: NonNullable<Listing["photoCredit"]> }) {
  const commons = /wikimedia\.org/.test(c.sourceUrl || "");
  const link = "underline hover:text-foreground";
  let host = "";
  try {
    host = c.sourceUrl ? new URL(c.sourceUrl).host.replace(/^www\./, "") : "";
  } catch {
    host = "";
  }
  return (
    <figcaption className="container mt-2 text-xs text-muted-foreground lg:px-0">
      Photo: {c.author}
      {commons ? (
        <>
          ,{" "}
          {c.licenseUrl ? <a href={c.licenseUrl} target="_blank" rel="noopener noreferrer" className={link}>{c.license}</a> : c.license}, via{" "}
          <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" className={link}>Wikimedia Commons</a>
        </>
      ) : (
        <>
          {host && (
            <>
              , via <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" className={link}>{host}</a>
            </>
          )}
          {c.licenseUrl && (
            <>
              , <a href={c.licenseUrl} target="_blank" rel="noopener noreferrer" className={link}>{c.license}</a>
            </>
          )}
        </>
      )}
    </figcaption>
  );
}
