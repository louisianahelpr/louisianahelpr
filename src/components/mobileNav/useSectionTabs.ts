import { useContext, useEffect } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { toast } from "sonner";
import { wordInLang } from "@/lib/i18n/inLang";
import { useFeature } from "@/hooks/useFeature";
import { useAuthReady } from "@/hooks/useAuthReady";
import { sectionItems } from "@/components/mobileNav/mobileNavHelpers";
import { useOpenToEveryoneAnswer } from "@/components/landing/useSectionsOpen";
import { SECTIONS, type SectionKey } from "@/components/sections/sectionsConfig";
import { featureSwitchMissed, featureSwitchSettled } from "@/lib/featureSwitchQuery";
import { launchedSections, rememberLaunchedSections } from "./launchedSections";
import { hideUnopenedInApp, sectionListedHere } from "@/lib/hideUnopenedInApp";

/**
 * The section tabs (owner, 2026-10-18, option 1A): Declutter, Shops and Homes,
 * ALWAYS listed. A section whose feature switch is on for this viewer is live
 * (`on: true`); one whose switch is off is shown GREYED and never navigates:
 * tapping it says "coming soon" (owner, 2026-10-18: "show it greyed out so
 * everyone sees Declutter / Shops / Homes are coming"). The switch is only
 * READ here, never changed. useFeature is false while loading, on error and
 * signed out, so a section is never live for someone it is hidden from.
 *
 * The dock (MobileNav) and the desktop rail (DesktopSidebarNav) both read this
 * one list, so the two cannot drift.
 */
export function useSectionTabs() {
  const declutter = useFeature("declutter");
  const shops = useFeature("shops");
  const rentals = useFeature("rentals");
  // AUD31-73 (Guests on Declutter): useFeature is false signed out, so a guest browsing Declutter (open to everyone,
  // DeclutterGuestGate) saw its own chip greyed "Declutter Soon". For a guest, Declutter is live when it is open to
  // everyone (the same features_open_to_everyone answer the guest gate reads).
  const { user, isReady } = useAuthReady();
  const guest = isReady && !user;
  // Asked only when the answer can change what is drawn: for a guest (Declutter's chip), or when a section is live
  // for this viewer that can still be a preview (sectionIsPreview: never one in OPEN_FOR_THOSE_WHO_HAVE_IT). A member
  // with only Declutter live never asks (Q104, loading-states-refresh 42123572431: features_open_to_everyone x114,
  // one per cold page load, beside feature_switches_for_me).
  const live = { declutter, shops, rentals } as const;
  const mayBePreview = (Object.keys(live) as (keyof typeof live)[]).some((f) => live[f] && !OPEN_FOR_THOSE_WHO_HAVE_IT.has(f));
  const openToEveryone = useOpenToEveryoneAnswer(mayBePreview || guest);
  // SHO-005: a section this device saw launched is listed while its two answers are out, as Declutter always is.
  const qc = useContext(QueryClientContext);
  // BDQ-03: a switch read that failed is not a "no". A section that was open stays open, and Declutter (open to everyone)
  // is never called "opening soon" because the server did not answer: its page then says the server can't be reached.
  const missed = (f: string) => (user && qc ? featureSwitchMissed(qc, f, user.id) : null);
  // Declutter only: it is the one section with guest pages (BUY-16's DeclutterGuestGate).
  const on = {
    declutter: declutter || missed("declutter") !== null || (guest && !!openToEveryone?.has("declutter")),
    shops: shops || missed("shops") === "was-on",
    rentals: rentals || missed("rentals") === "was-on",
  } as const;
  const remembered = launchedSections();
  const answered = (f: string) => !user || !qc || featureSwitchSettled(qc, f, user.id);
  const gone = [...remembered].filter((f) => answered(f) && !!user && !live[f as keyof typeof live]).join(",");
  useEffect(() => {
    if (openToEveryone) rememberLaunchedSections([...openToEveryone].filter((f) => f in live));
    else if (gone) rememberLaunchedSections([...launchedSections()].filter((f) => !gone.split(",").includes(f)));
  }, [openToEveryone && [...openToEveryone].sort().join(","), gone]);
  return sectionItems.map((s) => {
    const preview = sectionIsPreview(on[s.feature], s.feature, openToEveryone);
    // `listed` (sectionListedHere): false for a section closed to the viewer (M8/M9, owner 11-16) and, owner
    // 2026-11-17, for one not LAUNCHED yet even when a tester has it: unlaunched until features_open_to_everyone says
    // it is open (unknown counts as unlaunched, so a tester's Shops never flashes in and out). Declutter, open to
    // everyone, stays listed while its switch read is out, so its tab never pops in late.
    const unlaunched = !OPEN_FOR_THOSE_WHO_HAVE_IT.has(s.feature) && !(openToEveryone ?? remembered).has(s.feature);
    const standing = OPEN_FOR_THOSE_WHO_HAVE_IT.has(s.feature) || (!answered(s.feature) && remembered.has(s.feature));
    // `asked`: the switch has a real answer, so an off section may be called "opening soon" (BDQ-03).
    return { ...s, on: on[s.feature], asked: answered(s.feature), preview, listed: sectionListedHere({ on: on[s.feature] || standing, preview: unlaunched }) };
  });
}

/**
 * The sections OPEN to this viewer, in config order: Jobs always (it has no
 * switch), and each section whose switch is on (A3-C13).
 */
export function useOpenSectionKeys(): SectionKey[] {
  const live = useSectionTabs();
  return SECTIONS.filter((s) => s.feature === null || !!live.find((t) => t.path === s.path)?.on).map((s) => s.key);
}

/**
 * Is this live section a PREVIEW for the viewer: open to them only because they
 * are a tester (admin or test account), not yet to everyone? Then a small
 * olive "Coming soon" mark sits where it is listed (PreviewPill), so the owner sees what
 * members cannot. `openToEveryone` is the features_open_to_everyone() answer,
 * null until it has loaded and after any failure: then NOTHING is a preview,
 * never a false mark. A member's live section is always open to everyone, so a
 * member never sees the mark. Guard: src/test/previewMark.test.tsx.
 */
export function sectionIsPreview(on: boolean, feature: string, openToEveryone: ReadonlySet<string> | null): boolean {
  return on && openToEveryone !== null && !openToEveryone.has(feature) && !OPEN_FOR_THOSE_WHO_HAVE_IT.has(feature);
}

/**
 * Sections that read as OPEN to everyone who has them, before they open to everyone (owner 2026-10-30, via the
 * lead): the owner and the admins already HAVE Declutter (feature_switch_members; admins pass 'testers'), yet the
 * Explore chip said "Declutter / Soon", the rail "Coming soon" and Browse "Opens soon", because the only live
 * listings were test accounts' (rightly hidden from real accounts). For these, `on` (the same useFeature answer the
 * page's gate reads) is the whole story: no "Soon" or "Coming soon" mark, and Browse's real empty state. A section
 * that is OFF for the viewer still says "Soon" (SoonPill), and Shops and Homes keep the tester mark.
 */
const OPEN_FOR_THOSE_WHO_HAVE_IT: ReadonlySet<string> = new Set(["declutter"]);

/**
 * ONE quiet line for every section not open yet (owner, 2026-10-21: no dead
 * "Opening soon" cards): "Declutter, Shops and Homes are opening soon",
 * "Homes is opening soon"; null when every section is open.
 */
/** Home's words for the line (F260q: Spanish passes its own); `{names}` is filled in. */
type SoonWords = { and: string; one: string; many: string };
const SOON_EN: SoonWords = { and: "and", one: "{names} is opening soon", many: "{names} are opening soon" };

export function openingSoonLine(labels: readonly string[], w: SoonWords = SOON_EN): string | null {
  // The iPhone app says nothing about sections that are not open (owner 10-31, hideUnopenedInApp).
  if (labels.length === 0 || hideUnopenedInApp()) return null;
  const names = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(", ")} ${w.and} ${labels[labels.length - 1]}`;
  return (labels.length === 1 ? w.one : w.many).replace("{names}", names);
}

const shownComingSoon = new Set<string>();

/** What a tap on a switched-off section does instead of navigating. */
export function sayComingSoon(label: string) {
  // The iPhone app lists no closed section, so nothing there may say "coming soon" (owner 10-31, hideUnopenedInApp).
  if (hideUnopenedInApp()) return;
  const id = `coming-soon-${label}`;
  shownComingSoon.add(id);
  toast(wordInLang("nav.isComingSoon", `${label} is coming soon`, { label }), { id });
}

/**
 * A "coming soon" toast belongs to the screen that was tapped (owner,
 * 2026-10-21: "Declutter is coming soon" showed on You › Money with no tap
 * there). It is dismissed the moment the route changes, so it can never be
 * seen on a screen where nobody tapped a section. Called on every pathname
 * change by ScrollToTop (mounted once, app-wide).
 */
export function dismissComingSoonToasts() {
  for (const id of shownComingSoon) toast.dismiss(id);
  shownComingSoon.clear();
}
