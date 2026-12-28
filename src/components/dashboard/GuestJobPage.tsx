/**
 * A SHARED JOB LINK OPENED SIGNED OUT: THE JOB'S OWN READ-ONLY PAGE (F268a, owner 2026-11-12, OWNER-DECISIONS: "a
 * signed-out visitor opening a shared job link sees a FULL read-only job page with the description and Sign up to
 * apply ... Still no poster, address or coordinates (9-2 rule)"). It replaces the small sheet over a blurred page
 * (GuestJobPreview) on /jobs/:id only; a tap on the guest Browse list still opens that sheet.
 *
 * What it prints: the title (JobDetail's h1), the facts the sheet prints (category, town, parish, day and time, the
 * guest card's own take-home: guestJobFacts), and the description. The title and description are the public view's
 * GUEST copy: open_jobs_browse masks phone numbers, numbered street addresses and email addresses for anon on the
 * server (mask_guest_contact, 20261112202620 + 20261114234033), so nothing here filters them again. No poster, no address, no coordinates, no photos.
 *
 * Guards: src/test/guestOpensSharedJobLink.test.tsx (the page, its reads, its ways on),
 * src/test/pglite/guestsReadMaskedJobDescription.pglite.mjs (the server-side mask).
 */
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useJobTakeHomeFeeDollars } from "@/hooks/useFirstPayoutFee";
import { guestFactLabel, guestJobFacts, guestPayIsFor, type GuestJob } from "@/components/dashboard/GuestJobPreview";
import { wordInLang } from "@/lib/i18n/inLang";
import { ShareJobButton } from "@/components/jobs/ShareJobButton";
import { getCity } from "@/lib/locationUtils";
import { FactRow } from "@/pages/jobs/jobPage/jobFacts";
import { jobEyebrow } from "@/pages/jobs/jobPage/jobEyebrow";
import { GuestSaveJobButton } from "@/components/dashboard/GuestSaveJobButton";

export function GuestJobPage({ job, onSignUp, onBrowse }: {
  job: GuestJob;
  /** Sign up carrying this job (signupUrlFor(`/jobs/<id>`)), so the job is waiting after sign-up. */
  onSignUp: (jobId: string) => void;
  /** The public Browse list. */
  onBrowse: () => void;
}) {
  // FTU-1691: a guest loses the platform setup fee from the take-home, the same figure they see after joining (useJobTakeHomeFeeDollars).
  const facts = guestJobFacts(job, useJobTakeHomeFeeDollars());
  const details = job.description?.trim() ?? "";
  // V-110 (fix queue 1203): the pay is the first thing, big, with how it is paid; the rows keep the other facts.
  const pay = facts.find((f) => f.label === "Pay") ?? null;
  const factValue = (...labels: string[]) => facts.find((f) => labels.includes(f.label))?.value ?? "";
  // One When and one Where row, as the signed-in page prints them (whenLine). The Browse sheet keeps its own rows.
  const when = [factValue("Day"), factValue("Time")].filter(Boolean).join(" · ");
  const town = factValue("Town");
  const area = factValue("Parish", "Area");
  const visits = factValue("Visits");
  return (
    <article data-guest-job-page="" className="space-y-5">
      {/* V-109 (fix queue 1203): a first-timer is told what this site is and how its jobs work. */}
      <p data-guest-job-intro="" className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-ds-14 text-foreground">
        {wordInLang("pub.job.guestIntro", "Louisiana Helpr is a local job board. People in Louisiana post paid jobs, people nearby apply, and the pay goes through the app.")}{" "}
        <Link to="/#how-it-works" className="font-semibold underline underline-offset-2">{wordInLang("pub.pp.howItWorks", "How it works")}</Link>
      </p>
      {/* V-116: the signed-in job page's own head (JobPage data-job-head): the category eyebrow with the pay across from
          it, then the When and Where rows, so the job looks the same after sign-up. Same facts as before, no more. */}
      <section data-guest-job-head="" className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <p data-job-category="" className="min-w-0 text-ds-14 font-semibold text-primary">{job.category ? jobEyebrow(job.category) : null}</p>
          {pay && (
            <div data-guest-job-pay="" className="shrink-0 text-right">
              <p className="text-ds-14 text-muted-foreground">{guestFactLabel(pay.label)}</p>
              <p className="mt-1 text-ds-24 font-bold tabular-nums leading-none text-foreground">{pay.value}</p>
              <p data-guest-job-pay-explainer="" className="ml-auto mt-1 max-w-[10rem] text-ds-13 text-muted-foreground">
                {/* V-110 review: not payNote, which repeats how1/how3 below; this only says what the number is. */}
                {guestPayIsFor(job)}
              </p>
            </div>
          )}
        </div>
        <dl data-job-facts="" className="border-y border-border">
          {when && <FactRow label={wordInLang("jobPage.whenRow", "When")} data-job-meta="">{when}</FactRow>}
          {visits && <FactRow label={guestFactLabel("Visits")} data-job-visits-fact="">{visits}</FactRow>}
          {area && (
            <FactRow label={wordInLang("jobPage.whereRow", "Where")} data-job-town="">
              {town && <>{town}, </>}<span>{area}</span>
            </FactRow>
          )}
        </dl>
      </section>
      {details && (
        <section aria-labelledby="guest-job-details" className="rounded-2xl border border-border bg-card p-4">
          <h2 id="guest-job-details" className="text-ds-16 font-semibold">{wordInLang("pub.job.details", "Details")}</h2>
          <p data-guest-job-description="" className="mt-1.5 whitespace-pre-line text-ds-15 leading-relaxed [overflow-wrap:anywhere]">
            {details}
          </p>
        </section>
      )}
      <div className="space-y-2">
        {/* JOB-012: the guest's save beside Sign up to apply. */}
        <div className="flex items-center gap-2">
          <GuestSaveJobButton jobId={job.id} />
          <Button type="button" className="flex-1" data-guest-sign-up="" onClick={() => onSignUp(job.id)}>
            {wordInLang("pub.job.signUpApply", "Sign up to apply")}
          </Button>
        </div>
        {/* FTU-0142: what applying means and how pay works, in the landing's own words (HowItWorksSection "I want to
            work"), plus a way in for someone who wants help like this. */}
        <ol data-guest-job-how="" className="space-y-1 pt-1 text-ds-14 text-muted-foreground">
          <li>{wordInLang("pub.job.how1", "Apply free.")}</li>
          <li>{wordInLang("pub.job.how2", "Get picked: the person who posted the job picks you, and you accept.")}</li>
          <li>{wordInLang("pub.job.how3", "Get paid when it’s done: their payment is held safely, then released to you once the work is approved.")}</li>
        </ol>
        <p className="text-center">
          <Link to="/post-job" data-guest-job-post="" className="inline-flex min-h-11 items-center text-ds-13 font-semibold text-primary underline underline-offset-2">
            {wordInLang("pub.job.needHelp", "Need help like this? Post a job")}
          </Link>
        </p>
        {/* Polish audit 11-27 #5: no "Already a member? Log in" under Sign up to apply; the header's Log in covers it. */}
        <p className="text-center">
          <Button type="button" variant="link" size="sm" className="px-1 text-ds-13" data-guest-browse="" onClick={onBrowse}>
            {wordInLang("jh.g.seeOther", "See other open jobs")}
          </Button>
        </p>
        {/* Audit 11-21 (S34): a guest who opened a shared job could not pass it on from the page. The shared Share
            button (the same link, ?ref=share, and native sheet / copy fallback members get). */}
        <div className="flex justify-center" data-guest-share="">
          <ShareJobButton
            job={{ id: job.id, title: job.title?.trim() || "A job", budget: job.budget ?? undefined, category: job.category ?? undefined, city: getCity(job.location ?? "") || undefined, helper_fee_flat_cents: job.helper_fee_flat_cents, helper_fee_percent: job.helper_fee_percent, is_group_job: job.is_group_job, helpers_needed: job.helpers_needed, urgent_fee: job.urgent_fee }}
          />
        </div>
      </div>
    </article>
  );
}
