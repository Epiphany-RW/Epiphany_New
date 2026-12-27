// Dependency-free HTML helpers: JSON-LD, readable text, links, images, meta.

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", eacute: "é", copy: "©", reg: "®" };

export function decodeEntities(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m)
    .replace(/ /g, " ");
}

function flatten(node, out) {
  if (Array.isArray(node)) node.forEach((n) => flatten(n, out));
  else if (node && typeof node === "object") {
    if (Array.isArray(node["@graph"])) flatten(node["@graph"], out);
    else out.push(node);
  }
  return out;
}

export function extractJsonLd(html) {
  const out = [];
  const re = /<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of String(html).matchAll(re)) {
    try {
      flatten(JSON.parse(m[1].trim()), out);
    } catch {
      /* a broken block on the page: skip it */
    }
  }
  return out;
}

export function htmlToText(html) {
  return decodeEntities(
    String(html)
      .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function abs(href, base) {
  try {
    const u = new URL(decodeEntities(href.trim()), base);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

export function extractLinks(html, baseUrl) {
  const set = new Set();
  for (const m of String(html).matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) {
    if (m[1].startsWith("#")) continue;
    const u = abs(m[1], baseUrl);
    if (u) set.add(u);
  }
  return [...set];
}

export function metaContent(html, key) {
  const re1 = new RegExp(`<meta[^>]+(?:property|name)\\s*=\\s*["']${key}["'][^>]*content\\s*=\\s*["']([^"']*)["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content\\s*=\\s*["']([^"']*)["'][^>]*(?:property|name)\\s*=\\s*["']${key}["']`, "i");
  const m = String(html).match(re1) || String(html).match(re2);
  return m ? decodeEntities(m[1]).trim() || null : null;
}

export function extractMeta(html) {
  const t = String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return {
    title: t ? decodeEntities(t[1]).replace(/\s+/g, " ").trim() : null,
    ogTitle: metaContent(html, "og:title"),
    ogDescription: metaContent(html, "og:description"),
    ogImage: metaContent(html, "og:image"),
    siteName: metaContent(html, "og:site_name"),
  };
}

/** The alt text of the <img> showing this URL (or og:image:alt for the og:image), for the image check. */
export function imageAlt(html, imageUrl, baseUrl) {
  if (!imageUrl) return null;
  const og = metaContent(html, "og:image");
  if (og && abs(og, baseUrl) === imageUrl) return metaContent(html, "og:image:alt");
  for (const m of String(html).matchAll(/<img\b[^>]*>/gi)) {
    const src = m[0].match(/\b(?:data-src|src)\s*=\s*["']([^"']+)["']/i);
    if (!src || abs(src[1], baseUrl) !== imageUrl) continue;
    const alt = m[0].match(/\balt\s*=\s*["']([^"']*)["']/i);
    return alt ? decodeEntities(alt[1]).trim().slice(0, 200) || null : null;
  }
  return null;
}

/**
 * A photo credit stated in the page text, if any: "Photo: Jean Bosco",
 * "Photo by Jean Bosco", "Photo credit: RDB", "Photos courtesy of Inema Arts".
 */
export function statedPhotoCredit(text) {
  const m = String(text).match(/\b(?:[Pp]hotos?|[Pp]hotographs?|[Pp]hotography)(?:\s+(?:[Cc]redits?|[Cc]ourtesy\s+of|[Cc]ourtesy))?\s*(?::|by|©)\s*([A-Z][\p{L}'’.&-]*(?:[ \t]+[A-Z][\p{L}'’.&-]*){0,4})/u)
    || String(text).match(/\b(?:[Pp]hotos?|[Pp]hotographs?|[Pp]hotography)\s+[Cc]ourtesy\s+of\s+([A-Z][\p{L}'’.&-]*(?:[ \t]+[A-Z][\p{L}'’.&-]*){0,4})/u);
  return m ? m[1].trim().replace(/[.&-]+$/, "").slice(0, 120) : null;
}

/** Every image URL on the page (og:image first), absolute, without duplicates. */
export function extractImages(html, baseUrl) {
  const set = new Set();
  const og = metaContent(html, "og:image");
  if (og) { const u = abs(og, baseUrl); if (u) set.add(u); }
  for (const m of String(html).matchAll(/<img\b[^>]*>/gi)) {
    const src = m[0].match(/\b(?:data-src|src)\s*=\s*["']([^"']+)["']/i);
    if (!src || src[1].startsWith("data:")) continue;
    const u = abs(src[1], baseUrl);
    if (u) set.add(u);
  }
  return [...set];
}
