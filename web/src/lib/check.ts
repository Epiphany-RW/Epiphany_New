import { BOOKING_NOTE_MAX, isBookingUrl } from "./booking";
import { CATEGORIES, PRICE_RANGES } from "./constants";
import { eventEndMs } from "./format";
import type { Listing } from "./types";

/**
 * The automatic listing check. A stand-in for the AI review that will run on
 * the server: plain rules that return specific fixes the poster can act on.
 * Each fix names the form step it belongs to so the form can jump there.
 */
export type FixStep = "type" | "basics" | "photo" | "location" | "details";
export interface Fix {
  step: FixStep;
  text: string;
}
export interface CheckResult {
  pass: boolean;
  fixes: Fix[];
}

const BANNED = [
  "guaranteed profit", "double your money", "betting", "casino", "loan", "crypto",
  "investment opportunity", "weapon", "drugs", "click here",
];

export function checkListing(l: Partial<Listing>): CheckResult {
  const fixes: Fix[] = [];
  const add = (step: FixStep, text: string) => fixes.push({ step, text });
  const title = (l.title || "").trim();
  const desc = (l.description || "").trim();
  const text = `${title} ${desc}`.toLowerCase();

  if (!l.type || !CATEGORIES[l.type]) add("type", "Choose whether this is an event, a place or something to sell.");
  if (title.length < 6) add("basics", "Give it a clearer title (at least 6 characters) that says what it is.");
  if (title.length > 80) add("basics", "Shorten the title to 80 characters or fewer.");
  if (title.length > 8 && title === title.toUpperCase() && /[A-Z]/.test(title)) add("basics", "Write the title in normal case, not ALL CAPS.");
  if (desc.length < 40) add("basics", "Describe it in at least a couple of sentences (40+ characters): what it is, who it is for, what to expect.");
  if (l.type && !CATEGORIES[l.type]?.includes(l.category || "")) add("basics", "Pick a category.");
  if (!l.image) add("photo", "Add a real photo of the event, place or item.");
  // Items sent by delivery don't need a place; pickup-only items, events and places do.
  const needsPlace = !(l.type === "item" && l.delivery);
  if (needsPlace && (!l.location || l.location.lat == null || !l.location.name?.trim())) add("location", "Set the location: type the area or address and tap the map to drop the pin.");

  if (l.type === "event") {
    if (!l.date) add("details", "Add the date and start time.");
    else if ((l.endsAt ? eventEndMs(l) : +new Date(l.date)) < Date.now()) add("details", l.endsAt ? "This event has already ended. Events must be upcoming or still running." : "The date is in the past. Events must be upcoming.");
    if (l.date && l.endsAt) {
      const span = +new Date(l.endsAt) - +new Date(l.date);
      if (span <= 0) add("details", "The end must be after the start.");
      else if (span > 60 * 864e5) add("details", "An event can run for up to 60 days. For longer, list it as a place.");
    }
    // Events found on the web often have no price yet; they show "Price TBA".
    if (l.price == null && l.source !== "scraped") add("details", "Say whether the event is free or enter the ticket price in RWF.");
    if (l.capacity != null && (!Number.isInteger(l.capacity) || l.capacity < 1)) add("details", "Capacity must be a whole number above 0, or leave it empty for no limit.");
  }
  if (l.type === "place") {
    if (!l.hours?.trim()) add("details", "Add opening hours, for example \"Mon to Sat, 8:00 to 17:00\".");
    if (!l.priceRange || !PRICE_RANGES.includes(l.priceRange)) add("details", "Choose a price range so visitors know what to expect.");
  }
  if (l.type === "item") {
    if (!(l.price != null && l.price > 0)) add("details", "Add a price in RWF for the item.");
    if (l.stock == null || !Number.isInteger(l.stock) || l.stock < 1) add("details", "Say how many you have in stock (at least 1).");
    if (!l.delivery && !l.pickup) add("details", "Choose delivery, pickup or both so buyers know how they get it.");
  }
  if (l.price != null && (l.price < 0 || l.price > 50_000_000)) add("details", "The price looks wrong. Enter it in RWF, numbers only.");
  if (l.bookingUrl?.trim() && !isBookingUrl(l.bookingUrl)) add("details", "The booking link must be the full address of the official page, starting with https://.");
  if ((l.bookingNote?.trim().length ?? 0) > BOOKING_NOTE_MAX) add("details", `Shorten the booking note to ${BOOKING_NOTE_MAX} characters or fewer.`);

  const hit = BANNED.find((w) => text.includes(w));
  if (hit) add("basics", `This looks like something we don't allow on Epiphany ("${hit}"). Listings must be events, places or goods.`);
  if (/(https?:\/\/|www\.)/i.test(desc) && l.source !== "scraped") add("basics", "Remove links from the description. People contact you through the buttons on the listing.");
  if (/\b0?7[2389]\d{7}\b|\+?250\s?7\d{8}/.test(text)) add("basics", "Remove phone numbers from the description. Your WhatsApp button shows automatically.");

  return { pass: fixes.length === 0, fixes };
}
