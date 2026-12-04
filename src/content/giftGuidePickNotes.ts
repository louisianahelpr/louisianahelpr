/**
 * V-517: a gift that only works with something else says so, and a player on a theme guide says why it is there.
 * Keyed by the pick's name, as splitNeeds reads a name that ends "(needs ...)". The words are in giftGuides.ts
 * (needsWhat, playsLine) and their Spanish twins. A player's line is tied to its guide: the Yoto Mini also shows as a
 * dupe elsewhere, where "Plays the Numberblocks Yoto card" would be wrong.
 * Guard: src/test/fixQueue1203/q5-128.test.tsx (every tonies or Yoto figure or card on Numberblocks has a Needs line).
 */
import type { GiftGuidesWords } from "./giftGuides";

export type PickNote = { needs: keyof GiftGuidesWords["needsWhat"] } | { plays: keyof GiftGuidesWords["playsLine"]; guide: string };

export const PICK_NOTES: Readonly<Record<string, PickNote>> = {
  "tonies Numberblocks Pocket Tonies": { needs: "toniebox" },
  "Yoto Sing with Numberblocks Audio Card": { needs: "yoto" },
  "Toniebox 2 Starter Set, My First Farm": { plays: "numberblocks-tonies", guide: "numberblocks" },
  "Yoto Mini Audio Player": { plays: "numberblocks-yoto", guide: "numberblocks" },
};

/** The note a pick shows on `guide`, or null. A player's note shows only on its own guide. */
export function pickNote(name: string, guide?: string): PickNote | null {
  const note = PICK_NOTES[name];
  if (!note) return null;
  return "plays" in note && note.guide !== guide ? null : note;
}
