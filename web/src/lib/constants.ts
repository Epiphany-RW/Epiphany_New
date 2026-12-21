import {
  BedDouble, Briefcase, Building2, Coffee, Compass, Frame, Heart, Landmark, MapPin, Moon, Music, Package, Palette,
  Shirt, ShoppingBag, Smartphone, Sofa, Sparkles, Store, Ticket, Trees, Trophy, Users, UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import type { GeoPoint, ListingType } from "./types";

export const TYPES: Record<ListingType, {
  label: string; plural: string; noun: string; action: string; done: string; icon: LucideIcon;
}> = {
  event: { label: "Event", plural: "Events", noun: "event", action: "Register", done: "registered", icon: Ticket },
  place: { label: "Place", plural: "Places", noun: "place", action: "Plan a visit", done: "planned your visit", icon: MapPin },
  item: { label: "For sale", plural: "Shop", noun: "item", action: "Order", done: "ordered", icon: ShoppingBag },
};

export const TYPE_ORDER: ListingType[] = ["event", "place", "item"];

export const CATEGORIES: Record<ListingType, string[]> = {
  event: ["Music", "Arts & culture", "Food & drink", "Sports", "Business & tech", "Community", "Nightlife", "Family"],
  place: ["Nature & parks", "History & memorials", "Museums & galleries", "Markets", "Restaurants & cafés", "Hotels & stays", "Day trips", "Landmarks"],
  item: ["Crafts & art", "Fashion", "Food & coffee", "Home", "Beauty", "Electronics", "Other"],
};

export const CATEGORY_ICON: Record<string, LucideIcon> = {
  Music, "Arts & culture": Palette, "Food & drink": UtensilsCrossed, Sports: Trophy, "Business & tech": Briefcase,
  Community: Users, Nightlife: Moon, Family: Heart,
  "Nature & parks": Trees, "History & memorials": Landmark, "Museums & galleries": Frame, Markets: Store,
  "Restaurants & cafés": Coffee, "Hotels & stays": BedDouble, "Day trips": Compass, Landmarks: Building2,
  "Crafts & art": Palette, Fashion: Shirt, "Food & coffee": Coffee, Home: Sofa, Beauty: Sparkles,
  Electronics: Smartphone, Other: Package,
};

export const PRICE_RANGES = [
  "Free entry",
  "Under RWF 5,000",
  "RWF 5,000 to 20,000",
  "RWF 20,000 to 50,000",
  "Over RWF 50,000",
];

export const KIGALI: GeoPoint = { lat: -1.95, lng: 30.09 };
export const RWANDA: GeoPoint = { lat: -1.95, lng: 29.9 };

export const PRIVACY_VERSION = "2026-12-draft";

/**
 * Where people can reach Epiphany (account problems, suspensions, privacy
 * requests). Empty until Tobi confirms the address; every place that shows
 * it hides itself while it's empty.
 */
export const CONTACT_EMAIL = "";

/** Marker the stores put on a listing an admin took down (as the owner sees it). */
export const TAKEN_DOWN_NOTE = "Taken down by Epiphany.";

/** Owner-facing status of a listing: label and badge colours. */
export function ownerStatus(l: { status: string; lastFixes?: string[] | null }): { key: "live" | "pending" | "needs_photo" | "removed" | "rejected"; label: string; cls: string } {
  if (l.lastFixes?.includes(TAKEN_DOWN_NOTE)) return { key: "removed", label: "Taken down", cls: "bg-secondary text-muted-foreground hover:bg-secondary" };
  if (l.status === "live") return { key: "live", label: "Live", cls: "bg-success/15 text-primary dark:bg-success/30 dark:text-foreground hover:bg-success/15" };
  if (l.status === "pending") return { key: "pending", label: "Waiting for review", cls: "bg-gold/20 text-gold hover:bg-gold/20" };
  if (l.status === "needs_photo") return { key: "needs_photo", label: "Needs a photo", cls: "bg-sky-400/15 text-sky-800 dark:text-sky-200 hover:bg-sky-400/15" };
  return { key: "rejected", label: "Needs fixes", cls: "bg-destructive/20 text-red-700 dark:text-red-300 hover:bg-destructive/20" };
}
