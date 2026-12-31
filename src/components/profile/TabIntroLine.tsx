import { wordInLang } from "@/lib/i18n/inLang";
import type { Tab } from "@/pages/profile/types";

/**
 * The one line some tabs open with, under their title. It is fixed text, known before the tab's code or data, so
 * ProfileTabFallback draws the same line (as it does WhoItsFor): the list below starts where it will land. Without it
 * Receipts' and Airbnb & VRBO cleanings' placeholders were one row short (loading-states run 52855920559, 2026-12-30).
 * Guard: src/test/profileTabReserveFollowsRefresh1230.test.tsx.
 */
export function TabIntroLine({ tab }: { tab: Exclude<Tab, "landing"> }) {
  if (tab === "receipts") {
    // V-379: nothing said whether these were purchases or sales. They are what you paid for, and the line says so.
    return (
      <p className="-mt-3 mb-3 px-1 text-ds-14" style={{ color: "hsl(var(--olivewood) / 0.7)" }} data-tab-intro="" data-receipts-intro="">
        {wordInLang("mny.rc.intro", "Jobs you paid for and things you bought, with a receipt for each.")}
      </p>
    );
  }
  if (tab === "str_settings") {
    // Fix queue 1203 V-410: who this page is for, above everything on it.
    return (
      <p data-tab-intro="" data-str-for-who="" className="font-sans text-ds-13 text-muted-foreground -mt-1 mb-3">
        {wordInLang("acct.str.forWho", "For people who rent out a home on Airbnb or VRBO")}
      </p>
    );
  }
  return null;
}
