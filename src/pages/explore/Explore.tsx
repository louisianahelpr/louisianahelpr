import { Navigate } from "react-router-dom";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useSectionPrefs } from "@/components/sections/useSectionPrefs";
import { useSectionIsListed, useSectionIsOn } from "@/components/sections/ExploreSwitcher";
import { readLastSection } from "@/components/sections/lastSection";
import { sectionByKey } from "@/components/sections/sectionsConfig";
import { useFeatureStatus } from "@/hooks/useFeature";
import { RouteSuspenseFallback } from "@/components/RouteSuspenseFallback";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * /explore (the bottom bar's Explore tab, owner 2026-10-20): opens the section
 * the member was last in, else their first shown section that is open to them
 * (Jobs is always open). The sections themselves carry the Explore switcher.
 * Guard: src/test/centerCreateNav.test.tsx.
 */
export default function Explore() {
  const { user } = useCurrentUser();
  const { visible } = useSectionPrefs();
  const isOn = useSectionIsOn();
  const last = readLastSection(user?.id);
  const isListed = useSectionIsListed();
  // FTU-0188: useSectionIsOn reads useFeature, which is false while the switch read is out, so a cold /explore sent a
  // member last in Declutter to Jobs before the answer came. Draw the route
  // fallback (plain background, "Loading…" and the page's name for a screen reader) until every switch is in, so /explore stays a forward with no screen of its own.
  const declutterStatus = useFeatureStatus("declutter");
  const shopsStatus = useFeatureStatus("shops");
  const rentalsStatus = useFeatureStatus("rentals");
  const switchesSettled = declutterStatus.settled && shopsStatus.settled && rentalsStatus.settled;
  // In the iPhone app a tester-only preview is never the section Explore opens on (owner 10-31, hideUnopenedInApp).
  const open = visible.filter((s) => isOn(s) && isListed(s));
  // Jobs has no switch, so it is the safe fallback when every shown section is closed.
  const target = open.find((s) => s.key === last) ?? open[0] ?? sectionByKey("jobs");
  // F071 (owner 11-09: guests may VIEW /explore, /helprs and /search; only actions are gated): a guest opens the
  // public face of a section: Jobs is the guest job board (/browse), Declutter is open to guests as it is.
  // Owner 12-12: Declutter first unless this device picked Jobs (guestHomePath).
  if (!user) return <Navigate replace to={last === "jobs" ? "/browse" : "/declutter"} />;
  if (user && !switchesSettled) return <RouteSuspenseFallback heading={wordInLang("nav.explore", "Explore")} />;
  return <Navigate replace to={target.path} />;
}
