// Deterministic category guess for listings that came from JSON-LD without AI.
// The admin reviews every listing, and confidence says when this is a guess.

const EVENT_TYPES = {
  MusicEvent: "Music", SportsEvent: "Sports", FoodEvent: "Food & drink", BusinessEvent: "Business & tech",
  ExhibitionEvent: "Arts & culture", TheaterEvent: "Arts & culture", DanceEvent: "Arts & culture", Festival: "Arts & culture",
  ScreeningEvent: "Arts & culture", LiteraryEvent: "Arts & culture", VisualArtsEvent: "Arts & culture",
  ChildrensEvent: "Family", SocialEvent: "Community", EducationEvent: "Community", ComedyEvent: "Nightlife",
};
const PLACE_TYPES = {
  Museum: "Museums & galleries", ArtGallery: "Museums & galleries", Restaurant: "Restaurants & cafés", CafeOrCoffeeShop: "Restaurants & cafés",
  FoodEstablishment: "Restaurants & cafés", BarOrPub: "Restaurants & cafés", Hotel: "Hotels & stays", LodgingBusiness: "Hotels & stays",
  Resort: "Hotels & stays", BedAndBreakfast: "Hotels & stays", Hostel: "Hotels & stays", Park: "Nature & parks",
  NationalPark: "Nature & parks", LandmarksOrHistoricalBuildings: "History & memorials", Market: "Markets",
};
const KEYWORDS = {
  event: [
    [/concert|music|jazz|festival of music|dj\b|band/i, "Music"],
    [/race|marathon|cycling|football|basketball|tournament|match|triathlon|sport/i, "Sports"],
    [/summit|forum|conference|tech|startup|business|expo/i, "Business & tech"],
    [/food|dinner|wine|coffee|brunch|tasting/i, "Food & drink"],
    [/art|theatre|theater|film|dance|exhibition|culture|poetry|book/i, "Arts & culture"],
    [/kids|children|family/i, "Family"],
    [/party|club|night/i, "Nightlife"],
  ],
  place: [
    [/memorial|genocide|history|palace|heritage/i, "History & memorials"],
    [/museum|gallery|art cent/i, "Museums & galleries"],
    [/park|forest|lake|mountain|nature|volcano/i, "Nature & parks"],
    [/market/i, "Markets"],
    [/hotel|lodge|stay|guest ?house|resort/i, "Hotels & stays"],
    [/restaurant|caf[eé]|coffee|bar\b/i, "Restaurants & cafés"],
  ],
  // Whole words only. Matched against the title first, then title + description; first hit wins.
  item: [
    [/\b(coffee|tea|honey|chil(i|li)|spices?|chocolate|roast|arabica)\b/i, "Food & coffee"],
    [/\b(carved|woven|basket|baskets|imigongo|sculpture|ornaments?|magnets?|craft|crafts|art)\b/i, "Crafts & art"],
    [/\b(candles?|bowls?|trivets?|utensils?|spoons?|decor|cushions?|wall ?hangings?)\b/i, "Home"],
    [/\b(bags?|jewel(le)?ry|necklaces?|earrings?|bracelets?|shirts?|dress(es)?|scarf|scarves|clothing)\b/i, "Fashion"],
    [/\b(soap|shea|lotion|cream|beauty|skin ?care)\b/i, "Beauty"],
  ],
};

export function guessCategory(type, schemaTypes, text, title = "") {
  const types = [].concat(schemaTypes || []);
  const byType = type === "event" ? EVENT_TYPES : type === "place" ? PLACE_TYPES : {};
  for (const t of types) if (byType[t]) return { category: byType[t], confidence: "high" };
  for (const hay of [title, text]) {
    for (const [re, cat] of KEYWORDS[type] || []) if (hay && re.test(hay)) return { category: cat, confidence: "low" };
  }
  if (type === "item") return { category: "Other", confidence: "low" };
  return { category: "", confidence: "low" };
}
