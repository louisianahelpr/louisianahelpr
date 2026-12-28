import { ListRow } from "@/components/ui/ListRow";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { NARROW_HEADER_COLUMN } from "@/lib/publicContainer";
import { FieldClearButton } from "@/components/ui/FieldClearButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchIconButton } from "@/components/ui/SearchIconButton";
import { ResultsAnnouncer, saidResults } from "@/components/ui/ResultsAnnouncer";
import FaqRow from "@/components/marketing/FaqRow";
import { questionAnchor, targetedQuestionIndex } from "@/lib/helpSuggestions";
// The card that closes every legal policy tab. Shared, not copied, so the
// Help Center and the policy pages cannot drift into two support cards.
import { PolicyFooter } from "@/pages/info/legal/LegalChrome";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useIdCheckOnForViewer } from "@/lib/useIdCheckOnForViewer";
import { setHelpIdOn } from "./helpCenter/helpIdViewer";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { useFeature } from "@/hooks/useFeature";
import { useAuthReady } from "@/hooks/useAuthReady";
import { hadSessionOnThisBrowser } from "@/lib/hadSession";
import { withDeclutterShipping } from "./declutterShippingCopy";
import {
  COMMON_PROBLEMS,
  TOPICS,
  FAQ_SECTIONS,
  fillSetupFeeAmount,
  withSetupFeeAmount,
} from "./helpCenter/helpCenterContent";
import { formatFeeLabel, useOnboardingFeeCents } from "@/hooks/useOnboardingFee";
import { helpSearchFold, helpSearchHas, helpSearchTerms } from "./helpCenter/helpSearchWords";
import { useHelpAnswerLinks } from "./helpCenter/helpAnswerLinks";
// Audit 11-30 High #1: /help was 100% English in Spanish. The page's own words go through wl() (enFrontDoor.ts /
// esFrontDoor.ts); the questions, answers and common problems come from helpCenterContentEs.ts, fetched only for a
// Spanish reader (an English reader downloads none of it).
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { loadModule } from "@/lib/loadModule";
import { report } from "@/lib/errorLogger";
import type { CommonProblem } from "./helpCenter/helpCenterContent";

// Vinted vs Declutter part 2 #6: a member's last 3 Declutter orders, its own chunk (a guest downloads none of it).
const HelpRecentOrders = lazy(() => import("./helpCenter/HelpRecentOrders"));

type HelpEs = typeof import("./helpCenter/helpCenterContentEs");
const helpEsModule = () => loadModule(() => import("./helpCenter/helpCenterContentEs"));

/** The Spanish help data once it has loaded, for a Spanish reader; null in English (and until it arrives). */
function useHelpEs(): HelpEs | null {
  const { lang } = useLanguage();
  const [mod, setMod] = useState<HelpEs | null>(null);
  useEffect(() => {
    if (lang !== "es" || mod) return;
    let live = true;
    helpEsModule().then(
      (m) => { if (live && m) setMod(m); },
      // A failed chunk (offline, stale deploy) leaves the answers in English; the words around them stay Spanish.
      (err: unknown) => report(err, { severity: "warning", tags: { source: "HelpCenter.spanish" } }),
    );
    return () => { live = false; };
  }, [lang, mod]);
  return lang === "es" ? mod : null;
}

/**
 * Help Center — ONE component serving two surfaces, and now ONE visual block.
 *
 * `/help` is a public marketing route (a Footer destination, rendered inside
 * <PublicLayout> with the marketing Navbar + Footer) AND the in-app help
 * screen: on every screen but the wide desktop browser (phone web and the app alike, Q2836, owner 11-29 "One look
 * for both"), PublicLayout (phoneAppChrome) swaps its own chrome for AppShell and renders this exact body. Identical at every width — no
 * `Capacitor.isNativePlatform()` branch, phone-width web and the native app
 * are the same surface.
 *
 * Structure (owner, 2026-08-30: "this should be 1 component not 3" — was a
 * PageHeader title, a separate masthead+accordion section carrying its OWN
 * "Quick answers." heading on md+, and a separately-padded contact-support
 * section; three disconnected chunks, one of them a second title competing
 * with PageHeader's):
 *   1. The shared PageHeader — the ONE title, "Help Center".
 *   2. One section: the seven collapsible FAQ topics, then the
 *      "Contact support" escape hatch (PolicyFooter), sharing one top/bottom
 *      padding. No masthead heading of its own — `faq-heading` is a
 *      screen-reader-only h2 that names the section without painting a
 *      second visible title.
 *
 * Preserves the existing helpCenterContent data source (TOPICS, FAQ_SECTIONS)
 * verbatim. Topics paint in one style (spec v2: no per-section colours).
 */

// ─── Topic anchor slugs ───────────────────────────────────────────────────────
//
// Each section carries `id="faq-<slug>"`, which is what makes
// `/help#faq-payments-how-your-money-is-held` a real destination — the shape a support reply, a
// push deep link or a search result uses to send someone to ONE answer instead
// of to the top of a seven-section page.
//
// The ids were being stamped and nothing honoured them. The topic grid that
// once linked to them was deleted (owner, 2026-08-30: the grid and the
// accordion were the same list twice), and grepping `src/` for `href="#faq-`
// returns zero hits, so every one of these anchors pointed at a section that
// stayed collapsed even when the browser scrolled to it: the reader landed on
// a closed row with the answer still hidden. `useHashTarget` below is what
// makes the anchor do what the id promises.
/** V-640/FTU-0919 (first-time audit 12-3): the two lines under the title that say what Louisiana Helpr is. */
export const HELP_INTRO =
  "Louisiana Helpr lets you hire a local person for odd jobs (yard work, moving, cleaning) and buy or sell used things near you. Here’s how it works and what it costs.";

const topicSlug = (label: string) =>
  label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * Anchors a renamed topic used to have. A support reply, a notice or a search
 * result sent before the rename still opens the topic it meant (JOBS-28:
 * "Payments & Escrow" became "Payments & how your money is held").
 */
// @two-way src/pages/info/HelpCenter.test.tsx:stale topic anchor alias
export const LEGACY_TOPIC_ANCHORS: Readonly<Record<string, string>> = {
  "faq-payments-escrow": "faq-payments-how-your-money-is-held",
};

/** The `faq-…` slug currently addressed by `location.hash`, live. */
function useHashTarget(): string | null {
  const read = () => {
    if (typeof window === "undefined") return null;
    const raw = decodeURIComponent(window.location.hash.replace(/^#/, "")) || null;
    return raw ? LEGACY_TOPIC_ANCHORS[raw] ?? raw : null;
  };
  const [hash, setHash] = useState<string | null>(read);
  useEffect(() => {
    const onChange = () => setHash(read());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}


// Blurb lookup for the merged topic list — TOPICS still owns the copy even
// though its card grid is gone.
const topicDesc = (topic: string, es: HelpEs | null = null): string | undefined => {
  const i = TOPICS.findIndex((t) => t.label.toLowerCase() === topic.toLowerCase());
  if (i < 0) return undefined;
  return es?.TOPICS_ES[i]?.desc ?? TOPICS[i].desc;
};

// ─── TopicSection — collapsible topic wrapper ────────────────────────────────
/** "Trust & Safety" -> "Trust & safety" (spec v2: sentence case). */
const sentenceCase = (t: string): string => t.charAt(0) + t.slice(1).toLowerCase();

const TopicSection = ({
  section,
  targeted,
  targetedQuestion = null,
  searching = false,
  es = null,
  allItems,
  defaultOpen = false,
}: {
  section: { topic: string; topicEs?: string; items: Array<{ q: string; a: string; anchor?: string }> };
  /** The section's questions before any search filter, so a row's faq-<topic>-q<n> id stays its own while searching. */
  allItems?: ReadonlyArray<{ q: string; anchor?: string }>;
  /** True when `location.hash` addresses THIS section. */
  targeted: boolean;
  /** FTU-0957: the question (0-based) the hash names inside this section; it opens and is scrolled to. */
  targetedQuestion?: number | null;
  /** The Spanish help data (a Spanish reader), for the topic's blurb. */
  es?: HelpEs | null;
  /** F034: a search is on, so this (matching) section shows its matches open. */
  searching?: boolean;
  /** V-640: Getting started starts open for a visitor who is not signed in. A tap still closes it. */
  defaultOpen?: boolean;
}) => {
  // Collapsed by default at EVERY width (owner, 2026-08-25: "the tabs in help
  // center also should open as expanded. They should be collapsed").
  // This reverses the 2026-08-24 md+ auto-expand, which was trying to solve a
  // different problem — a desktop screen of nothing but category headers. The
  // answer to that is the spacing and the topic cards above, not seven
  // sections open at once: expanded-by-default made the page a wall of text
  // you had to scroll past to find the one question you came for, and it is
  // what pushed the real content so far below the title.
  //
  // The ONE exception is the section the URL asked for. `/help#faq-trust-safety`
  // is a request for that topic, not for the page, so it opens and scrolls
  // itself into view — the browser's own anchor jump fires before React has
  // painted the section's contents, so `scroll-mt-24` alone lands the reader on
  // a closed row. `targeted` is a floor, never a lock: tapping the header still
  // closes it.
  //
  // V-640 (first-time audit 12-3): the other exception is Getting started for a guest. The intro above it promises
  // "Here's how it works and what it costs", so a visitor who is not signed in sees those answers without a tap.
  // `manualOpen` is null until the first tap, so it follows `defaultOpen` (which settles once auth answers) until then.
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const open = searching || (manualOpen ?? defaultOpen) || (targeted && !dismissed);
  const ref = useRef<HTMLDivElement | null>(null);
  const answerLinks = useHelpAnswerLinks();
  const full = allItems ?? section.items;

  useEffect(() => {
    if (!targeted) {
      // Re-arm: navigating away and back to this anchor should open it again.
      setDismissed(false);
      return;
    }
    // rAF so the section's rows exist before we measure where to scroll to.
    const id = requestAnimationFrame(() => {
      const row = targetedQuestion === null ? null : document.getElementById(questionAnchor(section.topic, full, targetedQuestion));
      (row ?? ref.current)?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    return () => cancelAnimationFrame(id);
  }, [targeted, targetedQuestion, section.topic, full]);

  return (
    <div
      ref={ref}
      id={`faq-${topicSlug(section.topic)}`}
      // Spec v2 rebuild (audit 2026-10-21): the ONE card (white, 20px radius,
      // 1px --line border) for every topic. No per-topic colours, no rust
      // wash, no uppercase tracked label. Open vs closed still differ: an open
      // topic's border turns olive, so the state is never only the chevron.
      className={`scroll-mt-24 rounded-[20px] border bg-card transition-colors duration-200 ${open ? "border-[hsl(var(--bark)/0.45)]" : "border-border"}`}
    >
      <ListRow variant="flush"
        aria-expanded={open}
        aria-controls={`faq-panel-${topicSlug(section.topic)}`}
        onClick={() => {
          setManualOpen((v) => !((v ?? defaultOpen) || (targeted && !dismissed)));
          if (targeted) setDismissed(true);
        }}
        className="w-full flex items-center justify-between gap-6 py-4 sm:py-5 px-5 sm:px-6 text-left transition-opacity hover:opacity-80 min-h-11"
      >
        <span className="inline-flex flex-col gap-0.5 min-w-0">
          <span className="font-sans font-bold text-ds-15 text-foreground leading-snug">
            {section.topicEs ?? sentenceCase(section.topic)}
          </span>
          {/* F035 (owner UI audit 11-09): the count beside the name looked like an unread badge. It is said in words,
              muted, on the line under the name ("4 questions"), after the topic's blurb. */}
          {/* Design audit 11-17 #14: "· 3 questions" wrapped onto an orphan line after the blurb. The blurb and the
              count are two lines now, the count with no leading dot. */}
          {topicDesc(section.topic, es) && (
            <span className="font-sans text-ds-13 text-muted-foreground">{topicDesc(section.topic, es)}</span>
          )}
          <span className="block font-sans text-ds-13 text-muted-foreground" data-help-topic-count="">
            {section.items.length === 1 ? wl("fd.help.oneQuestion", "1 question") : wl("fd.help.nQuestions", `${section.items.length} questions`, { n: section.items.length })}
          </span>
        </span>
        <ChevronDown
          className="w-5 h-5 shrink-0 transition-transform duration-200"
          style={{
            color: "hsl(var(--olivewood))",
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
          }}
          aria-hidden
        />
      </ListRow>
      {open && (
        <div id={`faq-panel-${topicSlug(section.topic)}`} className="px-5 sm:px-6 pb-2">
          {section.items.map((item, i) => {
            // The row's place in the unfiltered section, not in the search results, so the id never points elsewhere.
            const found = full.findIndex((x) => x.q === item.q);
            const n = found >= 0 ? found : i;
            const anchor = questionAnchor(section.topic, full, n);
            return <FaqRow key={`${item.q}${n === targetedQuestion ? "#target" : ""}${searching ? "#search" : ""}`} q={item.q} a={item.a} id={anchor} defaultOpen={n === targetedQuestion || searching} links={answerLinks(anchor, item.a)} />;
          })}
        </div>
      )}
    </div>
  );
};

// ─── Common problems (F411) ───────────────────────────────────────────────────

/**
 * F411 (audit 11-10, High): a card row at the top of /help for the four problems people arrive with. One card open
 * at a time; its three steps show in a panel under the row. While a search is on, only the ones that match are drawn
 * (PUB-05, audit 12-27: "receipt" found nothing while a card here said where receipts are).
 */
const CommonProblems = ({ problems, setupFeeLabel, es = null }: { problems: readonly CommonProblem[]; setupFeeLabel: string | null; es?: HelpEs | null }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const fill = es ? es.fillSetupFeeAmountEs : fillSetupFeeAmount;
  const openProblem = problems.find((p) => p.id === openId) ?? null;
  // FTU-0958: the steps panel draws under the whole grid (three rows at 375), so a tap on a top-row tile changed
  // nothing the reader could see. Bring the panel into view when a tile opens; "nearest" does not move a panel
  // that is already on screen.
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!openId) return;
    panelRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [openId]);
  return (
    <div data-help-common-problems="">
      <h3 className="mb-3 px-1 font-sans text-ds-13 font-semibold text-muted-foreground">{wl("fd.help.common", "Common problems")}</h3>
      {/* Design audit areas 11-18 #10: five tiles now (Declutter's joined), so an odd last tile takes the full row. */}
      <div className="grid grid-cols-2 gap-3 [&>*:last-child:nth-child(odd)]:col-span-2" role="list">
        {problems.map((problem) => {
          const open = problem.id === openId;
          return (
            // L12 (iOS audit 11-16): every tile in a row is the row's height (a one-line title's tile was shorter than
            // its two-line neighbour): the grid cell stretches, and the tile fills it.
            <div key={problem.id} role="listitem" className="flex" data-help-problem-cell="">
              <ListRow
                variant="flush"
                aria-expanded={open}
                aria-controls={`help-problem-${problem.id}`}
                data-help-problem={problem.id}
                onClick={() => setOpenId(open ? null : problem.id)}
                // Design audit areas 11-18 #10: the open tile reads as selected (olive edge and a light olive fill), not only a
                // faint border.
                className={`min-h-11 h-full w-full rounded-[20px] border px-4 py-4 text-left font-sans text-ds-15 font-semibold text-foreground transition-colors duration-200 hover:opacity-80 ${open ? "border-[hsl(var(--bark))] bg-[hsl(var(--bark)/0.08)]" : "border-border bg-card"}`}
                data-help-problem-open={open ? "" : undefined}
              >
                {problem.title}
              </ListRow>
            </div>
          );
        })}
      </div>
      {openProblem && (
        <div
          ref={panelRef}
          id={`help-problem-${openProblem.id}`}
          className="mt-3 rounded-[20px] border border-[hsl(var(--bark)/0.45)] bg-card px-5 py-4 sm:px-6"
        >
          <ol className="list-decimal space-y-2 pl-5 font-sans text-ds-15 leading-relaxed text-foreground">
            {openProblem.steps.map((step) => (
              <li key={step}>{fill(step, setupFeeLabel)}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
};

// ─── Search ───────────────────────────────────────────────────────────────────

type FaqSection = { topic: string; topicEs?: string; items: Array<{ q: string; a: string; anchor?: string }> };

/**
 * F034 (owner UI audit 11-09; the owner decided 11-09 to ADD the search back, reversing the 2026-08-22 removal):
 * the questions whose question or answer holds every word typed, case-insensitive, grouped under their topics.
 * An empty query returns the sections unchanged. Exported for the guard.
 */
export function filterFaqSections(sections: readonly FaqSection[], query: string): FaqSection[] {
  const terms = helpSearchTerms(query); // F412: filler words dropped, point words matched with their synonyms
  if (terms.length === 0) return [...sections];
  return sections
    .map((s) => ({
      ...s,
      items: s.items.filter((i) => {
        // FTU-1535: accents folded, and each form matched at the start of a word ("id" no longer finds "paid").
        const text = helpSearchFold(`${s.topic} ${i.q} ${i.a}`);
        return terms.every((forms) => forms.some((w) => helpSearchHas(text, w)));
      }),
    }))
    .filter((s) => s.items.length > 0);
}

/** PUB-05: the Common problems cards the same words match (title and steps), by filterFaqSections' own rule. */
const filterProblems = (problems: readonly CommonProblem[], query: string): readonly CommonProblem[] => {
  const hits = filterFaqSections([{ topic: "", items: problems.map((p) => ({ q: p.title, a: p.steps.join(" ") })) }], query);
  const titles = new Set(hits.flatMap((s) => s.items.map((i) => i.q)));
  return problems.filter((p) => titles.has(p.title));
};

// ─── HelpCenter ───────────────────────────────────────────────────────────────

/** FTU-0939: the public pages the Help center links at its foot, above Contact support. */
const HELP_PAGE_LINKS: ReadonlyArray<readonly [string, string, string]> = [
  ["/safety", "fd.help.linkSafety", "Safety"],
  ["/fees", "fd.help.linkFees", "Fees"],
  ["/rules", "fd.help.linkRules", "Community rules"],
  ["/terms", "fd.help.linkTerms", "Terms"],
  ["/privacy", "fd.help.linkPrivacy", "Privacy"],
];

const HelpCenter = () => {
  const hash = useHashTarget();
  const es = useHelpEs();
  // F034: "Search help" at the top filters the questions as you type (owner 2026-11-09, reversing the 2026-08-22
  // "no search on this page" decision: people had to open every topic to find an answer). Matching topics open
  // with only their matching questions; no match says so and points at Contact support below.
  const [query, setQuery] = useState("");
  // Owner 11-21 (pop-up, "just the icon"): the search starts as the shared magnifier by the title; a tap opens the field
  // (focused) where it always sat; Escape or its X clears and folds it; words keep it open.
  const [searchOpen, setSearchOpen] = useState(false);
  const searchShown = searchOpen || query.length > 0;
  const searchIconRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchFocus = useRef<"field" | "icon" | null>(null);
  useEffect(() => {
    const target = searchFocus.current;
    searchFocus.current = null;
    if (target === "field") searchInputRef.current?.focus({ preventScroll: true });
    else if (target === "icon") searchIconRef.current?.focus({ preventScroll: true });
  }, [searchShown]);
  const closeSearch = () => {
    setQuery("");
    searchFocus.current = "icon";
    setSearchOpen(false);
  };

  // Same table api/share.ts serves pre-JS (src/lib/publicPageMeta.mjs).
  usePageMeta(PUBLIC_PAGE_META["/help"]);
  // An answer that names the ID check reads helpIdOn() (helpCenterContent's getters). FTU-0920: publish THIS viewer's
  // answer (a guest's included, not only a member's switch) before the sections below read it; re-renders on a change.
  setHelpIdOn(useIdCheckOnForViewer());
  // Shipping answers show only where Declutter shipping is on (switch declutter_shipping); elsewhere "Shipping isn't
  // offered." stays, and stays true (declutterShippingCopy.ts).
  const shippingOn = useFeature("declutter_shipping");
  // F236/F258 (audit 11-10): the setup fee's amount, read live (the number the checkouts and payouts charge).
  const setupFeeLabel = formatFeeLabel(useOnboardingFeeCents());
  const allSections: FaqSection[] = es
    ? es.withSetupFeeAmountEs(shippingOn ? es.withDeclutterShippingEs(es.FAQ_SECTIONS_ES) : es.FAQ_SECTIONS_ES, setupFeeLabel)
    : withSetupFeeAmount(shippingOn ? withDeclutterShipping(FAQ_SECTIONS) : FAQ_SECTIONS, setupFeeLabel);
  const searching = query.trim().length > 0;
  const sections = filterFaqSections(allSections, query);
  const problems = filterProblems(es?.COMMON_PROBLEMS_ES ?? COMMON_PROBLEMS, query);
  const found = problems.length + sections.reduce((n, s) => n + s.items.length, 0);
  // V-640: a visitor who is not signed in. A browser that has held a session waits for auth to answer, so a member's
  // Getting started never flashes open on a cold load.
  const { user, isReady } = useAuthReady();
  const guest = !user && (isReady || !hadSessionOnThisBrowser());
  const renderTopic = (section: FaqSection, defaultOpen = false) => {
    const allItems = allSections.find((full) => full.topic === section.topic)?.items;
    const asked = targetedQuestionIndex(hash, `faq-${topicSlug(section.topic)}`, allItems);
    return <TopicSection
      key={section.topic}
      section={section}
      allItems={allItems}
      targeted={hash === `faq-${topicSlug(section.topic)}` || asked !== null}
      targetedQuestion={asked}
      searching={searching}
      es={es}
      defaultOpen={defaultOpen}
    />;
  };

  return (
    // Shared shell (PublicHeaderPage) — same component Legal, Jobs and
    // Support render through, so the header-to-body contract (24px above/
    // below the title, one gutter ladder, no double padding) lives in one
    // place (owner, 2026-08-30: "legal help center and jobs should all be
    // one component and share the same shell").
    //
    // No lede under the title (desktop-only marketing framing that restated
    // the title). "Search help" opens the column (F034, owner 2026-11-09).
    // The "Contact support" escape hatch closes the page.
    //
    // FAQ + contact support are still ONE block, not three (owner,
    // 2026-08-30: "this should be 1 component not 3" — the masthead heading
    // ("Quick answers.") is gone for the same reason: a second title next to
    // PageHeader's own "Help Center" repeated the page's own name).
    // FTU-0938 (12-3): the title sits in the 760px column's header (NARROW_HEADER_COLUMN), so their left edges meet.
    <PublicHeaderPage phoneAppChrome guestJoin title={wl("fd.help.title", "Help center")} width="public" bottomPaddingClassName="pb-12 md:pb-16 lg:pb-24"
      headerWrapperClassName={NARROW_HEADER_COLUMN}
      titleActions={searchShown ? undefined : <SearchIconButton ref={searchIconRef} label={wl("fd.help.search", "Search help")} data-help-search-icon="" onClick={() => { searchFocus.current = "field"; setSearchOpen(true); }} />}>
      <section
        id="faq"
        aria-labelledby="faq-heading"
        className="scroll-mt-24"
      >
        <h2 id="faq-heading" className="sr-only">{wl("fd.help.faq", "Frequently asked questions")}</h2>
        {/* F033 (owner UI audit 11-09): a reading measure on the answers, centred. At 1440 they ran ~1,250px a line. */}
        <div className="mx-auto page-measure max-w-[760px] space-y-section" data-help-measure="">
          {searchShown && <div className="relative" data-help-search="" data-search-open="">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") { e.preventDefault(); closeSearch(); }
              }}
              onBlur={(e) => {
                if (e.currentTarget.parentElement?.contains(e.relatedTarget as Node | null)) return;
                if (!e.currentTarget.value) setSearchOpen(false);
              }}
              placeholder={wl("fd.help.search", "Search help")}
              aria-label={wl("fd.help.search", "Search help")}
              enterKeyHint="search"
              className="h-12 w-full rounded-full border border-border bg-card pl-11 pr-11 text-ds-15 font-sans text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ring))] [&::-webkit-search-cancel-button]:hidden"
            />
            {/* The shared field ✕ (FieldClearButton), so a press keeps it under the pointer (pressKeepsTranslate). */}
            <FieldClearButton onClick={closeSearch} aria-label={wl("fd.help.closeSearch", "Close search")} className="right-3 rounded-full">
              <X className="h-4 w-4" aria-hidden />
            </FieldClearButton>
          </div>}
          {/* F411 (audit 11-10): the four problems people arrive with, each opening three steps. */}
          {/* V-640/FTU-0919: say what the site is, then Getting started, before the problem shortcuts. */}
          {!searching && user && <Suspense fallback={null}><HelpRecentOrders userId={user.id} /></Suspense>}
          {!searching && <p data-help-intro="" className="font-sans text-ds-15 leading-relaxed text-foreground">{wl("fd.help.intro", HELP_INTRO)}</p>}
          {!searching && sections.slice(0, 1).map((s) => renderTopic(s, guest))}
          {!searching && <CommonProblems problems={problems} setupFeeLabel={setupFeeLabel} es={es} />}
          <div className="space-y-3 sm:space-y-4">
            {(searching ? sections : sections.slice(1)).map((s) => renderTopic(s))}
            {searching && problems.length > 0 && <CommonProblems problems={problems} setupFeeLabel={setupFeeLabel} es={es} />}
            {/* Answers and problem cards together; no match says itself, below. */}
            <ResultsAnnouncer text={searching && found > 0 ? saidResults(query.trim(), found) : null} />
            {searching && found === 0 && (
              <p role="status" data-help-no-match="" className="rounded-[20px] border border-border bg-card px-5 py-4 text-ds-15 font-sans text-muted-foreground">
                {/* Design audit areas 11-18 #21: curly quotes. */}
                {es ? wl("fd.help.noMatch", `No answers match “${query.trim()}”. Try other words, or contact support below.`, { q: query.trim() }) : <>No answers match &ldquo;{query.trim()}&rdquo;. Try other words, or contact support below.</>}
                {/* FTU-1535: a real way to a person right here, not only "below". */}
                <Button asChild variant="outline" size="md" className="mt-3 w-full">
                  <Link to="/support" data-help-no-match-support="">{wl("fd.help.linkSupport", "Contact support")}</Link>
                </Button>
              </p>
            )}
          </div>

          {/* Escape hatch to a human — at the BOTTOM (owner: "contact support
              at bottom"), which is where someone who has read the FAQ and
              still has a question actually ends up. Links to /support, never a
              raw `mailto:` — a mailto needs a configured mail client and does
              nothing at all inside the native app.

              The SAME card the legal tabs close with (PolicyFooter), not a
              lookalike — owner: "help center contact support should be more
              similar to legals". No right-hand slot here (owner): the policy
              tabs use it for their revision date, and the Help Center has no
              equivalent fact to put there. */}
          {/* FTU-0939 (audit 12-03): the Help center never linked the other public pages; on a phone it was the only way. */}
          <nav aria-label={wl("fd.help.morePages", "More pages")} className="flex flex-wrap items-center justify-center font-sans text-ds-14 font-semibold" data-help-page-links="">
            {HELP_PAGE_LINKS.map(([to, key, en], i) => (
              <span key={to} className="inline-flex items-center">
                {i > 0 && <span aria-hidden className="text-muted-foreground">·</span>}
                <Link to={to} className="inline-flex min-h-11 items-center px-2" style={{ color: "hsl(var(--bark))" }}>{wl(key, en)}</Link>
              </span>
            ))}
          </nav>
          <PolicyFooter cta />
          {/* Owner, 2026-10-07 (Q1028): "Report a bug" opens the support form on
              "Something's not working", which attaches the screen, route,
              device, build and recent errors. /support, not the Profile tab:
              this page is public, and /support serves guests and members. */}
          {/* F232 (audit 11-10): the 88x19 "Report a bug" text link is a full-width outline button (44px tap box). */}
          <div className="space-y-2">
            {/* V-644 (audit 12-03): left-aligned like the rest of the column, not a lone centred line. */}
            <p className="text-ds-13 font-sans" style={{ color: "hsl(var(--ink-deep))" }} data-help-not-working="">{wl("fd.help.notWorking", "Something not working?")}</p>
            <Button asChild variant="outline" size="md" className="w-full">
              <Link to="/support?topic=report" data-help-report-bug="">{wl("fd.help.reportBug", "Report a bug")}</Link>
            </Button>
          </div>
        </div>
      </section>
    </PublicHeaderPage>
  );
};

export default HelpCenter;
