// The photo finder (Tobi, 27 Dec 2026): for an event that has no image from its source, look for the
// OFFICIAL promo image on the event's own page (the page its source links to, its booking link) and use it
// with credit, instead of leaving it in "Needs a photo".
//
// - Pages: only https pages the source gives for the event. Never a competitor (sources.json
//   "competitor": true), never a configured source's own site (the scraper already read those with their
//   own image rules; that also covers sources with images_allowed off), never social media, search engines,
//   stock photo sites, news sites, event aggregators or link shorteners.
// - Fetched through the polite Fetcher (robots.txt, generic User-Agent, delay per host, cache).
// - From the page: og:image, then twitter:image, then the JSON-LD Event image.
// - Checks: https, an image content type, at least 600 x 300 pixels (read from the file header), not a
//   thin banner strip, not SVG, not a transparent PNG/WebP, no logo/icon words in the file path or alt
//   text, and not an image another event already uses (one image found for two events goes to neither:
//   it is most likely the site's general share image).
import { extractJsonLd, metaContent, decodeEntities } from "./html.js";
import { kindOf } from "./jsonld.js";
import { normText } from "./validate.js";

export const PHOTO_FINDER_LICENSE = "Official event image, shown with credit; removed if the owner asks";
export const MIN_WIDTH = 600;
export const MIN_HEIGHT = 300;
const MAX_PAGES = 3;
const MAX_IMAGES_PER_PAGE = 3;

// Sites we never take a picture from. Not exhaustive for news: the main Rwandan and international outlets.
const NEVER = {
  "a social media site (images there need a login or expire)": ["facebook.com", "fb.com", "fbcdn.net", "fbsbx.com", "instagram.com", "cdninstagram.com", "x.com", "twitter.com", "twimg.com", "t.co", "linkedin.com", "licdn.com", "tiktok.com", "tiktokcdn.com", "youtube.com", "youtu.be", "ytimg.com", "whatsapp.com", "whatsapp.net", "threads.net", "pinterest.com", "pinimg.com", "snapchat.com", "t.me", "telegram.org", "flickr.com", "staticflickr.com"],
  "a search engine": ["bing.com", "duckduckgo.com", "yahoo.com", "baidu.com", "ecosia.org", "search.brave.com", "ask.com", "gstatic.com"],
  "a stock photo site": ["shutterstock.com", "istockphoto.com", "stock.adobe.com", "adobestock.com", "alamy.com", "dreamstime.com", "depositphotos.com", "123rf.com", "unsplash.com", "pexels.com", "pixabay.com", "freepik.com", "vecteezy.com", "bigstockphoto.com", "canva.com"],
  "a news site": ["newtimes.co.rw", "igihe.com", "ktpress.rw", "kigalitoday.com", "taarifa.rw", "rba.co.rw", "chronicles.rw", "umuseke.rw", "inyarwanda.com", "panorama.rw", "theeastafrican.co.ke", "allafrica.com", "africanews.com", "bbc.com", "bbc.co.uk", "cnn.com", "reuters.com", "apnews.com", "aljazeera.com", "theguardian.com", "nytimes.com", "nation.africa", "monitor.co.ug", "citizen.digital"],
  "an event aggregator or ticket reseller, not the organiser": ["eventbrite.com", "eventbrite.co.uk", "allevents.in", "ticqet.rw", "10times.com", "conferenceindex.org", "conferencealerts.com", "allconferencealert.com", "waset.org", "meetup.com", "ticketmaster.com"],
  "a link shortener or link page": ["bit.ly", "tinyurl.com", "ow.ly", "buff.ly", "linktr.ee", "rebrand.ly", "lnkd.in"],
};
const NEVER_PATTERNS = [
  [/(^|\.)google\.[a-z.]+$/, "a search engine"],
  [/(^|\.)yandex\.[a-z.]+$/, "a search engine"],
  [/(^|\.)gettyimages\.[a-z.]+$/, "a stock photo site"],
];

const bare = (host) => String(host || "").toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
const under = (host, domain) => host === domain || host.endsWith("." + domain);
const hostOf = (u) => { try { return bare(new URL(u).hostname); } catch { return null; } };

/** Why a site is never used for photos (social, search, stock, news, aggregator, shortener), or null. */
export function neverReason(host) {
  const h = bare(host);
  for (const [why, domains] of Object.entries(NEVER)) {
    const d = domains.find((x) => under(h, x));
    if (d) return `${why} (${d})`;
  }
  for (const [re, why] of NEVER_PATTERNS) if (re.test(h)) return `${why} (${h})`;
  return null;
}

/** The same picture whatever its size query or host case: for "is this image already used". */
export function imageKey(u) {
  try {
    const x = new URL(u);
    return `${bare(x.hostname)}${decodeURIComponent(x.pathname)}`;
  } catch {
    return String(u || "");
  }
}

function firstImage(img) {
  if (!img) return null;
  if (typeof img === "string") return img;
  if (Array.isArray(img)) return firstImage(img[0]);
  return img.url || img.contentUrl || null;
}

function abs(u, base) {
  try {
    const x = new URL(decodeEntities(String(u).trim()), base);
    return /^https?:$/.test(x.protocol) ? (x.hash = "", x.toString()) : null;
  } catch {
    return null;
  }
}

/** The page's promo image candidates, in order: og:image, twitter:image, JSON-LD Event image. */
export function pickImageUrls(html, pageUrl) {
  const out = [];
  const add = (raw, alt, from) => {
    const url = raw ? abs(raw, pageUrl) : null;
    if (url && !out.some((x) => x.url === url)) out.push({ url, alt: alt || null, from });
  };
  add(metaContent(html, "og:image:secure_url") || metaContent(html, "og:image"), metaContent(html, "og:image:alt"), "og:image");
  add(metaContent(html, "twitter:image") || metaContent(html, "twitter:image:src"), metaContent(html, "twitter:image:alt"), "twitter:image");
  for (const o of extractJsonLd(html)) if (kindOf(o) === "event") add(firstImage(o.image), null, "JSON-LD Event.image");
  return out;
}

const LOGO_WORDS = /(^|[^a-z])(logos?|icons?|favicons?|sprites?|placeholders?|avatars?|badges?|default|fallback|no-?image)([^a-z]|$)/i;

/**
 * Why this image is not a usable promo picture, or null when it is.
 * @param {{url:string, alt?:string|null}} img
 * @param {{status:number, contentType?:string, format?:string|null, width?:number, height?:number, alpha?:boolean}|null} info
 *   the header read by Fetcher.getImageInfo; null to check only the URL and alt text (before downloading)
 */
export function judgeImage(img, info) {
  let path;
  try {
    const u = new URL(img.url);
    if (u.protocol !== "https:") return "the image is not on an https address";
    path = decodeURIComponent(u.pathname);
  } catch {
    return "the image address is not valid";
  }
  if (LOGO_WORDS.test(path)) return `the file name looks like a logo or icon (${path.split("/").pop()})`;
  if (img.alt && LOGO_WORDS.test(img.alt)) return `the alt text says it is a logo or icon ("${String(img.alt).slice(0, 80)}")`;
  if (/\.svg$/i.test(path)) return "it is an SVG (vector graphics are almost always logos)";
  if (/\.(php|aspx?|cgi|jsp)$/i.test(path) || /admin-ajax/i.test(path)) return "made by a script (say a video thumbnail with a play button), not an image file";
  if (!info) return null;
  if (info.status !== 200) return `the image gave HTTP ${info.status}`;
  if (/svg/.test(info.contentType || "")) return "it is an SVG (vector graphics are almost always logos)";
  if (!/^image\//.test(info.contentType || "")) return `not an image (content type ${info.contentType || "missing"})`;
  if (!info.format || !info.width || !info.height) return "its size could not be read from the file";
  const { width: w, height: h } = info;
  if (w < MIN_WIDTH || h < MIN_HEIGHT) return `too small (${w} x ${h}; at least ${MIN_WIDTH} x ${MIN_HEIGHT} needed)`;
  if (w / h > 4 || h / w > 4) return `a thin strip (${w} x ${h}), not a promo picture`;
  if (info.alpha) return `a transparent ${info.format.toUpperCase()} (${w} x ${h}), usually a logo`;
  return null;
}

/** The organiser's or site's name for the credit: og:site_name, the JSON-LD organiser, else the host. */
function siteName(html, pageUrl) {
  const og = metaContent(html, "og:site_name");
  if (og) return og.slice(0, 120);
  for (const o of extractJsonLd(html)) {
    if (kindOf(o) !== "event") continue;
    const org = [].concat(o.organizer || [])[0];
    const name = typeof org === "string" ? org : org?.name;
    if (typeof name === "string" && name.trim()) return name.trim().slice(0, 120);
  }
  return hostOf(pageUrl);
}

/** Pages to look at for a listing: the page its source links to, then its booking and organiser links. */
export function candidatePages(l) {
  const out = [];
  for (const u of [l.sourceUrl, l.eventUrl, l.bookingUrl, l.organiserUrl]) {
    if (typeof u === "string" && u.trim() && !out.includes(u.trim())) out.push(u.trim());
  }
  return out;
}

export class PhotoFinder {
  /**
   * @param {{fetcher: {get(url:string):Promise<any>, getImageInfo(url:string):Promise<any>}, sources?: object[]}} opts
   *   sources: every configured source (on or off), from sources.json and the admin table.
   */
  constructor({ fetcher, sources = [] }) {
    this.fetcher = fetcher;
    this.skip = new Map();
    const rank = (s) => (s.competitor ? 0 : s.imagesAllowed === false ? 1 : 2);
    for (const s of [...sources].sort((a, b) => rank(a) - rank(b))) {
      const why = s.competitor ? `a competitor (${s.name})` : s.imagesAllowed === false ? `${s.name}'s site, whose images are switched off`
        : `a configured source's own site (${s.name}), already read by the scraper`;
      for (const u of [s.url, s.feed]) {
        const h = u ? hostOf(u) : null;
        if (h && !this.skip.has(h)) this.skip.set(h, why);
      }
    }
  }

  /** Why a page or image address is never used, or null. */
  blockReason(url) {
    let u;
    try { u = new URL(url); } catch { return "not a valid address"; }
    if (u.protocol !== "https:") return "not an https page";
    if (/\/(tags?|categor(y|ies)|authors?|archives?|search)\//i.test(u.pathname) || u.searchParams.has("s")) return "a tag, category or search archive page, not the event's own page";
    const h = bare(u.hostname);
    for (const [host, why] of this.skip) if (under(h, host)) return why;
    return neverReason(h);
  }

  /** @returns {Promise<{found:boolean, image?:string, alt?:string|null, from?:string, page?:string, author?:string, reason?:string}>} */
  async findFor(l) {
    const reasons = [];
    const pages = candidatePages(l);
    if (!pages.length) return { found: false, reason: "the source gives no page for this event" };
    for (const url of pages.slice(0, MAX_PAGES)) {
      const r = await this.fromPage(url, reasons);
      if (r) return r;
    }
    return { found: false, reason: reasons.join("; ") };
  }

  /**
   * The promo image of one page, after every check (block lists, robots, status, redirects, image quality),
   * or null with the reasons pushed to `reasons`.
   * @param {string} url
   * @param {string[]} reasons
   * @param {(html:string, pageUrl:string) => string|null} [accept] an extra check on the page; a string says why it is refused
   */
  async fromPage(url, reasons, accept = null) {
    const why = this.blockReason(url);
    if (why) { reasons.push(`${url}: ${why}`); return null; }
    let res;
    try { res = await this.fetcher.get(url); } catch (e) { reasons.push(`${url}: ${e.message}`); return null; }
    if (res.blocked) { reasons.push(`${url}: robots.txt disallows it`); return null; }
    if (res.status !== 200) { reasons.push(`${url}: HTTP ${res.status}`); return null; }
    const page = res.url || url;
    const moved = page !== url ? this.blockReason(page) : null;
    if (moved) { reasons.push(`${url} redirects to ${page}: ${moved}`); return null; }
    const off = accept ? accept(res.body, page) : null;
    if (off) { reasons.push(`${url}: ${off}`); return null; }
    const imgs = pickImageUrls(res.body, page).slice(0, MAX_IMAGES_PER_PAGE);
    if (!imgs.length) { reasons.push(`${url}: no og:image, twitter:image or JSON-LD Event image`); return null; }
    for (const img of imgs) {
      const pre = judgeImage(img, null) || this.blockReason(img.url);
      if (pre) { reasons.push(`${img.url}: ${pre}`); continue; }
      let info;
      try { info = await this.fetcher.getImageInfo(img.url); } catch (e) { reasons.push(`${img.url}: ${e.message}`); continue; }
      if (info.blocked) { reasons.push(`${img.url}: robots.txt disallows it`); continue; }
      const bad = (info.url && info.url !== img.url ? this.blockReason(info.url) : null) || judgeImage(img, info);
      if (bad) { reasons.push(`${img.url}: ${bad}`); continue; }
      return { found: true, image: img.url, alt: img.alt, from: img.from, page, author: siteName(res.body, page), size: `${info.width}x${info.height}` };
    }
    return null;
  }

  /**
   * Look for a photo for every event in `listings` that has none, and set it on the listing.
   * @param {object[]} listings
   * @param {{taken?: Map<string,string>, lookup?: (l:object) => Promise<object>}} [opts] taken: imageKey -> title of the
   *   listing already using that image; lookup: how to look for one listing's photo (default: its own pages, findFor)
   * @returns {Promise<{tried:number, found:number, notFound:number, results:object[]}>}
   */
  async findAll(listings, { taken = new Map(), lookup = (l) => this.findFor(l) } = {}) {
    for (const l of listings) if (l.image) taken.set(imageKey(l.image), l.title);
    const want = listings.filter((l) => l.type === "event" && !l.image);
    const results = [];
    for (const l of want) results.push({ title: l.title, listing: l, ...(await lookup(l)) });

    const byImage = new Map();
    for (const r of results.filter((x) => x.found)) {
      const k = imageKey(r.image);
      byImage.set(k, [...(byImage.get(k) || []), r]);
    }
    let found = 0;
    for (const r of results) {
      if (!r.found) continue;
      const k = imageKey(r.image);
      const other = taken.get(k);
      const twins = byImage.get(k).filter((x) => normText(x.title) !== normText(r.title));
      if (other != null && normText(other) !== normText(r.title)) {
        Object.assign(r, { found: false, reason: `${r.image}: the image is already used by "${other}"` });
      } else if (twins.length) {
        Object.assign(r, { found: false, reason: `${r.image}: the same image was also found for "${twins[0].title}", so it is probably the site's general image` });
      } else {
        apply(r.listing, r);
        found++;
      }
    }
    for (const r of results) if (r.found) taken.set(imageKey(r.image), r.title);
    return { tried: want.length, found, notFound: want.length - found, results };
  }
}

/** Put a found photo on a listing, credited to the site it came from. */
export function apply(l, r) {
  l.image = r.image;
  l.imageFrom = "photo-finder";
  l.imageAlt = r.alt ?? null;
  l.photoPage = r.page;
  l.photoFrom = r.from;
  l.photoCredit = { author: r.author, license: PHOTO_FINDER_LICENSE, licenseUrl: null, sourceUrl: r.page };
  l.confidence = { ...(l.confidence || {}), image: "medium" };
  l.reviewNotes = (l.reviewNotes || []).filter((n) => n !== "needs photo");
  l.reviewNotes.push(`Photo found automatically on ${r.page} (${r.from}). Check that it shows this event.`);
}
