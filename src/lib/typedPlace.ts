/**
 * The ZIP or town someone typed, kept for the visit (DBR-04, audit 12-27): one small store, in this tab, that a refresh
 * keeps and sign-out clears (authSignOut). Read it through useTypedPlace. Guard: src/test/declutterBrowseWalk1227.test.tsx.
 */
import type { LouisianaPlace } from "@/lib/louisianaPlace";

const TYPED_PLACE_KEY = "lh-typed-place";
const CHANGED = "lh-typed-place-changed";

/** For a browser that refuses sessionStorage: this page only. */
let unsaved: string | null = null;

export function readTypedPlace(): string | null {
  try {
    return sessionStorage.getItem(TYPED_PLACE_KEY) ?? unsaved;
  } catch {
    // Storage blocked: this page's own copy.
    return unsaved;
  }
}

export function setTypedPlace(place: LouisianaPlace | null): void {
  unsaved = null;
  try {
    if (place) sessionStorage.setItem(TYPED_PLACE_KEY, JSON.stringify(place));
    else sessionStorage.removeItem(TYPED_PLACE_KEY);
  } catch {
    // Storage blocked: kept for this page only.
    unsaved = place ? JSON.stringify(place) : null;
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function onTypedPlace(tell: () => void): () => void {
  window.addEventListener(CHANGED, tell);
  return () => window.removeEventListener(CHANGED, tell);
}

export function parseTypedPlace(raw: string | null): LouisianaPlace | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<LouisianaPlace> | null;
    return p && typeof p.lat === "number" && typeof p.lng === "number" && typeof p.name === "string" ? { lat: p.lat, lng: p.lng, name: p.name } : null;
  } catch {
    return null; // not ours: as if nothing was typed
  }
}
