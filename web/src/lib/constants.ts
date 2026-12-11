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
