// Copied from web/src/lib/constants.ts (read-only there). Keep in step by hand
// when the app's categories change: the scraper must not import across folders.
export const CATEGORIES = {
  event: ["Music", "Arts & culture", "Food & drink", "Sports", "Business & tech", "Community", "Nightlife", "Family"],
  place: ["Nature & parks", "History & memorials", "Museums & galleries", "Markets", "Restaurants & cafés", "Hotels & stays", "Day trips", "Landmarks"],
  item: ["Crafts & art", "Fashion", "Food & coffee", "Home", "Beauty", "Electronics", "Other"],
};

export const ALL_CATEGORIES = [...new Set(Object.values(CATEGORIES).flat())];

export const PRICE_RANGES = [
  "Free entry",
  "Under RWF 5,000",
  "RWF 5,000 to 20,000",
  "RWF 20,000 to 50,000",
  "Over RWF 50,000",
];

export const USER_AGENT = "EpiphanyBot/0.1";
/** Rwanda's bounding box, a little padded. */
export const RWANDA_BBOX = { minLat: -2.9, maxLat: -1.0, minLng: 28.8, maxLng: 31.0 };
/** Rwanda is UTC+2 all year (no daylight saving). */
export const RW_OFFSET = "+02:00";
