import { wordInLang } from "@/lib/i18n/inLang";

/**
 * GuestIntro's words and markup with no data read, so the eager loading frame (GuestBrowseSkeleton) draws the very
 * same lines without pulling the sections-open query into the eager bundle. GuestIntro (the page's) wraps it.
 */
export const GUEST_INTRO_EN = {
  /** Owner 12-12: the one line both guest tabs open with. */
  lead: "Louisiana's local marketplace.",
  leadJobsOnly: "Hire help or find work in Louisiana.",
  jobs: "Neighbors post these jobs. Each price is what the job pays, through Helpr.",
  jobsDesk: "Neighbors post these jobs. Each price is what the job pays, through Helpr.",
} as const;

/**
 * `inGapColumn`: the lines sit in a `gap-4` column (Declutter's SectionScreen content), so that gap is the space under
 * them (design rule 5: never stack a child's spacing on its wrapper's). Phone: 4px on top (the column's own pt-1 makes
 * it 8 under the tab row's hairline, as on Jobs: lines at y111) and 8px (not 16) to the photos, as Jobs' first row sits
 * 8px under the lines (y157). Desktop: no margin of its own.
 */
export function GuestIntroLines({ at, desktop = false, jobsOnly = false, inGapColumn = false, hidePriceLine = false }: {
  at: "jobs" | "declutter"; desktop?: boolean; jobsOnly?: boolean; inGapColumn?: boolean;
  /** Jobs: line 2 talks about prices, so it is `invisible` (its box kept, no shift) while no job is listed; on desktop
   *  too since visual check 12-03 (it said the price line over zero jobs). */
  hidePriceLine?: boolean;
}) {
  const lead = jobsOnly && at === "jobs"
    ? wordInLang("pub.guest.intro.leadJobsOnly", GUEST_INTRO_EN.leadJobsOnly)
    : wordInLang("pub.guest.intro.lead", GUEST_INTRO_EN.lead);
  // Owner 12-12: Declutter is the one line, no second ("Used things for sale. Buy now or make an offer." left).
  if (at === "declutter") {
    return desktop ? (
      <p data-guest-intro="" className={`${inGapColumn ? "" : "mb-3 "}text-ds-15 font-semibold text-foreground`}>{lead}</p>
    ) : (
      <div data-guest-intro="" className={inGapColumn ? "pt-1 -mb-2" : "py-2"}>
        <p className="text-ds-13 font-semibold text-foreground [text-wrap:pretty]">{lead}</p>
      </div>
    );
  }
  if (desktop) {
    const line = wordInLang("pub.guest.intro.jobsDesk", GUEST_INTRO_EN.jobsDesk);
    return (
      <p data-guest-intro="" className={`${inGapColumn ? "" : "mb-3 "}text-ds-15 text-muted-foreground`}>
        <span className="font-semibold text-foreground">{lead}</span> {hidePriceLine ? <span className="invisible">{line}</span> : line}
      </p>
    );
  }
  const line = wordInLang("pub.guest.intro.jobs", GUEST_INTRO_EN.jobs);
  return (
    <div data-guest-intro="" className={inGapColumn ? "pt-1 -mb-2" : "py-2"}>
      <p className="text-ds-13 font-semibold text-foreground [text-wrap:pretty]">{lead}</p>
      <p className={`text-ds-13 text-muted-foreground [text-wrap:pretty]${hidePriceLine ? " invisible" : ""}`}>{line}</p>
    </div>
  );
}
