import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useSectionsOpen } from "@/components/landing/useSectionsOpen";
import { useLanguage } from "@/lib/i18n/language";

type GuestSection = "jobs" | "declutter";
const PATH: Record<GuestSection, string> = { jobs: "/browse", declutter: "/declutter" };
const ORDER: GuestSection[] = ["jobs", "declutter"];

const ROW = "flex items-center justify-between gap-3 border-b border-border/60";
// The members' Browse | Posted | Working tab look (SectionTabs, Q2027): 44px, 13px semibold -> 16px from 420px, no fill.
const TAB = "section-tab relative inline-flex h-11 min-h-11 shrink-0 items-center whitespace-nowrap font-sans text-ds-13 min-[420px]:text-ds-15 font-semibold rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--bark))]";

/**
 * M13 (iOS design audit 11-16): a guest's first screen (/browse) was four jobs with no visible label and no way to
 * Declutter, though Declutter is open to everyone. Both guest screens start with the same labelled switch,
 * "Jobs | Declutter", so a guest sees which section this is and reaches the other in one tap. Declutter is offered
 * only while it is open to everyone (the same features_open_to_everyone answer DeclutterGate reads).
 *
 * First launch 12-03 (owner: "the chips for jobs and declutter take up too much space"): the two filled pills are now
 * plain underline tabs, the members' SectionTabs look. They are page links (aria-current), not pressed toggles, and
 * the section's soft "+ add" button ("+ Post a job", "+ Sell") sits at the right end of the row (`end`).
 * Guards: src/test/guestFirstScreenSwitch.test.tsx, src/test/firstLaunchPolish1203.test.tsx.
 */
export function GuestSectionSwitch({ at, className = "", end }: { at: GuestSection; className?: string; end?: ReactNode }) {
  const { t } = useLanguage();
  // Guest Declutter is only drawn while Declutter is open to everyone (DeclutterGate), so it asks nothing.
  const { open, settled } = useSectionsOpen(at !== "declutter");
  const label = (v: GuestSection) => t(v === "jobs" ? "nav.jobs" : "nav.declutter");
  const endSlot = end && <div className="ml-auto shrink-0">{end}</div>;
  // Jobs audit 11-21 (P10): while the answer is out the row is held (the same row and words, the tabs and hairline
  // invisible), so a guest's /browse does not drop by a row when it comes back open. Review 12-03: the add button does
  // not depend on that answer, so it shows at once (offline the query is paused, and it never showed).
  if (at !== "declutter" && !settled) {
    return (
      <div className={`${ROW} ${className} border-transparent`} data-guest-section-switch-pending="">
        <div className="invisible flex items-end gap-5" aria-hidden>
          {ORDER.map((v) => (
            <span key={v} data-guest-section-pending={v} className={`${TAB} ${v === at ? "text-foreground section-tab-selected" : "text-muted-foreground"}`}>{label(v)}</span>
          ))}
        </div>
        {endSlot}
      </div>
    );
  }
  // Declutter closed: no tabs. The add button alone, right-aligned, with no hairline; nothing when there is none.
  if (at !== "declutter" && !open?.has("declutter")) {
    return end ? <div className={`flex items-center justify-end ${className}`} data-guest-section-end-only="">{endSlot}</div> : null;
  }
  return (
    <div data-guest-section-switch="" className={`${ROW} ${className}`}>
      <nav aria-label={t("nav.sections")} className="flex items-end gap-5">
        {ORDER.map((v) => {
          const sel = v === at;
          // A plain push, as the old navigate(PATH[next]) was (no replace). The selected tab does nothing when tapped,
          // as the old chip did: a push to the bare path would drop the page's query (a search in ?q=).
          return (
            <Link
              key={v}
              to={PATH[v]}
              onClick={sel ? (e) => e.preventDefault() : undefined}
              data-guest-section={v}
              aria-current={sel ? "page" : undefined}
              className={`${TAB} ${sel ? "text-foreground section-tab-selected" : "text-muted-foreground"}`}
            >
              {label(v)}
            </Link>
          );
        })}
      </nav>
      {endSlot}
    </div>
  );
}
