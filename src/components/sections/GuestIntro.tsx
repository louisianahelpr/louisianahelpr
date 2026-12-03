import { useSectionsOpen } from "@/components/landing/useSectionsOpen";
import { useLanguage } from "@/lib/i18n/language";
import { GuestIntroLines } from "./GuestIntroLines";

/**
 * First launch 12-03: the first sentence anyone sees in the signed-out app. Line 1 says what Louisiana Helpr is; line 2
 * says what the price on a job means (or, on Declutter, what Declutter is). Static text, eager, no icons, no storage,
 * so it is identical in the server shell, the chunk skeleton and the final page. It never says "Sign up" (Join already
 * does, owner 11-27). English is inline (wordInLang) so the first-screen chunk loads no dictionary; Spanish comes from
 * esPublic. Guard: src/test/firstLaunchPolish1203.test.tsx.
 *
 * Declutter closed: line 1 drops "buy and sell". It reads the same useSectionsOpen answer the Jobs | Declutter switch
 * reads (one shared query), and only where the switch asks it (the app look's Jobs): desktop /browse has no switch, so
 * asking there would be a new signed-out request. While the answer is pending (or not asked) the normal line shows.
 *
 * Known limit (builder departure #4, review 12-03): desktop copy (this line's "buy and sell", GuestHowItWorks' "Buy or
 * sell on Declutter", the server shell's SHELL_GUEST_DESK_ROWS_HTML) assumes Declutter is open to everyone, as the
 * desktop navbar does. Whoever closes Declutter must have desktop GuestHowItWorks call useSectionsOpen(true) (it is lazy
 * and loads after the list, so that request would not slow the first screen) and this line follow it.
 *
 * `hidePriceLine` (review 12-03): Jobs' line 2 is held invisible (box kept, nothing moves) while no job is listed.
 */
export function GuestIntro({ at, desktop = false, inGapColumn = false, hidePriceLine = false }: { at: "jobs" | "declutter"; desktop?: boolean; inGapColumn?: boolean; hidePriceLine?: boolean }) {
  // Subscribes to the language: the words come from wordInLang, and on guest Declutter this element is made by a parent
  // that does not re-render when es.ts lands or the language changes, so without it the English could stay.
  useLanguage();
  const { open, settled } = useSectionsOpen(at === "jobs" && !desktop);
  return <GuestIntroLines at={at} desktop={desktop} inGapColumn={inGapColumn} hidePriceLine={hidePriceLine} jobsOnly={at === "jobs" && settled && !open?.has("declutter")} />;
}
