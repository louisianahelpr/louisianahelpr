import { Scale, Users, Lock, type LucideIcon } from "lucide-react";
import { LEGAL_PAGE_META } from "@/lib/publicPageMeta.mjs";

export type TabKey = "terms" | "community" | "privacy";
export const VALID_TABS: TabKey[] = ["terms", "community", "privacy"];

// Title, description and canonical per tab live in the ONE table the
// pre-JS HTML is also built from (src/lib/publicPageMeta.mjs, read by
// api/share.ts), so what a crawler sees before JavaScript and what
// usePageMeta sets after it cannot drift (lh-seo-web SW-001/SW-002).
// The default `terms` tab uses the clean /legal URL as its canonical;
// the other tabs canonicalize to their ?tab= URL (which /rules, /terms and
// /privacy also point at), so each policy view has a single, stable
// indexable URL.
export const PAGE_TITLES: Record<TabKey, string> = {
  terms: LEGAL_PAGE_META.terms.title,
  community: LEGAL_PAGE_META.community.title,
  privacy: LEGAL_PAGE_META.privacy.title,
};

export const PAGE_DESCRIPTIONS: Record<TabKey, string> = {
  terms: LEGAL_PAGE_META.terms.description,
  community: LEGAL_PAGE_META.community.description,
  privacy: LEGAL_PAGE_META.privacy.description,
};

export const PAGE_CANONICALS: Record<TabKey, string> = {
  terms: LEGAL_PAGE_META.terms.canonical,
  community: LEGAL_PAGE_META.community.canonical,
  privacy: LEGAL_PAGE_META.privacy.canonical,
};

// The published VERSION of each policy, kept equal to the consent versions (legalVersions.parity.test.ts). Changing the
// Terms one asks every member to agree again, so it moves only when the owner wants that. The date a reader sees is
// LAST_EDITED below.
export const LAST_UPDATED: Record<TabKey, string> = {
  terms: "Dec 2026", // 2026-12-24: words approved by the owner (PR #5364): a crew Helpr who finishes early is approved by a 24-hour timer (JOB-508), pay is to the exact cent (FTU-0805), refund requests, bank and gift payments, held and taken-back tips. Bumped, so members agree again (current_terms_version in the same change). 2026-12-11: the Terms match the real prices (owner 5:20 PM, "Fix them to match"; OWN-10): the buyer's fee is 5% of the item price and of any shipping or seller delivery charge plus 70 cents, shipping to any US address, Helpr delivery one flat $5 or $50 at any distance (20261211182617), and listing itself confirms the personal-items promise with no tick on a bunch or moving sale (owner 5:25 PM). No version bump here: every line states what checkout charges once 20261211182617 is live; a re-agree is the owner's call, see the lane report. 2026-11-23: the Gift cards row, gift cards never expire (MON-1123-01, La. R.S. 51:1423; no version bump: it only adds protection and describes what the app already does). 2026-11-23: audit corrections to match what the app already does (24-hour checkout, the seller's drop step, porch ways editable, free items porch only) and a Trades row transcribing the live trade rules (no version bump: nothing about money or a member's duties changed; owner may still choose a re-agree, see the lane report). 2026-11-01: the Declutter delivery price $6 + $1.50 a road mile (owner 11-01, 20261101175628; no version bump: the price only went down). 2026-10-31: Declutter checkout time, Buy now holds 30 minutes and an accepted offer gives 24 hours to pay (BUY-1, owner via the lead; no version bump: already "Oct 2026", the month it is published). 2026-10-30: the Declutter handover money rule (owner); no version bump: already "Oct 2026", and a version is the month it is published and only moves later (consent.ts). 2026-10-30: when a card is charged, in the words the app already uses (JOBS-15; no version bump: nothing about the money changed). 2026-10-23: no release without the poster's approval, payout 3 days after approval (owner; no version bump: it only adds protection). 2026-10-21: the Declutter section (Q2308; no version bump, owner #14)
  community: "Dec 2026", // 2026-12-24: words approved by the owner (PR #5364): crew approval timer, 24 hours to pick a new date, removing an accepted crew member late, backing out late, final warnings end after 90 days. 2026-11-23: audit LT-2, no automatic ban and no timer release, as the code does (no version bump: it only makes the rules gentler). 2026-10-30: a poster's cancel is a strike only inside 24 hours (owner; no version bump: it only makes the rule gentler). 2026-10-23: approval rules (no auto-release). 2026-10-21: the 1099 line made true (Stripe issues the 1099-K)
  privacy: "Nov 2026", // 2026-11-30: the Unfinished sign-up paragraph (owner took the one-line notice off Create account; it describes what signup_leads already does; already "Nov 2026"). 2026-11-23: Stripe Identity keeps ID images (we never stored them since 20260923165718) and the Affiliate links row (Amazon Associates policies); already "Nov 2026", the month it is published. 2026-11-22: the Meta Pixel notice (owner; Meta Business Tools Terms, notice section, https://www.facebook.com/legal/technology_terms). Privacy-only bump: the re-agree dialog checks the Terms version only, so no member is asked to re-accept; new acceptances record "Nov 2026"
};

/**
 * FTU-0952: the "Updated" date each tab shows, the day its words last changed. Not a version: no member is asked to
 * agree again when it moves. Change only the tab you edited. 2026-12-24: plainer words on all three (owner: "Just
 * change it they don’t need to reagree").
 */
export const LAST_EDITED: Record<TabKey, string> = {
  terms: "Dec 30, 2026", // owner Dec 30: a paid Declutter order is never cancelled, only moved once (DBU-11, PUB-02); the porch "I have it"
  community: "Dec 30, 2026", // owner Dec 30: a free cancel keeps the card cost; a missed repeat visit is refunded in full
  privacy: "Dec 30, 2026", // owner Dec 30 (PUB-04): Vercel, Google, sponsors and gift tools in; Android and background check out
};

export const TAB_LABELS: Record<TabKey, string> = {
  terms: "Terms",
  community: "Rules",
  privacy: "Privacy",
};

// One glyph per tab, echoing the iconography used inside the section
// cards (Scale = agreement, Users = community, Lock = privacy) so the
// strip is scannable at a glance.
export const TAB_ICONS: Record<TabKey, LucideIcon> = {
  terms: Scale,
  community: Users,
  privacy: Lock,
};

// Full origin labels for the per-result chip shown during a cross-tab
// search ("Community rules" rather than the terse strip label "Community").
export const TAB_ORIGIN_LABELS: Record<TabKey, string> = {
  terms: "Terms",
  community: "Community rules",
  privacy: "Privacy",
};

// (No TAB_TOC. It fed the desktop "On this page" sidebar on /legal, which was
// removed: it listed the same section headings that sat immediately to its
// right — every PolicySection header is already on screen — so it duplicated
// visible content and cost a 14rem column. Each policy's anchorIds still live
// on the sections themselves for deep-linking.)
