import React, { useState, useMemo, useEffect, createContext, useContext, Children, isValidElement, cloneElement, type ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { LEGAL_HEADS_ES } from "@/pages/info/legal/legalHeadsEs";

// Shared search state — Legal page wraps the tab content in
// <PolicySearchContext.Provider value={query}> so every PolicySection
// and PolicyRowItem can self-filter / auto-expand based on the query
// without having to thread the prop through every JSX call site.
export const PolicySearchContext = createContext<string>("");

// During a cross-tab search the Legal page renders all three policy tabs
// at once; this carries the human label of the tab a section belongs to
// ("Terms", "Community Rules", "Privacy") so each result can show where it
// lives. Empty string = normal single-tab browsing (no origin chip).
export const PolicyTabContext = createContext<string>("");

// The full-text pages (/terms/full, /privacy/full; owner 2026-10-23, Twilio's A2P review wants the Terms and the
// Privacy Policy readable at a URL with nothing to tap) render the SAME TermsContent / PrivacyContent with this set:
// every PolicySection and PolicyRowItem then renders as plain headings and text, open on load, no accordion.
// Guard: src/test/legalFullText.test.tsx.
export const PolicyFullTextContext = createContext<boolean>(false);

/**
 * Where a "go to the other policy" link inside a policy points (V-608/V-610, audit 12-16). On the public page it is
 * /legal?tab=<doc>; Profile > Legal and policies provides its own ?doc= address so a signed-in reader is never sent out
 * to the public legal pages (LegalTab.test "sends nobody back out").
 */
export type PolicyDoc = "terms" | "community" | "privacy";
export const PolicyDocHrefContext = createContext<(doc: PolicyDoc, hash?: string) => string>(
  (doc, hash) => `/legal?tab=${doc}${hash ? `#${hash}` : ""}`,
);

// Wrap any case-insensitive occurrences of `query` in the given text with a
// highlight <mark>, so search results visibly point at the matched term.
const highlight = (text: string, query: string): React.ReactNode => {
  const q = query.trim();
  if (!q) return text;
  const lower = text.toLowerCase();
  const ql = q.toLowerCase();
  if (!lower.includes(ql)) return text;
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let i = lower.indexOf(ql);
  while (i !== -1) {
    if (i > cursor) parts.push(text.slice(cursor, i));
    parts.push(
      <mark
        key={i}
        className="rounded px-0.5"
        style={{
          // Olive tint, not rust: rust is money only (spec v2 §1.1).
          background: "hsl(var(--bark) / 0.18)",
          color: "hsl(var(--ink-deep))",
        }}
      >
        {text.slice(i, i + q.length)}
      </mark>,
    );
    cursor = i + q.length;
    i = lower.indexOf(ql, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
};

// Recursively wrap query matches inside arbitrary React children (leaf strings
// only). Any element whose `type` is in SKIP_TYPES — links, code, mark itself
// — is left untouched so we don't wrap link labels or inline code. When the
// element has children, we recurse and rebuild it via cloneElement.
const SKIP_TAGS = new Set(["a", "code", "pre", "kbd", "mark"]);
const isSkippedType = (t: unknown): boolean => {
  if (typeof t === "string") return SKIP_TAGS.has(t);
  // React Router <Link> and other components render as functions/objects;
  // skip anything whose displayName / name looks like a link, to be safe.
  if (typeof t !== "function" && (typeof t !== "object" || t === null)) return false;
  const name = (t as { displayName?: string; name?: string }).displayName
    ?? (t as { name?: string }).name;
  if (!name) return false;
  return name === "Link" || name === "NavLink" || name === "Anchor";
};

const highlightChildren = (
  node: React.ReactNode,
  query: string,
): React.ReactNode => {
  if (!query.trim()) return node;
  if (node == null || typeof node === "boolean") return node;
  if (typeof node === "string") return highlight(node, query);
  if (typeof node === "number") return node;
  if (Array.isArray(node)) {
    return node.map((child, i) => (
      <React.Fragment key={i}>{highlightChildren(child, query)}</React.Fragment>
    ));
  }
  if (isValidElement(node)) {
    if (isSkippedType(node.type)) return node;
    const props = node.props as { children?: React.ReactNode };
    if (props.children === undefined) return node;
    return cloneElement(
      node,
      undefined,
      highlightChildren(props.children, query),
    );
  }
  return node;
};

export type PolicyRow = {
  icon: LucideIcon;
  title: string;
  body: React.ReactNode;
  warning?: boolean;
  /** Optional plain-text content blob used purely for search matching.
   *  Pass when `body` contains text that should be findable but the
   *  caller doesn't want to traverse the rendered tree at runtime. */
  searchText?: string;
  /** FTU-0312: deep-link slug for this one row (e.g. `/legal?tab=terms#helpr-guarantee`). When the URL hash matches,
   *  the row opens and scrolls into view; its section lists the slug in `rowAnchors` so it opens first. */
  anchorId?: string;
};

/**
 * App audit 11-23 LT-3: the plain text of a row's body, so "Search all policies" finds words in the policies, not only
 * in the headings ("Twilio", "refund" and "cookie" said No matches or missed rows). Walks the element tree's string
 * children only: no render, no state.
 */
export const policyNodeText = (node: ReactNode): string => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(policyNodeText).join(" ");
  if (isValidElement(node)) return policyNodeText((node.props as { children?: ReactNode }).children);
  return "";
};

const rowHaystack = (props: Partial<PolicyRow>) =>
  `${props.title ?? ""} ${props.searchText ?? ""} ${policyNodeText(props.body)}`;

const matches = (query: string, haystack: string) =>
  !query.trim() || haystack.toLowerCase().includes(query.trim().toLowerCase());

/** The one search predicate rows and sections filter on, exported so a block
 *  that must stay in step with a row (PrivacySection's export card, which that
 *  row links to) cannot drift from it. */
export const policySearchMatches = matches;

export const PolicyRowItem = ({ icon: Icon, title, body, warning, searchText, anchorId }: PolicyRow) => {
  const fullText = useContext(PolicyFullTextContext);
  const query = useContext(PolicySearchContext);
  const isSearching = !!query.trim();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!anchorId) return;
    const checkHash = () => {
      if (window.location.hash.replace(/^#/, "") !== anchorId) return;
      setOpen(true);
      requestAnimationFrame(() => document.getElementById(anchorId)?.scrollIntoView({ behavior: "smooth", block: "start" }));
    };
    checkHash();
    window.addEventListener("hashchange", checkHash);
    return () => window.removeEventListener("hashchange", checkHash);
  }, [anchorId]);

  const haystack = useMemo(
    () => rowHaystack({ title, searchText, body }),
    [title, searchText, body],
  );
  const hit = matches(query, haystack);

  // When searching, only render matching rows AND force them open so
  // the user can read the matching body without an extra tap.
  if (isSearching && !hit) return null;
  if (fullText) {
    return (
      <div data-policy-row id={anchorId} className="scroll-mt-24 px-3 py-2.5">
        <h3 className="m-0 flex items-center gap-2.5 text-ds-13 font-semibold text-foreground leading-snug">
          <span className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center bg-primary/10 text-primary" data-warning={warning ? "" : undefined}>
            <Icon className="w-3.5 h-3.5" aria-hidden />
          </span>
          {title}
        </h3>
        {/* V-626: on a phone the body takes the card's whole width (the indent and rule cost about 40px a line). */}
        <div className="pt-2 text-ds-13 text-foreground space-y-1.5 mt-1 max-w-[72ch] sm:pl-3 sm:border-l-2 border-border/40 sm:ml-5" data-policy-row-body="">
          {body}
        </div>
      </div>
    );
  }
  const effectiveOpen = isSearching ? true : open;

  return (
    <Collapsible open={effectiveOpen} onOpenChange={setOpen} id={anchorId} className={anchorId ? "scroll-mt-24" : undefined}>
      <CollapsibleTrigger
        className="group w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-ds-md text-left transition-colors btn-press hover:bg-primary/5 focus-visible:[outline-offset:-2px]"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          {/* One olive line icon for every row (spec v2: single-colour olive
              icons, rust is money only). A caution row is told apart by its
              own words ("final warning", "restriction"), not a rust tile. */}
          <span className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center bg-primary/10 text-primary" data-warning={warning ? "" : undefined}>
            <Icon className="w-3.5 h-3.5" />
          </span>
          {/* No clamp: an item title is policy copy and is read in full. The
              two-line clamp that was here still cut "Job budget limits — $10
              minimum, $1,000 maximum" and "No-show — final warning, then admin
              review" to "…$1,000…" at 320 (sh 54 > ch 36, measured on /rules
              2026-09-26, Q119); the title now wraps to a third line instead. */}
          <span className="text-ds-13 font-semibold text-foreground leading-snug">
            {isSearching ? highlight(title, query) : title}
          </span>
        </span>
        {/* ChevronDown that rotates 180° on open — matches the parent
            PolicySection accordion language. The previous ChevronRight
            implied "tap to navigate forward" but this is an inline
            expand. */}
        <ChevronDown
          className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${effectiveOpen ? "rotate-180" : ""}`}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="data-[state=open]:animate-accordion-down data-[state=closed]:animate-accordion-up overflow-hidden">
        <div className="px-3 pt-2 pb-3 text-ds-13 text-foreground space-y-1.5 border-l-2 border-border/40 ml-5 my-1 max-w-[72ch]" data-policy-row-body="">
          {isSearching ? highlightChildren(body, query) : body}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
};

interface PolicySectionProps {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  warning?: boolean;
  defaultOpen?: boolean;
  /** Anchor slug used for deep-links (e.g. `/legal?tab=privacy#data-retention`).
   *  When the URL hash matches this slug, the section auto-expands and the
   *  page scrolls it into view. Rendered as the section's DOM `id` so
   *  browser hash navigation works without extra JS. */
  anchorId?: string;
  /** FTU-0312: the `anchorId`s of rows inside; a hash naming one opens this section too, so the row can open. */
  rowAnchors?: readonly string[];
  children: ReactNode;
}

/**
 * V-607/V-613 (first-time audit 12-16): the section subtitles ("Who can use Helpr and how accounts work") were 11px in
 * pale muted grey, hard for older readers. 13px (the page's smallest readable size) in the page's secondary-text ink
 * (olivewood at 80%, as the policy footer's date), a dark grey-green well past 4.5:1 on the card.
 */
const POLICY_SUBTITLE_STYLE = { color: "hsl(var(--olivewood) / 0.8)" } as const;

export const PolicySection = ({ icon: Icon, title, subtitle, warning, defaultOpen = false, anchorId, rowAnchors, children }: PolicySectionProps) => {
  const fullText = useContext(PolicyFullTextContext);
  const query = useContext(PolicySearchContext);
  const tabLabel = useContext(PolicyTabContext);
  const isSearching = !!query.trim();
  const [open, setOpen] = useState(defaultOpen);
  // Audit 11-30 High #1: a Spanish reader sees the section heads in Spanish (legalHeadsEs.ts); the rows under them
  // stay the English legal text. The full-text page (/terms/full, /privacy/full) stays English throughout.
  const { lang } = useLanguage();
  const headEs = lang === "es" && !fullText ? LEGAL_HEADS_ES[title] : undefined;
  const shownTitle = headEs?.[0] ?? title;
  const shownSubtitle = headEs?.[1] ?? subtitle;

  // Auto-open + scroll into view when the page URL hash targets this
  // section. We listen to hashchange so an in-page anchor link tap from
  // another section also triggers the expand. The 1-frame delay lets the
  // Collapsible finish its open animation before we scroll, so the final
  // position lands the heading at the top of the viewport rather than
  // mid-animation.
  const rowAnchorKey = rowAnchors?.join(" ") ?? "";
  useEffect(() => {
    if (!anchorId && !rowAnchorKey) return;
    const checkHash = () => {
      const hash = (typeof window !== "undefined" ? window.location.hash : "").replace(/^#/, "");
      if (hash && rowAnchorKey.split(" ").includes(hash)) {
        setOpen(true);
        return;
      }
      if (anchorId && hash && hash === anchorId) {
        setOpen(true);
        requestAnimationFrame(() => {
          const el = document.getElementById(anchorId);
          el?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
    };
    checkHash();
    window.addEventListener("hashchange", checkHash);
    return () => window.removeEventListener("hashchange", checkHash);
  }, [anchorId, rowAnchorKey]);

  // A section is "hit" when its own title/subtitle match, OR when at
  // least one PolicyRowItem child matches (the section is the gateway
  // to find the matching row). We inspect children's `title`/`searchText`
  // props directly so a non-matching section can fully remove itself
  // during search instead of rendering an empty open card.
  const childMatches = Children.toArray(children).some((child) => {
    if (!isValidElement(child)) return false;
    const props = child.props as Partial<PolicyRow>;
    return matches(query, rowHaystack(props));
  });
  const sectionHit = matches(query, `${title} ${subtitle}${headEs ? ` ${headEs.join(" ")}` : ""}`) || childMatches;

  // While searching, a section that matches nothing (header or any row)
  // removes itself entirely so the results read as a tight list.
  if (isSearching && !sectionHit) return null;

  // Full text: the same card, open, with a plain heading instead of a trigger (PolicyFullTextContext).
  if (fullText) {
    return (
      <section
        data-policy-section
        id={anchorId}
        className="rounded-[20px] border border-border bg-card overflow-hidden scroll-mt-24"
      >
        <div className="flex items-center gap-3 px-4 py-3.5">
          <span className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center bg-primary/10 text-primary">
            <Icon className="w-4 h-4" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-2 flex-wrap">
              <h2 className="m-0 font-sans font-bold text-foreground leading-tight text-ds-15">{title}</h2>
              {warning && (
                <span
                  className="shrink-0 rounded-full border px-2 py-0.5 text-ds-11 font-sans font-semibold"
                  style={{ borderColor: "hsl(var(--bark) / 0.45)", color: "hsl(var(--sage-ink))" }}
                >
                  Read carefully
                </span>
              )}
            </span>
            <span className="block text-ds-13 leading-snug" style={POLICY_SUBTITLE_STYLE} data-policy-subtitle="">{subtitle}</span>
          </span>
        </div>
        <div className="px-2 pb-2 pt-1 space-y-0.5 border-t border-border/50">{children}</div>
      </section>
    );
  }

  // Force-open while searching so matching rows are visible without
  // the user having to tap each section header. Outside of search,
  // behave as a normal Collapsible.
  const effectiveOpen = isSearching ? true : open;

  return (
    <Collapsible open={effectiveOpen} onOpenChange={setOpen}>
      {/* Spec v2 rebuild (audit 2026-10-21): every section is the ONE card —
          20px radius, 1px --line border, no shadow on top of it, no coloured
          left edge. A `warning` section is marked by a sentence-case
          "Read carefully" chip in olive outline; nothing on this page is rust,
          because nothing here is a price. */}
      <div
        data-policy-section
        id={anchorId}
        className="rounded-[20px] border border-border bg-card overflow-hidden transition-colors scroll-mt-24"
      >
        {/* WAI-ARIA accordion pattern: the heading WRAPS the trigger button.
            Radix Collapsible (unlike Radix Accordion) does not supply a heading,
            so a long policy document rendered zero h2/h3 — screen-reader users
            got no heading navigation at all through Terms/Privacy/Rules, and the
            page skipped h1 -> h3 (the Footer's column headings). The h2 must be
            OUTSIDE the button: <h2> is flow content and is invalid inside
            <button>, which only accepts phrasing content. */}
        <h2 className="m-0">
        {/* App audit 11-23 LT-4: the global :focus-visible outline sits 2px OUTSIDE this full-width trigger, where the
            card's overflow-hidden clips all of it, so a keyboard user saw no focus at all. It is drawn inside. */}
        <CollapsibleTrigger className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left btn-press focus-visible:[outline-offset:-2px] focus-visible:rounded-[19px]">
          <span className="flex items-center gap-3 min-w-0">
            <span className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center bg-primary/10 text-primary">
              <Icon className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-2 flex-wrap">
                {/* Design audit r3 #48: semibold, not bold, so a long title reads as a row, not a headline. */}
                <span className="block font-sans font-semibold text-foreground leading-tight text-ds-15">
                  {isSearching ? highlight(shownTitle, query) : shownTitle}
                </span>
                {/* During a cross-tab search, mark which policy this section
                    lives under so results spanning all three tabs stay
                    legible. Only shown when a tab origin is supplied. */}
                {isSearching && tabLabel && (
                  <span
                    className="shrink-0 rounded-full border px-2 py-0.5 text-ds-11 font-sans font-semibold"
                    style={{ borderColor: "hsl(var(--bark) / 0.45)", color: "hsl(var(--sage-ink))" }}
                  >
                    {tabLabel}
                  </span>
                )}
                {warning && (
                  <span
                    className="shrink-0 rounded-full border px-2 py-0.5 text-ds-11 font-sans font-semibold"
                    style={{ borderColor: "hsl(var(--bark) / 0.45)", color: "hsl(var(--sage-ink))" }}
                  >
                    {wordInLang("fd.legal.readCarefully", "Read carefully")}
                  </span>
                )}
              </span>
              <span className="block text-ds-13 line-clamp-2 leading-snug" style={POLICY_SUBTITLE_STYLE} data-policy-subtitle="">
                {isSearching ? highlight(shownSubtitle, query) : shownSubtitle}
              </span>
            </span>
          </span>
          <ChevronDown className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${effectiveOpen ? "rotate-180" : ""}`} />
        </CollapsibleTrigger>
        </h2>
        <CollapsibleContent className="data-[state=open]:animate-accordion-down data-[state=closed]:animate-accordion-up overflow-hidden">
          <div className="px-2 pb-2 pt-1 space-y-0.5 border-t border-border/50">{children}</div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
};
