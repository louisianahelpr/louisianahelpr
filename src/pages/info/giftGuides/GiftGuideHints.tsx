import { GUIDE_BITS } from "@/content/giftGuideDealsWords";
import { Button } from "@/components/ui/button";
import { RoundIconButton } from "@/components/ui/RoundIconButton";
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { HINTS, WISH_CORE as WISH } from "@/content/giftWishListCore";
import { track } from "@/lib/analytics";
import { giftGuides as G } from "@/content/giftGuides";
import { dismissHint, useHint } from "./GiftHint";
import { MY_LIST_SLUG } from "./giftList";
import { useGiftToastLift } from "./giftToastLift";
import { hasSaveForHost, requestSaveFor, useSaveForRequest, type SaveItem } from "./saveForPeople";

/**
 * The gift guides' how-to hints that are more than one line (owner 2026-11-20: "add hints or things so they know how to
 * use everything"): a heart's note ("Saved to your wish list" once ever; "Your list is full" on a full list). It is
 * dismissible and never covers content: a one-line pill at the bottom edge that hides itself after a few seconds. The
 * landing's three-step "How to use" strip is gone (owner 11-20 12:30 PM: the landing was "very busy").
 */

// The note a heart tap shows: the first tap that SAVED something (once ever: "Saved to your wish list"), or a tap on a
// full list (every time: "Your list is full", UX audit M2). A tap that unsaves shows nothing. "saved" (fix queue 1203
// Q4-13, FTU-0906/FTU-1499): while the Save for someone picker is on the page, EVERY save shows the note, and it
// offers "Save for someone else" for the gift just saved (`lastSaved`): the only way the picker opens after a save.
type Note = "first" | "saved" | "full" | null;
let note: Note = null;
let noteId = 0;
let savedOnce = false;
let lastSaved: SaveItem | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const setNote = (n: Note) => {
  note = n;
  noteId++;
  listeners.forEach((l) => l());
};

/** A heart was tapped; `result` is what the tap did (togglePick's answer). */
/** `quiet`: from the Save for someone sheet, whose row check already says it (holiday audit 1121: the note covered Done). */
/** `item`: the gift a guide heart saved, kept for the note's "Save for someone else". */
export function heartTapped(result: "added" | "removed" | "full", quiet = false, item?: SaveItem) {
  track("gift_wish_heart", { result });
  if (result === "full") setNote("full");
  else if (result === "added" && !quiet && item && hasSaveForHost()) {
    savedOnce = true;
    lastSaved = item;
    setNote("saved");
  } else if (result === "added" && !savedOnce && !quiet) {
    savedOnce = true;
    setNote("first");
  }
}

/** For tests. */
export const resetFirstHeartForTests = () => {
  savedOnce = false;
  note = null;
  lastSaved = null;
};

/** How long a heart's note stays before it hides itself (the first one then counts as seen). */
const NOTE_MS = 6000;

/**
 * A heart's note, portaled to the body (CLAUDE.md): one line pinned to the bottom edge, never covering more than its own
 * height (UX audit H1: it wrapped one word per line and covered the next gift).
 */
export function FirstHeartHint() {
  const [firstShowing] = useHint("first-heart");
  const current = useSyncExternalStore(subscribe, () => note, () => null);
  const id = useSyncExternalStore(subscribe, () => noteId, () => 0);
  // The note never sits over the open Save for someone sheet (holiday audit 1121 #7: it covered Done).
  const sheetOpen = useSaveForRequest() !== null;
  const on = !sheetOpen && (current === "full" || current === "saved" || (current === "first" && firstShowing));
  useGiftToastLift(on);
  useEffect(() => {
    if (!on) return;
    const t = window.setTimeout(() => {
      if (current !== "full") dismissHint("first-heart");
      setNote(null);
    }, NOTE_MS);
    return () => window.clearTimeout(t);
  }, [on, current, id]);
  if (!on || typeof document === "undefined") return null;
  const close = () => {
    if (current !== "full") dismissHint("first-heart");
    setNote(null);
  };
  const forOther = current === "saved" && hasSaveForHost() ? lastSaved : null;
  const openForOther = (gift: SaveItem) => {
    close();
    requestSaveFor(gift);
  };
  return createPortal(
    <div className={forOther ? "gg-toast gg-toast-3" : "gg-toast"} role="status" data-gift-hint={current === "full" ? "list-full" : "first-heart"}>
      {/* Verify audit H1: at 320 the full words wrapped to 2 lines; a narrow screen gets the short ones (one line). No
          aria-hidden on the short words (fix queue 1203 Q4-13 review, FTU-0906): on a phone they are the only words
          showing, and display:none already keeps whichever one is hidden out of what a screen reader reads. */}
      <span className="gg-toast-text">
        <span className="gg-toast-long">{current === "full" ? WISH.listFull : HINTS.firstHeart}</span>
        <span className="gg-toast-short">{current === "full" ? WISH.listFullShort : HINTS.firstHeartShort}</span>
      </span>
      <Link to={`/gift-guides/${MY_LIST_SLUG}`} className="gg-toast-link" onClick={close} data-gift-hint-see-list="">
        <span className="gg-toast-long">{HINTS.seeList} ›</span>
        <span className="gg-toast-short">{HINTS.seeListShort} ›</span>
      </Link>
      {forOther && (
        <Button type="button" variant="link" size="inline" className="gg-toast-link gg-toast-undo" onClick={() => openForOther(forOther)} data-gift-hint-save-for="">
          <span className="gg-toast-long">{G.saveForOther} ›</span>
          <span className="gg-toast-short">{G.saveForOtherShort} ›</span>
        </Button>
      )}
      <RoundIconButton size="sm" className="gg-hint-x" onClick={close} aria-label={GUIDE_BITS.hideTip} data-gift-hint-close="first-heart">
        <span aria-hidden="true">×</span>
      </RoundIconButton>
    </div>,
    document.body,
  );
}
