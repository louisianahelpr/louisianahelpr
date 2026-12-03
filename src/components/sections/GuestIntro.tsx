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
 */
export function GuestIntro({ at, desktop = false, inGapColumn = false }: { at: "jobs" | "declutter"; desktop?: boolean; inGapColumn?: boolean }) {
  // Subscribes to the language: the words come from wordInLang, and on guest Declutter this element is made by a parent
  // that does not re-render when es.ts lands or the language changes, so without it the English could stay.
  useLanguage();
  const { open, settled } = useSectionsOpen(at === "jobs" && !desktop);
  return <GuestIntroLines at={at} desktop={desktop} inGapColumn={inGapColumn} jobsOnly={at === "jobs" && settled && !open?.has("declutter")} />;
}
