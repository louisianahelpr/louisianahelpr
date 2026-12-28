/**
 * /admin/preview/job — the job page at every stage, as a member sees it, for the admin only (owner 2026-11-01:
 * "is there a way I can just test clicking each section of the steps to see each stage of this").
 *
 * It draws the REAL job page (jobPage/JobPage.tsx, the component /jobs/:id draws for a signed-in member), so a change
 * to that page shows here with no change to this file. What it is fed is made up (jobPreviewSamples.ts):
 *  - every Supabase request the page makes is answered from the sample and never sent (previewBackend.ts);
 *  - every write, RPC, payment step and edge-function call is answered "done" without being sent, with a
 *    "Preview: this would …" note;
 *  - every link and navigation inside the page stays here, with the same note.
 * Admin-gated by the route (ProtectedRoute + AdminRoute, the same as /admin). Guard: src/test/adminJobPreviewIsInert.test.tsx.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { useDockYield } from "@/components/mobileNav/useDockYield";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { JobCardSkeleton } from "@/components/ui/skeletons/JobCardSkeleton";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import type { PosterStepCtx } from "@/pages/posts/postedJobCard/steps/posterStepContract";
import { ScheduleChangeForJob } from "@/components/series/JobSeriesCardControls";
import { identityCheckOn, setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { queryKeys } from "@/lib/queryKeys";
import { PREVIEW_STAGES, isPreviewStage, previewSample, type PreviewSample, type PreviewStage, type PreviewViewer } from "./jobPreviewSamples";
import { installPreviewFetch, jobPreviewChecks } from "./previewBackend";
import { DESKTOP_MIN_WIDTH, EYE_GLYPH, InertNavigation, PreviewErrorBoundary, PreviewGlyph, forgetSharedReads, installInertRealtime, sayWouldHave, usePageSheetOpen } from "./previewParts";

// The member's job page itself: the same module /jobs/:id lazy-loads (JobDetail.tsx).
const JobPage = lazy(() => import("@/pages/jobs/jobPage/JobPage"));
// The Helpr's own Working card (Jobs > Working), whose "Cancel job" opens the Helpr's cancel sheet (helper_cancel_booking).
// That sheet lives on the card, not on the job page (b177 handoff), so the Cancel sheet stage draws the card for the Helpr.
const ConfirmedSection = lazy(() => import("@/pages/jobs/appliedJobCard/ConfirmedSection").then((m) => ({ default: m.ConfirmedSection })));
// The poster's booked card step (Posts > Booked): where a Helpr's ask for a new date is answered (JOB-578).
const ScheduledStep = lazy(() => import("@/pages/posts/postedJobCard/steps/ScheduledStep").then((m) => ({ default: m.ScheduledStep })));

/** The poster's booked card for the sample's job. Its actions that open a page's own sheet say what they would do. */
function PosterBookedCard({ sample }: { sample: PreviewSample }) {
  const navigate = useNavigate();
  const helpr = sample.profiles.find((p) => p.id === sample.job.helper_id)?.full_name ?? "";
  const would = (what: string) => () => sayWouldHave(what);
  const ctx: PosterStepCtx = {
    job: sample.job as unknown as Job, userId: sample.userId, helperNames: sample.job.helper_id ? { [sample.job.helper_id]: helpr } : {},
    completedJobMeta: {}, completingJobId: null, confirmingArrivalJobId: null, confirmingWorkingJobId: null, instantReleaseOn: false,
    navigate: (to) => navigate(to), onBoost: would("open Boost"), onEdit: would("open Edit"), crewBooked: false,
    onCancel: would("open the cancel sheet"), onComplete: would("approve the job"), onNoShow: would("report a no-show"),
    onTip: would("open the tip sheet"), onReview: would("open the review sheet"), onDispute: would("open the dispute form"),
    onReport: would("open the report form"), onViewDispute: would("open the dispute"), onConfirmArrival: would("confirm they arrived"),
    onConfirmWorking: would("confirm they are working"), onActionComplete: () => undefined, completionSheetOpen: false,
    setCompletionSheetOpen: () => undefined, disputeActing: false, resolveConfirmOpen: false, setResolveConfirmOpen: () => undefined,
    escalateConfirmOpen: false, setEscalateConfirmOpen: () => undefined, escalateDispute: would("ask Helpr to step in"),
    resolveDisputeAndRelease: would("release the pay"),
  };
  return (
    <AppPage title={sample.job.title} backTo="/admin?view=previews">
      <div className="space-y-3 pb-56" data-preview-booked-card="">
        <p className="text-ds-13 text-muted-foreground">Posts › Booked: the poster's card for this job</p>
        <ScheduledStep {...ctx} />
        {/* As the card draws it below the step (PostedJobCard.tsx, Q1551). */}
        <ScheduleChangeForJob job={ctx.job} userId={sample.userId} viewer="poster" expanded={false} otherFirst={helpr.split(" ")[0] || null} hideAsk />
      </div>
    </AppPage>
  );
}

/** The Helpr's Working card for the sample's job, as Jobs > Working draws it for a hired Helpr. */
function HelprWorkingCard({ sample }: { sample: PreviewSample }) {
  // Inside InertNavigation: every move the card makes (Message, after a cancel) stays here as a note.
  const navigate = useNavigate();
  const poster = sample.profiles.find((p) => p.id === sample.job.customer_id)?.full_name ?? null;
  const job = sample.job as unknown as Job;
  const app = { id: `${sample.jobId}-app`, job_id: sample.jobId, helper_id: sample.userId, status: "accepted", created_at: sample.job.helper_confirmed_at ?? null, job, posterName: poster } as unknown as AppliedApp;
  return (
    // The shared sub-screen shell (shellConsistency), titled with the job: its back chevron is a move InertNavigation
    // turns into a note, like every other move here.
    <AppPage title={sample.job.title} backTo="/admin?view=previews">
      <div className="space-y-3 pb-56" data-preview-working-card="">
        <p className="text-ds-13 text-muted-foreground">Jobs › Working: the Helpr's card for this job</p>
        <ConfirmedSection app={app} job={job} userId={sample.userId} initialTracking={null} navigate={(to) => navigate(to)} />
        {/* AppliedJobCard draws a new date asked of the Helpr below this section (JobRequestRows). */}
        <ScheduleChangeForJob job={job} userId={sample.userId} viewer="helper" expanded={false} otherFirst={poster?.split(" ")[0] ?? null} hideAsk />
      </div>
    </AppPage>
  );
}

const PHONE_WINDOW = "lh-job-preview-phone";

/** The stage a final action leads to (audit 1102e: the owner never saw the after-state of a cancel). */
function afterAction(name: string, stage: PreviewStage): PreviewStage | null {
  if (name === "poster_cancel_job") return stage === "cancel_sheet" ? "late_cancel_poster" : "cancelled";
  if (name === "helper_cancel_booking") return "late_cancel_helpr";
  return null;
}

/** The preview backend, in place while this screen is open (previewBackend.ts). Children draw only once it is. */
function PreviewBackend({ sample, onAction, children }: { sample: PreviewSample; onAction: (name: string) => void; children: ReactNode }) {
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const { user } = useCurrentUser();
  const sampleRef = useRef(sample);
  sampleRef.current = sample;
  const ownRef = useRef<string | null>(user?.id ?? null);
  ownRef.current = user?.id ?? null;
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    // A tap in the last two seconds: a write the app makes on its own (a heartbeat) is held back silently.
    let lastGesture = -Infinity;
    const mark = () => { lastGesture = Date.now(); };
    document.addEventListener("pointerdown", mark, true);
    document.addEventListener("keydown", mark, true);
    const { uninstall } = installPreviewFetch({
      supabaseUrl: (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "",
      sample: () => sampleRef.current,
      ownUserId: () => ownRef.current,
      onBlocked: (what) => { if (Date.now() - lastGesture < 2000) sayWouldHave(what); },
      onUnlisted: (what) => jobPreviewChecks.onUnlisted?.(what),
      // After the screen has taken the answer (its toast, its sheet closing), the next stage is drawn: half a second,
      // so the answer's own toast is seen first.
      onAction: (name) => { window.setTimeout(() => onActionRef.current(name), 500); },
    });
    // A new realtime channel (a live job list, a chat) never connects while the preview is open (lead 11-02).
    const undoRealtime = installInertRealtime();
    setReady(true);
    return () => {
      undoRealtime();
      forgetSharedReads();
      uninstall();
      document.removeEventListener("pointerdown", mark, true);
      document.removeEventListener("keydown", mark, true);
      setReady(false);
    };
  }, []);
  // The shared reads are dropped as the preview opens (this runs on mount) and again on every new stage or side
  // (audit 1102e). The block read is kept 2 s (userBlocks.ts), so "After
  // a block" opened within 2 s of another stage drew that stage's blocks (none), and Eli stayed in the inbox.
  useLayoutEffect(() => {
    forgetSharedReads();
  }, [sample]);
  // JOB-578: the ID stages need the app-wide ID switch on; it goes back to its real answer when the stage is left. The
  // app's own cached profile is read again then too, in case it was read while the stage's columns were laid over it.
  const appClient = useQueryClient();
  const idStage = sample.stores.includes("identity_check");
  const laidOver = !!sample.ownProfile;
  useLayoutEffect(() => {
    if (!idStage) return;
    const was = identityCheckOn();
    setIdentityCheckOn(true);
    return () => setIdentityCheckOn(was);
  }, [idStage]);
  useEffect(() => {
    if (!laidOver) return;
    return () => { void appClient.invalidateQueries({ queryKey: queryKeys.currentUser.all }); };
  }, [laidOver, appClient]);
  return ready ? <>{children}</> : null;
}

/**
 * Presses one control on the page once it has drawn (the Cancel sheet stage opens the poster's cancel quote, or the
 * Helpr's own cancel sheet). It looks on the row first, then under "More options" (job page) or "More" (Working card).
 * Never inside the preview controls.
 */
function useOpenOnDraw(label: string | null, key: string) {
  useEffect(() => {
    if (!label) return;
    let tries = 0;
    const find = (name: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
      // A button's name: its words, or its aria-label for an icon button (the job page's "..." is "More options").
      .find((b) => !b.closest("[data-preview-controls]") && !b.disabled && (b.textContent?.trim() || b.getAttribute("aria-label")) === name);
    const t = window.setInterval(() => {
      tries++;
      const target = find(label);
      if (target) { target.click(); window.clearInterval(t); return; }
      // The job page's menu is "More options"; the Working card's is "More" (JobStepCard).
      const more = find("More options") ?? find("More");
      if (more && tries % 4 === 1) more.click();
      if (tries > 40) window.clearInterval(t);
    }, 150);
    return () => window.clearInterval(t);
  }, [label, key]);
}

function PreviewControls({ stage, viewer, onStage, onViewer, onLeave }: {
  stage: PreviewStage; viewer: PreviewViewer; onStage: (s: PreviewStage) => void; onViewer: (v: PreviewViewer) => void; onLeave: () => void;
}) {
  // Audit 1102e: open, the dock covered the bottom ~185 px of a phone's first screen (Recurring's Cancel job, the
  // composer). Below the desktop width it starts as the small Preview button; a tap opens it.
  const [open, setOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= DESKTOP_MIN_WIDTH);
  // Q2617: while one of the page's sheets is open the dock steps aside, so it never covers the sheet's buttons.
  const sheetOpen = usePageSheetOpen();
  // Q1646: the open panel sits on the screen edge, over the phone's tab bar, so the tab bar yields while it shows
  // (the collapsed button floats above it on the shared clearance, bottom-safe-nav).
  useDockYield(open && !sheetOpen);
  const label = PREVIEW_STAGES.find((s) => s.key === stage)?.label ?? stage;
  const inPhoneWindow = typeof window !== "undefined" && window.name === PHONE_WINDOW;
  const openPhone = () => {
    const w = window.open(window.location.href, PHONE_WINDOW, "popup=yes,width=375,height=812");
    if (!w) toast.error("Your browser blocked the phone window. Allow pop-ups for this site and try again.");
  };
  if (sheetOpen) return null;
  if (!open) {
    // Q2617: "Hide" collapses the dock to one small button in the bottom corner (audit 1102e), clear of the page's buttons.
    return createPortal(
      <div data-preview-controls="" data-preview-collapsed="" role="region" aria-label="Job page preview controls"
        // Audit 1102e: at the top it sat over the page title (375) and the account avatar (1440). Bottom corner, above
        // the phone's tab bar and Post button (AppShell's 96 px reserve).
        className="preview-dock mb-[var(--sticky-action-h,0px)] fixed right-2 bottom-safe-nav z-[60] pointer-events-auto lg:bottom-4 lg:right-4">
        <Button variant="outline" size="sm" className="rounded-full bg-card shadow-lg" onClick={() => setOpen(true)} aria-expanded={false}>
          <PreviewGlyph d={EYE_GLYPH} className="h-4 w-4 text-primary" />
          Preview
        </Button>
      </div>,
      document.body,
    );
  }
  return createPortal(
    <div
      data-preview-controls=""
      role="region"
      aria-label="Job page preview controls"
      className="preview-dock mb-[var(--sticky-action-h,0px)] fixed inset-x-2 bottom-[calc(var(--safe-area-bottom,0px)+0.5rem)] z-[60] mx-auto max-w-2xl rounded-2xl border border-border bg-card p-3 shadow-lg pointer-events-auto lg:bottom-4 lg:left-[calc(var(--desktop-sidebar-w,0px)+1rem)] lg:right-auto lg:mx-0 lg:w-[34rem]"
    >
      <div className="flex items-center gap-2">
        <PreviewGlyph d={EYE_GLYPH} className="h-4 w-4 shrink-0 text-primary" />
        <p className="min-w-0 flex-1 truncate text-ds-14 font-semibold">
          Preview: {label} · {viewer === "poster" ? "Poster" : "Helpr"}
        </p>
        <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setOpen(false)} aria-expanded>
          <PreviewGlyph d="m6 9 6 6 6-6" className="h-4 w-4" />
          Hide
        </Button>
      </div>
      <div className="mt-2 space-y-2">
        <p className="hidden text-ds-13 text-muted-foreground lg:block">
          Made-up job, real job page. Nothing here reads or changes a real job, and no button does anything.
        </p>
        {/* One row that scrolls sideways on a phone, so the page stays in view. */}
        <div role="radiogroup" aria-label="Stage" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:flex-wrap lg:overflow-visible">
          {PREVIEW_STAGES.map((s) => (
            <ChoicePill key={s.key} selected={s.key === stage} className="shrink-0" onClick={() => onStage(s.key)}>
              {s.label}
            </ChoicePill>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            ariaLabel="Seen by"
            className="min-w-0 flex-1"
            value={viewer}
            onChange={onViewer}
            options={[{ value: "poster", label: "Poster" }, { value: "helpr", label: "Helpr" }]}
          />
          {inPhoneWindow ? (
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => window.close()}>Close phone window</Button>
          ) : (
            <Button variant="outline" size="sm" className="hidden rounded-full sm:inline-flex" onClick={openPhone}>Phone size (375)</Button>
          )}
          <Button variant="outline" size="sm" className="rounded-full" onClick={onLeave}>Leave</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function JobPreviewPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const stageParam = params.get("stage");
  const stage: PreviewStage = isPreviewStage(stageParam) ? stageParam : "posted";
  const viewer: PreviewViewer = params.get("viewer") === "helpr" ? "helpr" : "poster";
  const sample = useMemo(() => previewSample(stage, viewer), [stage, viewer]);
  // Its own cache per stage and side: nothing from a real page, and nothing left over from the last stage.
  const client = useMemo(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }), [sample]);
  const set = (next: { stage?: PreviewStage; viewer?: PreviewViewer }) =>
    setParams({ stage: next.stage ?? stage, viewer: next.viewer ?? viewer }, { replace: true });

  useOpenOnDraw(sample.opens, `${stage}-${viewer}`);

  // The backend wraps everything this screen draws, the controls too, and stays until the route unmounts; a crash in
  // the page is caught INSIDE it (PreviewErrorBoundary), so nothing ever falls back to the real network.
  return (
    <PreviewBackend sample={sample} onAction={(name) => { const next = afterAction(name, stage); if (next) set({ stage: next }); }}>
      <QueryClientProvider client={client}>
        <InertNavigation>
          <PreviewErrorBoundary resetKey={`${stage}-${viewer}`}>
            <Suspense fallback={<div role="status" aria-busy="true" aria-label="Loading job"><JobCardSkeleton /></div>}>
              {sample.draws === "helpr_working_card"
                ? <HelprWorkingCard key={`${stage}-${viewer}`} sample={sample} />
                : sample.draws === "poster_booked_card"
                ? <PosterBookedCard key={`${stage}-${viewer}`} sample={sample} />
                : <JobPage key={`${stage}-${viewer}`} id={sample.jobId} userId={sample.userId} />}
            </Suspense>
          </PreviewErrorBoundary>
        </InertNavigation>
      </QueryClientProvider>
      <PreviewErrorBoundary resetKey="controls">
        <PreviewControls stage={stage} viewer={viewer} onStage={(s) => set({ stage: s })} onViewer={(v) => set({ viewer: v })} onLeave={() => navigate("/admin?view=previews")} />
      </PreviewErrorBoundary>
    </PreviewBackend>
  );
}
