import { wordInLang } from "@/lib/i18n/inLang";
import { useEffect, useRef, useState, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { jobIsUnfundedDraft } from "./activityFilters";
import { jobAwaitsBankPayment } from "@/lib/pendingBankPayment";

/** On Posted's list: everything but a never-paid draft (jobIsUnfundedDraft, Q1668). */
export const onPostedList = (j: { payment_status?: string | null }): boolean => !jobIsUnfundedDraft(j);

/**
 * The job whose applicants a Posted link asks to open: `?highlight=<id>&applicants=1` (the job page) or, F287a (audit
 * 11-10), `?job=<id>&applicants=1` (the bell and email link, which kept its query through log-in and then opened only
 * the Needs you list because just `highlight` was read).
 */
export function applicantsLinkJobId(params: URLSearchParams, tab: string): string | null {
  if (tab !== "posted" || params.get("applicants") !== "1") return null;
  return params.get("highlight") ?? params.get("job");
}

/**
 * JOB-097: a job whose bank payment is on its way is in no Posted bucket, but Posts shows it (PendingBankPayments).
 * A link to it (the checkout return's "See your posted jobs") lands fine, so it says nothing.
 */
export const waitsOnPostsForBank = (job: Parameters<typeof jobAwaitsBankPayment>[0] | undefined): boolean =>
  !!job && jobAwaitsBankPayment(job);

/** What a job-page link to a job not on Posted says, instead of landing silently. */
export function notOnPostedCopy(job: { payment_status?: string | null } | undefined): string {
  return job && jobIsUnfundedDraft(job)
    ? wordInLang("dl.notPaid", "That job isn't paid yet, so it isn't on Posted. Open it to pay for it.")
    : wordInLang("dl.notOnPosted", "That job is no longer in Posted.");
}

/**
 * `/posts?highlight=<id>&manage=1` (the job page's "Manage job", board 14):
 * that Posted card opens its live controls in place, once, because the card
 * face itself is a link to the job page now.
 *
 * The id is captured on first render (JobListPage strips both params from the
 * URL right after). Once per link: a toggle is not idempotent, and the effect
 * can run twice before the expand lands (StrictMode / two renders), which shut
 * the card again (measured at 375 on the dev server, 2026-10-20).
 */
/**
 * `/posts?highlight=<id>&applicants=1` (the job page's "Review N applicants"): that Posted job's applicants open
 * at once, the same panel its own "Review" button opens. Before this the link only pulsed the card, so the button
 * named "Review 1 applicant" landed on the list and the poster had to find and tap the card again (boards 22 / 170,
 * audit 2026-10-25). Once per link, as above; a job not on the list (a never-paid draft) opens nothing here and
 * JobListPage says why.
 */
export function useReviewApplicantsDeepLink(
  idFromUrl: string | null,
  postedJobs: ReadonlyArray<{ id: string; payment_status?: string | null }>,
  open: (job: never) => unknown,
  isOnList: (job: { id: string; payment_status?: string | null }) => boolean,
): void {
  // FTU-1710: `?panel=<id>` is the open Applicants panel (useApplicantsPanelInUrl), so Back from an applicant's
  // profile lands on the panel again, not on the bare list. Read once, when Posted mounts.
  const [params] = useSearchParams();
  const [target, setTarget] = useState(() => idFromUrl ?? params.get(APPLICANTS_PANEL_PARAM));
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!target || done.current === target) return;
    const job = postedJobs.find((j) => j.id === target);
    if (!job) return;
    done.current = target;
    setTarget(null);
    if (isOnList(job)) void open(job as never);
  }, [target, postedJobs, open, isOnList]);
}

/** The URL param that holds the open Applicants panel's job id (FTU-1710). */
const APPLICANTS_PANEL_PARAM = "panel";

/**
 * FTU-1710 (audit 12-03): going back from an applicant's profile closed the Applicants panel, so comparing applicants
 * meant opening it again each time. The open panel's job id rides in the URL (replace, no new history step); the
 * page that mounts on Back reopens it through useReviewApplicantsDeepLink. Closing the panel takes it out.
 */
export function useApplicantsPanelInUrl(openJobId: string | null): void {
  const [params, setParams] = useSearchParams();
  const inUrl = params.get(APPLICANTS_PANEL_PARAM);
  const seen = useRef(false);
  useEffect(() => {
    // The first run leaves a ?panel= link alone: the deep link above is still opening that panel.
    if (!seen.current && !openJobId) { seen.current = !inUrl; return; }
    seen.current = true;
    if (inUrl === openJobId) return;
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (openJobId) next.set(APPLICANTS_PANEL_PARAM, openJobId);
      else next.delete(APPLICANTS_PANEL_PARAM);
      return next;
    }, { replace: true });
  }, [openJobId, inUrl, setParams]);
}

export function useManageDeepLink(
  idFromUrl: string | null,
  postedJobs: ReadonlyArray<{ id: string }>,
  cards: { expandedJobIds: Set<string>; toggleExpandedJobId: (id: string) => void },
): void {
  const [target, setTarget] = useState(idFromUrl);
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!target || done.current === target || !postedJobs.some((j) => j.id === target)) return;
    done.current = target;
    if (!cards.expandedJobIds.has(target)) cards.toggleExpandedJobId(target);
    setTarget(null);
  }, [target, postedJobs, cards]);
}

/**
 * `/jobs?tab=working&job=<id>&open=1` (the job page's Open in working / See the offer / View application, and the
 * chat card's Open job; audit 2026-10-28 F10): that Working card opens in place, not just pulsed in its bucket.
 * On Working `?highlight=` names an APPLICATION, so links name the JOB with `?job=`. The Working cards expand by
 * JOB id (AppliedJobCard: toggleExpandedJobId(app.job_id)). Pass null params off the Working tab.
 * Lives here, not in JobListPage, so that oversized page doesn't grow (componentSizeRatchet).
 */
export function useOpenWorkingDeepLink(
  params: URLSearchParams | null,
  appliedApps: ReadonlyArray<{ job_id: string }>,
  cards: { expandedJobIds: Set<string>; toggleExpandedJobId: (id: string) => void },
): void {
  const jobId = params?.get("open") === "1" ? params.get("job") : null;
  const refs = useMemo(() => appliedApps.map((a) => ({ id: a.job_id })), [appliedApps]);
  useManageDeepLink(jobId, refs, cards);
}

// Re-exported so JobListPage takes it on its existing import line (componentSizeRatchet: that page may not grow).
export { useFollowOpenCard } from "./useFollowOpenCard";
