import { wordInLang } from "@/lib/i18n/inLang";
import type { Tab } from "@/pages/profile/types";

/**
 * V-017 (visual audit 12-03): someone who only hires met work hours, license uploads and a work record with nothing
 * saying they could skip them, and someone who only works met tipping settings and Saved Helprs the same way. Every
 * member can do both, so no screen hides (the app is never role-based): each one-sided screen says who it is for, in
 * one line under its title. ProfileTabFallback draws the same line, so nothing moves when the tab lands.
 */
export type TabSide = "work" | "hire";

export const TAB_SIDE: Partial<Record<Exclude<Tab, "landing">, TabSide>> = {
  availability: "work",
  credentials: "work",
  work_record: "work",
  instant_book: "work",
  auto_tip: "hire",
  saved_helpers: "hire",
};

export function WhoItsFor({ tab }: { tab: Exclude<Tab, "landing"> }) {
  const side = TAB_SIDE[tab];
  if (!side) return null;
  return (
    <p className="-mt-3 mb-3 px-1 font-sans text-ds-14 text-muted-foreground" data-who-its-for={side}>
      {side === "work"
        ? wordInLang("pf.side.work", "Optional. For people who do jobs. Skip it if you only hire.")
        : wordInLang("pf.side.hire", "Optional. For when you hire someone. Skip it if you only do jobs.")}
    </p>
  );
}
