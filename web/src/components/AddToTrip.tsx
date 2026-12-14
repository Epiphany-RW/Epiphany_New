import { useEffect, useId, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStoreQuery, useUser } from "@/hooks/use-store";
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
            </div>
          )}
          {choice === OTHER && (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-other`}>Date</Label>
              <Input id={`${id}-other`} type="date" min={todayKigali()} value={other} onChange={(e) => setOther(e.target.value)} />
            </div>
          )}
          {error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" variant="gold" disabled={busy || trip.loading}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Add to trip
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Round "Add to my trip" button for cards. */
export function AddToTripButton({ listing, className }: { listing: Listing; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("inline-flex h-11 w-11 items-center justify-center rounded-full bg-background/90 text-foreground shadow backdrop-blur hover:text-gold", className)}
        aria-label={`Add ${listing.title} to my trip`}
        title="Add to my trip"
      >
        <CalendarPlus className="h-5 w-5" aria-hidden="true" />
      </button>
      {open && <AddToTripDialog listing={listing} open={open} onOpenChange={setOpen} />}
    </>
  );
}
