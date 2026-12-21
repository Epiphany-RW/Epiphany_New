import { useId, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Copy, ExternalLink, Loader2, MessageCircle, Minus, Navigation, Plus, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TYPES } from "@/lib/constants";
import { fmtRwf, todayKigali } from "@/lib/format";
import { track } from "@/lib/analytics";
import { createBooking } from "@/lib/store";
import type { Booking, Listing, User } from "@/lib/types";
import { cn } from "@/lib/utils";

export function actionLabel(l: Listing) {
  if (l.type === "event") return l.price && l.price > 0 ? "Get tickets" : "Register";
  if (l.type === "place") return "Plan a visit";
  return "Order";
}

export const mapsUrl = (l: Listing) =>
  l.location?.lat != null ? `https://www.google.com/maps/search/?api=1&query=${l.location.lat},${l.location.lng}` : null;

/** Google Maps turn-by-turn directions from wherever the person is now. */
export const directionsUrl = (l: Listing) =>
  l.location?.lat != null && l.location.lng != null
    ? `https://www.google.com/maps/dir/?api=1&destination=${l.location.lat},${l.location.lng}`
    : null;

export const waUrl = (num: string, text: string) => `https://wa.me/${num}?text=${encodeURIComponent(text)}`;

interface Props {
  listing: Listing;
  user: User;
  onClose?: () => void;
  /** Places or items still available, when known (0011). */
  left?: number | null;
  /** Called when the person presses the book button (analytics). */
  onSubmitAttempt?: () => void;
  /** Called once the booking is made and its code is showing. */
  onBooked?: () => void;
}

/** The register / plan / order form, then the confirmation with code, MoMo and WhatsApp. */
export function BookingPanel({ listing: l, user, onClose, left, onSubmitAttempt, onBooked }: Props) {
  const id = useId();
  const [name, setName] = useState(user.name);
  const [qty, setQty] = useState(1);
  const [day, setDay] = useState("");
  const [fulfilment, setFulfilment] = useState<"delivery" | "pickup" | null>(l.type === "item" ? (l.pickup ? "pickup" : l.delivery ? "delivery" : null) : null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Booking | null>(null);

  // left: what's still available after other bookings (capacity or stock minus booked), when known.
  const max = Math.max(1, Math.min(20, left ?? 20, l.type === "item" ? l.stock ?? 20 : l.type === "event" ? l.capacity ?? 20 : 20));
  const unit = l.price && l.price > 0 ? l.price : 0;
  const total = unit * qty;
  const today = todayKigali();
  const t = TYPES[l.type];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    onSubmitAttempt?.();
    setError(null);
    if (!name.trim()) return setError("Enter your name.");
    if (l.type === "place" && !day) return setError("Choose the day you plan to visit.");
    if (l.type === "item" && fulfilment === "delivery" && note.trim().length < 5) return setError("Enter the delivery address or area.");
    setBusy(true);
    try {
      const b = await createBooking({
        userId: user.id, listingId: l.id, title: l.title, type: l.type, name: name.trim(), qty,
        day: day || null, fulfilment, note: note.trim(), total: unit ? total : null,
      });
      setDone(b);
      onBooked?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const op = l.operator;
    const copy = () => {
      navigator.clipboard?.writeText(done.code).then(() => toast.success("Code copied"), () => toast.error("Couldn't copy. Write it down instead."));
    };
    const dirs = mapsUrl(l);
    return (
      <div className="space-y-5 animate-in fade-in-0 zoom-in-95" role="status" aria-live="polite">
        <div className="text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-success" aria-hidden="true" />
          <h2 className="mt-3 text-xl font-bold">You've {t.done}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {l.type === "event"
              ? "Show this code at the door."
              : op
                ? `Quote this code when you contact ${op.name}.`
                : "Saved in your account. Check opening hours with them before you go."}
          </p>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-gold/40 bg-gold/10 px-4 py-3">
          <div>
            <p className="text-xs text-muted-foreground">Booking code</p>
            <p className="font-mono text-2xl font-bold tracking-wider text-gold">{done.code}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={copy} aria-label="Copy booking code">
            <Copy aria-hidden="true" /> Copy
          </Button>
        </div>
        {done.total ? (
          <p className="text-sm text-muted-foreground">
            Total <strong className="text-foreground">{fmtRwf(done.total)}</strong>, paid to {op?.name ?? "the organiser"} directly. Epiphany never takes your money.
          </p>
        ) : null}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
          {done.total && op?.merchantCode ? (
            <>
              <Button asChild variant="gold" size="lg">
                <a href={`tel:*182*8*1*${encodeURIComponent(op.merchantCode)}%23`}>
                  <Smartphone aria-hidden="true" /> Pay {fmtRwf(done.total)} with MoMo
                </a>
              </Button>
              <p className="-mt-1 text-center text-xs text-muted-foreground">
                Dials <span className="whitespace-nowrap">*182*8*1*{op.merchantCode}#</span> (MoMo Pay, merchant code {op.merchantCode}). Enter the amount when asked.
              </p>
            </>
          ) : null}
          {op?.whatsapp && (
            <Button asChild variant="whatsapp" size="lg" className="h-auto min-h-12 whitespace-normal py-2 text-center">
              <a href={waUrl(op.whatsapp, `Hi, I've ${t.done} "${l.title}" on Epiphany. My code is ${done.code}.`)} target="_blank" rel="noopener noreferrer" onClick={() => track(l.id, "contact")}>
                <MessageCircle aria-hidden="true" />
                <span className="min-w-0 break-words">Message {op.name} on WhatsApp</span>
              </a>
            </Button>
          )}
          {l.source === "scraped" && l.sourceUrl && (
            <Button asChild variant="outline" size="lg">
              <a href={l.sourceUrl} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" /> Finish on the organiser's page</a>
            </Button>
          )}
          {l.type === "place" && dirs && (
            <Button asChild variant="outline" size="lg">
              <a href={dirs} target="_blank" rel="noopener noreferrer" onClick={() => track(l.id, "directions")}><Navigation aria-hidden="true" /> Get directions</a>
            </Button>
          )}
          <Button asChild variant="ghost" size="lg">
            <Link to="/account" onClick={onClose}>See my bookings</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-name`}>Your name</Label>
        <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
      </div>
      {l.type === "place" && (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-day`}>Day you plan to visit</Label>
          <Input id={`${id}-day`} type="date" min={today} value={day} onChange={(e) => setDay(e.target.value)} required />
        </div>
      )}
      <div className="flex items-center justify-between gap-4">
        <span className="text-sm font-medium" id={`${id}-qty`}>
          {l.type === "item" ? "Quantity" : l.type === "event" ? (unit ? "Tickets" : "People") : "People"}
        </span>
        <div className="flex items-center gap-1" role="group" aria-labelledby={`${id}-qty`}>
          <Button type="button" variant="outline" size="icon" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label="One fewer">
            <Minus aria-hidden="true" />
          </Button>
          <output className="w-10 text-center text-lg font-semibold" aria-live="polite">{qty}</output>
          <Button type="button" variant="outline" size="icon" onClick={() => setQty((q) => Math.min(max, q + 1))} disabled={qty >= max} aria-label="One more">
            <Plus aria-hidden="true" />
          </Button>
        </div>
      </div>
      {l.type === "item" && l.delivery && l.pickup && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">How do you want it?</legend>
          <div className="grid grid-cols-2 gap-2">
            {(["pickup", "delivery"] as const).map((f) => (
              <label key={f} className={cn("flex cursor-pointer items-center min-h-11 justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold", fulfilment === f ? "border-gold bg-gold/10 text-foreground" : "border-border text-muted-foreground")}>
                <input type="radio" name={`${id}-f`} value={f} checked={fulfilment === f} onChange={() => setFulfilment(f)} className="sr-only" />
                {f === "pickup" ? "Pick up" : "Delivery"}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {l.type !== "event" && (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-note`}>
            {fulfilment === "delivery" ? "Delivery address or area" : `Note for the ${l.type === "item" ? "seller" : "place"} (optional)`}
          </Label>
          <Input id={`${id}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoComplete={fulfilment === "delivery" ? "street-address" : "off"} />
        </div>
      )}
      {unit > 0 && (
        <div className="flex items-baseline justify-between border-t border-border pt-4">
          <span className="text-sm text-muted-foreground">Total</span>
          <span className="text-xl font-bold">{fmtRwf(total)}</span>
        </div>
      )}
      {error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
      <Button type="submit" variant="gold" size="lg" className="w-full" disabled={busy}>
        {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
        {l.type === "event" ? (unit ? `Get ${qty} ticket${qty > 1 ? "s" : ""}` : "Confirm registration") : l.type === "place" ? "Save my visit" : "Place order"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        {unit > 0 ? "You pay the operator directly. Nothing is charged here." : "Free. You'll get a booking code straight away."}
      </p>
    </form>
  );
}
