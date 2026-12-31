import { lazy, Suspense, useRef } from "react";
import { LicensedJobState } from "@/components/jobs/LicensedJobStateLater";
import { useJobNeedsLicense } from "@/hooks/useJobNeedsLicense";
import { Link, useLocation, useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Briefcase } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { readJobsAheadOfDb } from "@/lib/jobColumns";
import type { Database } from "@/integrations/supabase/types";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePendingSaveConsumer } from "@/hooks/usePendingSaveConsumer";
import { useJobRef } from "@/hooks/useJobRef";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useFooterAfterContent } from "@/hooks/useFooterAfterContent";
import { queryKeys } from "@/lib/queryKeys";
import { signupUrlFor } from "@/lib/jobIntent";
import { signedOutOnPurposeRecently } from "@/lib/unexpectedSignOut";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { CARD_HEADER_COLUMN, NARROW_COLUMN, NARROW_HEADER_COLUMN } from "@/lib/publicContainer";
import { EmptyState } from "@/components/ui/EmptyState";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { useFeedPhase, useProfileWaitPhase } from "@/hooks/useFeedPhase";
import { ErrorState } from "@/components/ui/ErrorState";
import { Button } from "@/components/ui/button";
import { JobPageBones, JobPageSkeleton } from "./jobPage/JobPageSkeleton";
import { hasPersistedAuthToken } from "@/lib/persistedAuthToken";
import type { GuestJob } from "@/components/dashboard/GuestJobPreview";
import { GuestJobPage } from "@/components/dashboard/GuestJobPage";
import { jobShareDescription } from "@/lib/jobShareLine.mjs";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";

// Signed in: the job page itself (boards 15, 42, 168, 169).
const JobPage = lazy(() => import("./jobPage/JobPage"));

/** A job id is a UUID; anything else (/jobs/abc) never existed. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * JobDetail — public, deep-linkable job preview at `/jobs/:id`.
 *
 * Shared job links (ShareJobButton → `/jobs/{id}?ref=share`) used to fall
 * through to the `*` NotFound catch-all because no `/jobs/:id` route
 * existed — a dead end that forced recipients to a 404 instead of letting
 * them preview the job. This route closes that gap:
 *   - Signed-in members get the job page (jobPage/JobPage.tsx): poster
 *     view on their own job, take-home + Apply (the quick-apply sheet)
 *     otherwise.
 *   - Guests get a read-only preview, with apply/report routed to /signup
 *     carrying this job. Closing returns them to the public Browse list
 *     rather than a blank backdrop.
 */
const JobDetail = () => {
  useLanguage(); // design audit areas 11-18 #1: re-render when the Spanish words arrive
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isLoading: authLoading, profileQuery, refresh: refreshCurrentUser } = useCurrentUser();
  // F260o (audit 11-10): a member whose session ended on this page (Apply gave 401s) fell through to the guest branch,
  // and a job the public view does not list (their own, or one they applied to) read "This job isn't available. It may
  // have been filled, expired, or removed." The job was fine. Remember that this page had a user; when the user goes
  // away without the app's own Sign out, say so and offer Log in back to this job.
  const hadUser = useRef(false);
  // The public footer waits for the job (useFooterAfterContent): painted under the loading state it jumped down when
  // the job arrived (CLS 0.11 at 1280, 11-15).
  const contentRef = useRef<HTMLDivElement>(null);
  const footerReady = useFooterAfterContent(contentRef);
  if (user) hadUser.current = true;
  const sessionLost = !authLoading && !user && hadUser.current && !signedOutOnPurposeRecently();
  // Q571: a signed-in visitor waits on their profile before the redirect below.
  // Offline that query is paused, `authLoading` never clears, and the page held
  // its skeleton for as long as the connection was down.
  const authPhase = useProfileWaitPhase(profileQuery);
  // The job-intent bounce lands HERE — consume a guest's pending save too.
  usePendingSaveConsumer(user?.id);
  // Capture ?ref= attribution (share / email / notif) on mount.
  useJobRef();

  // Guests fetch the single job from the RLS-public masked view. We skip
  // the fetch entirely for authed users: they get the job page below.
  // This column list is the guest's whole view of a job (F268a, owner 2026-11-12, replacing the lead's 10-31
  // four-facts sheet here; still the owner's 9-2 rule): title and description (the view's guest copy, phone numbers,
  // street addresses and emails masked on the server: mask_guest_contact, 20261112202620 + 20261114234033), category, parish (from the
  // view's town), day and time, and the take-home (budget, rush fee, crew split, fee stamp: the guest card's own
  // figure), plus status and expiry to know it is still open. No poster, no address, no coordinates, no photos.
  // Guards: src/test/guestOpensSharedJobLink.test.tsx, src/test/guestSeesFourFacts.test.tsx (the Browse sheet).
  const { data: job, isLoading, isError, refetch, status, fetchStatus } = useQuery({
    queryKey: queryKeys.jobs.publicDetail(id ?? ""),
    queryFn: async (): Promise<GuestJob | null> => {
      // F254 (audit 11-10): a malformed id (/jobs/abc) came back as a refused read and showed "our end is having a
      // hiccup" with a Try again that could never work. No job has that id, so it is simply not available.
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id ?? "")) return null;
      const data = unwrap<unknown>(
        await readJobsAheadOfDb(
          "id, title, description, category, budget, location, urgent_fee, is_group_job, helpers_needed, helper_fee_flat_cents, helper_fee_percent, date_needed, date_window_end, start_time, is_flexible_schedule, is_recurring, recurrence_interval, recurrence_days, recurrence_weeks, recurrence_end_date, status, expires_at, parish",
          (columns) => supabase.from("open_jobs_browse").select(columns).eq("id", id!).maybeSingle(),
          { browseView: true },
        ),
      );
      if (!data) return null;
      // A runtime column list types the row as GenericStringError; it is a browse row.
      const row = data as Database["public"]["Views"]["open_jobs_browse"]["Row"];
      // A job that expired between share and open is no longer browsable.
      if (row.expires_at && new Date(row.expires_at) <= new Date()) return null;
      return {
        id: row.id ?? id!, title: row.title, category: row.category, budget: row.budget, location: row.location,
        urgent_fee: row.urgent_fee, is_group_job: row.is_group_job, helpers_needed: row.helpers_needed,
        helper_fee_flat_cents: row.helper_fee_flat_cents, helper_fee_percent: row.helper_fee_percent,
        date_needed: row.date_needed, date_window_end: row.date_window_end, start_time: row.start_time,
        is_flexible_schedule: row.is_flexible_schedule, is_recurring: row.is_recurring, recurrence_interval: row.recurrence_interval,
        recurrence_days: row.recurrence_days, recurrence_weeks: row.recurrence_weeks, recurrence_end_date: row.recurrence_end_date, parish: row.parish, description: row.description,
      };
    },
    enabled: !!id && !authLoading && !user,
    staleTime: 60 * 1000,
  });
  // JFI-26: hidden only because it is for licensed pros is not "isn't open anymore".
  const license = useJobNeedsLicense(id, !authLoading && !user && status === "success" && !job && !!id && UUID_RE.test(id), null);
  // Q571: offline with nothing loaded is not "this job isn't available".
  const phase = useFeedPhase({ status, fetchStatus });

  // Hoisted above the redirect below so the title hook can never sit after an
  // early return. See the h1 note further down for why every branch needs a
  // heading; the document title is simply that heading.
  const headingText =
    !authLoading && !isLoading && !isError && job?.title ? job.title : w("jobPage.title", "Job"); // walk 12-1 #104: "Trabajo" in Spanish

  // This is the share-link landing page — the thing pasted into a text or a
  // Facebook group. A tab reading "Job Details — Helpr" for every shared link
  // told the recipient nothing; the job's own title does. Every other public
  // page uses usePageMeta (title + description + canonical + OG), but this
  // one only set the tab title — every social/search preview of a shared job
  // link fell back to the generic homepage description and canonical instead
  // of the job's own. usePageMeta covers both.
  // F269a (owner 11-11): ONE description everywhere, "Cleaning · Iberia Parish · Sun, Nov 29 · $116", from the same
  // function api/share.ts serves before JS runs (src/lib/jobShareLine.mjs). Never the job's free-text description.
  const jobLine = job ? jobShareDescription(job) : "";
  const jobDescription =
    jobLine || "Every job on Louisiana Helpr holds payment safely until the work is confirmed done — see the details and apply.";
  usePageMeta({
    title: `${headingText} — Helpr`,
    description: jobDescription,
    canonical: id ? `https://www.louisianahelpr.com/jobs/${id}` : "https://www.louisianahelpr.com/browse",
    ogTitle: headingText,
    ogDescription: jobDescription,
    // Audit 11-21 (P14): a job that is not public (hired, done, cancelled, gone) is noindex before JS (api/share.ts);
    // the page said index after JS. Same answer both ways now.
    robots: !authLoading && !user && !isLoading && !isError && !job ? "noindex, follow" : undefined,
  });

  // Signed in: the job's own page (it used to redirect to /home?quickApply=<id>;
  // that quick-apply sheet is now what the page's Apply button opens).
  if (!authLoading && user && id) {
    return (
      <Suspense fallback={<JobPageSkeleton />}>
        <JobPage id={id} userId={user.id} />
      </Suspense>
    );
  }

  // A member whose sign-in is still being read waits in the job page's own frame, not the guest page's: the frame, the
  // header and the bones stay put when the page arrives.
  if (authLoading && !sessionLost && authPhase !== "offline-empty" && hasPersistedAuthToken()) return <JobPageSkeleton />;

  // Audit 11-21 (P28): the job link's query (?ref=share) rides through sign-up, as it does through Login.
  const requireSignup = () => navigate(signupUrlFor(id ? `/jobs/${id}${location.search}` : null));
  // F268a: the branch below that draws the guest's job page (every other branch is a state: offline, signed out,
  // loading, error, not available).
  const showsGuestPage = !!job && !authLoading && !isLoading && !isError && !sessionLost && phase !== "offline-empty";
  // Deep audit 11-22 #12: the two not-found branches draw NotFound's 440px card; the header lines up with it.
  const showsStateCard = !job && !authLoading && !isLoading && !isError && !sessionLost && phase !== "offline-empty";

  // Every branch of this page (loading / error / not-found / job) needs its
  // own <h1>: this is the share-link landing page, and it previously rendered
  // NONE, so a screen-reader user arriving from a shared link got a document
  // with no heading at all. The heading is `sr-only` rather than visible
  // because each branch already paints its own title-styled copy — the
  // EmptyState/ErrorState titles are <p>, and the populated branch's title
  // lives in the JobDetailDialog's DialogTitle (an <h2> that Radix portals to
  // <body>, outside #root). A visible h1 here would duplicate that copy, and
  // in the populated branch would sit behind the dialog's own backdrop.
  // (`headingText` itself is computed above the redirect, so `usePageTitle`
  // can reuse it without a hook landing after an early return.)

  return (
    // Audit 11-21 (P6): the shared public shell (PublicHeaderPage, as /browse, /hire and /u use), not a hand-built
    // `pt-20 px-5` + `container max-w-lg` that doubled the gutter (content x=52-323 at 375) and set the title 352px
    // right of the logo at 1440, with no back arrow. The arrow goes back, else to Browse. F268a: on the job's own
    // page the title is the visible heading. Deep audit 11-22 #12: a closed or missing job showed the arrow alone on
    // its own row, so every branch paints "<- Job" beside it; only the loading bones keep it for readers (no flash).
    // FTU-0150 (fix queue 12-03 Q4-14): phoneAppChrome, as Legal, Help and Support (Q2836): a guest on a phone gets the
    // same in-app look as the app and the guest board, not a third header; the wide desktop browser keeps the site bar.
    <PublicHeaderPage
      phoneAppChrome
      title={headingText}
      backTo="/browse"
      width="public"
      wrapTitle
      hidesTitle={!showsGuestPage && (authLoading || isLoading)}
      bottomPaddingClassName="pb-safe-nav"
      footer={footerReady}
      headerWrapperClassName={showsStateCard ? CARD_HEADER_COLUMN : NARROW_HEADER_COLUMN}
    >
      {/* The town page's ~760px column (F063), title included, so the facts rows read across a reading width. */}
      <div ref={contentRef} data-job-detail-body="" className={`mx-auto ${NARROW_COLUMN}`}>
        <div>
          {(authLoading ? authPhase : phase) === "offline-empty" ? (
            <OfflineEmptyState
              body="This job will load here as soon as you're back online."
              onRetry={() => { void (authLoading ? refreshCurrentUser() : refetch()); }}
            />
          ) : sessionLost ? (
            <EmptyState
              variant="inline"
              icon={Briefcase}
              title="You've been signed out."
              body="Log in again to see this job and apply. It's still here."
              action={
                <Button asChild size="sm" className="squircle" data-job-session-lost-login="">
                  <Link to={`/login?redirect=${encodeURIComponent(`/jobs/${id ?? ""}`)}&signed_out=session-lost`}>Log in</Link>
                </Button>
              }
            />
          ) : authLoading || isLoading ? (
            <div role="status" aria-busy="true" aria-label="Loading job">
              <JobPageBones guest />
            </div>
          ) : isError ? (
            /* Retry really re-runs the fetch — the old handler navigated to
               /jobs under a "Try again" label, so the one button that
               promised a retry was the one that left the page. Browsing all
               open jobs is still offered, as the honest second option. */
            <ErrorState
              variant="inline"
              title="We couldn't load this job."
              body="It may have been taken down, or our end is having a hiccup. Try again, or browse everything that's open."
              onRetry={() => { void refetch(); }}
              secondaryAction={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate("/browse")}
                  className="squircle"
                >
                  {w("pub.browseJobs", "Browse jobs")}
                </Button>
              }
            />
          ) : !job && license.checking ? (
            <div role="status" aria-busy="true" aria-label="Loading job">
              <JobPageBones guest />
            </div>
          ) : !job && license.needs ? (
            <LicensedJobState needs={license.needs} signedIn={false} />
          ) : !job && id && UUID_RE.test(id) ? (
            /* F286a (audit 11-10, High): a job that exists but is not public (hired,
               done, cancelled, expired) is what an email or push link opens for its
               own poster or Helpr once the session is gone. The public view hides
               it, so this branch used to say "This job isn't available" with no way
               to log in: members read it as "my job was cancelled". Log in stays on the card,
               carrying the job so Login lands back on it (since audit 11-21 P18 as the second button). */
            /* Design audit areas 11-18 #19: the 404's card (NotFound.tsx): 440px wide, no full stop on the title, one big
               primary pill over an outline pill, and Spanish for a Spanish reader (#1). */
            <div className="mx-auto w-full max-w-[440px] flex" data-job-not-found="login">
              <EmptyState
                variant="inline"
                icon={Briefcase}
                title={w("pub.job.notOpenTitle", "This job isn't open anymore")}
                body={w("pub.job.notOpenBody", "It may have been filled, expired or removed. If you posted it or you're doing it, log in to see it.")}
                action={
                  /* Audit 11-21 (P18): a stranger opening a stale shared link was led with a big Log in. Open jobs
                     lead now; the poster or Helpr (whose own browser gets the signed-out state above) keeps Log in. */
                  <div className="flex flex-col items-center gap-3 w-full">
                    <Button
                      variant="primary"
                      size="lg"
                      onClick={() => navigate("/browse")}
                      className="w-full max-w-[280px] rounded-full"
                      data-job-not-found-primary="browse"
                    >
                      {w("pub.job.seeOpen", "See open jobs")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => navigate(`/login?redirect=${encodeURIComponent(`/jobs/${id}`)}`)} className="rounded-full">
                      {w("pub.job.postedOrWorking", "Posted it or working it? Log in")}
                    </Button>
                  </div>
                }
              />
            </div>
          ) : !job ? (
            /* Not a job id at all (/jobs/abc): nothing to log in for. */
            <div className="mx-auto w-full max-w-[440px] flex" data-job-not-found="unavailable">
              <EmptyState
                variant="inline"
                icon={Briefcase}
                title={w("pub.job.unavailable", "This job isn't available")}
                body={w("pub.job.unavailableBody", "It may have been filled, expired, or removed. See what’s open now.")}
                action={
                  <div className="flex flex-col items-center gap-3 w-full">
                    <Button asChild variant="primary" size="lg" className="w-full max-w-[280px] rounded-full">
                      <Link to="/browse">{w("pub.browseJobs", "Browse jobs")}</Link>
                    </Button>
                  </div>
                }
              />
            </div>
          ) : (
            /* F268a (owner 11-12): the job's own read-only page, not the sheet over a blur. */
            <GuestJobPage job={job} onBrowse={() => navigate("/browse")} onSignUp={requireSignup} />
          )}
        </div>
      </div>
    </PublicHeaderPage>
  );
};

export default JobDetail;
