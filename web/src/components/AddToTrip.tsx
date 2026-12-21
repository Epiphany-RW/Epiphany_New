import { useEffect, useId, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { CalendarPlus, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStoreQuery, useStoreVersion, useUser } from "@/hooks/use-store";
import { todayKigali } from "@/lib/format";
import { addToTrip, getMyTrip } from "@/lib/store";
import { daysBetween, defaultSlot, eventDays, fmtTripDay } from "@/lib/trip";
import type { Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

const IDEAS = "ideas";
const OTHER = "other";

/** Choose a day of the trip (or "Ideas") for a listing. Events start on their own date. */
export function AddToTripDialog({ listing: l, open, onOpenChange }: { listing: Listing; open: boolean; onOpenChange: (o: boolean) => void }) {
  const id = useId();
  const user = useUser();
  const navigate = useNavigate();
  const trip = useStoreQuery(() => (open ? getMyTrip() : Promise.resolve(null)), [open]);
  const slot = defaultSlot(l);
  const ev = eventDays(l);
  const tripDays = daysBetween(trip.data?.startDate ?? null, trip.data?.endDate ?? null);
  const eventOnly = ev ? daysBetween(ev.first, ev.last).filter((d) => !tripDays.includes(d)).slice(0, 14) : [];
  const [choice, setChoice] = useState<string>(IDEAS);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picked = choice === IDEAS ? null : choice === OTHER ? other || null : choice;
  const outside = !!picked && tripDays.length > 0 && !tripDays.includes(picked);
  const range = tripDays.length ? `${shortDay(tripDays[0])} to ${shortDay(tripDays[tripDays.length - 1])}` : "";

  // Reset the choice each time the dialog opens: the event's day, else the ideas tray.
  useEffect(() => {
    if (!open) return;
    setChoice(slot.day ?? IDEAS);
    setOther("");
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, l.id]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const day = choice === IDEAS ? null : choice === OTHER ? other || null : choice;
    if (choice === OTHER && !day) return setError("Choose a date, or pick Ideas.");
    setBusy(true);
    try {
      const time = day && day === slot.day ? slot.time : null;
      const r = await addToTrip(l.id, day, time);
      onOpenChange(false);
      const where = day ? fmtTripDay(day) : "your ideas";
      toast.success(r === "already" ? `Already in your trip on ${where}` : r === "moved" ? `Moved to ${where}` : `Added to ${where}`, {
        description: user ? undefined : "Kept in this browser. Sign in to save it to your account.",
        action: { label: "See my trip", onClick: () => navigate("/trip") },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-md border-border bg-card">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader className="text-left">
            <DialogTitle>Add to my trip</DialogTitle>
            <DialogDescription className="line-clamp-2">{l.title}</DialogDescription>
          </DialogHeader>
          {trip.loading ? (
            <Loader2 className="h-5 w-5 animate-spin text-gold" aria-label="Loading your trip" />
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-day`}>When</Label>
              <select
                id={`${id}-day`}
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
                className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
              >
                <option value={IDEAS}>Ideas (not scheduled yet)</option>
                {tripDays.length > 0 && (
                  <optgroup label="Your trip">
                    {tripDays.map((d) => (
                      <option key={d} value={d}>{fmtTripDay(d)}{ev && d >= ev.first && d <= ev.last ? " (event day)" : ""}</option>
                    ))}
                  </optgroup>
                )}
                {eventOnly.length > 0 && (
                  <optgroup label={tripDays.length ? "Event days outside your trip" : "Event days"}>
                    {eventOnly.map((d) => <option key={d} value={d}>{fmtTripDay(d)}</option>)}
                  </optgroup>
                )}
                <option value={OTHER}>Another day...</option>
              </select>
              {!tripDays.length && <p className="text-xs text-muted-foreground">Set your arrival and departure on the trip page to pick from your days.</p>}
              {outside && choice !== OTHER && <p className="text-sm text-muted-foreground" aria-live="polite">Outside your trip dates ({range})</p>}
            </div>
          )}
          {choice === OTHER && (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-other`}>Date</Label>
              <Input id={`${id}-other`} type="date" min={todayKigali()} value={other} onChange={(e) => setOther(e.target.value)} />
              {outside && <p className="text-sm text-muted-foreground" aria-live="polite">Outside your trip dates ({range})</p>}
            </div>
          )}
          {error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" variant="gold" disabled={busy || trip.loading}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Add to my trip
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "26 Dec" for a Kigali date. */
const shortDay = (day: string) => fmtTripDay(day).replace(/^\w+,?\s+/, "");

/*
 * Which listings are in the trip, for the "In trip" state on cards. One read
 * per store change, shared by every card on the page.
 */
let tripIdsCache: { v: number; p: Promise<Set<string>> } | null = null;
function tripIds(v: number): Promise<Set<string>> {
  if (!tripIdsCache || tripIdsCache.v !== v) {
    tripIdsCache = { v, p: getMyTrip().then((t) => new Set((t?.items ?? []).map((i) => i.listingId)), () => new Set<string>()) };
  }
  return tripIdsCache.p;
}
export function useInTrip(listingId: string): boolean {
  const v = useStoreVersion();
  const [ids, setIds] = useState<Set<string> | null>(null);
  useEffect(() => {
    let alive = true;
    void tripIds(v).then((s) => alive && setIds(s));
    return () => {
      alive = false;
    };
  }, [v]);
  return !!ids?.has(listingId);
}

/**
 * Labelled "Trip" pill for card photos; gold "In trip" once the listing is in
 * the plan. stacked: icon over a small label, for compact list rows.
 * roundOnPhone: just the icon in a circle on phones, where the card's photo is
 * too small to have a pill across it.
 */
export function AddToTripButton({ listing, className, stacked, roundOnPhone }: { listing: Listing; className?: string; stacked?: boolean; roundOnPhone?: boolean }) {
  const [open, setOpen] = useState(false);
  const inTrip = useInTrip(listing.id);
  const user = useUser();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  // Trip plans need an account: signed out, the button goes to sign-in and back here.
  const onClick = () => (user ? setOpen(true) : navigate(`/login?next=${encodeURIComponent(pathname + search)}&trip=1`));
  return (
    <>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          stacked
            ? "inline-flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-xl border text-[11px] font-semibold leading-none transition-colors max-[359px]:h-11 max-[359px]:w-11"
            : "inline-flex h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold shadow backdrop-blur transition-colors",
          roundOnPhone && "max-sm:w-11 max-sm:justify-center max-sm:px-0",
          inTrip
            ? "border-transparent bg-gold text-gold-foreground hover:bg-gold/90"
            : stacked
              ? "border-border bg-background text-foreground hover:bg-secondary"
              : "bg-background/90 text-foreground hover:bg-background",
          className,
        )}
        aria-label={inTrip ? `In trip: ${listing.title}. Change its day` : `Add ${listing.title} to my trip`}
      >
        {inTrip ? <Check className="h-4 w-4" aria-hidden="true" /> : <CalendarPlus className="h-4 w-4" aria-hidden="true" />}
        <span className={cn(roundOnPhone && "max-sm:hidden", stacked && "max-[359px]:hidden")}>{inTrip ? "In trip" : "Trip"}</span>
      </button>
      {open && <AddToTripDialog listing={listing} open={open} onOpenChange={setOpen} />}
    </>
  );
}
