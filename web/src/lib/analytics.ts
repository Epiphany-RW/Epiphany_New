/**
 * Listing views and clicks, so Epiphany can see what people find useful.
 * track() is fire-and-forget: it never waits on the network before the page
 * reacts, never throws, and sends no names (the database links a signed-in
 * visit to the account itself, from the session). See the privacy policy.
 */
import { trackListingEvent } from "./store";
import type { DeviceKind, ListingEventKind } from "./types";

const SID_KEY = "ep_sid";
const REF_KEY = "ep_ref";

/** A random id for this browser (kept in localStorage), so repeat views can be told apart from new visitors. */
function sessionId(): string {
  try {
    const have = localStorage.getItem(SID_KEY);
    if (have && have.length >= 16 && have.length <= 64) return have;
    const id = crypto.randomUUID().replace(/-/g, "");
    localStorage.setItem(SID_KEY, id);
    return id;
  } catch {
    // Storage blocked (private mode): an id for this page load only.
    return Math.random().toString(36).slice(2).padEnd(16, "0") + Date.now().toString(36);
  }
}

/** "l.wa.me" -> "whatsapp", "www.google.co.uk" -> "google"; other sites keep their host. */
export function referrerName(host: string): string {
  const h = host.toLowerCase().replace(/^www\./, "");
  if (/(^|\.)wa\.me$|whatsapp/.test(h)) return "whatsapp";
  if (/(^|\.)google\./.test(h)) return "google";
  if (/(^|\.)instagram\.com$/.test(h)) return "instagram";
  if (/(^|\.)facebook\.com$|(^|\.)fb\.(com|me)$/.test(h)) return "facebook";
  if (h === "t.co" || /(^|\.)(x|twitter)\.com$/.test(h)) return "x";
  return h.slice(0, 100);
}

/**
 * Where this visit came from, worked out once when the site opens and kept
 * for the browser tab (sessionStorage), so moving between pages keeps it.
 * utm_source wins over the referring page; our own pages count as direct.
 */
function visitReferrer(): string {
  try {
    const kept = sessionStorage.getItem(REF_KEY);
    if (kept) return kept;
  } catch {
    /* storage blocked */
  }
  let ref = "direct";
  const utm = new URLSearchParams(window.location.search).get("utm_source")?.trim();
  if (utm) ref = referrerName(utm.replace(/^https?:\/\//, "").split("/")[0]);
  else if (document.referrer) {
    try {
      const host = new URL(document.referrer).host;
      if (host && host !== window.location.host) ref = referrerName(host);
    } catch {
      /* not a URL */
    }
  }
  try {
    sessionStorage.setItem(REF_KEY, ref);
  } catch {
    /* storage blocked */
  }
  return ref;
}
// Read before the app's own navigation can change anything.
const REFERRER = typeof window !== "undefined" ? visitReferrer() : "direct";

/** Phone, tablet or desktop, from the screen and the pointer, not from personal details. */
function device(): DeviceKind {
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  const short = Math.min(window.screen.width, window.screen.height);
  if (/iPad|Tablet/i.test(navigator.userAgent) || (coarse && short >= 600 && short < 1100)) return "tablet";
  if (coarse || short < 600) return "phone";
  return "desktop";
}

/** Count a view or click on a listing. Returns at once; failures are dropped. */
export function track(listingId: string, kind: ListingEventKind): void {
  if (!listingId) return;
  const send = () => {
    try {
      void trackListingEvent({ listingId, kind, sessionId: sessionId(), referrer: REFERRER, device: device() }).catch(() => undefined);
    } catch {
      /* never break the page */
    }
  };
  // Let the click or navigation happen first.
  if ("requestIdleCallback" in window) window.requestIdleCallback(send, { timeout: 2000 });
  else setTimeout(send, 0);
}
