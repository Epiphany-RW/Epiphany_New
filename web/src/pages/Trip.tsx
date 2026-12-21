import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowDown, ArrowUp, CalendarDays, Check, ChevronLeft, ChevronRight, Clock, Copy, Lightbulb, Link2, List, Loader2,
  Luggage, Map as MapIcon, MapPin, MessageCircle, Pencil, Share2, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Layout, PageHeader } from "@/components/Layout";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { ListingImage } from "@/components/ListingImage";
import { OsmMap, type MapPinData, type OsmMapHandle } from "@/components/OsmMap";
import { useConfirm } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMediaQuery, useStoreQuery, useUser } from "@/hooks/use-store";
import { KIGALI, TYPES } from "@/lib/constants";
import { todayKigali } from "@/lib/format";
import {
  addToTrip, discardGuestTrip, getMyTrip, guestTripWaiting, importGuestTrip, listListings, listMyBookings, listSaved,
  removeTripItem, saveTripDetails, setTripSharing, updateTripItem,
} from "@/lib/store";
import { TRIP_DEFAULT_TITLE, TRIP_MAX_DAYS } from "@/lib/store-core";
import { addDays, buildStops, daysBetween, defaultSlot, eventDays, eventStartText, fmtTripDay, fmtTripLongDay, sortDay, stopWarnings, type PlanStop } from "@/lib/trip";

/** Times every 15 minutes, "06:00" to "23:45", shown the same way as on the plan. */
const TIMES = Array.from({ length: 72 }, (_, i) => {
  const m = 6 * 60 + i * 15;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});
import type { Booking, Listing, Trip } from "@/lib/types";
import { cn } from "@/lib/utils";

const IDEAS = "ideas";

export default function TripPage() {
  const user = useUser();
  const trip = useStoreQuery(() => getMyTrip(), [user?.id]);
  const listings = useStoreQuery(() => listListings(), []);
  const bookings = useStoreQuery(() => (user ? listMyBookings(user.id) : Promise.resolve([])), [user?.id]);
  const saved = useStoreQuery(() => (user ? listSaved(user.id) : Promise.resolve([] as Listing[])), [user?.id]);
  const [tab, setTab] = useState("days");

  const loading = trip.loading || listings.loading || bookings.loading;
  const error = trip.error || listings.error || bookings.error;

  return (
    <Layout title="My trip">
      <PageHeader title="My trip" subtitle="Plan your days in Rwanda: events, places to visit and things to pick up." />
      <div className="container space-y-6 py-6 md:py-10">
        {user && guestTripWaiting() && <GuestTripOffer />}
        {loading ? (
          <TripSkeleton />
        ) : error ? (
          <LoadError message={error} onRetry={() => { trip.reload(); listings.reload(); bookings.reload(); }} />
        ) : (
          <Plan
            trip={trip.data ?? null}
            listings={listings.data ?? []}
            bookings={bookings.data ?? []}
            saved={saved.data ?? []}
            signedIn={!!user}
            tab={tab}
            setTab={setTab}
          />
        )}
      </div>
    </Layout>
  );
}

function TripSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading your trip">
      <div className="h-32 animate-pulse rounded-2xl bg-card" />
      <div className="h-48 animate-pulse rounded-2xl bg-card" />
    </div>
  );
}

/** Signed in with a plan still in this browser from before: offer to keep it. */
function GuestTripOffer() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await importGuestTrip();
      toast.success("Trip saved to your account");
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="guest-trip" className="rounded-2xl border border-gold/50 bg-gold/10 p-4 sm:p-5">
      <h2 id="guest-trip" className="font-semibold">You planned a trip before signing in</h2>
      <p className="mt-1 text-sm text-muted-foreground">It's only in this browser. Save it to your account to keep it on any device. Anything already in your account stays.</p>
      {error && <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="gold" onClick={save} disabled={busy}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          Save this trip to your account
        </Button>
        <Button type="button" variant="outline" onClick={() => { discardGuestTrip(); toast("Removed the plan from this browser"); }} disabled={busy}>
          No thanks
        </Button>
      </div>
    </section>
  );
}

interface PlanProps {
  trip: Trip | null;
  listings: Listing[];
  bookings: Booking[];
  saved: Listing[];
  signedIn: boolean;
  tab: string;
  setTab: (t: string) => void;
}

function Plan({ trip, listings, bookings, saved, signedIn, tab, setTab }: PlanProps) {
  const byId = useMemo(() => new Map(listings.map((l) => [l.id, l])), [listings]);
  const items = useMemo(() => trip?.items ?? [], [trip]);
  const stops = useMemo(() => buildStops(items, bookings, byId), [items, bookings, byId]);
  const range = daysBetween(trip?.startDate ?? null, trip?.endDate ?? null);
  // Trip days plus any other day something is on (shown with a note that it's outside the dates).
  const days = [...new Set([...range, ...stops.map((s) => s.day).filter((d): d is string => !!d)])].sort();
  const ideas = stops.filter((s) => !s.day);
  const inTrip = new Set(items.map((i) => i.listingId));
  const savedIdeas = saved.filter((l) => !inTrip.has(l.id));
  const empty = !items.length && !stops.length && !range.length;
  const dates = { startDate: trip?.startDate ?? null, endDate: trip?.endDate ?? null };
  // Phones and tablets: ideas above the days, so what's still to schedule isn't at the very bottom.
  const wide = useMediaQuery("(min-width: 1024px)");
  const ideasTray = <IdeasTray ideas={ideas} saved={savedIdeas} days={days} dates={dates} />;

  const jumpTo = (day: string) => {
    setTab("days");
    requestAnimationFrame(() => {
      const el = document.getElementById(`day-${day}`);
      el?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      el?.focus({ preventScroll: true });
    });
  };

  return (
    <>
      <TripDates trip={trip} />
      {empty && !savedIdeas.length ? (
        <EmptyState
          icon={Luggage}
          title="Nothing planned yet"
          action={<Button asChild variant="gold"><Link to="/explore">Find things to do</Link></Button>}
        >
          Add events, places and things to buy with "Add to my trip" on any listing. Bookings you make show here on their day.
        </EmptyState>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          {!wide && ideasTray}
          <Tabs value={tab} onValueChange={setTab} className="min-w-0">
            <TabsList aria-label="How to show your trip">
              <TabsTrigger value="days"><List className="mr-1.5 h-4 w-4" aria-hidden="true" />Day by day</TabsTrigger>
              <TabsTrigger value="calendar"><CalendarDays className="mr-1.5 h-4 w-4" aria-hidden="true" />Month</TabsTrigger>
            </TabsList>
            <TabsContent value="days" className="mt-4 space-y-4">
              {days.length > 0 && <p className="text-xs text-muted-foreground">All times are Kigali time.</p>}
              {days.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-border p-5 text-sm text-muted-foreground">
                  Set your arrival and departure above to get a card for each day, then add your ideas to them.
                </p>
              ) : (
                days.map((d) => (
                  <DayCard key={d} day={d} stops={sortDay(stops.filter((s) => s.day === d))} days={days} dates={dates} outside={!!range.length && !range.includes(d)} />
                ))
              )}
            </TabsContent>
            <TabsContent value="calendar" className="mt-4">
              <MonthView days={days} range={range} stops={stops} onPick={jumpTo} />
            </TabsContent>
          </Tabs>
          <aside className="space-y-6 lg:sticky lg:top-20">
            {wide && ideasTray}
            <SharePlan trip={trip} signedIn={signedIn} />
          </aside>
        </div>
      )}
    </>
  );
}

/* ── Dates ──────────────────────────────────────────────────────────────── */

function TripDates({ trip }: { trip: Trip | null }) {
  const id = useId();
  const [start, setStart] = useState(trip?.startDate ?? "");
  const [end, setEnd] = useState(trip?.endDate ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setStart(trip?.startDate ?? "");
    setEnd(trip?.endDate ?? "");
  }, [trip?.startDate, trip?.endDate]);
  const changed = start !== (trip?.startDate ?? "") || end !== (trip?.endDate ?? "");
  const saved = !!(trip?.startDate && trip.endDate);
  // Dates already set: one line with "Change dates"; the form opens on request.
  const [editing, setEditing] = useState(!saved);
  useEffect(() => {
    if (!saved) setEditing(true);
  }, [saved]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if ((start && !end) || (!start && end)) return setError("Choose both your arrival and departure, or clear both.");
    setBusy(true);
    try {
      await saveTripDetails({ title: trip?.title ?? TRIP_DEFAULT_TITLE, startDate: start || null, endDate: end || null });
      toast.success(start ? "Trip dates saved" : "Trip dates cleared");
      if (start) setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (saved && !editing) {
    return (
      <section aria-labelledby={`${id}-h`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl border border-border bg-card px-4 py-2 sm:px-5">
        <h2 id={`${id}-h`} className="flex items-center gap-2 font-semibold">
          <CalendarDays className="h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
          <span>
            {fmtTripDay(trip!.startDate!)} to {fmtTripDay(trip!.endDate!)}
            <span className="font-normal text-muted-foreground">, {daysBetween(trip!.startDate, trip!.endDate).length} days</span>
          </span>
        </h2>
        <Button type="button" variant="ghost" className="-mr-2 px-3 text-gold hover:text-gold max-sm:-ml-3" onClick={() => setEditing(true)} aria-expanded={false}>
          <Pencil aria-hidden="true" />
          Change dates
        </Button>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-4 sm:p-5" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="font-semibold">When are you in Rwanda?</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-[14rem_14rem_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-start`}>Arrival</Label>
          <Input id={`${id}-start`} type="date" value={start} onChange={(e) => { setStart(e.target.value); if (e.target.value && (!end || end < e.target.value)) setEnd(e.target.value); }} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-end`}>Departure</Label>
          <Input id={`${id}-end`} type="date" value={end} min={start || undefined} max={start ? addDays(start, TRIP_MAX_DAYS - 1) : undefined} onChange={(e) => setEnd(e.target.value)} />
        </div>
        <div className="flex gap-2">
          {changed && (
            <Button type="submit" variant="gold" className="h-11" disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Save dates
            </Button>
          )}
          {saved && (
            <Button type="button" variant="ghost" className="h-11" onClick={() => { setStart(trip?.startDate ?? ""); setEnd(trip?.endDate ?? ""); setError(null); setEditing(false); }}>
              Cancel
            </Button>
          )}
        </div>
      </div>
      {error && <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
    </form>
  );
}

/* ── One day ────────────────────────────────────────────────────────────── */

function DayCard({ day, stops, days, dates, outside }: { day: string; stops: PlanStop[]; days: string[]; dates: { startDate: string | null; endDate: string | null }; outside: boolean }) {
  const [showMap, setShowMap] = useState(false);
  const map = useRef<OsmMapHandle>(null);
  const pins: MapPinData[] = stops
    .filter((s) => s.listing?.location?.lat != null && s.listing.location.lng != null)
    .map((s) => ({ id: s.key, lat: s.listing!.location!.lat!, lng: s.listing!.location!.lng!, type: s.listing!.type, title: s.listing!.title }));
  const today = day === todayKigali();
  const pinKey = pins.map((p) => p.id).join(",");
  // Frame every stop when the map opens (and when the stops change).
  useEffect(() => {
    if (showMap && pins.length > 1) map.current?.fit(pins, 15);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showMap, pinKey]);
  return (
    <section id={`day-${day}`} tabIndex={-1} aria-labelledby={`h-${day}`} className="scroll-mt-24 rounded-2xl border border-border bg-card p-4 outline-none sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`h-${day}`} className="text-lg font-bold">
          {fmtTripLongDay(day)}
          {today && <span className="ml-2 rounded-full bg-gold px-2 py-0.5 text-xs font-semibold text-gold-foreground">Today</span>}
        </h3>
        {pins.length > 0 && (
          <Button type="button" variant="ghost" size="sm" className="min-h-11 max-sm:-ml-3" aria-expanded={showMap} onClick={() => setShowMap((m) => !m)}>
            <MapIcon aria-hidden="true" /> {showMap ? "Hide map" : "Show map"}
          </Button>
        )}
      </div>
      {outside && <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">Outside your trip dates.</p>}
      {showMap && pins.length > 0 && (
        <OsmMap
          center={pins[0] ?? KIGALI}
          zoom={pins.length === 1 ? 14 : 12}
          pins={pins}
          className="mt-3 h-56 rounded-xl sm:h-72"
          label={`Map of ${fmtTripDay(day)}`}
          scrollFriendly
          ref={map}
        />
      )}
      {stops.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Nothing planned. Add something from your ideas.</p>
      ) : (
        <ol className="mt-3 space-y-3">
          {stops.map((s, i) => (
            <Stop key={s.key} stop={s} dayStops={stops} days={days} dates={dates} index={i} count={stops.length} neighbours={[stops[i - 1], stops[i + 1]]} />
          ))}
        </ol>
      )}
    </section>
  );
}

function Stop({ stop: s, dayStops, days, dates, index, count, neighbours }: {
  stop: PlanStop; dayStops: PlanStop[]; days: string[]; dates: { startDate: string | null; endDate: string | null }; index: number; count: number; neighbours: [PlanStop | undefined, PlanStop | undefined];
}) {
  const id = useId();
  const { confirm, dialog } = useConfirm();
  const l = s.listing;
  const it = s.item;
  const warnings = stopWarnings(s, dayStops, dates);
  const [editing, setEditing] = useState(false);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
  };
  const move = (to: string) => it && run(() => updateTripItem(it.id, { day: to === IDEAS ? null : to, startTime: to === IDEAS ? null : it.startTime }), to === IDEAS ? "Moved to ideas" : `Moved to ${fmtTripDay(to)}`);
  // Swap places with a neighbour (only between untimed trip items: timed ones sort by time).
  // Renumbers the day's items 0, 1, 2... so equal positions can't get stuck.
  const swap = (other: PlanStop | undefined) => {
    if (!it || !other?.item) return;
    const order = dayStops.filter((x) => x.item).map((x) => x.item!);
    const i = order.findIndex((x) => x.id === it.id);
    const j = order.findIndex((x) => x.id === other.item!.id);
    [order[i], order[j]] = [order[j], order[i]];
    void run(async () => {
      for (const [n, x] of order.entries()) if (x.position !== n) await updateTripItem(x.id, { position: n });
    });
  };
  const canSwap = (o: PlanStop | undefined) => !!it && !!o?.item && !s.time && !o.time;
  const saveTime = (time: string) => {
    if (!it || (time || null) === it.startTime) return;
    void run(() => updateTripItem(it.id, { startTime: time || null }));
  };
  const times = it?.startTime && !TIMES.includes(it.startTime) ? [...TIMES, it.startTime].sort() : TIMES;

  return (
    <li className="rounded-xl border border-border bg-background/40 p-3">
      {dialog}
      <div className="flex gap-3">
        {l ? (
          <Link to={`/listing/${encodeURIComponent(l.id)}`} className="block h-16 w-16 shrink-0 overflow-hidden rounded-lg sm:h-20 sm:w-20" tabIndex={-1} aria-hidden="true">
            <ListingImage listing={l} sizes="80px" className="h-full w-full" alt="" />
          </Link>
        ) : (
          <div className="h-16 w-16 shrink-0 rounded-lg bg-secondary sm:h-20 sm:w-20" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          {l ? (
            <Link to={`/listing/${encodeURIComponent(l.id)}`} className="inline-flex min-h-11 items-center font-semibold leading-snug hover:underline">{l.title}</Link>
          ) : (
            <p className="font-semibold leading-snug">{s.booking?.title ?? "No longer on Epiphany"}</p>
          )}
          <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
            {(l || s.booking) && <li>{TYPES[(l ?? s.booking)!.type].label}</li>}
            {s.time && <li className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{s.time}</li>}
            {!s.time && l?.type === "event" && eventStartText(l) && <li className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" />Starts {eventStartText(l)}</li>}
            {l?.location?.name && <li className="flex min-w-0 items-center gap-1"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{l.location.name}</span></li>}
            {l?.type === "place" && l.hours && <li>Open {l.hours}</li>}
          </ul>
          {s.booking && (
            <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-primary dark:bg-success/30 dark:text-foreground">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Booked, code {s.booking.code}
            </p>
          )}
          {!l && it && <p className="mt-1 text-sm text-muted-foreground">This listing was taken down or has ended. You can remove it.</p>}
          {warnings.map((w) => (
            <p key={w} className="mt-1.5 flex gap-1.5 text-sm text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{w}
            </p>
          ))}
        </div>
      </div>

      {it && !editing ? (
        <div className="mt-2 flex justify-end">
          <Button type="button" variant="ghost" size="sm" className="min-h-11 text-muted-foreground" aria-expanded={false} onClick={() => setEditing(true)}>
            <Pencil aria-hidden="true" />
            Edit<span className="sr-only"> {l?.title ?? "this stop"}</span>
          </Button>
        </div>
      ) : it ? (
        <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3">
          <div className="space-y-1">
            <Label htmlFor={`${id}-time`} className="block text-xs">Time</Label>
            <select
              id={`${id}-time`}
              value={it.startTime ?? ""}
              onChange={(e) => saveTime(e.target.value)}
              className="h-11 w-28 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            >
              <option value="">No time</option>
              {times.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor={`${id}-move`} className="block text-xs">Move to</Label>
            <DaySelect id={`${id}-move`} value={s.day ?? IDEAS} days={days} onChange={(v) => v !== (s.day ?? IDEAS) && move(v)} />
          </div>
          <div className="flex gap-1 max-sm:w-full">
            <Button type="button" variant="outline" size="icon" className="h-11 w-11" disabled={index === 0 || !canSwap(neighbours[0])} onClick={() => swap(neighbours[0])} aria-label={`Move ${l?.title ?? "this"} up`}>
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button type="button" variant="outline" size="icon" className="h-11 w-11" disabled={index === count - 1 || !canSwap(neighbours[1])} onClick={() => swap(neighbours[1])} aria-label={`Move ${l?.title ?? "this"} down`}>
              <ArrowDown aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-11 w-11 text-red-700 hover:text-red-800 dark:text-red-300 dark:hover:text-red-200"
              aria-label={`Remove ${l?.title ?? "this"} from your trip`}
              onClick={() =>
                confirm({
                  title: "Remove from your trip?",
                  body: s.booking ? "Your booking stays. It will still show on its day." : `${l?.title ?? "This"} comes off your plan. You can add it again any time.`,
                  confirmLabel: "Remove",
                  destructive: true,
                  onConfirm: () => removeTripItem(it.id),
                  success: "Removed from your trip",
                })
              }
            >
              <Trash2 aria-hidden="true" />
            </Button>
            <Button type="button" variant="secondary" className="h-11 px-4 max-sm:ml-auto" aria-expanded onClick={() => setEditing(false)}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">Added from your bookings. Manage it in Account.</p>
      )}
    </li>
  );
}

function DaySelect({ id, value, days, onChange, includeIdeas = true, placeholder }: { id: string; value: string; days: string[]; onChange: (v: string) => void; includeIdeas?: boolean; placeholder?: string }) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
    >
      {placeholder && <option value="" disabled>{placeholder}</option>}
      {includeIdeas && <option value={IDEAS}>Ideas (not scheduled)</option>}
      {days.map((d) => <option key={d} value={d}>{fmtTripDay(d)}</option>)}
    </select>
  );
}

/* ── Ideas ──────────────────────────────────────────────────────────────── */

function IdeasTray({ ideas, saved, days, dates }: { ideas: PlanStop[]; saved: Listing[]; days: string[]; dates: { startDate: string | null; endDate: string | null } }) {
  return (
    <section aria-labelledby="ideas" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 id="ideas" className="flex items-center gap-2 font-semibold">
        <Lightbulb className="h-5 w-5 text-gold" aria-hidden="true" />
        Ideas
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Not on a day yet, including places you saved for later. Choose a day for each when you're ready.</p>
      {ideas.length === 0 && saved.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Nothing here. Use "Add to my trip" on a listing, or <Link to="/explore" className="font-medium text-gold hover:underline">explore</Link>.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {ideas.map((s) => <Idea key={s.key} listing={s.listing} title={s.listing?.title ?? "No longer on Epiphany"} itemId={s.item!.id} days={days} dates={dates} />)}
          {saved.map((l) => <Idea key={`saved-${l.id}`} listing={l} title={l.title} itemId={null} days={days} dates={dates} savedOnly />)}
        </ul>
      )}
    </section>
  );
}

function Idea({ listing: l, title, itemId, days, dates, savedOnly }: { listing: Listing | null; title: string; itemId: string | null; days: string[]; dates: { startDate: string | null; endDate: string | null }; savedOnly?: boolean }) {
  const id = useId();
  const ev = l ? eventDays(l) : null;
  // Offer the event's own days even when they're outside the trip.
  const choices = [...new Set([...days, ...(ev ? daysBetween(ev.first, ev.last).slice(0, 14) : [])])].sort();
  const outside = ev && dates.startDate && dates.endDate && (ev.last < dates.startDate || ev.first > dates.endDate);
  const add = async (day: string) => {
    if (!day) return;
    try {
      if (itemId) await updateTripItem(itemId, { day });
      else if (l) await addToTrip(l.id, day, day === defaultSlot(l).day ? defaultSlot(l).time : null);
      toast.success(`Added to ${fmtTripDay(day)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
  };
  const remove = async () => {
    if (!itemId) return;
    try {
      await removeTripItem(itemId);
      toast.success("Removed from your ideas");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
  };
  return (
    <li className="rounded-xl border border-border bg-background/40 p-3">
      <div className="flex items-start gap-2">
        {l ? <Link to={`/listing/${encodeURIComponent(l.id)}`} className="flex min-h-11 min-w-0 flex-1 items-center text-sm font-semibold leading-snug hover:underline">{title}</Link> : <p className="min-w-0 flex-1 text-sm font-semibold">{title}</p>}
        {itemId && (
          <button type="button" onClick={remove} className="-m-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-red-700 dark:hover:text-red-300" aria-label={`Remove ${title} from your ideas`}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {l ? TYPES[l.type].label : ""}
        {savedOnly && " · Saved"}
        {ev && ` · ${ev.first === ev.last ? fmtTripDay(ev.first) : `${fmtTripDay(ev.first)} to ${fmtTripDay(ev.last)}`}`}
      </p>
      {outside && <p className="mt-1 flex gap-1 text-xs text-amber-800 dark:text-amber-300"><AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />Outside your trip dates.</p>}
      {l && (choices.length > 0 ? (
        <div className="mt-2">
          <Label htmlFor={`${id}-day`} className="sr-only">Add {title} to a day</Label>
          <DaySelect id={`${id}-day`} value="" days={choices} includeIdeas={false} placeholder="Add to day..." onChange={(d) => void add(d)} />
        </div>
      ) : (
        !savedOnly ? null : (
          <Button type="button" variant="outline" size="sm" className="mt-2 min-h-11 w-full" onClick={() => void addToTrip(l.id, null).then(() => toast.success("Added to your ideas"), (e: unknown) => toast.error(e instanceof Error ? e.message : "That didn't work."))}>
            Add to my ideas
          </Button>
        )
      ))}
    </li>
  );
}

/* ── Month view ─────────────────────────────────────────────────────────── */

function MonthView({ days, range, stops, onPick }: { days: string[]; range: string[]; stops: PlanStop[]; onPick: (d: string) => void }) {
  const first = days[0] ?? todayKigali();
  const [month, setMonth] = useState(first.slice(0, 7));
  const [y, m] = month.split("-").map(Number);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  };
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  // Monday first.
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  const label = `${new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)))} ${y}`;
  const count = (d: string) => stops.filter((s) => s.day === d).length;

  return (
    <section aria-labelledby="month-h" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="outline" size="icon" className="h-11 w-11" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft aria-hidden="true" /></Button>
        <h3 id="month-h" className="text-lg font-bold" aria-live="polite">{label}</h3>
        <Button type="button" variant="outline" size="icon" className="h-11 w-11" onClick={() => shift(1)} aria-label="Next month"><ChevronRight aria-hidden="true" /></Button>
      </div>
      <table className="mt-3 w-full table-fixed border-separate border-spacing-1 text-center text-sm">
        <caption className="sr-only">{label}. Days with plans are buttons that open that day.</caption>
        <thead>
          <tr>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <th key={d} scope="col" className="pb-1 text-xs font-medium text-muted-foreground"><abbr title={d} className="no-underline">{d.slice(0, 2)}</abbr></th>)}</tr>
        </thead>
        <tbody>
          {Array.from({ length: Math.ceil(cells.length / 7) }, (_, r) => (
            <tr key={r}>
              {cells.slice(r * 7, r * 7 + 7).concat(Array(Math.max(0, 7 - cells.slice(r * 7, r * 7 + 7).length)).fill(null)).map((d, i) => {
                if (!d) return <td key={i} />;
                const n = count(d);
                const inTrip = range.includes(d);
                const dayNum = Number(d.slice(8));
                const isToday = d === todayKigali();
                const cls = cn(
                  "flex h-12 w-full flex-col items-center justify-center rounded-lg sm:h-14",
                  inTrip ? "bg-primary/15 font-semibold" : "text-muted-foreground",
                );
                // Today: a gold dot under the number (rings are for keyboard focus only).
                const num = (
                  <span className={cn("relative", isToday && "font-bold text-foreground after:absolute after:-bottom-1.5 after:left-1/2 after:h-1.5 after:w-1.5 after:-translate-x-1/2 after:rounded-full after:bg-[hsl(var(--gold-ink))]")}>
                    {dayNum}
                    {isToday && <span className="sr-only"> (today)</span>}
                  </span>
                );
                return (
                  <td key={i}>
                    {n > 0 || inTrip ? (
                      <button type="button" onClick={() => onPick(d)} className={cn(cls, "hover:bg-primary/25")} aria-label={`${fmtTripLongDay(d)}${isToday ? ", today" : ""}: ${n ? `${n} planned` : "nothing planned"}`}>
                        {num}
                        {n > 0 && <span className={cn("rounded-full bg-gold px-1.5 text-[10px] font-bold leading-4 text-gold-foreground", isToday ? "mt-2" : "mt-0.5")}>{n}</span>}
                      </button>
                    ) : (
                      <span className={cls}>{num}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted-foreground">Shaded: your trip. Numbers: how many things are planned. Gold dot: today. All times are Kigali time.</p>
    </section>
  );
}

/* ── Sharing ────────────────────────────────────────────────────────────── */

function SharePlan({ trip, signedIn }: { trip: Trip | null; signedIn: boolean }) {
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const url = trip?.shareToken ? `${window.location.origin}/trip/shared/${trip.shareToken}` : null;

  const start = async () => {
    setBusy(true);
    try {
      await setTripSharing(true);
      toast.success("Sharing is on. Copy the link to send it.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const [showLink, setShowLink] = useState(false);
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      setShowLink(true);
      toast.error("Couldn't copy. Select the link and copy it.");
    }
  };
  // The phone's own share sheet (WhatsApp and the rest) when there is one; otherwise copy.
  const shareLink = async () => {
    if (!url) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: trip?.title || "My trip", url });
      } catch {
        /* closed the share sheet */
      }
      return;
    }
    await copy();
  };

  return (
    <section aria-labelledby="share-h" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      {dialog}
      <h2 id="share-h" className="flex items-center gap-2 font-semibold"><Share2 className="h-5 w-5 text-gold" aria-hidden="true" />Share plan</h2>
      {!signedIn ? (
        <p className="mt-1 text-sm text-muted-foreground">
          <Link to="/login?next=/trip" className="font-medium text-gold hover:underline">Sign in</Link> to save your trip and share a read-only link with friends or family.
        </p>
      ) : url ? (
        <>
          <p className="mt-1 text-sm text-muted-foreground">Anyone with this link can see your plan, but not change it. Booking codes aren't shown.</p>
          <div className="mt-3 grid gap-2">
            <Button type="button" variant="gold" onClick={() => void shareLink()}><Share2 aria-hidden="true" />Share link</Button>
            <Button asChild variant="outline">
              <a href={`https://wa.me/?text=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer">
                <MessageCircle aria-hidden="true" />Send on WhatsApp
              </a>
            </Button>
          </div>
          {showLink && (
            <div id="share-url-box" className="mt-2 flex gap-2">
              <label htmlFor="share-url" className="sr-only">Share link</label>
              <Input id="share-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="h-11 min-w-0 flex-1 text-xs" />
              <Button type="button" variant="outline" className="h-11" onClick={copy}><Copy aria-hidden="true" />Copy</Button>
            </div>
          )}
          <div className="mt-2 flex items-center justify-between gap-2">
          <Button type="button" variant="ghost" className="-ml-2 min-h-11 px-2" aria-expanded={showLink} aria-controls="share-url-box" onClick={() => setShowLink((v) => !v)}>
            <Link2 aria-hidden="true" />{showLink ? "Hide link" : "Show link"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="-mr-2 min-h-11 px-2 text-red-700 hover:text-red-800 dark:text-red-300 dark:hover:text-red-200"
            onClick={() =>
              confirm({
                title: "Stop sharing?",
                body: "The link stops working straight away. If you share again later, you'll get a new link.",
                confirmLabel: "Stop sharing",
                destructive: true,
                onConfirm: async () => {
                  await setTripSharing(false);
                },
                success: "Sharing stopped",
              })
            }
          >
            Stop sharing
          </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted-foreground">Make a read-only link to your plan for friends or family.</p>
          <Button type="button" variant="outline" className="mt-3 min-h-11" onClick={start} disabled={busy || !trip}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Link2 aria-hidden="true" />}
            Share plan
          </Button>
          {!trip && <p className="mt-2 text-xs text-muted-foreground">Add something to your trip first.</p>}
        </>
      )}
    </section>
  );
}

