import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ComponentType, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle, ArrowLeft, Camera, Check, CheckCircle2, ExternalLink, ImagePlus, Loader2, LocateFixed, MapPin, Pencil,
  ShoppingBag, Ticket, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useGoBack } from "@/components/BackButton";
import { CheckOverlay, CHECK_STEPS } from "@/components/CheckOverlay";
import { useConfirm } from "@/components/ConfirmDialog";
import { Layout, PageHeader } from "@/components/Layout";
import { ListingCard } from "@/components/ListingCard";
import { OsmMap, type OsmMapHandle } from "@/components/OsmMap";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useUser } from "@/hooks/use-store";
import { BOOKING_NOTE_MAX, BOOKING_URL_MAX, bookingHost, isBookingUrl } from "@/lib/booking";
import { checkListing, type Fix, type FixStep } from "@/lib/check";
import { CATEGORIES, CATEGORY_ICON, CONTACT_EMAIL, KIGALI, PRICE_RANGES, TAKEN_DOWN_NOTE, TYPES } from "@/lib/constants";
import { fmtLongDay, fmtPrice, fmtTime, fmtWhen, hasStartTime, kigaliDate, kigaliIso, kigaliTime, todayKigali } from "@/lib/format";
import { shrinkImage } from "@/lib/image";
import { deleteListing, getListing, getOwnListing, locate, markModerationUnavailable, moderateListing, moderationAvailable, removedIds, saveListing, setTakenDown, StoreError } from "@/lib/store";
import { MODERATION_DOWN } from "@/lib/store-core";
import type { ModerationResult } from "@/lib/types";
import type { GeoPoint, Listing, ListingType, User } from "@/lib/types";
import { cn, sleep, uid } from "@/lib/utils";

/* ── Form state ───────────────────────────────────────────────────────────── */
interface Draft {
  type: ListingType | null;
  category: string;
  title: string;
  description: string;
  image: string | null;
  placeName: string;
  pin: GeoPoint | null;
  date: string;
  time: string;
  /** Optional end, for events that run over several days. */
  endDate: string;
  endTime: string;
  free: boolean;
  price: string;
  capacity: string;
  hours: string;
  priceRange: string;
  stock: string;
  delivery: boolean;
  pickup: boolean;
  /** Events and places: the official page to book, buy tickets or register (https). */
  bookingUrl: string;
  bookingNote: string;
  /** The listing being edited already had a link or note, so clearing them must be saved. */
  hadBooking: boolean;
  /** Admin mode: who took the photo, when it isn't from Wikimedia Commons. */
  photoCredit?: string;
}
const EMPTY: Draft = {
  type: null, category: "", title: "", description: "", image: null, placeName: "", pin: null, date: "", time: "", endDate: "", endTime: "",
  free: false, price: "", capacity: "", hours: "", priceRange: "", stock: "1", delivery: false, pickup: true,
  bookingUrl: "", bookingNote: "", hadBooking: false,
};

function fromListing(l: Listing): Draft {
  // The form shows and takes Kigali time, whatever the device's time zone.
  const d = l.date, e = l.endsAt;
  return {
    type: l.type, category: l.category, title: l.title, description: l.description, image: l.image,
    placeName: l.location?.name ?? "", pin: l.location?.lat != null && l.location.lng != null ? { lat: l.location.lat, lng: l.location.lng } : null,
    date: d ? kigaliDate(d) : "",
    time: d ? kigaliTime(d) : "",
    endDate: e ? kigaliDate(e) : "",
    endTime: e && hasStartTime(e) ? kigaliTime(e) : "",
    free: l.type === "event" && l.price === 0, price: l.price && l.price > 0 ? String(l.price) : "",
    capacity: l.capacity ? String(l.capacity) : "", hours: l.hours ?? "", priceRange: l.priceRange ?? "",
    stock: l.stock != null ? String(l.stock) : "", delivery: !!l.delivery, pickup: !!l.pickup,
    bookingUrl: l.bookingUrl ?? "", bookingNote: l.bookingNote ?? "", hadBooking: !!(l.bookingUrl || l.bookingNote),
  };
}

const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/[\s,]/g, "")));

/**
 * Admin mode: an existing listing keeps its owner, operator details and
 * source; a new one is "Added by Epiphany". A replaced photo drops the old
 * credit and the scraped photo link.
 */
function adminOverlay(l: Listing, d: Draft, orig: Listing | null): Listing {
  const photoChanged = !orig || orig.image !== d.image;
  const credit = d.photoCredit?.trim()
    ? { author: d.photoCredit.trim().slice(0, 120), license: "Used with permission", licenseUrl: null, sourceUrl: "" }
    : null;
  return {
    ...l,
    ownerId: orig?.ownerId ?? null,
    operator: orig?.operator ?? null,
    source: orig?.source ?? "admin",
    sourceName: orig?.sourceName ?? null,
    sourceUrl: orig?.sourceUrl ?? null,
    imageSmall: photoChanged ? null : orig?.imageSmall ?? null,
    photoCredit: photoChanged ? credit : credit ?? orig?.photoCredit ?? null,
    imageCandidate: photoChanged && d.image ? null : orig?.imageCandidate ?? null,
  };
}

/**
 * The optional end. No end time means "all of that day" (stored at midnight,
 * like imported events with no time). The start day with no time is no end.
 */
function endsAtOf(d: Draft): string | null {
  if (!d.endDate || (d.endDate === d.date && !d.endTime)) return null;
  return kigaliIso(d.endDate, d.endTime || "00:00");
}

function toListing(d: Draft, user: User, id: string, createdAt: string): Listing {
  const t = d.type ?? "event";
  // Booking link and note: events and places only. Left undefined (not sent)
  // when there's nothing to save or clear, so saves work before 0008 is run.
  const booking = (v: string) => (t !== "item" && v.trim()) || (d.hadBooking ? null : undefined);
  return {
    id, ownerId: user.id, type: t, category: d.category, title: d.title.trim(), description: d.description.trim(),
    image: d.image, imageSmall: null,
    location: d.pin ? { name: d.placeName.trim(), lat: d.pin.lat, lng: d.pin.lng } : d.placeName.trim() ? { name: d.placeName.trim() } : null,
    date: t === "event" && d.date && d.time ? kigaliIso(d.date, d.time) : null,
    endsAt: t !== "event" ? undefined : endsAtOf(d),
    price: t === "event" ? (d.free ? 0 : num(d.price)) : t === "item" ? num(d.price) : null,
    capacity: t === "event" ? num(d.capacity) : null,
    hours: t === "place" ? d.hours.trim() || null : null,
    priceRange: t === "place" ? d.priceRange || null : null,
    stock: t === "item" ? num(d.stock) : null,
    delivery: t === "item" ? d.delivery : undefined,
    pickup: t === "item" ? d.pickup : undefined,
    bookingUrl: booking(d.bookingUrl),
    bookingNote: booking(d.bookingNote),
    operator: user.operator ? { name: user.operator.business, whatsapp: user.operator.whatsapp, merchantCode: user.operator.merchantCode } : null,
    source: "operator", status: "rejected", createdAt, updatedAt: new Date().toISOString(),
  };
}

const STEPS: { id: FixStep | "review"; label: string }[] = [
  { id: "type", label: "Type" },
  { id: "basics", label: "Basics" },
  { id: "photo", label: "Photo" },
  { id: "location", label: "Location" },
  { id: "details", label: "Details" },
  { id: "review", label: "Review" },
];

const TYPE_CARDS: { k: ListingType; title: string; text: string; icon: typeof Ticket }[] = [
  { k: "event", title: "An event", text: "A concert, class, match, market day or meetup", icon: Ticket },
  { k: "place", title: "A place", text: "A restaurant, gallery, hotel, park or attraction", icon: MapPin },
  { k: "item", title: "Something to sell", text: "Crafts, clothes, coffee, art, anything you make or sell", icon: ShoppingBag },
];

/* ── Small building blocks ────────────────────────────────────────────────── */
function Field({ label, htmlFor, hint, children, optional }: { label: string; htmlFor: string; hint?: ReactNode; children: ReactNode; optional?: boolean }) {
  return (
    <div>
      <Label htmlFor={htmlFor}>
        {label} {optional && <span className="font-normal text-muted-foreground">(optional)</span>}
      </Label>
      <div className="mt-1.5">{children}</div>
      {hint && <div className="mt-1.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Counter({ value, min, max }: { value: number; min?: number; max: number }) {
  const ok = (min == null || value >= min) && value <= max;
  return (
    <span className={ok ? "text-muted-foreground" : "text-amber-800 dark:text-amber-300"}>
      {value}/{max}
      {min != null && value < min && `, at least ${min}`}
    </span>
  );
}

/** Review row: where people book, if anywhere else. */
function bookingSummary(d: Draft) {
  const url = d.bookingUrl.trim();
  if (url) return isBookingUrl(url) ? `On ${bookingHost(url)}` : "Link needs fixing";
  return d.bookingNote.trim() || "Through Epiphany or not needed";
}

/**
 * Events and places: the official page to book, buy tickets or register, and
 * a short note. Optional. The link must be https; the check repeats this.
 */
function BookingFields({ draft, set, className }: { draft: Draft; set: <K extends keyof Draft>(k: K, v: Draft[K]) => void; className?: string }) {
  const url = draft.bookingUrl.trim();
  const bad = url !== "" && !isBookingUrl(url);
  const host = bookingHost(url);
  const ev = draft.type === "event";
  return (
    <div role="group" aria-labelledby="f-book-h" className={cn("space-y-5 border-t border-border pt-5", className)}>
      <p id="f-book-h" className="text-sm font-medium">Booking on another site</p>
      <Field
        label={ev ? "Official tickets or registration link" : "Official booking link"}
        htmlFor="f-book-url"
        optional
        hint={
          bad ? (
            <span id="f-book-url-err" className="text-amber-800 dark:text-amber-300" role="alert">Paste the full address of the official page, starting with https://</span>
          ) : host ? (
            <span className="inline-flex items-center gap-1.5 text-foreground"><ExternalLink className="h-3.5 w-3.5 text-gold" aria-hidden="true" />The listing gets a button to {host}, opening in a new tab.</span>
          ) : ev ? (
            "Only if people buy tickets or register on the organiser's own page. Leave empty if they book through Epiphany."
          ) : (
            "Only the official page, e.g. the park's permit booking. Leave empty if people book through Epiphany or just turn up."
          )
        }
      >
        <Input
          id="f-book-url"
          type="url"
          inputMode="url"
          autoComplete="url"
          spellCheck={false}
          value={draft.bookingUrl}
          onChange={(e) => set("bookingUrl", e.target.value)}
          maxLength={BOOKING_URL_MAX}
          placeholder="https://"
          aria-invalid={bad || undefined}
          aria-describedby={bad ? "f-book-url-err" : undefined}
        />
      </Field>
      <Field
        label="Booking note"
        htmlFor="f-book-note"
        optional
        hint={
          <span className="flex flex-wrap justify-between gap-2">
            <span>{ev ? 'e.g. "Tickets sell out, book early" or "Free, registration required"' : 'e.g. "Permits must be booked in advance" or "Free entry, no booking needed"'}</span>
            <Counter value={draft.bookingNote.trim().length} max={BOOKING_NOTE_MAX} />
          </span>
        }
      >
        <Input id="f-book-note" value={draft.bookingNote} onChange={(e) => set("bookingNote", e.target.value)} maxLength={BOOKING_NOTE_MAX + 20} />
      </Field>
    </div>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────────── */
export default function Post() {
  const user = useUser();
  if (!user) return <PostSignedOut />;
  if (!user.operator) return <Navigate to="/account/operator" replace />;
  if (user.suspended) return <PostSuspended />;
  return <PostWizard user={user} />;
}

function PostSuspended() {
  return (
    <Layout title="Post a listing">
      <div className="container py-16">
        <div className="mx-auto max-w-md rounded-xl border border-destructive/40 bg-card p-6 text-center">
          <AlertTriangle className="mx-auto h-7 w-7 text-red-700 dark:text-red-300" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-semibold">Your account is suspended</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            You can't post or edit listings right now.{" "}
            {CONTACT_EMAIL ? (
              <>If you think this is a mistake, email <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-gold underline">{CONTACT_EMAIL}</a>.</>
            ) : (
              "Contact Epiphany if you think this is a mistake."
            )}
          </p>
          <Button asChild variant="outline" className="mt-4"><Link to="/home">Back to home</Link></Button>
        </div>
      </div>
    </Layout>
  );
}

function PostSignedOut() {
  return (
    <Layout title="Post a listing">
      <PageHeader title="Post on Epiphany" subtitle="Events, places and things to sell. Free to post." />
      <div className="container py-10 md:py-14">
        <div className="grid gap-8 md:grid-cols-2 md:items-center lg:gap-16">
          <div className="max-w-xl">
            <h2 className="text-2xl font-bold tracking-tight">Reach people looking for something to do, see or buy</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              People find your listing, then register, plan a visit or order. They contact you on WhatsApp and pay you directly, for example with MoMo. Epiphany never touches the money.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild variant="gold" size="lg"><Link to="/login?mode=signup&next=%2Fpost">Create an account</Link></Button>
              <Button asChild variant="outline" size="lg"><Link to="/login?next=%2Fpost">Sign in</Link></Button>
            </div>
          </div>
          <ol className="space-y-3">
            {[
              ["Sign in", "One account for booking and posting."],
              ["Become an operator", "Your business name, phone, WhatsApp and an optional MoMo merchant code."],
              ["Post", "Event, place or item: pick a category, add a photo, drop a pin on the map."],
              ["Automatic check", "Live in seconds if it passes. Clear fixes if it doesn't."],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-4 rounded-xl border border-border bg-card p-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold text-sm font-bold text-gold-foreground">{i + 1}</span>
                <div>
                  <h3 className="font-semibold">{t}</h3>
                  <p className="text-sm text-muted-foreground">{d}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Layout>
  );
}

/**
 * The post form. With `admin`, an Epiphany admin creates or edits any
 * listing (the database also only allows that for admins): it loads any
 * listing, keeps its owner and source, and always shows every type.
 */
export type FrameProps = { title?: string; children: ReactNode; back?: boolean | string; hideBottomNav?: boolean; bottomPad?: string; footer?: boolean | "desktop" };

/**
 * admin: the admin site's editor. It passes its own frame so the form sits in
 * the admin layout (no public header, footer or links).
 */
export function PostWizard({ user, admin }: { user: User; admin?: { editId: string | null; Frame: ComponentType<FrameProps> } }) {
  const Frame: ComponentType<FrameProps> = admin?.Frame ?? Layout;
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  // Leaving the form: back to where the person came from (the admin list they
  // were working through), else the account page or the admin listings.
  const leave = useGoBack(admin ? "/admin/listings" : "/account");
  const { confirm, dialog } = useConfirm();
  const editId = admin ? admin.editId : params.get("edit");
  const draftKey = admin ? `ep_draft_admin_${user.id}` : `ep_draft_${user.id}`;
  const [orig, setOrig] = useState<Listing | null>(null);
  const [wasRemoved, setWasRemoved] = useState(false);
  const isAdmin = !!admin;

  const [draft, setDraft] = useState<Draft>(() => {
    if (!editId) {
      const t = params.get("type");
      if (admin) return t === "event" || t === "place" || t === "item" ? { ...EMPTY, type: t } : EMPTY;
      const urlType = t === "event" || t === "place" || t === "item" ? t : null;
      try {
        const saved = sessionStorage.getItem(draftKey);
        if (saved) {
          const d = { ...EMPTY, ...(JSON.parse(saved) as Draft) };
          // An untouched draft shouldn't override "Post an event" / "List something to sell" links.
          return d.type ? d : { ...d, type: urlType };
        }
      } catch {
        /* ignore */
      }
      if (urlType) return { ...EMPTY, type: urlType };
    }
    return EMPTY;
  });
  const [listingId, setListingId] = useState<string | null>(editId);
  const [createdAt, setCreatedAt] = useState<string | null>(null);
  const [wasLive, setWasLive] = useState(false);
  const [loadingEdit, setLoadingEdit] = useState(!!editId);
  const [step, setStep] = useState(() => (draft.type && !editId ? 1 : 0));
  const [lastFixes, setLastFixes] = useState<Fix[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkStep, setCheckStep] = useState(0);
  const [checkSlow, setCheckSlow] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const mapRef = useRef<OsmMapHandle>(null);
  const topRef = useRef<HTMLDivElement>(null);

  // Unsaved changes: edits (and admin forms) are only kept by saving, so warn
  // before leaving. A new public listing is kept as a draft in this tab.
  const [baseline, setBaseline] = useState(() => JSON.stringify(draft));
  const guarded = !!(editId || admin) && !loadingEdit && JSON.stringify(draft) !== baseline;
  const guardedRef = useRef(guarded);
  guardedRef.current = guarded && !checking;
  useEffect(() => {
    if (!guarded) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    // Links (header Back, menus) ask first too.
    const onClick = (e: MouseEvent) => {
      if (!guardedRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.origin !== window.location.origin) return;
      if (!window.confirm("Leave without saving? Your changes will be lost.")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("click", onClick, true);
    };
  }, [guarded]);
  const goBack = (opts?: { replace?: boolean }) => {
    if (!guardedRef.current || opts?.replace) return leave(opts);
    confirm({
      title: "Leave without saving?",
      body: <p>Your changes to this listing will be lost.</p>,
      confirmLabel: "Leave without saving",
      destructive: true,
      onConfirm: async () => {
        guardedRef.current = false;
        leave();
      },
    });
  };

  // Load the listing being edited (own listings only).
  useEffect(() => {
    if (!editId) return;
    let alive = true;
    const load = admin
      ? Promise.all([getListing(editId), removedIds()]).then(([l, gone]) => {
          if (l) setWasRemoved(gone.includes(l.id) || !!l.lastFixes?.includes(TAKEN_DOWN_NOTE));
          return l;
        })
      : getOwnListing(editId, user.id);
    load.then((l) => {
      if (!alive) return;
      if (l && !admin && l.lastFixes?.includes(TAKEN_DOWN_NOTE)) {
        toast.error("Epiphany took this listing down, so it can't be edited. Contact us if you think it's a mistake.");
        navigate("/account", { replace: true });
        return;
      }
      if (l) setBaseline(JSON.stringify(fromListing(l)));
      if (!l) {
        toast.error(admin ? "That listing no longer exists." : "That listing isn't yours or no longer exists.");
        if (admin) navigate("/admin/listings", { replace: true });
        else setParams({}, { replace: true });
        setListingId(null);
      } else {
        if (admin) setOrig(l);
        setDraft(fromListing(l));
        setCreatedAt(l.createdAt ?? null);
        setWasLive(l.status === "live");
        if (l.status !== "live") {
          const r = checkListing(l);
          setLastFixes(r.fixes);
          if (r.fixes[0]) setStep(STEPS.findIndex((s) => s.id === r.fixes[0].step));
          else setStep(5);
        } else setStep(5);
      }
      setLoadingEdit(false);
    }).catch((err: unknown) => {
      if (!alive) return;
      toast.error(err instanceof Error && err.message ? err.message : "That listing didn't load. Try again.");
      setLoadingEdit(false);
      navigate(admin ? "/admin/listings" : "/account", { replace: true });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, user.id]);

  // Keep an unfinished new post if the tab is closed or the person navigates away.
  useEffect(() => {
    if (listingId || isAdmin) return;
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      /* photo too big for session storage: fine, it's only a convenience */
    }
  }, [draft, draftKey, listingId, isAdmin]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const build = (id: string, created: string) => {
    const l = toListing(draft, user, id, created);
    return admin ? adminOverlay(l, draft, orig) : l;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const preview = useMemo(() => ({ ...build(listingId ?? "preview", ""), status: "live" as const }), [draft, user, listingId, orig]);
  const liveCheck = useMemo(() => checkListing(preview), [preview]);
  const go = (i: number) => {
    setStep(i);
    topRef.current?.scrollIntoView({ block: "start" });
  };
  const kinds = !admin && user.operator?.kinds.length ? user.operator.kinds : (["event", "place", "item"] as ListingType[]);
  const typeCards = TYPE_CARDS.filter((c) => kinds.includes(c.k) || c.k === draft.type);
  const pickType = (k: ListingType) => setDraft((d) => ({ ...d, type: k, category: CATEGORIES[k].includes(d.category) ? d.category : "" }));
  // Tapping a card is the whole decision, so move on to step 2 straight away.
  // Arrow keys only change the choice (they also fire "click" on the radio,
  // which is why the check is on the target); Enter picks and moves on.
  const chooseType = (k: ListingType) => {
    pickType(k);
    go(1);
  };

  const onPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      set("image", await shrinkImage(file, 1200, 0.75));
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "That photo didn't work. Try another.");
    } finally {
      setPhotoBusy(false);
    }
  };

  const useMyLocation = async () => {
    setLocating(true);
    try {
      const p = await locate();
      set("pin", p);
      mapRef.current?.flyTo(p, 16);
    } catch (err) {
      toast.error(err instanceof StoreError ? err.message : "Couldn't find your location.");
    } finally {
      setLocating(false);
    }
  };

  const submit = async () => {
    const id = listingId ?? uid("l");
    const created = createdAt ?? new Date().toISOString();
    const l = build(id, created);
    setChecking(true);
    // The rules run here first; with Supabase, the AI check then runs it on the server (last step).
    for (let i = 0; i < CHECK_STEPS.length - 1; i++) {
      setCheckStep(i);
      await sleep(550);
    }
    setCheckStep(CHECK_STEPS.length - 1);
    const r = checkListing(l);
    const grok = moderationAvailable() && r.pass && !(admin && wasRemoved);
    // Passing listings wait for the AI check ("pending") until the server says live.
    // Admins: a listing waiting for review, or for a photo, stays there until it passes.
    l.status = r.pass
      ? grok ? "pending" : "live"
      : admin && orig?.status === "pending" ? "pending" : admin && orig?.status === "needs_photo" && !l.image ? "needs_photo" : "rejected";
    l.lastFixes = r.pass ? null : r.fixes.map((f) => f.text);
    l.flags = null;
    let outcome: ModerationResult | null = null;
    try {
      await saveListing(l);
      setBaseline(JSON.stringify(draft));
      if (grok) {
        // A slow check gets a note after 8 s; after 35 s it goes to a person instead.
        const slow = window.setTimeout(() => setCheckSlow(true), 8000);
        let timer = 0;
        try {
          outcome = await Promise.race([
            moderateListing(id),
            new Promise<never>((_, reject) => {
              timer = window.setTimeout(() => reject(new Error("timeout")), 35000);
            }),
          ]);
        } catch {
          // Function or AI service down: it waits for an admin, with that reason.
          await markModerationUnavailable(id).catch(() => undefined);
          outcome = { status: "pending", fixes: [], reasons: [MODERATION_DOWN] };
        } finally {
          window.clearTimeout(slow);
          window.clearTimeout(timer);
          setCheckSlow(false);
        }
      } else await sleep(650);
      // Editing a taken-down listing doesn't bring it back.
      if (admin && wasRemoved) await setTakenDown(id, true);
    } catch (err) {
      setChecking(false);
      toast.error(err instanceof Error ? err.message : "That didn't save.");
      return;
    }
    setCheckStep(CHECK_STEPS.length);
    await sleep(250);
    if (outcome) {
      l.status = outcome.status;
      l.flags = outcome.status === "pending" ? outcome.reasons : null;
      if (outcome.status === "rejected") l.lastFixes = outcome.fixes;
    }
    const isLive = l.status === "live";
    const flagged = !!outcome && outcome.status === "pending";
    const serverFixes: Fix[] | null = outcome?.status === "rejected" ? outcome.fixes.map((text) => ({ text, step: "basics" as const })) : null;
    // From now on this is an edit of the same listing, so resubmitting never makes a duplicate.
    setListingId(id);
    setCreatedAt(created);
    sessionStorage.removeItem(draftKey);
    setChecking(false);
    if (admin) setOrig(l);
    if (flagged) {
      const why = l.flags?.join(" ") || "The automatic check wants a person to look.";
      if (admin) {
        toast(`Saved. The automatic check sent it to Review: ${why}`, { duration: 8000 });
        navigate("/admin/review", { replace: true });
      } else {
        toast(`Saved. An admin will look at this shortly. ${why}`, { duration: 8000 });
        navigate(`/listing/${encodeURIComponent(id)}`, { replace: true });
      }
      return;
    }
    if (serverFixes) {
      if (!admin) setParams({ edit: id }, { replace: true });
      setLastFixes(serverFixes);
      setWasLive(false);
      topRef.current?.scrollIntoView({ block: "start" });
      return;
    }
    // Done: back to the list the admin came from (Listings, Review, Needs a photo, a user).
    if (admin && isLive) {
      toast.success("Saved and live");
      goBack({ replace: true });
      return;
    }
    if (admin && r.pass && wasRemoved) {
      toast.success("Saved. It stays taken down.");
      goBack({ replace: true });
      return;
    }
    if (admin) {
      toast(l.status === "pending" ? "Saved. Still waiting for review: fix the items below first." : "Saved, but not live yet: fix the items below.");
      setLastFixes(r.fixes);
      setWasLive(false);
      topRef.current?.scrollIntoView({ block: "start" });
      return;
    }
    if (r.pass) {
      navigate(`/listing/${encodeURIComponent(id)}?new=1`, { replace: true });
    } else {
      setParams({ edit: id }, { replace: true });
      setLastFixes(r.fixes);
      setWasLive(false);
      topRef.current?.scrollIntoView({ block: "start" });
    }
  };

  if (loadingEdit) {
    return (
      <Frame title="Edit listing" back={admin ? "/admin/listings" : "/account"} hideBottomNav footer="desktop">
        <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-gold" aria-label="Loading" /></div>
      </Frame>
    );
  }

  const cur = STEPS[step];
  const isLast = step === STEPS.length - 1;
  const t = draft.type;
  const resolved = (f: Fix) => !liveCheck.fixes.some((x) => x.text === f.text);

  return (
    <Frame title={listingId ? "Edit listing" : admin ? "New listing" : "Post a listing"} back={admin ? "/admin/listings" : "/account"} hideBottomNav bottomPad="pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0" footer="desktop">
      {dialog}
      <div ref={topRef} className="scroll-mt-16" />
      <PageHeader
        className={admin ? "border-b border-border bg-card" : undefined}
        title={admin ? (listingId ? "Edit listing" : "New listing") : listingId ? "Edit your listing" : "Post a listing"}
        subtitle={
          admin
            ? orig
              ? `Admin edit. ${orig.operator ? `Run by ${orig.operator.name}` : orig.source === "scraped" ? `From ${orig.sourceName || "the scraper"}` : "Added by Epiphany"}${orig.status === "pending" ? ", waiting for review" : ""}${wasRemoved ? ", taken down" : ""}. It goes live when it passes the automatic check.`
              : "Added by Epiphany. It goes live when it passes the automatic check."
            // On phones the note shows once, on the first step, so later steps start higher up.
            : <span className={cn(step > 0 && "max-md:hidden")}>{`Posting as ${user.operator!.business}. Free. It's usually live within a minute; some wait for a quick review.`}</span>
        }
      >
        {/* Stepper: a real sequence, so it is numbered. */}
        <nav aria-label="Steps">
          <ol className="hidden gap-2 md:flex">
            {STEPS.map((s, i) => {
              const reachable = i === 0 || !!t;
              return (
                <li key={s.id} className="flex-1">
                  <button
                    type="button"
                    onClick={() => reachable && go(i)}
                    disabled={!reachable}
                    aria-current={i === step ? "step" : undefined}
                    className={cn(
                      "flex min-h-11 w-full items-center gap-2 border-t-2 pt-2 text-left text-sm transition-colors disabled:cursor-not-allowed",
                      i === step ? "border-gold font-semibold text-white" : i < step ? "border-white/60 text-white/85" : "border-white/20 text-white/60",
                    )}
                  >
                    <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold", i === step ? "bg-gold text-gold-foreground" : i < step ? "bg-white/90 text-primary" : "bg-white/15")}>
                      {i < step ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                    </span>
                    {s.label}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="md:hidden">
            <p className="text-sm font-medium text-white">
              Step {step + 1} of {STEPS.length}: {cur.label}
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/20" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} aria-label="Progress">
              <div className="h-full rounded-full bg-gold transition-all" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
            </div>
          </div>
        </nav>
      </PageHeader>

      <div className="container grid gap-8 py-6 md:py-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {lastFixes && lastFixes.length > 0 && (
            <section aria-labelledby="fixes" className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-5" role="alert">
              <h2 id="fixes" className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-5 w-5 text-amber-800 dark:text-amber-300" aria-hidden="true" />
                Not published yet. Fix {lastFixes.filter((f) => !resolved(f)).length || "these"} {lastFixes.filter((f) => !resolved(f)).length === 1 ? "thing" : "things"} and submit again.
              </h2>
              <ul className="mt-3 space-y-2">
                {lastFixes.map((f) => {
                  const ok = resolved(f);
                  const idx = STEPS.findIndex((s) => s.id === f.step);
                  return (
                    <li key={f.text} className="flex items-start gap-3 text-sm">
                      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" /> : <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-300" aria-hidden="true" />}
                      <span className={cn("flex-1", ok && "text-muted-foreground line-through")}>
                        {f.text}
                        {ok && <span className="sr-only"> (fixed)</span>}
                      </span>
                      {!ok && step !== idx && (
                        <button type="button" onClick={() => go(idx)} className="-my-3 min-h-11 shrink-0 font-medium text-gold hover:underline">
                          Fix in {STEPS[idx].label}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {wasLive && listingId && !lastFixes && (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
              This listing is live. Your changes go through the automatic check again when you resubmit.
            </p>
          )}

          <section aria-labelledby="step-title" className="rounded-2xl border border-border bg-card p-5 md:p-8">
            <h2 id="step-title" className="text-xl font-bold tracking-tight">
              {cur.id === "type" && "What are you posting?"}
              {cur.id === "basics" && "Tell people what it is"}
              {cur.id === "photo" && "Add a real photo"}
              {cur.id === "location" && "Where is it?"}
              {cur.id === "details" && (t === "event" ? "When is it, and what does it cost?" : t === "place" ? "Opening hours and prices" : "Price, stock and delivery")}
              {cur.id === "review" && "Check it over"}
            </h2>

            <div className="mt-6">
              {cur.id === "type" && (
                <fieldset>
                  <legend className="sr-only">Listing type</legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {typeCards.map(({ k, title, text, icon: Icon }) => {
                      const on = t === k;
                      return (
                        <label
                          key={k}
                          onClick={(e) => {
                            if (e.target instanceof HTMLInputElement) return;
                            chooseType(k);
                          }}
                          className={cn(
                            "flex cursor-pointer gap-4 rounded-xl border-2 p-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold sm:flex-col",
                            on ? "border-gold bg-gold/10" : "border-border hover:border-muted-foreground",
                          )}
                        >
                          <input
                            type="radio"
                            name="ltype"
                            className="sr-only"
                            checked={on}
                            onChange={() => pickType(k)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                chooseType(k);
                              }
                            }}
                          />
                          <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", on ? "bg-gold text-gold-foreground" : "bg-secondary text-gold")}>
                            <Icon className="h-5 w-5" aria-hidden="true" />
                          </span>
                          <span>
                            <span className="block font-semibold">{title}</span>
                            <span className="mt-0.5 block text-sm text-muted-foreground">{text}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {kinds.length < 3 && (
                    <p className="mt-4 text-sm text-muted-foreground">
                      Want to post something else? <Link to="/account/operator" className="font-medium text-gold hover:underline">Update what you post</Link>.
                    </p>
                  )}
                </fieldset>
              )}

              {cur.id === "basics" && t && (
                <div className="space-y-6">
                  <fieldset>
                    <legend className="text-sm font-medium">Category</legend>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {CATEGORIES[t].map((c) => {
                        const Icon = CATEGORY_ICON[c];
                        const on = draft.category === c;
                        return (
                          <label
                            key={c}
                            className={cn(
                              "inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold",
                              on ? "border-gold bg-gold text-gold-foreground" : "border-border hover:border-muted-foreground",
                            )}
                          >
                            <input type="radio" name="cat" className="sr-only" checked={on} onChange={() => set("category", c)} />
                            {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
                            {c}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                  <Field label="Title" htmlFor="f-title" hint={<Counter value={draft.title.trim().length} min={6} max={80} />}>
                    <Input
                      id="f-title"
                      value={draft.title}
                      onChange={(e) => set("title", e.target.value)}
                      maxLength={90}
                      placeholder={t === "event" ? "e.g. Sunday jazz at the lake" : t === "place" ? "e.g. Inzozi Coffee House" : "e.g. Handwoven agaseke basket, medium"}
                    />
                  </Field>
                  <Field
                    label="Description"
                    htmlFor="f-desc"
                    hint={
                      <span className="flex flex-wrap justify-between gap-2">
                        <span>What it is, who it's for and what to expect. No phone numbers or links: buttons on the listing handle contact.</span>
                        <Counter value={draft.description.trim().length} min={40} max={1500} />
                      </span>
                    }
                  >
                    <Textarea id="f-desc" value={draft.description} onChange={(e) => set("description", e.target.value)} rows={6} maxLength={1500} className="text-base" />
                  </Field>
                </div>
              )}

              {cur.id === "photo" && (
                <div className="space-y-4">
                  {draft.image ? (
                    <div className="overflow-hidden rounded-xl border border-border">
                      <img src={draft.image} alt="Your listing photo" className="aspect-[4/3] w-full object-cover" />
                      <div className="flex flex-wrap gap-2 p-3">
                        <Button asChild variant="outline">
                          <label className="cursor-pointer">
                            <Camera aria-hidden="true" /> Change photo
                            <input type="file" accept="image/*" className="sr-only" onChange={onPhoto} />
                          </label>
                        </Button>
                        <Button type="button" variant="ghost" onClick={() => set("image", null)}><Trash2 aria-hidden="true" /> Remove</Button>
                      </div>
                    </div>
                  ) : (
                    <label className="flex aspect-[4/3] max-h-80 w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border bg-background/40 p-6 text-center transition-colors hover:border-gold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold">
                      {photoBusy ? <Loader2 className="h-8 w-8 animate-spin text-gold" aria-hidden="true" /> : <ImagePlus className="h-8 w-8 text-gold" aria-hidden="true" />}
                      <span className="font-semibold">{photoBusy ? "Preparing your photo..." : "Take or choose a photo"}</span>
                      <span className="max-w-xs text-sm text-muted-foreground">JPG, PNG or WebP. We shrink it on your phone so it uploads fast on mobile data.</span>
                      <input type="file" accept="image/*" className="sr-only" onChange={onPhoto} aria-describedby="photo-rules" />
                    </label>
                  )}
                  {photoError && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{photoError}</p>}
                  {admin && orig?.imageCandidate && !draft.image && (
                    <p className="rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-sm">
                      The source used <a href={orig.imageCandidate.url} target="_blank" rel="noopener noreferrer" className="font-medium text-gold underline">this photo</a>, from {orig.imageCandidate.owner.replace(/\.$/, "")}. You can add it here with that credit in "Photo credit" below; remove it if the owner asks.
                    </p>
                  )}
                  {admin && (
                    <Field
                      label="Photo credit"
                      htmlFor="f-credit"
                      optional
                      hint={orig?.photoCredit && orig.image === draft.image && !draft.photoCredit ? `Current credit: ${orig.photoCredit.author}, ${orig.photoCredit.license}.` : "Who took it, as they asked to be credited, e.g. \"Courtesy of PFL Africa\". Shown under the photo."}
                    >
                      <Input id="f-credit" value={draft.photoCredit ?? ""} onChange={(e) => set("photoCredit", e.target.value)} maxLength={120} />
                    </Field>
                  )}
                  <ul id="photo-rules" className="space-y-1.5 text-sm text-muted-foreground">
                    <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />Your own photo of the real event, place or item.</li>
                    <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />Landscape works best. Good light, no heavy filters.</li>
                    <li className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-800 dark:text-amber-300" aria-hidden="true" />No AI-generated images and no photos copied from the internet.</li>
                  </ul>
                </div>
              )}

              {cur.id === "location" && (
                <div className="space-y-4">
                  <Field label="Area or address" htmlFor="f-place" hint="What people would type into a map or tell a moto driver, e.g. Kimihurura, KG 7 Ave.">
                    <Input id="f-place" value={draft.placeName} onChange={(e) => set("placeName", e.target.value)} placeholder="e.g. Kacyiru, Kigali" autoComplete="street-address" />
                  </Field>
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">Pin on the map</p>
                      <Button type="button" variant="outline" size="sm" onClick={useMyLocation} disabled={locating}>
                        {locating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <LocateFixed aria-hidden="true" />}
                        I'm there now
                      </Button>
                    </div>
                    <OsmMap
                      ref={mapRef}
                      className="mt-2 h-72 rounded-xl border border-border md:h-96"
                      center={draft.pin ?? KIGALI}
                      zoom={draft.pin ? 15 : 13}
                      pins={draft.pin ? [{ id: "pin", lat: draft.pin.lat, lng: draft.pin.lng, type: t ?? "place", title: "Your pin" }] : []}
                      onTap={(p) => set("pin", p)}
                      label="Pick the location"
                    />
                    <p className="mt-2 text-sm text-muted-foreground" aria-live="polite">
                      {draft.pin ? (
                        <span className="inline-flex items-center gap-1.5 text-foreground"><CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />Pin set. Tap the map again to move it.</span>
                      ) : (
                        "Drag the map to the right area and tap to drop the pin."
                      )}
                    </p>
                  </div>
                </div>
              )}

              {cur.id === "details" && t === "event" && (
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Date" htmlFor="f-date">
                    <Input id="f-date" type="date" min={todayKigali()} value={draft.date} onChange={(e) => set("date", e.target.value)} />
                  </Field>
                  <Field label="Start time" htmlFor="f-time">
                    <Input id="f-time" type="time" value={draft.time} onChange={(e) => set("time", e.target.value)} />
                  </Field>
                  <Field label="End date" htmlFor="f-end-date" optional hint="For events over several days, like a festival or a race. It stays listed until it ends.">
                    <Input id="f-end-date" type="date" min={draft.date || todayKigali()} value={draft.endDate} onChange={(e) => set("endDate", e.target.value)} />
                  </Field>
                  <Field label="End time" htmlFor="f-end-time" optional hint={draft.endDate ? "Leave empty if it runs all day." : "Set an end date first, or leave both empty."}>
                    <Input id="f-end-time" type="time" value={draft.endTime} onChange={(e) => set("endTime", e.target.value)} disabled={!draft.endDate && !draft.endTime} />
                  </Field>
                  <fieldset className="sm:col-span-2">
                    <legend className="text-sm font-medium">Entry</legend>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:max-w-sm">
                      {[[true, "Free"], [false, "Paid"]].map(([v, l]) => (
                        <label key={String(v)} className={cn("flex h-11 cursor-pointer items-center justify-center rounded-lg border text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold", draft.free === v ? "border-gold bg-gold/10" : "border-border")}>
                          <input type="radio" name="free" className="sr-only" checked={draft.free === v} onChange={() => set("free", v as boolean)} />
                          {l as string}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {!draft.free && (
                    <Field label="Ticket price (RWF)" htmlFor="f-price" hint={draft.price && num(draft.price) ? fmtPrice(num(draft.price)) : "Numbers only, e.g. 5000"}>
                      <Input id="f-price" inputMode="numeric" value={draft.price} onChange={(e) => set("price", e.target.value.replace(/[^\d]/g, ""))} placeholder="5000" />
                    </Field>
                  )}
                  <Field label="Capacity" htmlFor="f-cap" optional hint="How many people can come. Leave empty for no limit.">
                    <Input id="f-cap" inputMode="numeric" value={draft.capacity} onChange={(e) => set("capacity", e.target.value.replace(/[^\d]/g, ""))} placeholder="e.g. 150" />
                  </Field>
                  <BookingFields draft={draft} set={set} className="sm:col-span-2" />
                </div>
              )}

              {cur.id === "details" && t === "place" && (
                <div className="space-y-6">
                  <Field label="Opening hours" htmlFor="f-hours" hint='e.g. "Mon to Sat, 8:00 to 17:00. Closed Sundays."'>
                    <Input id="f-hours" value={draft.hours} onChange={(e) => set("hours", e.target.value)} maxLength={120} placeholder="Mon to Sat, 8:00 to 17:00" />
                  </Field>
                  <fieldset>
                    <legend className="text-sm font-medium">Price range</legend>
                    <p className="text-xs text-muted-foreground">Typical spend or entry per person.</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {PRICE_RANGES.map((r) => (
                        <label key={r} className={cn("inline-flex h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold", draft.priceRange === r ? "border-gold bg-gold text-gold-foreground" : "border-border hover:border-muted-foreground")}>
                          <input type="radio" name="pr" className="sr-only" checked={draft.priceRange === r} onChange={() => set("priceRange", r)} />
                          {r}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <BookingFields draft={draft} set={set} />
                </div>
              )}

              {cur.id === "details" && t === "item" && (
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Price (RWF)" htmlFor="f-price" hint={draft.price && num(draft.price) ? fmtPrice(num(draft.price)) : "Numbers only, e.g. 25000"}>
                    <Input id="f-price" inputMode="numeric" value={draft.price} onChange={(e) => set("price", e.target.value.replace(/[^\d]/g, ""))} placeholder="25000" />
                  </Field>
                  <Field label="In stock" htmlFor="f-stock" hint="How many you can sell right now.">
                    <Input id="f-stock" inputMode="numeric" value={draft.stock} onChange={(e) => set("stock", e.target.value.replace(/[^\d]/g, ""))} placeholder="1" />
                  </Field>
                  <fieldset className="sm:col-span-2">
                    <legend className="text-sm font-medium">How buyers get it</legend>
                    <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:gap-8">
                      <label className="flex items-center gap-3 text-sm">
                        <Checkbox checked={draft.pickup} onCheckedChange={(v) => set("pickup", v === true)} /> Pick up from me
                      </label>
                      <label className="flex items-center gap-3 text-sm">
                        <Checkbox checked={draft.delivery} onCheckedChange={(v) => set("delivery", v === true)} /> I can deliver
                      </label>
                    </div>
                  </fieldset>
                </div>
              )}

              {cur.id === "review" && t && (
                <div className="space-y-6">
                  <div className="lg:hidden">
                    <p className="mb-2 text-sm font-medium">How it will look</p>
                    <ListingCard listing={preview} preview className="max-w-sm" />
                  </div>
                  <dl className="divide-y divide-border rounded-xl border border-border">
                    {(
                      [
                        ["type", "Type", TYPES[t].label],
                        ["basics", "Category", draft.category || "Not chosen"],
                        ["basics", "Title", draft.title || "Not added"],
                        ["photo", "Photo", draft.image ? "Added" : "Not added"],
                        ["location", "Location", `${draft.placeName || "No address"}${draft.pin ? ", pin set" : ", no pin"}`],
                        ...(t === "event"
                          ? [["details", "When", preview.date ? (preview.endsAt ? fmtWhen(preview, 0) : `${fmtLongDay(preview.date)}, ${fmtTime(preview.date)}`) : "Not set"],
                             ["details", "Price", draft.free ? "Free" : draft.price ? fmtPrice(num(draft.price)) : "Not set"],
                             ["details", "Capacity", draft.capacity || "No limit"],
                             ["details", "Booking", bookingSummary(draft)]]
                          : t === "place"
                            ? [["details", "Hours", draft.hours || "Not set"], ["details", "Price range", draft.priceRange || "Not set"], ["details", "Booking", bookingSummary(draft)]]
                            : [["details", "Price", draft.price ? fmtPrice(num(draft.price)) : "Not set"], ["details", "Stock", draft.stock || "Not set"],
                               ["details", "Delivery", [draft.pickup && "Pick up", draft.delivery && "Delivery"].filter(Boolean).join(" or ") || "Not set"]]),
                      ] as [FixStep, string, string][]
                    ).map(([s, k, v]) => (
                      <div key={k} className="flex items-center gap-2 px-3 sm:gap-3 sm:px-4 py-3 text-sm">
                        <dt className="w-[4.5rem] sm:w-24 shrink-0 text-muted-foreground">{k}</dt>
                        <dd className="line-clamp-2 min-w-0 flex-1 break-words">{v}</dd>
                        <button type="button" onClick={() => go(STEPS.findIndex((x) => x.id === s))} className="-my-3 -mr-3 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-gold" aria-label={`Edit ${k.toLowerCase()}`}>
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </dl>
                  <p className="text-sm text-muted-foreground">
                    When you submit, an automatic check reads your listing. It's usually live within a minute; some wait for a quick review. If something needs fixing, you'll see exactly what.
                  </p>
                </div>
              )}
            </div>
          </section>

          {!admin && editId && listingId && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 text-red-700 dark:text-red-300 hover:bg-destructive/15 hover:text-red-800 dark:hover:text-red-200"
                onClick={() =>
                  confirm({
                    title: `Delete "${draft.title || "Untitled"}"?`,
                    body: (
                      <>
                        <p>It disappears from Epiphany for good. This can't be undone.</p>
                        <p>Bookings already made keep their code, so honour them or contact the people who booked.</p>
                      </>
                    ),
                    confirmLabel: "Delete listing",
                    destructive: true,
                    success: "Listing deleted",
                    onConfirm: async () => {
                      await deleteListing(listingId);
                      guardedRef.current = false;
                      navigate("/account", { replace: true });
                    },
                  })
                }
              >
                <Trash2 aria-hidden="true" />
                Delete this listing
              </Button>
            </div>
          )}

          {/* Desktop step buttons. */}
          <div className="hidden items-center justify-between md:flex">
            {/* On the first step, Back leaves the form (the draft is kept) instead of doing nothing. */}
            <Button type="button" variant="ghost" size="lg" onClick={() => (step === 0 ? goBack() : go(step - 1))}>
              <ArrowLeft aria-hidden="true" /> Back
            </Button>
            {isLast ? (
              <Button type="button" variant="gold" size="lg" onClick={submit} disabled={!t || checking}>Submit for check</Button>
            ) : (
              <Button type="button" variant="gold" size="lg" onClick={() => go(step + 1)} disabled={!t}>Continue</Button>
            )}
          </div>
        </div>

        {/* Live preview. */}
        <aside className="hidden lg:block" aria-label="Live preview">
          <div className="sticky top-24 space-y-4">
            <p className="text-sm font-medium text-muted-foreground">Live preview</p>
            {t ? (
              <ListingCard listing={preview} preview />
            ) : (
              <div className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">Choose what you're posting to see the preview.</div>
            )}
            {t && (
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-sm font-medium">{liveCheck.pass ? "Ready to submit" : `${liveCheck.fixes.length} thing${liveCheck.fixes.length === 1 ? "" : "s"} still missing`}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                  <div className={cn("h-full rounded-full transition-all", liveCheck.pass ? "bg-success" : "bg-gold")} style={{ width: `${Math.max(8, 100 - liveCheck.fixes.length * 12)}%` }} />
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Mobile step bar. */}
      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur md:hidden">
        <div className="container flex items-center gap-3 py-3">
          <Button type="button" variant="outline" size="lg" onClick={() => (step === 0 ? goBack() : go(step - 1))} aria-label={step === 0 ? "Leave the form" : `Back to ${STEPS[step - 1].label.toLowerCase()}`} className="px-4">
            <ArrowLeft aria-hidden="true" />
          </Button>
          {isLast ? (
            <Button type="button" variant="gold" size="lg" className="flex-1" onClick={submit} disabled={!t || checking}>Submit for check</Button>
          ) : (
            <Button type="button" variant="gold" size="lg" className="flex-1" onClick={() => go(step + 1)} disabled={!t}>
              Continue to {STEPS[step + 1].label.toLowerCase()}
            </Button>
          )}
        </div>
      </div>

      <CheckOverlay
        open={checking}
        step={checkStep}
        note={
          checkSlow
            ? "This is taking longer than usual. Hang on: if the check doesn't finish soon, your listing is saved and goes to a person to look at."
            : moderationAvailable() ? undefined : "On this test copy only the rules run. The full check runs once the app is connected to its server."
        }
      />
    </Frame>
  );
}
