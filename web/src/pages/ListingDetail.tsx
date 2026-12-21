import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle, Bookmark, CalendarDays, CalendarPlus, Clock, ExternalLink, Globe, MapPin, MessageCircle, Navigation, Package, Share2,
  ImageOff, ShieldCheck, Ticket, Truck, Users, Wallet,
} from "lucide-react";
import { AddToTripDialog } from "@/components/AddToTrip";
import { useConfirm } from "@/components/ConfirmDialog";
import { toast } from "sonner";
import { actionLabel, BookingPanel, directionsUrl, mapsUrl, waUrl } from "@/components/BookingPanel";
import { EmptyState } from "@/components/EmptyState";
import { Layout } from "@/components/Layout";
import { ImagePlaceholder } from "@/components/ListingImage";
import { OsmMap } from "@/components/OsmMap";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery, usePosition, useStoreQuery, useUser } from "@/hooks/use-store";
import { track } from "@/lib/analytics";
import { bookingFact, bookingHost, bookingLabel, bookingLinkOf, isFreeEntry } from "@/lib/booking";
import { CATEGORY_ICON, TYPES } from "@/lib/constants";
import { eventEndMs, fmtKm, fmtLongDay, fmtPrice, fmtStart, fmtTime, fmtWhen, hasStartTime, initials, isMultiDay, kigaliDayCount, kigaliParts, km } from "@/lib/format";
import { adminRemovePhoto, bookedCount, getListing, isSaved, listMyBookings, toggleSaved } from "@/lib/store";
import type { Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

function Fact({ icon: Icon, main, sub }: { icon: typeof Clock; main: ReactNode; sub?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-gold">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 pt-0.5">
        <p className="break-words font-medium leading-tight">{main}</p>
        {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
      </div>
    </li>
  );
}

function priceText(l: Listing) {
  if (l.type === "place") return isFreeEntry(l) ? "Free entry" : l.priceRange || "Check prices with the place";
  if (l.price === 0) return "Free";
  if (l.price != null && l.price > 0) return l.type === "event" ? `${fmtPrice(l.price)} per ticket` : fmtPrice(l.price);
  return l.type === "event" ? "Price TBA" : "Ask the organiser";
}

/** A one-off event closes at its start; one with an end stays open until it ends. */
function eventEnded(l: Listing): boolean {
  if (l.type !== "event" || !l.date) return false;
  return l.endsAt ? eventEndMs(l) < Date.now() : new Date(l.date).getTime() < Date.now();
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
  // Places or items already booked (0011), for "Only N left" and "Sold out".
  const taken = useStoreQuery(() => bookedCount(id), [id]);
  const [sheet, setSheet] = useState(false);
  /** The booking form in the sheet is done and shows the code. */
  const [booked, setBooked] = useState(false);
  const [saving, setSaving] = useState(false);
  const autoSaved = useRef(false);
  const viewed = useRef<string | null>(null);
  const [tripOpen, setTripOpen] = useState(false);
  const { confirm, dialog } = useConfirm();

  const toggleSave = async (opts: { onlyAdd?: boolean } = {}) => {
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(`${pathname}?save=1`)}`, { replace: true });
      return;
    }
    if (opts.onlyAdd && (await isSaved(user.id, id))) {
      toast.success("Already in your saved list");
      return;
    }
    setSaving(true);
    try {
      const now = await toggleSaved(user.id, id);
      if (now) track(id, "save");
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
    if (params.get("book") && user && l && !bookings.loading && !taken.loading) {
      // Only open the form when booking is actually possible.
      const mine = bookings.data?.find((b) => b.listingId === l.id && !b.cancelledAt);
      const lim = l.type === "event" ? l.capacity : l.type === "item" ? l.stock : null;
      const gone = lim != null && taken.data != null && lim - taken.data <= 0;
      if (mine) toast(`You've already booked this. Your code is ${mine.code}.`);
      else if (eventEnded(l)) toast("This event has ended, so it isn't taking bookings.");
      else if (gone) toast("Sorry, it's sold out.");
      else if (l.status === "live" && l.operator) {
        if (!desktop) setSheet(true);
        else document.getElementById("book-box")?.focus();
      }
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
  }, [params, user, l, desktop, setParams, bookings.loading, bookings.data, taken.loading, taken.data]);

  // One view per listing per page view (the database also ignores repeats within 30 minutes).
  useEffect(() => {
    if (l && l.status === "live" && viewed.current !== l.id) {
      viewed.current = l.id;
      track(l.id, "view");
    }
  }, [l]);

  if (loading) {
    return (
      <Layout back="/explore" hideBottomNav bottomPad="pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0">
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
      <Layout back="/explore" title="Listing not found">
        <div className="container py-16">
          <EmptyState level={1} icon={AlertTriangle} title="This listing isn't available" action={<Button asChild variant="gold"><Link to="/explore">Explore what's on</Link></Button>}>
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
  const ended = eventEnded(l);
  const multi = isMultiDay(l);
  // Capacity (events) or stock (items) minus what's booked; null when there's no limit or it can't be read.
  const limit = l.type === "event" ? l.capacity ?? null : l.type === "item" ? l.stock ?? null : null;
  const left = limit != null && taken.data != null ? Math.max(0, limit - taken.data) : null;
  const soldOut = left === 0;
  const fewLeft = left != null && left > 0 && left <= 10;
  const canBook = live && !ended && !soldOut;
  const label = actionLabel(l);
  // Places with no operator never receive a booking, so a code would mean
  // nothing. Offer directions and "Save for later" instead.
  const bookable = !!l.operator;
  const route = directionsUrl(l);
  // The official page to book, buy tickets or register (0008). Not offered
  // once an event has ended or while the listing isn't live.
  const official = canBook ? bookingLinkOf(l) : null;
  const free = isFreeEntry(l);
  const fact = bookingFact(l, !!official);

  const startBooking = () => {
    track(l.id, "book_click");
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(`${pathname}?book=1`)}`, { replace: true });
      return;
    }
    if (desktop) document.getElementById("book-box")?.focus();
    else setSheet(true);
  };
  const share = async () => {
    track(l.id, "share");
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

  // The phone bar keeps the price on one line: "per ticket" is already in the facts above it.
  const summary = (
    <div className="min-w-0">
      <p className="text-lg font-bold leading-tight sm:text-xl">
        {l.type === "place" && !l.priceRange && !free ? "Plan your visit" : (
          <>
            {priceText(l).replace(/ per ticket$/, "")}
            {/ per ticket$/.test(priceText(l)) && <span className="max-lg:hidden"> per ticket</span>}
          </>
        )}
      </p>
      <p className="text-sm text-muted-foreground max-lg:truncate">
        {l.type === "event" && l.date ? (multi || l.endsAt ? fmtWhen(l) : `${fmtLongDay(l.date)}, ${fmtStart(l.date)}`) : l.type === "place" ? "Pick a day and how many people" : l.stock ? `${l.stock} in stock` : t.label}
      </p>
    </div>
  );

  const onDirections = () => track(l.id, "directions");
  const onOfficial = () => track(l.id, "official_link");

  return (
    <Layout title={l.title} back={`/explore?type=${l.type}`} hideBottomNav bottomPad="pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0">
      {dialog}
      {live && <AddToTripDialog listing={l} open={tripOpen} onOpenChange={setTripOpen} />}
      {!live && (
        <div className="border-b border-destructive/40 bg-destructive/15">
          <div className="container flex flex-col gap-3 py-3 text-sm sm:flex-row sm:items-center">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-700 dark:text-red-300" aria-hidden="true" />
            <p className="flex-1">
              {l.status === "pending" ? (
                <>
                  <strong>Waiting for review.</strong> An admin will look at this shortly. Only you and admins can see it until then.
                  {!!l.flags?.length && <span className="mt-1 block text-red-800 dark:text-red-100/90">The automatic check said: {l.flags.join(" ")}</span>}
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
            <Hero listing={l} />
            {l.image && l.photoCredit && <PhotoCredit c={l.photoCredit} />}
          </figure>

          <div className="container space-y-8 py-6 lg:px-0">
            <header>
              <div className="flex flex-wrap items-center gap-2">
                <p className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-medium">
                  <CatIcon className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                  {t.label}, {l.category}
                </p>
                {__ADMIN_SITE__ && user?.role === "admin" && (
                  <div className="ml-auto flex flex-wrap gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link to={`/admin/listings/${encodeURIComponent(l.id)}/edit`}>Edit as admin</Link>
                    </Button>
                    {l.image && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="border-destructive/60 text-red-700 dark:text-red-300 hover:bg-destructive/15"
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
                  </div>
                )}
              </div>
              {/* A long name steps down a size on phones, so the photo, name and buttons still share the first screen. */}
              <h1 className={cn("mt-3 break-words font-bold leading-tight tracking-tight md:text-4xl", l.title.length > 60 ? "text-2xl" : "text-[1.75rem]")}>{l.title}</h1>
              <div className={cn("mt-4 grid gap-2 sm:max-w-sm", live ? "grid-cols-2" : "grid-cols-1")}>
                {live && (
                  <Button type="button" variant="outline" onClick={() => setTripOpen(true)}>
                    <CalendarPlus aria-hidden="true" /> Add to my trip
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={share}>
                  <Share2 aria-hidden="true" /> Share
                </Button>
              </div>
            </header>

            <ul className="grid gap-4 sm:grid-cols-2">
              {l.type === "event" && l.date && (
                <Fact
                  icon={CalendarDays}
                  main={multi ? `${kigaliParts(l.date).y === kigaliParts(l.endsAt!).y ? fmtLongDay(l.date).replace(/ \d{4}$/, "") : fmtLongDay(l.date)} to ${fmtLongDay(l.endsAt!)}` : fmtLongDay(l.date)}
                  sub={[
                    multi
                      ? `${kigaliDayCount(l.date, l.endsAt!)} days${hasStartTime(l.date) ? `, starts ${fmtStart(l.date)}` : ""}`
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
                  sub={dist ?? undefined}
                />
              )}
              <Fact
                icon={Wallet}
                main={priceText(l)}
                sub={l.price && l.price > 0 ? (l.operator?.merchantCode ? "Pay the operator with MoMo" : "Pay the operator directly") : l.type === "place" && free ? "Entry" : l.type === "place" && l.priceRange ? "Typical price per person" : l.type === "event" && l.price == null ? "Not announced yet. Check with the organiser." : undefined}
              />
              {l.type === "place" && <Fact icon={Clock} main={l.hours || "Opening hours not listed"} sub={l.hours ? "Opening hours" : "Check with the place before you go"} />}
              {l.type === "event" && <Fact icon={Users} main={l.capacity ? `${l.capacity} places` : "No set limit"} sub="Capacity" />}
              {l.type === "item" && <Fact icon={Package} main={l.stock ? `${l.stock} in stock` : "Ask about stock"} sub="Availability" />}
              {fact && <Fact icon={Ticket} main={fact} sub="Booking" />}
              {l.type === "item" && (l.delivery || l.pickup) && (
                <Fact icon={Truck} main={[l.pickup && "Pick up", l.delivery && "Delivery"].filter(Boolean).join(" or ")} sub="How you get it" />
              )}
            </ul>

            {(l.bookingNote || official || !bookable) && (
              <section aria-labelledby="booking-m" className="lg:hidden">
                <h2 id="booking-m" className="text-lg font-semibold">{bookable ? "Booking" : official ? "Booking" : "Visiting"}</h2>
                <BookingInfo listing={l} official={official} bookable={bookable} free={free} className="mt-2 max-w-prose" />
              </section>
            )}

            <section aria-labelledby="about">
              <h2 id="about" className="text-lg font-semibold">About</h2>
              <p className="mt-2 max-w-prose whitespace-pre-line leading-relaxed text-foreground/90">{l.description}</p>
            </section>

            <section aria-labelledby="host">
              <h2 id="host" className="text-lg font-semibold">{!l.operator ? "About this listing" : l.type === "item" ? "Seller" : l.type === "place" ? "Run by" : "Organiser"}</h2>
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4">
                {l.operator ? (
                  <>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">{initials(l.operator.name)}</span>
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="break-words font-semibold">{l.operator.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {[l.operator.whatsapp && "Replies on WhatsApp", l.operator.merchantCode && "Accepts MoMo Pay"].filter(Boolean).join(". ") || "Operator on Epiphany"}
                      </p>
                    </div>
                    {l.operator.whatsapp && (
                      <Button asChild variant="whatsapp" className="max-sm:w-full">
                        <a href={waUrl(l.operator.whatsapp, `Hi, I saw "${l.title}" on Epiphany.`)} target="_blank" rel="noopener noreferrer" onClick={() => track(l.id, "contact")}>
                          <MessageCircle aria-hidden="true" /> WhatsApp
                        </a>
                      </Button>
                    )}
                  </>
                ) : l.source === "scraped" ? (
                  <>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary"><Globe className="h-5 w-5 text-gold" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="break-words font-semibold">{l.sourceName || "Found on the web"}</p>
                      <p className="text-sm text-muted-foreground">The organiser isn't on Epiphany yet.</p>
                    </div>
                    {l.sourceUrl && (
                      <Button asChild variant="outline" className="max-sm:w-full"><a href={l.sourceUrl} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" /> Source</a></Button>
                    )}
                  </>
                ) : (
                  <>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary"><ShieldCheck className="h-5 w-5 text-success" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-foreground/90">
                        Listed by Epiphany from official sources. Epiphany doesn't run this {t.noun};{" "}
                        {l.type === "event" ? "check times and prices with the organiser before you go." : "check hours and prices with them before you go."}
                      </p>
                    </div>
                  </>
                )}
              </div>
            </section>

            {l.location?.lat != null && l.location.lng != null && (
              <section aria-labelledby="where">
                <div className="flex items-center justify-between gap-3">
                  <h2 id="where" className="text-lg font-semibold">Location</h2>
                  {bookable && (route ?? dirs) && (
                    <a href={(route ?? dirs)!} target="_blank" rel="noopener noreferrer" onClick={onDirections} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-gold hover:underline">
                      <Navigation className="h-4 w-4" aria-hidden="true" /> Get directions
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
              {l.type === "event" ? summary : <p className="text-xl font-bold">Plan your visit</p>}
              {l.type !== "event" && l.location?.name && <p className="text-sm text-muted-foreground">{l.location.name}{dist && `, ${dist}`}</p>}
              <div className="my-5 h-px bg-border" />
              {ended && <p className="mb-4 text-sm text-muted-foreground">This event has ended.</p>}
              {official && <OfficialBooking listing={l} url={official} className="mb-3" onOpen={onOfficial} />}
              <VisitActions route={route} saved={!!saved.data} saving={saving} onSave={() => void toggleSave()} onDirections={onDirections} stacked secondary={!!official} />
              <BookingInfo listing={l} official={official} bookable={false} free={free} className="mt-4" />
            </div>
          ) : (
          <div id="book-box" tabIndex={-1} className="sticky top-24 rounded-2xl border border-border bg-card p-6 shadow-xl outline-none focus-visible:ring-2 focus-visible:ring-gold">
            {summary}
            <div className="my-5 h-px bg-border" />
            {!canBook ? (
              <p className="text-sm text-muted-foreground">{ended ? "This event has ended." : soldOut ? (l.type === "item" ? "Sold out. Check back later or message the seller." : "Sold out. Every place is taken.") : "Booking opens when this listing is live."}</p>
            ) : myBooking ? (
              <BookedNote code={myBooking.code} done={t.done} />
            ) : user ? (
              desktop && (
                <>
                  {fewLeft && <p className="mb-3 text-sm font-medium text-gold">Only {left} left</p>}
                  <BookingPanel listing={l} user={user} left={left} onSubmitAttempt={() => track(l.id, "book_click")} />
                </>
              )
            ) : (
              <SignInToBook label={label} onClick={startBooking} />
            )}
            {official && (
              <>
                <div className="my-5 h-px bg-border" />
                <OfficialBooking listing={l} url={official} secondary onOpen={onOfficial} />
              </>
            )}
            {(official || l.bookingNote) && <BookingInfo listing={l} official={official} bookable free={free} className="mt-3" />}
          </div>
          )}
        </aside>
      </div>

      {/* Mobile: fixed action bar and booking sheet. */}
      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur lg:hidden">
        {!bookable ? (
          <div className="container py-3">
            {official ? (
              <div className="flex items-stretch gap-2">
                <VisitActions route={route} saved={!!saved.data} saving={saving} onSave={() => void toggleSave()} onDirections={onDirections} compact />
                <OfficialBooking listing={l} url={official} compact onOpen={onOfficial} />
              </div>
            ) : (
              <VisitActions route={route} saved={!!saved.data} saving={saving} onSave={() => void toggleSave()} onDirections={onDirections} />
            )}
          </div>
        ) : (
        <div className="container flex items-center justify-between gap-3 py-3">
          <div className="min-w-0 flex-1">{summary}</div>
          {official && (
            <Button asChild variant="outline" size="lg" className="shrink-0 px-3">
              <a href={official} target="_blank" rel="noopener noreferrer" onClick={onOfficial} aria-label={`${bookingLabel(l, false, bookingHost(official))} (opens in a new tab)`}>
                <ExternalLink aria-hidden="true" />
                <span className="hidden min-[400px]:inline">Official</span>
              </a>
            </Button>
          )}
          {myBooking ? (
            <Button asChild variant="outline" size="lg" className="shrink-0"><Link to="/account">Code {myBooking.code}</Link></Button>
          ) : (
            <Button variant="gold" size="lg" className="shrink-0" onClick={startBooking} disabled={!canBook}>{ended ? "Ended" : soldOut ? "Sold out" : label}</Button>
          )}
        </div>
        )}
      </div>
      {user && bookable && (
        <Sheet open={sheet} onOpenChange={(o) => { setSheet(o); if (!o) setBooked(false); }}>
          <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-2xl border-border bg-card pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <SheetHeader className="mb-4 text-left">
              <SheetTitle>{label}</SheetTitle>
              <SheetDescription className="line-clamp-1">{l.title}</SheetDescription>
            </SheetHeader>
            {fewLeft && !booked && <p className="mb-3 text-sm font-medium text-gold">Only {left} left</p>}
            <BookingPanel listing={l} user={user} left={left} onBooked={() => setBooked(true)} onClose={() => setSheet(false)} />
          </SheetContent>
        </Sheet>
      )}
    </Layout>
  );
}

/**
 * No operator: directions first, "Save for later" second. Stacked in the
 * desktop box; side by side in the phone bar, directions under the thumb.
 * secondary: an official booking link is the main action, so directions
 * step down to an outline button. compact: icon buttons beside that link in
 * the phone bar.
 */
function VisitActions({ route, saved, saving, onSave, onDirections, stacked, secondary, compact }: { route: string | null; saved: boolean; saving: boolean; onSave: () => void; onDirections: () => void; stacked?: boolean; secondary?: boolean; compact?: boolean }) {
  if (compact) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          className={cn("h-auto min-h-12 w-[4.25rem] shrink-0 flex-col gap-0.5 px-1 py-1 text-[11px] leading-none", saved && "border-gold/60 text-gold hover:text-gold")}
          onClick={onSave}
          disabled={saving}
          aria-label={saved ? "Saved for later" : "Save for later"}
          aria-pressed={saved}
        >
          <Bookmark className={cn(saved && "fill-current")} aria-hidden="true" />
          {saved ? "Saved" : "Save"}
        </Button>
        {route && (
          <Button asChild variant="outline" className="h-auto min-h-12 w-[4.25rem] shrink-0 flex-col gap-0.5 px-1 py-1 text-[11px] leading-none">
            <a href={route} target="_blank" rel="noopener noreferrer" onClick={onDirections} aria-label="Get directions (opens Google Maps)">
              <Navigation aria-hidden="true" />
              Directions
            </a>
          </Button>
        )}
      </>
    );
  }
  const go = route && (
    <Button asChild variant={secondary ? "outline" : "gold"} size="lg" className={stacked ? "w-full" : "min-w-0 flex-1 max-[400px]:px-3 max-[400px]:text-sm"}>
      <a href={route} target="_blank" rel="noopener noreferrer" onClick={onDirections}>
        <Navigation aria-hidden="true" /> Get directions
      </a>
    </Button>
  );
  const keep = (
    <Button
      type="button"
      variant="outline"
      size="lg"
      className={cn(stacked ? "w-full" : route ? "shrink-0 max-[400px]:px-3 max-[400px]:text-sm" : "w-full", saved && "border-gold/60 text-gold hover:text-gold")}
      onClick={onSave}
      disabled={saving}
    >
      <Bookmark className={cn(saved && "fill-current")} aria-hidden="true" />
      {saved ? "Saved" : "Save for later"}
    </Button>
  );
  return stacked ? <div className="flex flex-col gap-3">{go}{keep}</div> : <div className="flex gap-2 sm:gap-3">{keep}{go}</div>;
}

/**
 * The official page to book, buy tickets or register, always in a new tab.
 * Primary (gold) when Epiphany doesn't take the booking; secondary (outline)
 * under an operator's in-app booking. compact: the phone bar, label and host
 * stacked in one button.
 */
function OfficialBooking({ listing: l, url, secondary, compact, className, onOpen }: { listing: Listing; url: string; secondary?: boolean; compact?: boolean; className?: string; onOpen: () => void }) {
  const host = bookingHost(url);
  const label = secondary ? `Official site: ${host}` : bookingLabel(l, compact, host);
  const a11y = `${secondary ? `Official site: ${host}` : bookingLabel(l, false, host)} (opens in a new tab)`;
  if (compact) {
    return (
      <Button asChild variant="gold" size="lg" className={cn("h-auto min-h-11 min-w-0 flex-1 flex-col gap-0 py-1.5", className)}>
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label={a11y} onClick={onOpen}>
          <span className="inline-flex items-center gap-1.5">{label}<ExternalLink className="h-4 w-4" aria-hidden="true" /></span>
          <span className="max-w-full truncate text-xs font-normal opacity-80">{host}</span>
        </a>
      </Button>
    );
  }
  return (
    <div className={className}>
      <Button asChild variant={secondary ? "outline" : "gold"} size="lg" className="h-auto min-h-12 w-full whitespace-normal py-2 text-center">
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label={a11y} onClick={onOpen}>
          {label}
          <ExternalLink aria-hidden="true" />
        </a>
      </Button>
    </div>
  );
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

/**
 * The listing photo, capped in height so the title shows on the first screen
 * (16:10 on phones, at most 420px tall on desktop). Portrait and square
 * images (event posters, logos) are shown whole on a blurred copy of
 * themselves instead of being cropped. No photo: a short branded band.
 */
function Hero({ listing: l }: { listing: Listing }) {
  const [poster, setPoster] = useState(false);
  if (!l.image) return <ImagePlaceholder listing={l} className="h-24 w-full lg:rounded-2xl" />;
  const srcSet = l.imageSmall ? `${l.imageSmall} 640w, ${l.image} 1200w` : undefined;
  return (
    <div className="relative aspect-[16/10] w-full overflow-hidden bg-navy sm:aspect-[16/9] lg:aspect-auto lg:h-[420px] lg:rounded-2xl">
      {poster && (
        <img src={l.imageSmall || l.image} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl" />
      )}
      <img
        src={l.image}
        srcSet={srcSet}
        sizes={srcSet ? "(min-width: 1024px) 60vw, 100vw" : undefined}
        alt={l.title}
        decoding="async"
        {...{ fetchpriority: "high" }}
        onLoad={(e) => {
          const i = e.currentTarget;
          if (i.naturalHeight > 0 && i.naturalWidth / i.naturalHeight < 1.2) setPoster(true);
        }}
        className={cn("relative h-full w-full", poster ? "object-contain" : "object-cover")}
      />
    </div>
  );
}

/**
 * The booking note, shown once: in the desktop booking box, or in the page on
 * phones (where the box is the bottom bar). Says where booking happens.
 */
function BookingInfo({ listing: l, official, bookable, free, className }: { listing: Listing; official: string | null; bookable: boolean; free: boolean; className?: string }) {
  const host = bookingHost(official);
  const tail = bookable
    ? official && host
      ? `${l.type === "event" ? "Tickets are also sold" : "You can also book"} on ${host}.`
      : null
    : official && host
      ? `Booking happens on ${host}, not through Epiphany. Check the details there before you ${free ? "go" : "pay"}.`
      : l.type === "event"
        ? "No booking through Epiphany. Check the details with the organiser before you go."
        : `${l.title} doesn't take bookings through Epiphany. Check opening hours and prices with them before you go.`;
  if (!l.bookingNote && !tail) return null;
  return (
    <div className={cn("space-y-2 text-sm", className)}>
      {l.bookingNote && <p className="leading-relaxed text-foreground/90">{l.bookingNote}</p>}
      {tail && <p className="text-muted-foreground">{tail}</p>}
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
