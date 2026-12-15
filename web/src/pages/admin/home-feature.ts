/**
 * "Feature on homepage" from the admin Listings page: put a live listing in
 * the homepage carousel. Admin site only (imported only by admin pages).
 */
import { HOME_PICK_MAX, StoreError } from "@/lib/store-core";
import { adminHomeSections, adminReorderHomeSections, adminSaveHomeSection } from "@/lib/store";
import type { HomeSection, Listing } from "@/lib/types";

/** The carousel the button adds to: the one that's on, else the first one there is. */
export function pickCarousel(sections: HomeSection[]): HomeSection | null {
  const featured = sections.filter((s) => s.kind === "featured").sort((a, b) => a.position - b.position);
  return featured.find((s) => s.enabled) ?? featured[0] ?? null;
}

/** Ids in any hand-picked carousel, for the "Featured" state on the Listings page. */
export function featuredIds(sections: HomeSection[]): Set<string> {
  return new Set(sections.filter((s) => s.kind === "featured" && s.mode === "pick").flatMap((s) => s.listingIds));
}

/** Takes the listing out of every hand-picked carousel it's in. Resolves to the confirmation to show. */
export async function unfeatureOnHomepage(l: Listing): Promise<string> {
  const sections = (await adminHomeSections()).filter((s) => s.kind === "featured" && s.mode === "pick" && s.listingIds.includes(l.id));
  for (const s of sections) await adminSaveHomeSection({ ...s, listingIds: s.listingIds.filter((id) => id !== l.id) }, false);
  return sections.length ? `Removed from the homepage carousel.` : "It wasn't in a homepage carousel.";
}

/** Adds the listing to the homepage carousel, creating one at the top if there's none. Resolves to the confirmation to show. */
export async function featureOnHomepage(l: Listing): Promise<string> {
  if (l.status !== "live") throw new StoreError("Only live listings can be featured.");
  const sections = await adminHomeSections();
  const f = pickCarousel(sections);
  if (!f) {
    const id = crypto.randomUUID();
    await adminSaveHomeSection(
      { id, position: 0, enabled: true, kind: "featured", title: "Featured", subtitle: null, mode: "pick", listingIds: [l.id], autoType: null, autoCategory: null, autoSort: "soonest", maxItems: HOME_PICK_MAX },
      true,
    );
    await adminReorderHomeSections([id, ...sections.sort((a, b) => a.position - b.position).map((s) => s.id)]);
    return "Added to a new homepage carousel, at the top of the home page.";
  }
  if (f.mode === "auto") throw new StoreError(`The carousel "${f.title}" fills itself automatically. Switch it to hand-picked in Homepage first.`);
  if (f.listingIds.includes(l.id)) return `Already in the carousel "${f.title}".`;
  if (f.listingIds.length >= HOME_PICK_MAX) throw new StoreError(`The carousel "${f.title}" already has ${HOME_PICK_MAX} listings. Remove one in Homepage first.`);
  await adminSaveHomeSection({ ...f, listingIds: [...f.listingIds, l.id] }, false);
  return f.enabled ? `Added to the carousel "${f.title}".` : `Added to the carousel "${f.title}". It's switched off: turn it on in Homepage.`;
}
