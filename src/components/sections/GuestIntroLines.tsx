import { wordInLang } from "@/lib/i18n/inLang";

/**
 * GuestIntro's words and markup with no data read, so the eager loading frame (GuestBrowseSkeleton) draws the very
 * same lines without pulling the sections-open query into the eager bundle. GuestIntro (the page's) wraps it.
 */
export const GUEST_INTRO_EN = {
  lead: "Hire help, find work, or buy and sell in Louisiana.",
  leadJobsOnly: "Hire help or find work in Louisiana.",
  jobs: "Each price is what the job pays. Tap one for details.",
  jobsDesk: "Each price is what the job pays.",
  declutter: "Used things for sale. Buy it or make an offer.",
} as const;

export function GuestIntroLines({ at, desktop = false, jobsOnly = false }: { at: "jobs" | "declutter"; desktop?: boolean; jobsOnly?: boolean }) {
  const lead = jobsOnly
    ? wordInLang("pub.guest.intro.leadJobsOnly", GUEST_INTRO_EN.leadJobsOnly)
    : wordInLang("pub.guest.intro.lead", GUEST_INTRO_EN.lead);
  if (desktop) {
    const line = at === "jobs"
      ? wordInLang("pub.guest.intro.jobsDesk", GUEST_INTRO_EN.jobsDesk)
      : wordInLang("pub.guest.intro.declutter", GUEST_INTRO_EN.declutter);
    return (
      <p data-guest-intro="" className="mb-3 text-ds-15 text-muted-foreground">
        <span className="font-semibold text-foreground">{lead}</span> {line}
      </p>
    );
  }
  const line = at === "jobs"
    ? wordInLang("pub.guest.intro.jobs", GUEST_INTRO_EN.jobs)
    : wordInLang("pub.guest.intro.declutter", GUEST_INTRO_EN.declutter);
  return (
    <div data-guest-intro="" className="py-2">
      <p className="text-ds-13 font-semibold text-foreground [text-wrap:pretty]">{lead}</p>
      <p className="text-ds-13 text-muted-foreground [text-wrap:pretty]">{line}</p>
    </div>
  );
}
