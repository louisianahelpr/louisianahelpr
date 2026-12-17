import { wordInLang } from "@/lib/i18n/inLang";
import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { hasInAppHistory } from "@/lib/inAppHistory";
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
/**
 * JOB-095 (audit 12-03): a live job whose card hold failed (declined, or the bank wants a confirm) is on no Posted
 * list; its own page has the pay button, so a Posted `?job=` link opens it instead of a toast with nowhere to go.
 * A closed job keeps the notice.
 */
export function failedHoldOpensItsPage(job: { payment_status?: string | null; status?: string | null } | undefined): boolean {
  return !!job && job.payment_status === "failed" && job.status !== "cancelled" && job.status !== "completed";
}

export function notOnPostedCopy(job: { payment_status?: string | null; status?: string | null } | undefined): string {
  // JOB-223: a cancelled never-paid job can't be paid any more, so it gets the plain "no longer" line.
  return job && jobIsUnfundedDraft(job) && job.status !== "cancelled"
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
  const [fromLink] = useState(() => !!idFromUrl);
  // FTU-0476: `#applicant-<helperId>` (the chat card's "Review Ana's application") names the one to scroll to. Read on
  // the first render: Posts strips its params (and the hash with them) right after.
  const { hash } = useLocation();
  const [applicant] = useState(() => (idFromUrl && hash.startsWith(APPLICANT_HASH) ? decodeURIComponent(hash.slice(APPLICANT_HASH.length)) : null));
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!target || done.current === target) return;
    const job = postedJobs.find((j) => j.id === target);
    if (!job) return;
    done.current = target;
    setTarget(null);
    if (!isOnList(job)) return;
    // FTU-0237: a panel a link opened (the job page's "See applicants") goes back to where the link was tapped.
    if (fromLink) panelOpenedByLink = target;
    linkedApplicant = applicant ? { jobId: target, helperId: applicant } : null;
    void open(job as never);
  }, [target, postedJobs, open, isOnList, fromLink, applicant]);
}

const APPLICANT_HASH = "#applicant-";
/** FTU-0476: the applicant a link asked to scroll to, for the panel that link opened; read once (takeLinkedApplicant). */
let linkedApplicant: { jobId: string; helperId: string } | null = null;
/** The Helpr id the link named for this job's panel, once; null after the first read or for any other job. */
export function takeLinkedApplicant(jobId: string): string | null {
  const hit = linkedApplicant?.jobId === jobId ? linkedApplicant.helperId : null;
  if (hit) linkedApplicant = null;
  return hit;
}

/** The URL param that holds the open Applicants panel's job id (FTU-1710). */
const APPLICANTS_PANEL_PARAM = "panel";
/** Router state on the history entry the panel sits on: the entry behind it is where the panel's Back goes (FTU-0237). */
const PANEL_BACK = "lhApplicantsBack";
/** The job whose panel a link (not a tap) is opening right now; read once by useApplicantsPanelInUrl. */
let panelOpenedByLink: string | null = null;

/**
 * FTU-1710 (audit 12-03): going back from an applicant's profile closed the Applicants panel, so comparing applicants
 * meant opening it again each time. The open panel's job id rides in the URL; the page that mounts on Back reopens it
 * through useReviewApplicantsDeepLink. Closing the panel takes it out.
 *
 * FTU-0237 (audit 12-03): the panel was only local state, so the phone's Back (or the iPhone swipe) left Jobs instead
 * of closing it. Now:
 *  - a TAP opens it on its own history step, so Back closes it and lands on the list;
 *  - a LINK (the job page's "See applicants") opens it in the link's own step, so Back, and the panel's back arrow,
 *    return to the job page the poster came from (a cold-opened link, with nothing behind it, just closes);
 *  - Back (the URL losing ?panel=) closes the panel; the panel's back arrow and Escape call the returned `back`,
 *    which takes that same step back; any other close (a hire) leaves the poster where they are.
 * `close` is how the hook closes the panel when Back took its step away.
 */
export function useApplicantsPanelInUrl(openJobId: string | null, close?: (job: null) => void): () => void {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const inUrl = params.get(APPLICANTS_PANEL_PARAM);
  const backKind = (location.state as Record<string, unknown> | null)?.[PANEL_BACK];
  const closeRef = useRef(close);
  closeRef.current = close;
  const last = useRef<{ open: string | null; url: string | null } | null>(null);
  useEffect(() => {
    const was = last.current;
    last.current = { open: openJobId, url: inUrl };
    // The first run leaves a ?panel= link alone: the deep link above is still opening that panel.
    if (!was || openJobId === inUrl) return;
    if (was.open === openJobId) {
      // The URL moved under an open panel: Back (or the iPhone swipe) took the panel's step away. Close it to match.
      if (openJobId && was.url === openJobId && was.url !== inUrl) closeRef.current?.(null);
      return;
    }
    if (openJobId) {
      const link = panelOpenedByLink === openJobId;
      panelOpenedByLink = null;
      const next = new URLSearchParams(params);
      next.set(APPLICANTS_PANEL_PARAM, openJobId);
      const prev = (location.state as Record<string, unknown> | null) ?? {};
      if (inUrl) setParams(next, { replace: true, state: location.state, preventScrollReset: true });
      else if (link) setParams(next, { replace: true, state: hasInAppHistory(location.key) ? { ...prev, [PANEL_BACK]: "link" } : location.state, preventScrollReset: true });
      else setParams(next, { state: { ...prev, [PANEL_BACK]: "tap" }, preventScrollReset: true });
      return;
    }
    // Closed some other way (the back arrow on a cold link, a hire): the step a tap added comes off, else the param.
    if (backKind === "tap") { navigate(-1); return; }
    const next = new URLSearchParams(params);
    next.delete(APPLICANTS_PANEL_PARAM);
    setParams(next, { replace: true, preventScrollReset: true });
  }, [openJobId, inUrl, params, setParams, location.state, location.key, backKind, navigate]);
  return useCallback(() => {
    // The panel's own back arrow and Escape: the same step Back takes, when there is one; the URL change closes it.
    if (backKind && inUrl === openJobId) navigate(-1);
    else closeRef.current?.(null);
  }, [backKind, inUrl, openJobId, navigate]);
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
