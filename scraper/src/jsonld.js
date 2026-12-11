// schema.org Event / Place / Product -> Epiphany listing, no AI needed.
import { decodeEntities } from "./html.js";
import { toIso, toEndIso } from "./dates.js";
import { guessCategory } from "./categorize.js";

const PLACE_TYPES = new Set([
  "Place", "TouristAttraction", "TouristDestination", "LocalBusiness", "Museum", "ArtGallery", "Restaurant", "CafeOrCoffeeShop",
  "FoodEstablishment", "BarOrPub", "Hotel", "LodgingBusiness", "Resort", "BedAndBreakfast", "Hostel", "Park", "NationalPark",
  "LandmarksOrHistoricalBuildings", "Market", "Landform", "CivicStructure",
]);
const PRODUCT_TYPES = new Set(["Product", "ProductGroup", "IndividualProduct", "ProductModel"]);
const EXCERPT_MAX = 220;

const types = (o) => [].concat(o?.["@type"] || []).map(String);
const str = (v) => (typeof v === "string" ? decodeEntities(v).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "");

export function kindOf(o) {
  const t = types(o);
  if (t.some((x) => x === "Event" || x.endsWith("Event") || x === "Festival")) return "event";
  if (t.some((x) => PRODUCT_TYPES.has(x))) return "item";
  if (t.some((x) => PLACE_TYPES.has(x))) return "place";
  return null;
}

function firstImage(img) {
  if (!img) return null;
  if (typeof img === "string") return img;
  if (Array.isArray(img)) return firstImage(img[0]);
  return img.url || img.contentUrl || null;
}

/** Who the page's JSON-LD credits for the image (ImageObject author, creditText or copyrightHolder), if anyone. */
function imageCredit(img) {
  if (Array.isArray(img)) return imageCredit(img[0]);
  if (!img || typeof img !== "object") return null;
  const name = (x) => (typeof x === "string" ? x : Array.isArray(x) ? name(x[0]) : x?.name ?? null);
  const c = img.creditText || name(img.author) || name(img.creator) || name(img.copyrightHolder);
  return typeof c === "string" && c.trim() ? c.trim().slice(0, 120) : null;
}

function excerpt(text) {
  if (text.length <= EXCERPT_MAX) return text;
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [];
  let out = "";
  for (const s of sentences) {
    if ((out + s).length > EXCERPT_MAX) break;
    out += s;
  }
  return (out || text.slice(0, EXCERPT_MAX - 1).replace(/\s+\S*$/, "") + "…").trim();
}

function address(a) {
  if (!a) return [];
  if (typeof a === "string") return [str(a)];
  return [a.streetAddress, a.addressLocality, a.addressRegion].map(str).filter(Boolean);
}

function locationOf(loc) {
  const l = Array.isArray(loc) ? loc[0] : loc;
  if (!l) return null;
  if (typeof l === "string") return { name: str(l), lat: null, lng: null };
  const parts = [str(l.name), ...address(l.address)].filter(Boolean);
  const uniq = parts.filter((p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i);
  const geo = l.geo || {};
  const lat = geo.latitude != null ? Number(geo.latitude) : null;
  const lng = geo.longitude != null ? Number(geo.longitude) : null;
  if (!uniq.length && lat == null) return null;
  return { name: uniq.join(", "), lat: Number.isFinite(lat) ? lat : null, lng: Number.isFinite(lng) ? lng : null };
}

function priceOf(o, notes) {
  if (o.isAccessibleForFree === true || o.isAccessibleForFree === "true") return 0;
  const offers = [].concat(o.offers || []);
  for (const off of offers) {
    const spec = [].concat(off.priceSpecification || [])[0] || {};
    const raw = off.price ?? off.lowPrice ?? spec.price;
    if (raw == null || raw === "") continue;
    const cur = String(off.priceCurrency || spec.priceCurrency || "").toUpperCase();
    const n = Number(String(raw).replace(/[, ]/g, ""));
    if (!Number.isFinite(n)) continue;
    if (n === 0) return 0;
    if (cur === "RWF" || cur === "FRW") return Math.round(n);
    notes.push(`Price on source: ${cur || "unknown currency"} ${raw}. Not converted; enter the RWF price after checking with the seller.`);
    return null;
  }
  return null;
}

/** @returns listing (partial) or null when the object is not something we list. */
export function fromJsonLd(o, { pageUrl, sourceName }) {
  const type = kindOf(o);
  if (!type) return null;
  const title = str(o.name);
  if (!title) return null;
  const notes = [];
  const confidence = { title: "high" };

  const fullDesc = str(o.description);
  const description = excerpt(fullDesc);
  if (description) {
    notes.push("Description is a short excerpt from the source. Rewrite it in our own words before publishing.");
    confidence.description = "medium";
  }

  const l = { type, title, description, descriptionOwnWords: false, sourceName, sourceUrl: pageUrl, reviewNotes: notes, confidence };

  const cat = guessCategory(type, types(o), `${title} ${fullDesc}`, title);
  l.category = cat.category;
  confidence.category = cat.confidence;

  // A ProductGroup (Shopify and others) keeps image and offers on its variants.
  const variant = Array.isArray(o.hasVariant) ? o.hasVariant[0] || {} : {};
  const img = firstImage(o.image) || firstImage(variant.image);
  if (img) {
    try { l.image = new URL(img, pageUrl).toString(); confidence.image = "high"; l.imageCredit = imageCredit(o.image) || imageCredit(variant.image); } catch { l.image = null; }
  } else l.image = null;

  const offerSrc = o.offers ? o : { ...o, offers: variant.offers };
  l.price = priceOf(offerSrc, notes);
  if (l.price != null) confidence.price = "high";
  const avail = [].concat(offerSrc.offers || []).map((x) => String(x?.availability || "")).join(" ");
  if (type === "item" && /OutOfStock|SoldOut/i.test(avail)) notes.push("Source shows this as out of stock.");

  if (type === "event") {
    const start = toIso(o.startDate);
    l.date = start?.iso ?? null;
    l.endsAt = toEndIso(o.endDate, l.date);
    if (start?.dateOnly) { l.dateOnly = true; notes.push("Source gives the date but no start time. Add the time if you can confirm it."); }
    // The day itself is stated; a missing start time is noted for the reviewer, not counted against the date.
    confidence.date = start ? "high" : "low";
    const es = String(o.eventStatus || "");
    l.eventStatus = /Cancelled/i.test(es) ? "cancelled" : /Postponed|Rescheduled/i.test(es) ? "postponed" : es ? "scheduled" : "unknown";
    l.location = locationOf(o.location);
  } else if (type === "place") {
    l.location = locationOf(o) ;
    l.hours = typeof o.openingHours === "string" ? str(o.openingHours) : Array.isArray(o.openingHours) ? o.openingHours.map(str).join(", ") : null;
  } else {
    l.location = null;
    l.stock = null;
  }
  // The venue is stated in structured data: high. Coordinates are rated separately when geocoded.
  if (l.location) confidence.location = l.location.name ? "high" : "medium";
  return l;
}
