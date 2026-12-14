/**
 * A trip plan kept in this browser's localStorage. Used for visitors who
 * aren't signed in (in both backends: they can plan before they have an
 * account) and by the local backend for signed-in test accounts. Same rules
 * as the trips tables in 0013.
 */
import { emit, load, save, StoreError, TRIP_DEFAULT_TITLE, TRIP_MAX_ITEMS, type TripStore, validateTrip, validateTripItem } from "./store-core";
import type { Trip, TripItem } from "./types";
import { uid } from "./utils";

/** Signed-out visitors' plan. Cleared once it is saved to an account. */
export const GUEST_TRIP_KEY = "ep_trip_guest";

const newTrip = (): Trip => {
  const now = new Date().toISOString();
  return { id: uid("t"), title: TRIP_DEFAULT_TITLE, startDate: null, endDate: null, shareToken: null, items: [], createdAt: now, updatedAt: now };
};

/** A TripStore over one localStorage entry. `key` returns null when nobody may use it (signed out of the local backend). */
export function localTripStore(key: () => string | null): TripStore & { read(): Trip | null; write(t: Trip | null): void } {
  const k = () => {
    const v = key();
    if (!v) throw new StoreError("Sign in again to continue.");
    return v;
  };
  const read = (): Trip | null => {
    const v = key();
    return v ? load<Trip | null>(v, null) : null;
  };
  const write = (t: Trip | null) => {
    try {
      if (t) save(k(), { ...t, updatedAt: new Date().toISOString() });
      else {
        localStorage.removeItem(k());
        emit();
      }
    } catch (e) {
      if (e instanceof StoreError) throw e;
      throw new StoreError("There isn't enough space on this device to save your plan.");
    }
  };
  const need = (): Trip => {
    const t = read();
    if (!t) throw new StoreError("That plan no longer exists. Refresh the page.");
    return t;
  };

  return {
    read,
    write,
    async getMyTrip() {
      return read();
    },
    async saveTripDetails(d) {
      const clean = validateTrip(d);
      const t = { ...(read() ?? newTrip()), ...clean };
      write(t);
      return t;
    },
    async addTripItem(i) {
      validateTripItem(i);
      const t = read() ?? newTrip();
      if (t.items.length >= TRIP_MAX_ITEMS) throw new StoreError(`A plan can hold up to ${TRIP_MAX_ITEMS} stops. Remove some first.`);
      const sameDay = t.items.filter((x) => x.day === i.day);
      const item: TripItem = {
        id: uid("ti"), listingId: i.listingId, day: i.day, startTime: i.startTime, note: i.note?.trim() ?? "",
        position: sameDay.reduce((m, x) => Math.max(m, x.position), -1) + 1,
      };
      write({ ...t, items: [...t.items, item] });
      return item;
    },
    async updateTripItem(id, patch) {
      validateTripItem(patch);
      const t = need();
      if (!t.items.some((x) => x.id === id)) throw new StoreError("That stop is no longer in your plan.");
      write({ ...t, items: t.items.map((x) => (x.id === id ? { ...x, ...patch, note: patch.note != null ? patch.note.trim() : x.note } : x)) });
    },
    async removeTripItem(id) {
      const t = need();
      write({ ...t, items: t.items.filter((x) => x.id !== id) });
    },
  };
}

/** The signed-out visitor's plan (both backends). */
export const guestTrip = localTripStore(() => GUEST_TRIP_KEY);

/** True when a signed-out plan has something worth keeping. */
export const hasGuestTrip = () => {
  const t = guestTrip.read();
  return !!t && (t.items.length > 0 || !!t.startDate || !!t.endDate);
};
