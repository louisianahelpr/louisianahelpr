/**
 * Browse's header and chrome types, its saved-view keys and two small helpers, moved out of DeclutterBrowseView.tsx
 * unchanged (component size ratchet, Q184). DeclutterBrowseView re-exports the types.
 */
import { type ReactNode } from "react";
import { fetchSaveCounts } from "@/lib/declutter/saveCounts";
import { DISTANCE_CHOICES } from "@/lib/declutter/distance";
import type { SectionMineMenu } from "@/components/sections/sectionMine";

/** What Browse hands the tabs row: the desktop end cluster and count, or the phone's search row under the tabs. */
export interface DeclutterBrowseHeader {
  end?: ReactNode;
  count?: number;
  /** A phone's open search takes the row, so only the selected tab stays beside it. */
  onlySelected?: boolean;
  /** Phone (owner 11-08, the Vinted header): Browse's own search bar, with Filters inside it, in the top bar. */
  search?: ReactNode;
}

/** What the page hands Browse's section screen: the row under the bar, and on a phone the bar's search and "My …". */
export interface DeclutterChrome {
  tabs: ReactNode;
  search?: ReactNode;
  mine?: SectionMineMenu;
}

/** Persisted like Jobs' "helpr.jobsMapVisible", default ON (the split view is the desktop layout). */
export const MAP_KEY = "helpr.declutterMapVisible";
// NIGHT-BUYINGrealma-1: the phone's List or Map choice is kept too (it was plain state, so a reload went back to List).
export const PHONE_VIEW_KEY = "helpr.declutterPhoneView";

/** How long Browse waits after a keystroke before the search goes into the URL. */
export const BROWSE_URL_WAIT_MS = 300;
/** Q2705 (11-07): the longest a guest's full list waits for the preview's first photos (see DeclutterBrowse). */
export const GUEST_FULL_LIST_WAIT_MS = 3000;

/** The hearts' numbers and, from the same read, which cards are "In demand" (Declutter top 5 #3, owner 11-19). */
export async function readSaves(ids: string[], mine: Set<string>) {
  const inDemand = new Set<string>();
  return { counts: await fetchSaveCounts(ids, inDemand), mine, inDemand };
}

/** The next DISTANCE_CHOICES step above `miles`; null = "Any distance". */
export function widerMiles(miles: number): number | null {
  return DISTANCE_CHOICES.find((m): m is number => m !== null && m > miles) ?? null;
}
