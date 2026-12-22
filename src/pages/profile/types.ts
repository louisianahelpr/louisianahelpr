import type { Database } from "@/integrations/supabase/types";
import { wrappedSeasonLabel } from "@/lib/format";

export type Profile = Database["public"]["Tables"]["profiles"]["Row"];

export type Tab = "landing" | "profile" | "earnings" | "schedule" | "availability" | "payment" | "security" | "legal" | "reviews" | "referral" | "subscription" | "support" | "notifications" | "warnings" | "credentials" | "saved_helpers" | "accessibility" | "pets" | "work_record" | "home_history" | "str_settings" | "auto_tip" | "wrapped" | "analytics" | "gift_card" | "settings" | "saved_searches" | "payout_history" | "receipts" | "blocked" | "instant_book";

/**
 * Human name for each Profile tab, used to build a distinct `document.title`
 * per tab (`"Security — My Profile — Helpr"`). All 18 tabs used to share the
 * single title "My Profile — Helpr", which made every history entry and
 * bookmark indistinguishable from every other. Copy is kept identical to each
 * tab's own on-screen `<ProfileTabHeader title>` so the tab strip, the
 * heading, and the browser tab all say the same thing.
 *
 * `Record<Tab, string>` is deliberate: adding a Tab without a title is a
 * typecheck failure, not a silently untitled screen.
 */
// Each value matches the h1 its screen actually paints (ProfileTabHeader
// title) — screen title and browser tab must agree, and titles are Title
// Case per PLATFORM_CONVENTIONS. Measured against the rendered h1s
// 2026-08-24; if a tab's heading changes, change it here in the same commit.
/** The Profile row "Report a bug" and the support screen it opens (?topic=report) share this title. */
export const REPORT_BUG_TITLE = "Report a bug";

export const TAB_TITLES: Record<Exclude<Tab, "landing">, string> = {
  profile: "Edit profile",
  earnings: "Money",
  schedule: "Schedule",
  availability: "Availability",
  // `payment` no longer has a Profile row of its own — it renders the merged
  // earnings tab (see ProfileTabPanels) so old deep links still resolve, and
  // therefore carries that screen's title rather than one of its own.
  payment: "Money",
  security: "Account and security",
  // "Legal", not "Legal & Policies", until 2026-09-19 — a drift this file's
  // own rule forbids, found when ProfileTabFallback started rendering these
  // titles as the loading header: the placeholder said "Legal" and LegalTab
  // then said "Legal & Policies" in the same box. The browser tab was wrong
  // too, for as long as it had drifted.
  legal: "Legal and policies",
  // "Reviews" (design audit area 04 #33, 11-18): the 28px page title "Reviews about you" wrapped to two lines at 390.
  reviews: "Reviews",
  referral: "Referrals",
  subscription: "Membership",
  support: "Contact support", // FTU-0927: one name for the form, the same as /support
  // FTU-0604: "Notifications" was also the bell (the inbox); this is the preferences screen.
  notifications: "Notification settings",
  // Fix queue 1203 V-319: a calm name for a new member; the page itself still explains warnings and strikes.
  warnings: "Account standing",
  credentials: "Licenses & insurance",
  saved_helpers: "Saved Helprs",
  // Q2275 (board 91): You › Settings › Alerts › Saved searches.
  saved_searches: "Saved searches",
  // A3-C16 (app audit 2026-10-29): You › Settings › Your account › Blocked people.
  blocked: "Blocked people",
  // CMP-4: Jobs settings › When you work › Instant book (the private floors).
  instant_book: "Instant book",
  // "Color and text" (design audit area 09 L8): what the screen holds; Settings' row says the same.
  accessibility: "Color and text",
  // Was the standalone route /pets until 2026-09-02.
  pets: "My pets",
  // Six more standalone routes folded in 2026-09-02 — each was reached only
  // from Profile, so each was a tab already (owner: "anything in profile tab
  // should not be a stand alone tab").
  work_record: "Work record",
  // V-356 (audit 12-16): "Home history" read like the Home page or browsing history.
  home_history: "My home's job history",
  // Fix queue 1203 V-410: says who it is for ("Host automation" was jargon).
  str_settings: "Airbnb & VRBO cleanings",
  // V-336 (audit 12-16): says what the page holds (it was "After a job").
  auto_tip: "Tips and approvals",
  // ONE ANSWER IN BOTH PLACES, and it is computed, not typed.
  //
  // This said the literal "Helpr Wrapped" while the screen's own <h1> said
  // "Your 2026 so far" — so the loading header, the browser tab and the
  // heading disagreed on what the tab is called, which is precisely what the
  // rule at the top of this file exists to prevent.
  //
  // The reason given for the drift was that `SEASON` is "computed inside the
  // lazy chunk". That premise was false: `SEASON` is only ASSIGNED in
  // HelprWrapped.tsx — the function behind it, `wrappedSeasonLabel`, lives in
  // `src/lib/format.ts`, a dependency-free leaf that this module can import
  // as cheaply as the lazy chunk does. So there is no mechanism to invent and
  // no wording to choose: both sides call the same function, and the label
  // keeps flipping itself between "2026 so far" and "2026 Wrapped" in
  // December exactly as the screen already does.
  wrapped: `Your ${wrappedSeasonLabel().title}`,
  analytics: "Analytics",
  // Was the standalone route /gift-card until 2026-09-11 — the last Profile
  // sibling that was still a route of its own.
  gift_card: "Gift cards",
  settings: "Settings",
  // Board 177: You → Money → Payout history (one payout opens in place, ?payout=po_…) and Receipts.
  payout_history: "Payout history",
  receipts: "Receipts",
};

/**
 * Runtime guard for the `?tab=` query param.
 *
 * `searchParams.get("tab") as Tab` is a lie the compiler cannot catch: any
 * string satisfies the cast, no panel matches it, and the page renders the nav
 * chrome with an EMPTY content area — no heading, no error, no fallback.
 * `/profile?tab=posted_jobs` and `/profile?tab=completed_jobs` (both real tabs
 * once, both still referenced by e2e/happy-path/auditRoutes.ts) did exactly
 * that, and so did any typo'd or stale bookmark.
 *
 * The valid set is DERIVED from TAB_TITLES so a new tab cannot be added
 * without also becoming resolvable here.
 */
const VALID_TABS = new Set<string>([...Object.keys(TAB_TITLES), "landing"]);

/**
 * F096 (owner UI audit 11-09): old or guessed tab names (privacy, payouts, gift cards, completed jobs) silently showed
 * the You page. Each opens the page that now holds it: privacy is in Settings, payouts are on Money, the gift card
 * is Gift card, completed jobs are the Work record. Anything else still falls back to You.
 */
const TAB_ALIASES: Readonly<Record<string, Tab>> = {
  privacy: "settings",
  payouts: "earnings",
  payout: "earnings",
  gift_cards: "gift_card",
  "gift-cards": "gift_card",
  "gift-card": "gift_card",
  giftcard: "gift_card",
  completed_jobs: "work_record",
};

export function resolveTab(raw: string | null | undefined): Tab {
  if (raw && VALID_TABS.has(raw)) return raw as Tab;
  return (raw && Object.prototype.hasOwnProperty.call(TAB_ALIASES, raw) ? TAB_ALIASES[raw] : undefined) ?? "landing";
}

/**
 * The title a Profile tab's screen paints, for EVERY renderer of that header:
 * the loaded tab, its loading fallback, its offline gate and the browser tab.
 * The support tab opened from the "Report a bug" row (`?topic=report`) is
 * titled REPORT_BUG_TITLE. Reading TAB_TITLES alone there made the loading
 * header say "Help & Support" and then flip to "Report a bug" (measured on
 * prod at 1440, 2026-10-12, Q1530).
 */
export function profileTabTitle(tab: Exclude<Tab, "landing">, search: string): string {
  if (tab === "support" && new URLSearchParams(search).get("topic") === "report") return REPORT_BUG_TITLE;
  return TAB_TITLES[tab];
}

/** The URL's query string at render time ("" outside a browser). */
export function currentSearch(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}

