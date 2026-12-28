/**
 * /u/<handle> on a phone (owner 11-14, Depop/Vinted review item 10): the sections under the compact header become
 * tabs that pin to the top while the page scrolls, like Depop's Shop / Likes. Below lg only: the tab bar is lg:hidden
 * and from lg every section shows, stacked, exactly as before (the desktop page is unchanged).
 *
 * A tab exists only for a section the page already shows (nothing new is made public): For sale (live listings),
 * Reviews (Declutter reviews, DEC-493, when there are no job reviews; else they sit under Work and reviews), Jobs (open jobs), Work (work photos, job photos, skills, jobs done and reviews; always on your own page, which
 * offers "Add work photos"), Looking for (Wanted posts). A section with no tab of its own keeps showing.
 */
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { PublicProfile } from "@/lib/profileLink/api";
import { wordInLang } from "@/lib/i18n/inLang";

export type ProfileTabKey = "sale" | "reviews" | "jobs" | "work" | "wanted";
export interface ProfileTab {
  key: ProfileTabKey;
  label: string;
  count?: number;
}

/** The tabs for this page, in the page's section order. */
export function profileTabs(p: PublicProfile, opts: { isMe: boolean; skillCount: number }): ProfileTab[] {
  const tabs: ProfileTab[] = [];
  if (p.listings.length > 0) tabs.push({ key: "sale", label: wordInLang("yp.pp.forSale", "For sale"), count: Math.max(p.listing_count ?? 0, p.listings.length) });
  // DEC-493: the member's Declutter reviews, right after what they sell. PRO-21 (audit 12-27): only when they are the only
  // reviews. A member with job reviews too had "Reviews 12" beside "Work and reviews", which held the other 137.
  const jobReviews = p.helpr.reviews.length + (p.poster?.reviews.length ?? 0);
  const dcReviews = jobReviews > 0 ? 0 : (p.declutter?.review_total ?? 0);
  if (dcReviews > 0) tabs.push({ key: "reviews", label: wordInLang("pub.pp.tabReviews", "Reviews"), count: dcReviews });
  // Fix queue 1203 V-173: "Jobs" and "Work" read as the same thing, and nothing said the reviews were under Work.
  // The member's own posted jobs read "Jobs posted"; Work says it holds the reviews whenever it does.
  if (p.jobs.length > 0) tabs.push({ key: "jobs", label: wordInLang("pub.pp.tabJobsPosted", "Jobs posted"), count: Math.max(p.job_count ?? 0, p.jobs.length) });
  const work = (p.portfolio_urls?.length ?? 0) + (p.helpr.jobs_done ?? 0) + jobReviews + opts.skillCount;
  if (work > 0 || opts.isMe) tabs.push({ key: "work", label: jobReviews > 0 ? wordInLang("pub.pp.tabWorkReviews", "Work and reviews") : wordInLang("pub.pp.tabWork", "Work") });
  if (p.wanted.length > 0) tabs.push({ key: "wanted", label: wordInLang("yp.pp.wanted", "Wanted"), count: p.wanted.length });
  return tabs;
}

/**
 * FTU-0228 (fix queue 1203): the tab a phone opens on before any tap. A member with finished jobs or reviews opens on
 * Work (a poster from Find a Helpr or a Hire me link came for the reviews, not a grid of items), unless the visitor
 * came from Declutter (?from=declutter) or the member has a moving sale: those open on For sale, where the sale is.
 * While the moving-sale answer is not in (null) there is no preference yet, so the first tab shows; for a signed-in
 * viewer of a member with work, the tab moves once from For sale to Work when the answer lands. Otherwise none: the first tab.
 */
export function preferredProfileTab(p: PublicProfile, from: string | null, hasMovingSale: boolean | null = false): ProfileTabKey | null {
  if (from === "declutter" || hasMovingSale === true) return "sale";
  if (hasMovingSale === null) return null;
  return (p.helpr.jobs_done ?? 0) > 0 || p.helpr.reviews.length > 0 ? "work" : null;
}

/** The tab that is showing: the chosen one while it still exists, else the preferred one when it exists, else the first. */
export function activeTab(tabs: ProfileTab[], chosen: ProfileTabKey | null, preferred: ProfileTabKey | null = null): ProfileTabKey | null {
  if (chosen && tabs.some((t) => t.key === chosen)) return chosen;
  if (preferred && tabs.some((t) => t.key === preferred)) return preferred;
  return tabs[0]?.key ?? null;
}

/** A section's class on a phone: hidden while another tab is showing. A section with no tab always shows. */
export function paneHiddenClass(tabs: ProfileTab[], active: ProfileTabKey | null, key: ProfileTabKey): string {
  return active && key !== active && tabs.some((t) => t.key === key) ? "max-lg:hidden" : "";
}

/** The page's scroller: the AppPage column for a member, the document for a guest. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  return el.closest<HTMLElement>("[data-app-page-scroll]") ?? (document.scrollingElement as HTMLElement | null);
}

export function PublicProfileTabs({
  tabs,
  active,
  onSelect,
  stickyClassName,
}: {
  tabs: ProfileTab[];
  active: ProfileTabKey | null;
  onSelect: (key: ProfileTabKey) => void;
  /** Where the bar pins and how far it bleeds to the scroller's edges (the shells differ: AppPage / public header). */
  stickyClassName: string;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const select = (key: ProfileTabKey) => {
    if (key === active) return;
    // Pinned (scrolled past the header), a new tab starts at its top: scroll back to where the bar first pins, so its
    // first row is never left under the bar part-way down the old tab's length.
    const b = bar.current;
    const prev = b?.previousElementSibling;
    let back = 0;
    if (b && prev) {
      const natural = prev.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(b).marginTop) || 0);
      back = b.getBoundingClientRect().top - natural;
    }
    onSelect(key);
    if (b && back > 1) {
      const s = scrollerOf(b);
      requestAnimationFrame(() => { if (s) s.scrollTop = Math.max(0, s.scrollTop - back); });
    }
  };
  // PRO-21: the page can open on a tab past the right edge ("Work and reviews" read "Work"). Bring the open one into
  // view, sideways only (scrollIntoView would move the page too).
  useEffect(() => {
    const b = bar.current;
    const tab = active ? b?.querySelector<HTMLElement>(`[data-pp-tab="${active}"]`) : null;
    if (!b || !tab || b.scrollWidth <= b.clientWidth) return;
    const from = tab.getBoundingClientRect().left - b.getBoundingClientRect().left;
    b.scrollLeft += from - (b.clientWidth - tab.offsetWidth) / 2;
  }, [active, tabs.length]);
  if (tabs.length === 0) return null;
  return (
    <div
      ref={bar}
      role="tablist"
      aria-label={wordInLang("pub.pp.sections", "Profile sections")}
      data-testid="pp-tabs"
      className={`sticky z-20 flex gap-5 overflow-x-auto border-b border-border bg-background lg:hidden ${stickyClassName}`}
    >
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <Button
            key={t.key}
            type="button"
            variant="ghost"
            size="sm"
            role="tab"
            aria-selected={on}
            data-pp-tab={t.key}
            onClick={() => select(t.key)}
            className={`relative shrink-0 gap-1 px-0 text-ds-15 tracking-normal ${on ? "font-semibold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-foreground after:content-['']" : "font-normal text-muted-foreground"}`}
          >
            {t.label}
            {t.count != null && <span className="tabular-nums font-normal text-muted-foreground">{t.count}</span>}
          </Button>
        );
      })}
    </div>
  );
}
