import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { heldLinkSecret } from "@/lib/linkSecrets";

/** The id of the Gift card tab's "Gift cards sent to you" block. */
export const GIFT_RECEIVED_ID = "gift-cards-received";
/** Where "See them" on Post a Job's gift banner goes: the received cards, not the send form above them. */
export const GIFT_RECEIVED_HREF = "/profile?tab=gift_card&show=received";

/**
 * "SEE THEM" SHOWS THE CARDS (audit 2026-10-29 A2-C26). Post a Job's "18 Helpr gift cards waiting for you · See them"
 * opened the Gift card tab at its top, the send-a-gift form; the cards waiting for the viewer sat below it, off the
 * first screen. With `?show=received` the tab scrolls to "Gift cards sent to you" once its list has loaded (once:
 * a later refetch never pulls the page back). Guard: src/test/giftBannerOpensReceived.test.tsx. Returns whether the tab
 * was opened from a claim link (FTU-1342).
 */
export function useShowReceivedGifts(ready: boolean): boolean {
  const [params] = useSearchParams();
  // FTU-1342 (fix queue 12-03 Q3-20): a gift's emailed claim link (?claim=) shows the cards too. Read once at mount:
  // useGiftClaimAndReturn forgets the token once it has claimed, and the list loads after that.
  const [fromClaim] = useState(() => !!heldLinkSecret("gift") || !!params.get("claim"));
  const wanted = params.get("show") === "received" || fromClaim;
  const done = useRef(false);
  useEffect(() => {
    if (!wanted || !ready || done.current) return;
    const el = document.getElementById(GIFT_RECEIVED_ID);
    if (!el) return;
    done.current = true;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView?.({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, [wanted, ready]);
  return fromClaim;
}
