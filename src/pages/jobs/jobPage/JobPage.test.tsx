/**
 * The signed-in job page (/jobs/:id, boards 15, 42, 168, 169; J2).
 *
 * - The page renders for a signed-in member instead of bouncing them to
 *   /home?quickApply=<id>, and its Apply button is what opens that quick-apply
 *   sheet now (the behaviour stays reachable from the page's primary action).
 * - Poster side: the money line is the TRUE charge moment (jobs charge at
 *   post, design-b measured): "Paid when you posted...", never "Nothing is
 *   charged until then"; an unpaid post says Helprs can't see it; a state we
 *   have not verified prints nothing. Never the Helpr's take-home.
 * - Helpr side: always their take-home: the 5% + 70c stamp on a fee-stamped
 *   job, the viewer's own tier rate on an older unstamped one (the feed's rule),
 *   and the whole price on a poster-fee job.
 * - Tracker: four steps from jobs.status; none for a Helpr just browsing.
 * The data hook is stubbed (no Supabase mock): these check what each state renders.
 *
 * @mutate src/pages/jobs/jobPage/posterPageActions.tsx |       ? { label: tr("jp.seeApplicants", { n: pending }), go: () => navigate(`/posts?highlight=${id}&applicants=1`) } |       ? { label: tr("jp.seeApplicants", { n: pending }), go: () => navigate(`/posts?highlight=${id}`) }
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |         {hasPhoto && ( |         {true && (
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |             {isHired && isSellForMeJob(job.category) && !job.helper_completed_at && hiredFace && ( |             {false && (
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |             {hasVideo && <ScopeVideo url={job.scope_video_url} />} |
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |   const posterStep = posterWait === "confirm_arrival" |   const posterStep = false && posterWait === "confirm_arrival"
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | arrival.confirming ? t("jp.confirming") : t("jp.confirmArrived") | arrival.confirming ? t("jp.confirming") : t("jp.markDoneRelease")
 * @mutate src/pages/jobs/jobPage/usePageConfirmArrival.ts |       await confirmPosterArrival(job); |       void job;
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |   const hiredFace = isHired && viewer.action.kind === "open_working" |   const hiredFace = false && viewer.action.kind === "open_working"
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |     workUnderway: helperProgress(job as unknown as Job, trackingStatus).workUnderway, |     workUnderway: undefined,
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |             {streetOpen && job.location && job.status !== "cancelled" ? ( |             {false && job.location && job.status !== "cancelled" ? (
 * @mutate src/pages/jobs/JobDetail.tsx |         <JobPage id={id} userId={user.id} /> |         <Navigate to={`/home?quickApply=${id}`} replace />
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |             ? { label: t("jw.page.apply"), go: ageGate("apply", () => void apply.flow.handleApplyRequest(job.id)), gated: ageGatedProps("apply") } |             ? { label: t("jw.page.apply"), go: () => navigate(`/home?quickApply=${encodeURIComponent(job.id)}`) }
 * @mutate src/pages/jobs/jobPage/PageApplySheet.tsx | posterName: formatName(poster?.name, "A neighbor"), | posterName: undefined,
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   // Q2399: the card is held (or, far out, only saved) at posting and charged at the hire. |   escrow: "Paid. Louisiana Helpr holds it until the job is done.",
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | releasedLine(job)) : refundInTracker ? null : refundLine ?? heldWords[status] ?? HELD_LINE[status] ?? null; | releasedLine(job)) : status === "held" \|\| refundInTracker ? null : refundLine ?? heldWords[status] ?? HELD_LINE[status] ?? null;
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   held: "Your card isn't charged until you hire a Helpr.", |
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   const net = computeNet(job.budget, tierPct, |   const net = computeNet(job.budget, 0,
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   if (!side) return null; |   if (false) return null;
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | const noApplicantsCard = isPoster && open && !offerOut && (job.payment_status === "escrow" \|\| job.payment_status === "held") && | const noApplicantsCard = isPoster && open && !offerOut &&
 * @mutate src/pages/jobs/jobPage/NoApplicantsYet.tsx |         {reach && reach > 0 |         {reach !== null
 * @mutate src/pages/jobs/jobPage/NoApplicantsYet.tsx |     !(job.photos ?? []).length && { key: "photo" |     false && { key: "photo"
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |   const town = job.location ? getCity(job.location) : ""; |   const town = job.location ?? "";
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | go: ageGate("apply", () => void apply.flow.handleApplyRequest(job.id)) | go: () => void apply.flow.handleApplyRequest(job.id)
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |   const isHired = !isPoster && ((!!job.helper_id && job.helper_id === userId) \|\| onCrew); |   const isHired = !isPoster && ((!!job.helper_id && job.helper_id === userId));
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | myApplication: myApplication.data, posterFirst, onCrew, offeredToMe }); | myApplication: myApplication.data, posterFirst, offeredToMe });
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |  pendingApplicants={isPoster && applicants.data ? pending : undefined} | pendingApplicants={undefined}
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {!isPoster && !isHired && !closedToMe && !instantUntil && viewer.action.kind !== "see_offer" && <p className="text-ds-13 text-muted-foreground">{t("jw.page.addrLater")}</p>} |
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {party && (isPoster \|\| isHired) && ((job.proof_before_urls | {false && ((job.proof_before_urls
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {party && (isPoster \|\| isHired) && ((job.proof_before_urls | {((job.proof_before_urls
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {party && (isPoster \|\| isHired) && ((job.proof_before_urls | {(isPoster \|\| isHired) && ((job.proof_before_urls
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |             {!isPoster && instantUntil && <InstantBookingCard | {false && instantUntil && <InstantBookingCard
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |             {!isPoster && instantUntil && <InstantBookingCard | {instantUntil && <InstantBookingCard
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |     : instantUntil\n      ? null\n |
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {viewer.status && !(!isPoster && instantUntil) && | {viewer.status &&
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {(isPoster \|\| isHired) && job.status === "accepted" && <CountdownRows | {false && <CountdownRows
 */
import { describe, expect, it, vi, beforeAll, beforeEach, onTestFinished } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { JobPageRow } from "./useJobPage";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const state = {
  job: null as JobPageRow | null,
  reach: null as number | null,
  near: null as number | null,
  party: false,
  applicants: { total: 0, pending: 0 } as { total: number; pending: number; noShowAt?: string | null },
  /** Audit 11-21 (G5): the applicants read failed. */
  applicantsError: false,
  owed: 0,
  myApplication: null as { status: string; closed_reason: string | null } | null,
  /** FTU-1757: useJobPage's notOpenYet (posted, waiting on its payment). */
  notOpenYet: false,
  /** #33: useJobPage's closedForMe (the Helpr's application on a job they can no longer read). */
  closedForMe: null as { label: { title: string | null; date_needed: string | null; date_window_end: string | null } | null; status: string } | null,
  cardHold: false,
  comeBack: null as string | null,
  /** The job's latest job_tracking.status (useJobPage's tracking read). */
  tracking: null as string | null,
  onCrew: false,
  /** usePosterPageFlows' moreCount: the card actions the page offers beside Message (jobStepMenu.tsx). */
  moreCount: 2,
  /** usePosterPageFlows' leadCount: the card's own primaries (Review, Tip) that lead when the page has no step. */
  leadCount: 0,
  /** OnTheWayNow's position read (job_tracking status, latitude, longitude). */
  position: null as { status: string | null; latitude: number | null; longitude: number | null } | null,
  /** useJobPage's crewConfirmed: the member's roster row has helper_confirmed_at (JA-33). */
  crewConfirmed: false,
  /** A3-33: the member's own roster row (useCrewSlot). */
  crewSlot: null as Record<string, unknown> | null,
  /** usePosterPageFlows' crewNobodyLeft (JOBS-3: every crew member reported a no-show). */
  crewNobodyLeft: false,
  /** usePosterPageFlows' crewRoster (JA-32: the page draws the crew). */
  crewRoster: undefined as Array<Record<string, unknown>> | undefined,
  crewNames: undefined as Record<string, string> | undefined,
  /** CMP-4: the viewer's instant booking's decline-by (useMyInstantBooking), or null. */
  instantUntil: null as string | null,
  /** useOfferedToMe: a pending direct offer to the viewer (an instant booking is one). */
  offeredToMe: false,
  /** useOwesReview: the hired Helpr has not reviewed the poster on this finished job. */
  owesReview: false,
  /** useHelprPaidOut (F287): what was sent to the hired Helpr on a paid job, or null. */
  paidOut: null as { cents: number; at: string } | null,
};

// JOB-159: the person cards read the member's reply speed (its own test: posterCardsAgree.test.tsx).
// An open crew asks how many spots a late removal closed (JOB-503); this page's tests have none closed.
// JFI-26: no licensed job here (its own words: src/test/jobsFindWords1227.test.tsx).
vi.mock("@/hooks/useJobNeedsLicense", () => ({ useJobNeedsLicense: () => ({ needs: null, checking: false }) }));
vi.mock("@/pages/posts/postedJobCard/useCrewClosedSpots", () => ({ useCrewClosedSpots: () => 0 }));
vi.mock("@/lib/trustLine", async (orig) => ({ ...(await orig<typeof import("@/lib/trustLine")>()), useReplySpeed: () => new Map() }));
vi.mock("@/lib/cardHoldRead", async (orig) => ({ ...(await orig<typeof import("@/lib/cardHoldRead")>()), readCardReconfirmDue: async () => false }));
// JWO-18 / JWO-21: when the chat closes, and the paid tips (src/test/jobPageTipAndClosedChat.test.tsx covers both).
vi.mock("@/lib/messagingLockout", async (orig) => ({ ...(await orig<typeof import("@/lib/messagingLockout")>()), fetchMessagingClosesAt: async () => new Map<string, string>() }));
vi.mock("@/pages/messages/messagesData/threadMoneyReads", () => ({ readJobTips: async () => ({ data: [], error: null }), readJobGiftCards: async () => ({ data: [], error: null }) }));
const crewSides = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, failed: false }));
vi.mock("@/components/job-card/crewSidesData", async (orig) => ({ ...(await orig<typeof import("@/components/job-card/crewSidesData")>()), useCrewSides: (_id: string, on: boolean) => ({ data: crewSides.failed ? undefined : crewSides.rows, isError: on && crewSides.failed, refetch: () => {} }) }));
vi.mock("@/hooks/useCrewSlot", () => ({ useCrewSlot: () => ({ data: state.crewSlot }) }));
vi.mock("./useJobPage", () => ({
  useOfferedToMe: () => state.offeredToMe,
  useOwesReview: () => ({ owes: state.owesReview, refetch: () => {} }),
  // CMP-4: the viewer's instant booking (its read and latch are src/test/jobPageInstantBooking.test.tsx).
  useMyInstantBooking: () => state.instantUntil,
  useJobPage: (_id: string, userId: string) => ({
    job: { isLoading: false, isError: false, data: state.job ? { job: state.job, party: state.party } : null, refetch: vi.fn() },
    applicants: state.applicantsError
      ? { isLoading: false, isError: true, data: undefined, refetch: applicantsRefetch }
      : { isLoading: false, isError: false, data: state.applicants, refetch: applicantsRefetch },
    isPoster: !!state.job && state.job.customer_id === userId,
    myApplication: { data: state.myApplication },
    closedForMe: { isPending: false, data: state.closedForMe },
    notOpenYet: { isPending: false, data: state.notOpenYet },
    tracking: { data: state.tracking },
    onCrew: state.onCrew,
    crewConfirmed: state.crewConfirmed,
  }),
}));
vi.mock("@/lib/jobPhotoChoice", async (orig) => ({ ...(await orig<typeof import("@/lib/jobPhotoChoice")>()), fetchMyJobPhotoChoice: async () => null }));
vi.mock("@/hooks/useProofPhotoUrls", () => ({
  PENDING_PHOTO_SRC: "pending",
  useProofPhotoUrls: (values: readonly string[]) => values.map((v) => `https://signed.example/${v}`),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => state.owed, useJobTakeHomeFeeDollars: () => state.owed }));
// F108: the released line reads the Helpr's payout readiness (get_safe_profiles); posterMoneyAfterRelease.test covers it.
vi.mock("@/hooks/useHelprTakesTips", async (orig) => ({ ...(await orig<typeof import("@/hooks/useHelprTakesTips")>()), useHelprPayoutWaitsOnBank: () => null }));
// Q2701: the refunded-amount read (payment_refunds); covered by src/test/refundSaidOnce.test.tsx and lateCancelByPosterSaysTheMoney.test.tsx.
vi.mock("@/hooks/useJobRefundedCents", () => ({ useJobRefundedCents: () => null }));
// F287: the hired Helpr's paid-out read (payout_transfers).
vi.mock("@/hooks/useHelprPaidOut", () => ({ useHelprPaidOut: () => state.paidOut }));
// The poster's confirm-arrival write (src/lib/posterArrival.ts), shared with the Posted card; F14 checks the page calls it.
const confirmArrivalMock = vi.hoisted(() => vi.fn(async (_job: { id: string; helper_id: string | null }) => {}));
vi.mock("@/lib/posterArrival", () => ({ confirmPosterArrival: confirmArrivalMock }));
// The hired Helpr's button asks the Working card's tracker to act (F26); record what it asked.
const faceRequests = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/components/job-card/faceActionRequest", async (orig) => ({
  ...(await orig<typeof import("@/components/job-card/faceActionRequest")>()),
  requestFaceAction: (...a: unknown[]) => { faceRequests.push(a); },
}));
// F9: Apply runs Home's flow on this page. A small stateful stand-in for useApplyFlow (its own behaviour is
// Home's tests) and a stub sheet that prints what it was handed.
const applyRequests = vi.hoisted(() => [] as string[]);
vi.mock("@/pages/home/useApplyFlow", async () => {
  const { useState } = await import("react");
  return {
    useApplyFlow: () => {
      const [id, setId] = useState<string | null>(null);
      return {
        confirmApplyJobId: id, setConfirmApplyJobId: setId,
        handleApplyRequest: async (jobId: string) => { applyRequests.push(jobId); setId(jobId); return true; },
        handleApplyConfirm: vi.fn(), applyMessage: "", setApplyMessage: vi.fn(),
        applyLoading: false, applyTimeSuggestion: null, setApplyTimeSuggestion: vi.fn(),
        applicationSent: null, closeApplicationSent: vi.fn(), viewApplication: vi.fn(),
      };
    },
  };
});
vi.mock("@/components/dashboard/ApplyConfirmDialog", () => ({
  ApplyConfirmDialog: ({ confirmApplyJob }: { confirmApplyJob: { title: string; posterName?: string } }) => (
    <div data-testid="apply-sheet">{`${confirmApplyJob.title} · ${confirmApplyJob.posterName}`}</div>
  ),
}));
// A booked ("accepted") job asks whether its slot was moved; no move on these fixtures.
vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false }));
// The Helpr Guarantee panel's read (no claim on these jobs); its own behaviour is helprGuarantee.test.ts and the PGlite proof.
// JOB-210: the hired Helpr's page reads an open date/time ask (useHelprPageExits); none here.
const dateAsk = vi.hoisted(() => ({ open: null as Record<string, unknown> | null, answers: [] as unknown[][] }));
vi.mock("@/lib/scheduleChange", async (orig) => ({
  ...(await orig<typeof import("@/lib/scheduleChange")>()),
  fetchPendingScheduleChange: async () => dateAsk.open,
  respondScheduleChange: async (id: string, accept: boolean) => { dateAsk.answers.push([id, accept]); return accept ? "accepted" : "declined"; },
  withdrawScheduleChange: async (id: string) => { dateAsk.answers.push([id, "withdraw"]); return "withdrawn"; },
}));
vi.mock("@/lib/guarantee", async (orig) => ({ ...(await orig<typeof import("@/lib/guarantee")>()), fetchGuaranteeClaim: async () => null }));
vi.mock("@/lib/declutter/api", () => ({
  // JA-49: the Helpr a direct offer went to (get_job_offer_targets below) is "Yusef"; everyone else "Rhonda".
  fetchSellerCard: async (id: string) => ({ name: id === "33333333-3333-3333-3333-333333333333" ? "Yusef Brown" : "Rhonda Dupre", avatarUrl: null, joinedAt: "2025-03-10T12:00:00Z" }),
  fetchSellerRating: async () => null,
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: ME_ID }, profile: null, isLoading: false, profileQuery: {}, refresh: vi.fn() }),
}));
vi.mock("@/hooks/usePendingSaveConsumer", () => ({ usePendingSaveConsumer: () => undefined }));
vi.mock("@/hooks/useJobRef", () => ({ useJobRef: () => undefined }));
// Board 184: the reach read is a hidden-switch RPC; the tests set it through state.reach.
vi.mock("./useJobReach", () => ({ useJobReach: () => state.reach }));
// GRO-03: how many of them are within 30 miles (src/test/reachNearIsHonest.test.tsx holds the read itself).
vi.mock("@/hooks/useJobReachNear", () => ({ useJobReachNear: () => state.near }));
// FTU-0359: the page's Save bookmark reads the viewer's saved list (savedJobIds.ts); none saved here.
vi.mock("@/hooks/usePosterWroteFirst", async (orig) => ({ ...(await orig<typeof import("@/hooks/usePosterWroteFirst")>()), usePosterWroteFirst: () => false })); // JOB-161
vi.mock("./savedJobIds", () => ({ fetchSavedJobIds: async () => [] }));
// Continue another day (owner 2026-11-01): the job's active continue day, and the calls the page makes.
const continueCalls = vi.hoisted(() => [] as string[]);
const continueState = vi.hoisted(() => ({ row: null as null | Record<string, unknown> }));
vi.mock("@/lib/continueDayReads", async (orig) => ({
  ...(await orig<typeof import("@/lib/continueDayReads")>()),
  fetchContinueDay: async () => continueState.row,
}));
// Owner #4 (11-08): the open missed-return report read (Louisiana Helpr reviewing), null unless a test sets one.
const missedState = vi.hoisted(() => ({ open: null as null | { reporter_side: "poster" | "helpr"; created_at: string } }));
vi.mock("@/lib/continueDayMissed", async (orig) => ({
  ...(await orig<typeof import("@/lib/continueDayMissed")>()),
  fetchOpenMissedReturn: async () => missedState.open,
}));
vi.mock("@/lib/continueDay", async (orig) => ({
  ...(await orig<typeof import("@/lib/continueDay")>()),
  answerContinueDay: async (id: string, accept: boolean) => { continueCalls.push(`answer:${id}:${accept}`); },
  confirmContinueDay: async (id: string) => { continueCalls.push(`confirm:${id}`); },
  proposeContinueDay: async () => { continueCalls.push("propose"); return { status: "set" }; },
}));
// CMP-4: the poster's Book now panel reads its own data; it is proven in src/test/instantBookScreens.test.tsx.
vi.mock("@/components/jobs/InstantBookPanel", () => ({ InstantBookPanel: () => null }));
// An accepted (offered) job asks whether it was rescheduled; these jobs never were.
vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false }));
// Q2399 card_hold_at_post: the poster's money line follows it (F4).
// instant_book is on here: these cases pin the page with the switch on; switched off is instantBookSwitchOff.test.tsx.
vi.mock("@/components/refund/useComeBackNote", () => ({ useComeBackNote: () => state.comeBack }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => key === "instant_book" || (key === "card_hold_at_post" && state.cardHold) }));
// The Posted card's own flows on the page (usePosterPageFlows; its wiring is posterPageFlows.test.tsx): record each call.
const flowCalls = vi.hoisted(() => [] as string[]);
const applicantsRefetch = vi.hoisted(() => vi.fn());
// The no-applicants card's own photo add (useAddJobPhotos; its upload and write are useAddJobPhotos.test.ts).
const addPhotosCalls = vi.hoisted(() => [] as File[][]);
vi.mock("./useAddJobPhotos", () => ({ useAddJobPhotos: () => ({ add: async (f: File[]) => { addPhotosCalls.push(f); return true; }, busy: false }) }));
// OnTheWayNow's position read (onTheWayPosition.ts): no position unless a test sets one.
vi.mock("./onTheWayPosition", () => ({ fetchOnTheWayPosition: async () => state.position }));
// The Apple map loads MapKit's script and a token over the network: a stand-in that says where it was pointed.
vi.mock("@/components/TrackingMap", () => ({ TrackingMap: (p: { helperLive?: boolean }) => <div data-testid="tracking-map" data-live={String(p.helperLive)} /> }));
vi.mock("./usePosterPageFlows", () => ({
  usePosterPageFlows: () => ({
    ready: true, completing: false, moreCount: state.moreCount, leadCount: state.leadCount,
    setLeadHost: (el: HTMLElement | null) => { if (el) flowCalls.push("lead-host"); },
    setAskHost: () => {},
    setTextHost: (el: HTMLElement | null) => { if (el) flowCalls.push("text-host"); },
    approve: () => flowCalls.push("approve"), finish: () => flowCalls.push("finish"), noShow: () => flowCalls.push("no-show"), notRight: () => flowCalls.push("not-right"), cancel: () => flowCalls.push("cancel"), edit: () => flowCalls.push("edit"),
    setSecondHost: () => {}, setListHost: (el: HTMLElement | null) => { if (el) flowCalls.push("options-list"); },
    crewNobodyLeft: state.crewNobodyLeft, crewRoster: state.crewRoster, crewNames: state.crewNames, panel: <div data-testid="card-panel" />, dialogs: null,
  }),
}));
// JA-30: the case dialog the page opens (the cards' own DisputeTimelineDialog), recorded rather than reading Supabase.
vi.mock("@/components/DisputeTimelineDialog", () => ({
  DisputeTimelineDialog: (p: { jobId: string; open: boolean }) => (p.open ? <div data-testid="dispute-case" data-job={p.jobId} /> : null),
}));
// JA-49: the poster's read of who a direct offer went to (offered_to_helper_id is not selectable).
const offerTargetCalls = vi.hoisted(() => [] as string[][]);
vi.mock("@/lib/jobOfferTargets", () => ({
  fetchJobOfferTargets: async (ids: string[]) => { offerTargetCalls.push(ids); return new Map(ids.map((i) => [i, "33333333-3333-3333-3333-333333333333"])); },
}));
vi.mock("@/hooks/useFeedPhase", () => ({ useFeedPhase: () => "ready", useProfileWaitPhase: () => "ready" }));
// Job visits (owner 12-09): the open job's visit panel reads get_job_visits; no visit is asked on these jobs (the panel's
// own behaviour is src/test/jobVisits1209/JobVisitPanel.test.tsx).
vi.mock("@/lib/jobVisits", async (orig) => ({ ...(await orig<typeof import("@/lib/jobVisits")>()), fetchJobVisits: async () => [] }));
// JA-17: the Working list's own read (fetchAppliedActivity) and handlers (useActivityActions), recorded here; the
// handlers' own behaviour is useActivityActions.*.test.tsx and the offer card's tests.
const workingApps = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>> }));
const offerAnswers = vi.hoisted(() => [] as Array<[string, boolean]>);
vi.mock("@/hooks/useActivityData", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useActivityData")>()),
  fetchAppliedActivity: async () => ({ appliedApps: workingApps.rows, declinedJobIds: new Set(), helperReviewedJobIds: new Set() }),
}));
vi.mock("@/components/job-card/useActivityActions", () => ({
  useActivityActions: () => ({
    handleHelperResponse: (app: { id: string }, accept: boolean) => { offerAnswers.push([app.id, accept]); },
    respondingHelperAppId: null, awardBlockReason: null, paymentHeldSide: null, hiredPayout: null,
  }),
}));
vi.mock("@/components/job-card/ActivityOfferDialogs", () => ({ ActivityOfferDialogs: () => <div data-testid="offer-dialogs" /> }));
vi.mock("@/hooks/useAcceptPendingJobs", () => ({ useAcceptPendingJobs: () => new Set<string>() }));
vi.mock("@/hooks/useAwardBlockReason", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useAwardBlockReason")>()),
  useAcceptGate: () => ({ loading: false, reason: null, missing: [] }),
}));

// A3-44: the series state read (ended / split) and the dates panel; their own behaviour is the series tests.
const seriesRead = vi.hoisted(() => ({ endedOn: null as string | null }));
vi.mock("@/lib/jobSeriesState", () => ({
  fetchJobSeriesState: async (ids: string[]) => new Map(ids.map((i) => [i, { series_ended_on: seriesRead.endedOn, series_split_ok: true }])),
}));
vi.mock("@/components/series/JobSeriesCardControls", async (orig) => ({
  ...(await orig<typeof import("@/components/series/JobSeriesCardControls")>()),
  SeriesDatesForJob: () => null,
}));

import JobPage from "./JobPage";
import { withLeaveSeries } from "./HiredSeriesSection";
import { blankComments } from "@/test/helpers/blankNonCode";
import { formatJobDate } from "@/lib/dateUtils";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import { pinJobClock } from "@/test/helpers/pinJobClock";
import { jobOnContinueDay } from "@/lib/continueDay";

/** A day ahead, never a literal that ages into the past (jobDayFixtureTimezone). */
const DAY = jobLocalDateISO(11);
import { tierFeePercent } from "@/lib/subscriptionTiers";
import JobDetail from "../JobDetail";
// F105: the poster's refund numbers come from one Receipts read (usePosterJobRefund); these cards render without it.
vi.mock("@/hooks/usePosterJobRefund", () => ({ usePosterJobRefund: () => null }));

const ME = "11111111-1111-1111-1111-111111111111";
// Hoisted for the useCurrentUser mock (vi.mock factories run before the module body).
var ME_ID = "11111111-1111-1111-1111-111111111111"; // eslint-disable-line no-var
const POSTER = "22222222-2222-2222-2222-222222222222";

function row(over: Partial<JobPageRow> = {}): JobPageRow {
  return {
    id: "33333333-3333-3333-3333-333333333333",
    title: "Pressure wash driveway",
    description: "Two-car concrete driveway and the front walk.",
    category: "pressure_washing",
    budget: 90,
    date_needed: DAY,
    start_time: "09:00",
    is_flexible_schedule: false,
    location: "123 Main St, Delcambre, LA 70528",
    customer_id: POSTER,
    helper_id: null,
    status: "open",
    payment_status: "escrow",
    urgent_fee: null,
    helpers_needed: 1,
    is_group_job: false,
    photos: [],
    helper_fee_flat_cents: 70,
    helper_fee_percent: 5,
    poster_fee_flat_cents: null,
    ...over,
  };
}

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

/** A row button's full words: a pair shows the short label (pairLabel.ts) and keeps the full one as its name. */
const fullName = (b: HTMLElement) => b.getAttribute("aria-label") ?? b.textContent ?? "";
/**
 * The sticky bar's shape (owner pick 11-08, JP2): "More options" first when the "..." menu is drawn (it sits in the
 * page's top bar, data-job-menu-host), then the bar's own buttons left to right (at most a secondary and the primary).
 */
function barNames(rowEl: HTMLElement, hidden = false): string[] {
  const more = document.querySelector("[data-row-more]");
  return [...(more ? ["More options"] : []), ...within(rowEl).queryAllByRole("button", { hidden }).map(fullName).filter((t) => t !== "More options")];
}

/** The facts rows (owner pick 11-08, JP1): When reads the day and time; Where the town, or Address the street. */
function factLabel(el: Element | null): string | undefined {
  return el?.closest("[data-job-fact]")?.querySelector("dt")?.textContent ?? undefined;
}
function expectWhenWhere(street = false) {
  const when = document.querySelector("[data-job-meta]");
  expect(when?.textContent).toBe(`${formatJobDate(DAY)} · 9:00 AM`);
  expect(factLabel(when)).toBe("When");
  if (street) return;
  const where = document.querySelector("[data-job-town]");
  expect(where?.textContent).toBe("Delcambre");
  expect(factLabel(where)).toBe("Where");
}
function expectAddressRow() {
  const addr = document.querySelector("[data-job-address]");
  expect(addr?.textContent).toBe("123 Main St, Delcambre, LA 70528");
  expect(factLabel(addr)).toBe("Address");
  // The street once: never the town row beside it (F7, JOBS2-39).
  expect(document.querySelector("[data-job-town]")).toBeNull();
}

function renderPage(userId = ME) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/jobs/x"]}>
        <Routes>
          <Route path="/jobs/x" element={<JobPage id="x" userId={userId} />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  workingApps.rows = [];
  offerAnswers.length = 0;
  state.onCrew = false;
  state.crewSlot = null;
  state.crewConfirmed = false;
  state.job = null;
  state.party = false;
  state.applicants = { total: 0, pending: 0 };
  state.myApplication = null;
  state.closedForMe = null;
  state.notOpenYet = false;
  state.tracking = null;
  faceRequests.length = 0;
  flowCalls.length = 0;
  applyRequests.length = 0;
  state.owed = 0;
  state.cardHold = false;
  state.comeBack = null;
  state.crewNobodyLeft = false;
  state.crewRoster = undefined;
  state.crewNames = undefined;
  state.instantUntil = null;
  state.offeredToMe = false;
  state.moreCount = 2;
  state.leadCount = 0;
  state.owesReview = false;
  state.paidOut = null;
  state.position = null;
});

/**
 * #33 (deep audit 11-22): a job the poster cancelled, opened from the Helpr's own Working list, said only "This job
 * isn't available. It may have been filled, expired or taken down." The row it came from names the job and says
 * "This job is no longer available" (owner 10-21: an applicant who was not hired is not told about a cancellation).
 * The class: when the job can't be read but the viewer applied, the page says what the Working row says.
 * @mutate src/pages/jobs/jobPage/JobClosedForMe.tsx |   if (closed) { |   if (false) {
 */
describe("a job closed to a Helpr who applied (#33)", () => {
  it("names the job and says what the Working row says, never the generic 'taken down'", () => {
    state.closedForMe = { label: { title: "Rake the front yard", date_needed: jobLocalDateISO(-10), date_window_end: null }, status: "This job is no longer available" };
    renderPage();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Rake the front yard");
    expect(screen.getByText("This job is no longer available")).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/taken down/i);
    expect(screen.getByRole("button", { name: "Browse jobs" })).toBeTruthy();
  });
  it("a stranger (no application) still gets the plain 'isn't available' page", () => {
    renderPage();
    expect(screen.getByText("This job isn't available.")).toBeTruthy();
  });
});

/**
 * FTU-1757: a shared link to a posted job whose poster has not paid yet said it "may have been filled, expired or taken
 * down". It opens once it is paid, so the page says that.
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | waitsOnPayment={notOpenYet?.data === true} | waitsOnPayment={false}
 */
describe("a posted job still waiting on its payment (FTU-1757)", () => {
  it("says it isn't open yet, never filled or taken down", () => {
    state.notOpenYet = true;
    renderPage();
    expect(screen.getByText("This job isn't open for applications yet.")).toBeTruthy();
    expect(screen.getByText("Check back soon, or browse other jobs.")).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/taken down/i);
    expect(screen.getByRole("button", { name: "Browse jobs" })).toBeTruthy();
  });
});

describe("job page, Helpr side (boards 42, 169)", () => {
  // Audit #8: a job with no photo shows no placeholder band (it read as a maroon block); a real photo shows.
  it("no photo, no band; a real photo, the gallery", () => {
    state.job = row();
    const { unmount } = renderPage();
    expect(document.querySelector("[data-job-photos]")).toBeNull();
    unmount();
    state.job = row({ photos: ["https://example.test/a.jpg"] });
    renderPage();
    expect(document.querySelector("[data-job-photos]")).not.toBeNull();
  });

  // A2-B6: the poster's scope video was stored and shown nowhere. The Helpr and the poster both see it; no video, no player.
  it("shows the scope video to the Helpr and the poster, and nothing when the job has none", () => {
    const VIDEO = "https://fncmgoasalhdgfwzhsqa.supabase.co/storage/v1/object/public/job-photos/x/scope-video.mp4";
    state.job = row();
    const first = renderPage();
    expect(document.querySelector("video")).toBeNull();
    first.unmount();
    for (const customer_id of [POSTER, ME]) {
      state.job = row({ customer_id, scope_video_url: VIDEO });
      const { unmount } = renderPage();
      const v = document.querySelector("video[data-scope-video]") as HTMLVideoElement | null;
      expect(v?.getAttribute("src"), customer_id === ME ? "poster" : "Helpr").toBe(VIDEO);
      unmount();
    }
  });

  // F260j (audit 11-10): the job page had no Report or Block, only Help. Someone else's job has a Report flag beside
  // Share (the job sheet's Report sheet, with "Also block" the poster); the poster's own job has none.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | {!isPoster && <ReportJobControl | {false && <ReportJobControl
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | {!isPoster && <ReportJobControl | {<ReportJobControl
  // @mutate src/pages/jobs/jobPage/ReportJobControl.tsx | alsoBlock={posterId ? { name, onBlock: () => setBlockOpen(true) } : undefined} | alsoBlock={undefined}
  it("someone else's job has Report this job (with Also block the poster); the poster's own has none", async () => {
    state.job = row();
    const first = renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Report this job" }));
    expect(await screen.findByText(/Also block Rhonda/)).toBeTruthy();
    first.unmount();
    state.job = row({ customer_id: ME });
    renderPage();
    expect(screen.queryByRole("button", { name: "Report this job" })).toBeNull();
  });

  // Owner bug 2026-10-21: a member who already applied saw "Apply". Now: the applied state and View application.
  it("an applicant sees 'You applied · Waiting on Rhonda' and View application, never Apply", async () => {
    state.job = row();
    state.myApplication = { status: "pending", closed_reason: null };
    renderPage();
    expect(await screen.findByText("You applied · Waiting on Rhonda")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Apply now" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View application" }));
    expect(screen.getByTestId("where").textContent).toContain("/jobs?tab=working");
  });

  // Jobs audit 1102b row 9 (Q2595): an applicant of a listing that expired read "Not paid · This job was cancelled,
  // so there's nothing to pay out." and "You'll get the street address after you accept the job.", with no way on.
  // @mutate src/pages/jobs/jobPage/viewerState.ts |   if (isExpiredListing(o.job)) return { action: { kind: "none" }, status: expiredBeforeHire() }; |
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |   const helprPrice = isPoster \|\| closedToMe ? null : |   const helprPrice = isPoster ? null :
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |     : closedToMe ? null : <HelprMoneyNotes |     : <HelprMoneyNotes
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | {!isPoster && !isHired && !closedToMe && !instantUntil | {!isPoster && !isHired && !instantUntil
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | ? { label: t("jw.page.browse"), go: () => navigate("/browse") } | ? null
  it("an applicant of an expired listing: expired before anyone was hired, no money box, no address line, Browse jobs (Q2595)", async () => {
    state.job = row({ status: "cancelled", location: null, cancellation_reason: "Job listing expired — no helper accepted", cancelled_by: null } as Partial<JobPageRow>);
    state.myApplication = { status: "rejected", closed_reason: "job_cancelled" };
    renderPage();
    expect(await screen.findByText("This job expired before anyone was hired.")).toBeTruthy();
    expect(document.querySelector("[data-helpr-money]")).toBeNull();
    expect(document.querySelector("[data-helpr-money-notes]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/nothing to pay out|was cancelled/);
    expect(screen.queryByText(/street address is shared once/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Browse jobs" }));
    expect(screen.getByTestId("where").textContent).toBe("/browse");
  });

  it("shows the real take-home (no fee named), the city only, and Apply opens the apply sheet on the page", async () => {
    state.job = row();
    renderPage();
    // $90 - (5% of $90 + 70c) = $84.80, shown to the cent (FTU-0805).
    // Owner 11-01: "Remove you take home": the figure alone on screen, "Your pay" for a screen reader.
    expect(document.body.textContent).not.toMatch(/take home/i);
    expect(document.querySelector("[data-helpr-money] p")?.textContent).toBe("Your pay $84.80");
    expect(document.querySelector("[data-helpr-money] .sr-only")?.textContent).toBe("Your pay ");
    // Owner 2026-10-25: no fee name, rate or maths beside the take-home.
    // Owner 2026-11-27: the job page shows the figure alone (no "after fees"); no fee name, rate or maths either.
    expect(document.querySelector("[data-helpr-money] [data-after-fees]")).toBeNull();
    expect(document.querySelector("[data-helpr-money]")?.textContent ?? "").not.toMatch(/fee|%/i);
    expectWhenWhere();
    expect(document.body.textContent).not.toContain("123 Main St");
    expect(screen.getByText("You'll get the street address after you accept the job.")).toBeTruthy();
    expect(screen.getByText("Home · Pressure washing")).toBeTruthy();
    // A Helpr browsing an open job is not on it yet: no tracker.
    expect(document.querySelector("[data-job-tracker]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Apply now" }));
    // F9: the apply sheet opens over THIS page (Home's flow, useApplyFlow), not /home?quickApply.
    const sheet = await screen.findByTestId("apply-sheet");
    expect(screen.queryByTestId("where")).toBeNull();
    expect(applyRequests).toEqual([row().id]);
    // F8 on this path: the sheet names the poster the way the page's poster card does, never "a neighbor".
    expect(sheet.textContent).toBe(`${row().title} · Rhonda D.`);
  });

  // JOBS-17: a member under 18 got a live Apply here, filled the sheet, uploaded, and only then read the refusal.
  it("under 18: Apply is greyed and a tap does not open the sheet", async () => {
    const { queryClient } = await import("@/lib/queryClient");
    const key = ["currentUser", "under-18-apply"];
    queryClient.setQueryData(key, { profile: { date_of_birth: "2015-01-01" } });
    try {
      state.job = row();
      renderPage();
      const apply = screen.getByRole("button", { name: "Apply now" });
      expect(apply.getAttribute("data-age-gated")).toBe("apply");
      expect(apply.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(apply);
      expect(applyRequests).toEqual([]);
      expect(screen.queryByTestId("apply-sheet")).toBeNull();
    } finally {
      queryClient.removeQueries({ queryKey: key });
    }
  });

  it("an unstamped (older) job shows the take-home at the viewer's own tier rate", () => {
    state.job = row({ helper_fee_flat_cents: null, helper_fee_percent: null, budget: 60 });
    renderPage();
    const pct = tierFeePercent(undefined, undefined);
    expect(pct).toBeGreaterThan(0);
    expect(document.querySelector("[data-helpr-money] p")?.textContent).toBe(`Your pay $${(60 - (60 * pct) / 100).toFixed(2)}`);
    // Owner 2026-11-27: the job page shows the figure alone (no "after fees"); no fee name, rate or maths either.
    expect(document.querySelector("[data-helpr-money] [data-after-fees]")).toBeNull();
    expect(document.querySelector("[data-helpr-money]")?.textContent ?? "").not.toMatch(/fee|%/i);
  });

  it("a poster-fee job: the Helpr keeps the whole price", () => {
    state.job = row({ helper_fee_flat_cents: 0, helper_fee_percent: 0, poster_fee_flat_cents: 520 });
    renderPage();
    expect(screen.getByText("$90")).toBeTruthy();
    // Owner 2026-11-27: the job page shows the figure alone (no "after fees"); no fee name, rate or maths either.
    expect(document.querySelector("[data-helpr-money] [data-after-fees]")).toBeNull();
    expect(document.querySelector("[data-helpr-money]")?.textContent ?? "").not.toMatch(/fee|%/i);
  });
});

// Tester 6, 10-30: the photos showed only in the approve sheet.
describe("job page: the Helpr's before and after photos, for the job's parties only", () => {
  const PHOTOS = { proof_before_urls: ["j/b1.jpg"], proof_after_urls: ["j/a1.jpg", "j/a2.jpg"] };
  const imgs = () => [...document.querySelectorAll("[data-job-proof-photos] img")].map((i) => i.getAttribute("src"));

  it("the poster sees them while the job is under way, signed, and opening them only opens them", () => {
    state.job = row({ customer_id: ME, helper_id: POSTER, status: "in_progress", ...PHOTOS });
    state.party = true;
    renderPage();
    expect(imgs()).toEqual(["https://signed.example/j/b1.jpg", "https://signed.example/j/a1.jpg"]);
    fireEvent.click(screen.getByRole("button", { name: /^See the photos:\s*Before/ }));
    expect(screen.getByText("Photo proof")).toBeTruthy();
    expect(screen.queryByTestId("where")).toBeNull();
  });

  it("the Helpr sees them on their page after release", () => {
    state.job = row({ helper_id: ME, status: "completed", payment_status: "released", ...PHOTOS });
    state.party = true;
    renderPage();
    expect(imgs()).toHaveLength(2);
  });

  it("the before photo shows alone, as soon as it's in", () => {
    state.job = row({ customer_id: ME, helper_id: POSTER, status: "in_progress", proof_before_urls: ["j/b1.jpg"], proof_after_urls: [] });
    state.party = true;
    renderPage();
    expect(imgs()).toEqual(["https://signed.example/j/b1.jpg"]);
  });

  it("nobody else: not a stranger, and not a row that did not come from the party read", () => {
    state.job = row({ status: "in_progress", ...PHOTOS });
    state.party = true;
    renderPage();
    expect(document.querySelector("[data-job-proof-photos]")).toBeNull();
    cleanup();
    state.job = row({ helper_id: ME, status: "in_progress", ...PHOTOS });
    state.party = false;
    renderPage();
    expect(document.querySelector("[data-job-proof-photos]")).toBeNull();
  });

  it("no photos, no section", () => {
    state.job = row({ customer_id: ME, helper_id: POSTER, status: "in_progress", proof_before_urls: null, proof_after_urls: [] });
    state.party = true;
    renderPage();
    expect(document.querySelector("[data-job-proof-photos]")).toBeNull();
  });
});

describe("job page, poster side (boards 15, 168)", () => {
  it("says the money was paid at post and is held, counts applicants, and reviews them in Posted", () => {
    state.job = row({ customer_id: ME });
    state.party = true;
    state.applicants = { total: 3, pending: 2 };
    renderPage();
    // Owner 2026-11-01: no budget card; the amount and its word sit at the right of the header.
    expect(screen.queryByText("Your budget")).toBeNull();
    const money = document.querySelector("[data-poster-money]") as HTMLElement;
    expect(document.querySelector("[data-job-head]")?.contains(money)).toBe(true);
    expect(money.textContent).toContain("$");
    // Owner 11-01: "Remove paid Louisiana Helpr holds until job is done." A paid (escrow) job prints no money line.
    expect(document.body.textContent).not.toMatch(/holds it until the job is done/i);
    expect(document.body.textContent).not.toMatch(/Nothing is charged|take home|takes home|not charged/i);
    expect(screen.getByText("3 applicants")).toBeTruthy();
    // Owner pick 11-08 (item 3): the tracker draws Hired..Done; before a hire there is no bar, only the next-step line.
    expect(document.querySelector("[data-job-progress] [data-job-steps]")).toBeNull();
    // The next step (owner 11-01 12:05 PM): "Next: choose a Helpr · 2 applied".
    expect(document.querySelector("[data-next-step]")?.textContent).toBe("Next: choose a Helpr · 2 applied");
    fireEvent.click(screen.getByRole("button", { name: "See applicants (2)" }));
    expect(screen.getByTestId("where").textContent).toBe(`/posts?highlight=${row().id}&applicants=1`);
  });

  // Audit 2026-10-28 A2-C30: the poster's own open job with nobody applied said "Pick your Helpr".
  // Jobs audit 11-21 (S38): a "Waiting for Helprs to apply · Posted" card sat right above "No applicants yet", saying the
  // same thing; the paid job's "No applicants yet" card is the page's one status card now (no steps card, no share
  // icon beside its Copy link, L23).
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |   const cardIsStatus = noApplicantsCard && !noShowAt && !helprCancelled; |   const cardIsStatus = false;
  it("with no applicants yet: one 'No applicants yet' card, no 'Waiting for Helprs to apply' card above it, never 'Pick your Helpr'", () => {
    state.job = row({ customer_id: ME });
    state.party = true;
    state.applicants = { total: 0, pending: 0 };
    renderPage();
    expect(document.querySelectorAll("[data-no-applicants]")).toHaveLength(1);
    expect(document.querySelector("[data-job-steps]")).toBeNull();
    expect(screen.queryByText("Waiting for Helprs to apply")).toBeNull();
    expect(screen.queryByText("Pick your Helpr")).toBeNull();
    expect(screen.queryByRole("button", { name: /Share this job|Copy link to this job/ })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Share this job|Copy link to this job/ })).toHaveLength(1);
  });

  // Audit 2026-10-28 F4: with card_hold_at_post on, the card is charged at the hire, so a paid job's line
  // never says "when you posted"; a job whose card is only held says it is not charged yet.
  it("under the card hold: a paid job prints no 'holds it' line (owner 11-01), and a held card is not charged until the hire", () => {
    state.cardHold = true;
    state.job = row({ customer_id: ME, helper_id: "44444444-4444-4444-4444-444444444444", status: "in_progress", helper_confirmed_at: "2026-10-20T12:00:00Z" });
    state.party = true;
    const { unmount } = renderPage();
    expect(document.body.textContent).not.toMatch(/holds it until the job is done/i);
    expect(document.body.textContent).not.toContain("when you posted");
    unmount();
    state.job = row({ customer_id: ME, payment_status: "held" });
    renderPage();
    expect(screen.getByText("Your card isn't charged until you hire a Helpr.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Paid when you posted|You're charged when you post/);
  });

  it("an unpaid post says Helprs can't see it; an unverified money state prints nothing", () => {
    state.job = row({ customer_id: ME, payment_status: "abandoned" });
    state.party = true;
    const { unmount } = renderPage();
    expect(screen.getByText("Not posted yet. Pay to post it so Helprs can see it.")).toBeTruthy();
    // JOBS-9: not "Waiting for Helprs to apply", and the button goes somewhere, not to a list without this job.
    expect(screen.queryByText("Waiting for Helprs to apply")).toBeNull();
    // Area 03 H2: "Pay to post", never "Post this job again" on a job that reads open.
    expect(screen.getByRole("button", { name: "Pay to post" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Post this job again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Manage job" })).toBeNull();
    unmount();
    // payout_pending was this "unverified" example until F32 gave it its line (posterMoneyAfterRelease.test.tsx);
    // a state the card has no verified sentence for still prints nothing.
    state.job = row({ customer_id: ME, status: "completed", payment_status: "cancelling" });
    renderPage();
    expect(document.querySelector("[data-poster-money] p.mt-1\\.5")).toBeNull();
    expect(screen.getByLabelText(/^Job progress: all 6 steps done/)).toBeTruthy();
  });

  it("a cancelled job says so instead of drawing a tracker", () => {
    state.job = row({ customer_id: ME, status: "cancelled", payment_status: "refunded" });
    state.party = true;
    renderPage();
    // The one tracker (owner 2026-10-21): off the path it is the line alone, no step bar.
    expect(screen.getByText(/This job was cancelled/)).toBeTruthy();
    // The refund is said ONCE (lead 11-01, B107): on the tracker line, not again under the price.
    expect(screen.getByText(/Refund sent to your card/)).toBeTruthy();
    expect(screen.queryByText("Refunded to your card.")).toBeNull();
    // No misleading progress colour (lead review 2026-10-22): an all-grey bar that says Cancelled.
    expect(screen.getByLabelText(/^Job progress: Cancelled/).getAttribute("data-tone")).toBe("cancelled");
  });

  // Audit 11-10 W2 F291: the hired Helpr on a cancelled job had "Message <poster>" as the only big button; the job is
  // over for them, so a way to other work leads and Message stays beside it.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |     if (job.status === "cancelled") { |     if (false) {
  it("F291: the hired Helpr on a cancelled job: 'Find a job' leads (Browse), Message stays in the row", async () => {
    state.job = row({ customer_id: POSTER, helper_id: ME, status: "cancelled", payment_status: "refunded" });
    state.party = true;
    renderPage();
    await waitFor(() => expect(document.querySelector('[data-job-row="helpr"]')).toBeTruthy());
    const names = barNames(document.querySelector('[data-job-row="helpr"]') as HTMLElement);
    // The lead (green) sits on the right, so it reads last; Message is its outlined partner on the left.
    expect(names).toEqual(["Message them", "Find a job"]);
    fireEvent.click(screen.getByRole("button", { name: "Find a job" }));
    expect(screen.getByTestId("where").textContent).toBe("/browse");
  });
});

describe("job page, the poster confirms the arrival here (F14)", () => {
  // Audit 2026-10-28 (p4j-parr-card-375.png): the page's tracker said "Confirm they arrived" and the only button was
  // "Manage job"; the confirm lived on the Posted card. Now the page's button is the confirm, the card's own write.
  const arrived = () =>
    row({
      customer_id: ME, helper_id: POSTER, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z",
      helper_dayof_confirmed_at: "2026-10-27T12:00:00Z", poster_confirmed_at: "2026-10-27T12:00:00Z",
      helper_on_the_way_at: "2026-10-28T12:00:00Z", helper_arrived_at: "2026-10-28T12:30:00Z",
    });

  beforeEach(() => confirmArrivalMock.mockClear());

  it("offers Confirm arrival, never Manage job, and runs the card's own write", async () => {
    state.job = arrived();
    state.party = true;
    renderPage();
    expect(screen.getByLabelText(/^Job progress, step 4 of 6: Arrived, waiting on you\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Manage job" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirm they've arrived" }));
    // JOB-270: the page asks first, as the Posted card does (ArriveConfirm); nothing is written on the first tap.
    const ask = await screen.findByRole("button", { name: "Yes, they're here" });
    expect(confirmArrivalMock).not.toHaveBeenCalled();
    fireEvent.click(ask);
    await waitFor(() => expect(confirmArrivalMock).toHaveBeenCalledTimes(1));
    expect(confirmArrivalMock.mock.calls[0][0]).toMatchObject({ id: arrived().id, helper_id: POSTER });
    // Still on the job page: the catch-all route (any navigation) never rendered.
    expect(screen.queryByTestId("where")).toBeNull();
  });

  it("the page and the Posted card share ONE confirm-arrival write (src/lib/posterArrival.ts)", () => {
    const ROOT = path.resolve(__dirname, "../../../..");
    const files = execFileSync("git", ["ls-files", "src"], { cwd: ROOT, encoding: "utf8" })
      .split("\n").filter((f) => /\.(ts|tsx)$/.test(f) && !/\.(test|spec)\./.test(f) && !f.startsWith("src/test/"));
    expect(files.length).toBeGreaterThan(500);
    const writers = files.filter((f) => /\.update\(\{\s*poster_confirmed_arrival_at\b/.test(readFileSync(path.join(ROOT, f), "utf8")));
    expect(writers).toEqual(["src/lib/posterArrival.ts"]);
    const callers = files.filter((f) => /\bconfirmPosterArrival\(/.test(readFileSync(path.join(ROOT, f), "utf8")) && f !== "src/lib/posterArrival.ts");
    expect(callers.sort()).toEqual(["src/components/job-card/activityActions/useLifecycleHandlers.ts", "src/pages/jobs/jobPage/usePageConfirmArrival.ts"]);
  });

  // AUD31-77: marked done, the page said "Check the work and approve" over a lone "Manage job".
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |       : approveWait && !disputeOpen |       : false
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx | go: flows.approve, disabled: | go: () => navigate(`/posts?highlight=${id}&manage=1`), disabled:
  it("once the Helpr marked it done, the button is Approve and release: the card's own approve runs ON the page", () => {
    state.job = { ...arrived(), poster_confirmed_arrival_at: "2026-10-28T12:40:00Z", helper_completed_at: "2026-10-28T15:00:00Z" };
    state.party = true;
    renderPage();
    expect(screen.queryByRole("button", { name: "Manage job" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Approve and release" }));
    expect(flowCalls).toEqual(["approve"]);
    // No trip to the Posted card, no request left for it; the card's controls (its CompletionChoiceSheet) are mounted here.
    expect(screen.queryByTestId("where")).toBeNull();
    expect(faceRequests).toEqual([]);
    expect(screen.getByTestId("card-panel")).toBeTruthy();
  });

  // A3-8 (audit 11-01): at the approve step the poster's complaint is offered beside Approve, never only behind it.
  // Owner pick 11-08 (JP2): it is in the bar's "..." menu (`inMenu`), Approve still the lead; at other steps not at all.
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |   const notRight = approveWait && flows.ready && !disputeOpen ? flows.notRight : null; |   const notRight = null;
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |   const notRight = approveWait && flows.ready && !disputeOpen ? flows.notRight : null; |   const notRight = flows.ready && !disputeOpen ? flows.notRight : null;
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | label: NOT_RIGHT_LABEL, go: posterActions.notRight, inMenu: true | label: NOT_RIGHT_LABEL, go: posterActions.edit, inMenu: true
  it("A3-8: 'Something's not right' is one tap from Approve (in More options) and opens the fix form; not before the Helpr marks it done", async () => {
    state.job = { ...arrived(), poster_confirmed_arrival_at: "2026-10-28T12:40:00Z", helper_completed_at: "2026-10-28T15:00:00Z" };
    state.party = true;
    renderPage();
    // Approve keeps the lead (owner 12:49 PM), on the bar's right.
    const rowEl = await waitFor(() => document.querySelector('[data-job-row="poster"]') as HTMLElement);
    expect(barNames(rowEl).slice(-1)[0]).toBe("Approve and release");
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    const sheet = await screen.findByRole("dialog", { name: "More options" });
    const link = within(sheet).getByRole("button", { name: "Something's not right" });
    expect(link.getAttribute("data-row-action")).toBe("not-right");
    fireEvent.click(link);
    expect(flowCalls.filter((c) => c !== "options-list")).toEqual(["not-right"]);
    cleanup();
    flowCalls.length = 0;
    // Arrived, not marked done: there is nothing to approve, so no complaint either.
    state.job = { ...arrived(), poster_confirmed_arrival_at: "2026-10-28T12:40:00Z" };
    renderPage();
    await screen.findAllByRole("button");
    expect(pageActions()).not.toContain("Something's not right");
  });

  // LEAD-JOBPAGE-LAYOUT (owner 2026-10-31): no step due is the next useful thing, never "Manage job".
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |   const message = job.helper_id && HAS_HELPR.has(status) |   const message = false && HAS_HELPR.has(status)
  it("with nothing to confirm yet (on the way) the button is Message the Helpr, never Manage job", async () => {
    state.job = { ...arrived(), helper_arrived_at: null };
    state.party = true;
    renderPage();
    expect(screen.queryByRole("button", { name: "Confirm they've arrived" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Manage job" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Message Rhonda" }));
    expect(screen.getByTestId("where").textContent).toBe(`/messages?jobId=${arrived().id}&userId=${POSTER}`);
  });
});

// Owner 2026-11-01: the on-the-way line and where the Helpr is sit ABOVE the tracker; Message and the card's options
// share one row (none: Message alone; one: that action; two or more: More options); the Helpr's card sits above them.
// @mutate src/pages/jobs/jobPage/JobPage.tsx |           {isPoster && (!continueDay.row \|\| continueDay.row.status === "set") && !noShowLead && <OnTheWayNow job={dayJob} helperFirst={helperFirst} trackingStatus={trackingStatus} back={!!continueDay.row} />} |
// @mutate src/pages/jobs/jobPage/OnTheWayNow.tsx |   const mapped = p != null && (arrived ? p.status === "arrived" : p.status === "on_the_way") && |   const mapped = p != null &&
// @mutate src/pages/jobs/jobPage/JobPageActionRow.tsx |     : others === 1 | : others === -1
// @mutate src/pages/jobs/jobPage/posterPageActions.tsx |     const extras = [...(lead === msg ? [] : msg ? [msg] : []), ...pageExtras(), ...moreExtras]; |     const extras = [msg as RowAction, ...pageExtras(), ...moreExtras];
describe("job page, the poster's Helpr is on the way (owner 2026-11-01)", () => {
  const onTheWay = () => row({
    customer_id: ME, helper_id: POSTER, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z",
    helper_dayof_confirmed_at: "2026-10-27T12:00:00Z", poster_confirmed_at: "2026-10-27T12:00:00Z",
    helper_on_the_way_at: "2026-10-28T13:51:00Z", helper_arrived_at: null, latitude: 30.0, longitude: -91.8,
  });

  it("says who is on the way and since when (Louisiana time), above the tracker, which no longer repeats it", async () => {
    state.job = onTheWay();
    state.party = true;
    renderPage();
    const block = document.querySelector("[data-on-the-way]") as HTMLElement;
    await waitFor(() => expect(block.textContent).toContain("Rhonda is on the way · since Wed, Oct 28 at 8:51 AM"));
    expect(block.textContent).toContain("We'll ask you to confirm only if their phone can't show they're there.");
    const tracker = document.querySelector("[data-job-tracker]") as HTMLElement;
    expect(block.compareDocumentPosition(tracker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tracker.querySelector("[data-job-progress-next]")).toBeNull();
    // No position on the tracking row: no map and no empty box.
    expect(document.querySelector("[data-on-the-way-map]")).toBeNull();
  });

  it("with his position, a small map; once he has arrived, the on-the-way line gives way to the arrived one", async () => {
    state.position = { status: "on_the_way", latitude: 30.01, longitude: -91.81 };
    state.job = onTheWay();
    state.party = true;
    const { unmount } = renderPage();
    expect(await screen.findByLabelText("On the way")).toBeTruthy();
    await waitFor(() => expect(document.querySelector("[data-on-the-way-map]")).toBeTruthy());
    unmount();
    state.job = { ...onTheWay(), helper_arrived_at: "2026-10-28T14:20:00Z" };
    renderPage();
    expect(document.querySelector("[data-on-the-way]")).toBeNull();
    expect(document.querySelector("[data-arrived-now]")).toBeTruthy();
  });

  // Owner 2026-11-01 9:36 and 9:40 AM: at Arrived, "Rhonda arrived · 9:20 AM" and the Apple map with the job's pin and
  // where she tapped Arrived, above the tracker; no GPS text line. Gone once the work is under way.
  it("arrived: the time she tapped it and the map of where she was, above the tracker; no GPS line", async () => {
    state.position = { status: "arrived", latitude: 30.0001, longitude: -91.8001 };
    state.job = { ...onTheWay(), helper_arrived_at: "2026-10-28T14:20:00Z" };
    state.party = true;
    const { unmount } = renderPage();
    const block = await screen.findByLabelText("Arrived");
    // Audit 11-10 W2 F283: on any day but today the time carries its date (OnTheWayNow.onTheWaySince).
    await waitFor(() => expect(block.textContent).toContain("Rhonda arrived · Wed, Oct 28 at 9:20 AM"));
    expect(block.textContent).not.toMatch(/GPS|on the way/i);
    await waitFor(() => expect(block.querySelector("[data-on-the-way-map]")).toBeTruthy());
    const tracker = document.querySelector("[data-job-tracker]") as HTMLElement;
    expect(block.compareDocumentPosition(tracker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    // No position shared: the line alone, no empty map box.
    state.position = null;
    const second = renderPage();
    expect((await screen.findByLabelText("Arrived")).querySelector("[data-on-the-way-map]")).toBeNull();
    second.unmount();
    // The last point is still a driving one (not where he tapped Arrived): no map of a spot he wasn't at.
    state.position = { status: "on_the_way", latitude: 30.01, longitude: -91.81 };
    const third = renderPage();
    const stale = await screen.findByLabelText("Arrived");
    await new Promise((r) => setTimeout(r, 50));
    expect(stale.querySelector("[data-on-the-way-map]")).toBeNull();
    third.unmount();
    state.job = { ...onTheWay(), helper_arrived_at: "2026-10-28T14:20:00Z", poster_confirmed_working_at: "2026-10-28T14:30:00Z" };
    renderPage();
    expect(document.querySelector("[data-arrived-now]")).toBeNull();
  });

  // JWO-15 (12-28): with "Need to call it off?" there are two other actions, so both are in the menu (owner 11-01: a menu
  // holds two or more) and Message keeps the bar.
  it("one card action: it shares the menu with 'Need to call it off?'; the Helpr's card sits above the bar", async () => {
    state.moreCount = 1;
    state.job = onTheWay();
    state.party = true;
    renderPage();
    const actions = document.querySelector('[data-job-row="poster"]') as HTMLElement;
    expect(await within(actions).findByRole("button", { name: "Message Rhonda" })).toBeTruthy();
    expect(actions.querySelector("[data-row-one-action]")).toBeNull();
    expect(screen.getByRole("button", { name: "More options" })).toBeTruthy();
    // Message is in the row, not also the big button above it.
    expect(screen.getAllByRole("button", { name: "Message Rhonda" })).toHaveLength(1);
    const card = await screen.findByRole("region", { name: "Your Helpr" });
    expect(card.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // V-142: the card says who this is, in words on screen.
    expect(card.querySelector("[data-hired-helpr-heading]")?.textContent).toBe("Your Helpr");
  });

  // JWO-15 (12-28): Cancel vanished without a word once the Helpr set off. The menu says what to do, through the card's
  // own cancel check (cancelBlockedMessage); once they arrive it is gone.
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |     canCallOff && { key: "call-off" |     false && { key: "call-off"
  it("on the way: 'Need to call it off?' in the menu runs the card's cancel check, gone once they arrive; Message keeps the bar", async () => {
    state.moreCount = 0;
    state.job = onTheWay();
    state.party = true;
    flowCalls.length = 0;
    const way = renderPage();
    await screen.findByRole("button", { name: "Message Rhonda" });
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    fireEvent.click(await screen.findByRole("button", { name: "Need to call it off?" }));
    expect(flowCalls).toContain("cancel");
    way.unmount();
    state.job = { ...onTheWay(), helper_arrived_at: "2026-10-28T14:20:00Z", poster_confirmed_arrival_at: "2026-10-28T14:21:00Z", poster_confirmed_working_at: "2026-10-28T14:30:00Z" };
    const { unmount } = renderPage();
    await screen.findByRole("button", { name: "Message Rhonda" });
    expect(pageActions()).not.toContain("Need to call it off?");
    unmount();
    state.job = onTheWay();
    state.moreCount = 3;
    renderPage();
    const row2 = document.querySelector('[data-job-row="poster"]') as HTMLElement;
    await within(row2).findByRole("button", { name: "Message Rhonda" });
    // The green one on the RIGHT (owner 11-01 12:00 PM, app-wide).
    expect(barNames(row2)).toEqual(["More options", "Message Rhonda"]);
  });
});

describe("job page, the poster sees who they hired (AUD31-80)", () => {
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |             {isPoster && job.helper_id && !job.is_group_job && HAS_HELPR.has(job.status ?? "") && <HiredHelpr helprId={job.helper_id} />} |
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | {isPoster && job.helper_id && !job.is_group_job && HAS_HELPR.has(job.status ?? "") && | {isPoster && job.helper_id && !job.is_group_job &&
  // @mutate src/pages/jobs/jobPage/JobPageParts.tsx |       <DeclutterSellerCard sellerId={helprId} noun="Helpr" seeLabel={t("jobPage.seeHelpr")} /> |       <DeclutterSellerCard sellerId={helprId} noun="poster" seeLabel={t("jobPage.seeHelpr")} />
  const hired = () => row({ customer_id: ME, helper_id: POSTER, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z" });

  it("a hired job shows the Helpr's own person card, linked to their profile, beside Message <name>", async () => {
    state.job = hired();
    state.party = true;
    renderPage();
    const card = await screen.findByRole("link", { name: /^See the Helpr,\s*Rhonda/ });
    expect(card.getAttribute("href")).toBe(`/user/${POSTER}`);
    expect(screen.getByRole("region", { name: "Your Helpr" }).contains(card)).toBe(true);
    expect(screen.getByRole("button", { name: "Message Rhonda" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Posted by" })).toBeNull();
  });

  it("no card while the job is still open (nobody hired), nor for the Helpr's own view", () => {
    state.job = row({ customer_id: ME, helper_id: POSTER, status: "open" });
    state.party = true;
    const open = renderPage();
    expect(screen.queryByRole("region", { name: "Your Helpr" })).toBeNull();
    open.unmount();
    state.job = row({ customer_id: POSTER, helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z" });
    renderPage();
    expect(screen.queryByRole("region", { name: "Your Helpr" })).toBeNull();
  });
});

describe("job page, the hired Helpr", () => {
  it("sees the tracker with their next step and opens the job in Working; no address note", () => {
    state.job = row({ helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-20T12:00:00Z", poster_confirmed_arrival_at: "2026-10-21T12:00:00Z" });
    state.party = true;
    renderPage();
    expect(screen.getByLabelText(/^Job progress, step 5 of 6: Working, waiting on you\./)).toBeTruthy();
    expect(screen.getByText("Next: mark it done when you finish")).toBeTruthy();
    expect(screen.queryByText("You'll get the street address after you accept the job.")).toBeNull();
    // Fix queue 1203 FTU-0514: with Directions also on offer, Open in Jobs may sit in More options (one tap either way).
    pressAction("Open in Jobs");
    // F10: Working's own card for THIS job, in its bucket and opened (`?job=`; `?highlight=` there is an application id).
    expect(screen.getByTestId("where").textContent).toBe(`/jobs?tab=working&job=${row().id}&open=1`);
  });

  // Polish audit 11-27 #112: waiting for the poster's approval, the Helpr's page offered "Open in Jobs" as the second
  // sticky button though the page IS the job (back covers it). Now Message is the only other action; no "Open in Jobs"
  // in the bar or in More options.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | const waitingApproval = !!job.helper_completed_at && !job.poster_completed_at && !disputed; | const waitingApproval = false;
  it("waiting for approval: no Open in Jobs anywhere, Message stays (#112)", async () => {
    state.job = row({ customer_id: POSTER, helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-20T12:00:00Z",
      poster_confirmed_arrival_at: "2026-10-21T12:00:00Z", helper_completed_at: new Date().toISOString() });
    state.party = true;
    renderPage();
    await waitFor(() => expect(document.querySelector("[data-job-row]")).toBeTruthy());
    const labels = [...document.querySelectorAll("button")].map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim());
    expect(labels.some((l) => /^Message /.test(l))).toBe(true);
    expect(labels).not.toContain("Open in Jobs");
    const more = screen.queryByRole("button", { name: "More options" });
    if (more) {
      fireEvent.click(more);
      const list = await screen.findByRole("dialog", { name: "More options" });
      expect(within(list).queryByRole("button", { name: "Open in Jobs" })).toBeNull();
    }
  });

  // F26 (audit 2026-10-28, p4j-hired-hallie-p1-375.png): the hired Helpr's page had no address, no Message and no
  // next action, only "Open in working". Now: the street address, the Working card's own next-step button, Message.
  const TOMORROW = jobLocalDateISO(1);
  const booked = () => row({ helper_id: ME, status: "accepted", helper_confirmed_at: "2026-10-27T12:00:00Z", date_needed: TOMORROW, start_time: "09:00" });

  // JA-20 / JA-25 (audit 11-01): the address opens Maps; a cancelled job's Helpr no longer sees it.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |             {streetOpen && job.location && job.status !== "cancelled" ? ( |             {streetOpen && job.location ? (
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | <a href={mapsSearchUrl(job.location)} target="_blank" | <a target="_blank"
  it("the hired Helpr's address opens Maps, and is gone once the job is cancelled", () => {
    state.job = booked();
    state.party = true;
    const { unmount } = renderPage();
    const link = document.querySelector("[data-job-address] a") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("https://maps.apple.com/?q=123%20Main%20St%2C%20Delcambre%2C%20LA%2070528");
    unmount();
    state.job = { ...booked(), status: "cancelled" };
    renderPage();
    expect(document.querySelector("[data-job-address]")).toBeNull();
  });

  it("shows the street address, the day-before confirm as the button, and Message", () => {
    state.job = booked();
    state.party = true;
    renderPage();
    expectAddressRow();
    // The Working card's own face for this state (helperFaceAction: confirm_day).
    fireEvent.click(screen.getByRole("button", { name: "Confirm you'll be at the job" }));
    expect(faceRequests).toEqual([[row().id, "confirm"]]);
    expect(screen.getByTestId("where").textContent).toBe(`/jobs?tab=working&job=${row().id}&open=1`);
  });

  it("Message opens the thread with the poster", async () => {
    state.job = booked();
    state.party = true;
    renderPage();
    // The step leads. JOB-210: with Ask for a new date or time and Cancel job on the page too, there are 3+ other
    // actions, so Message takes the one secondary slot beside the step and the rest sit behind More options
    // (moreOptionsHoldsTwo, the poster's [Message | More options] rule).
    await screen.findByRole("button", { name: "Confirm you'll be at the job" });
    const message = await screen.findByRole("button", { name: "Message Rhonda" });
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    const menu = document.querySelector("[data-row-options]") as HTMLElement;
    expect(within(menu).queryByRole("button", { name: "Message Rhonda" })).toBeNull();
    expect(await within(menu).findByRole("button", { name: "Ask for a new date or time" })).toBeTruthy();
    expect(within(menu).getByRole("button", { name: "Cancel job" })).toBeTruthy();
    fireEvent.click(message);
    expect(screen.getByTestId("where").textContent).toBe(`/messages?jobId=${row().id}&userId=${POSTER}`);
  });

  it("reads the photos and the tracking row like the Working card: both photos and started = Mark it done", () => {
    state.job = row({
      helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z", helper_dayof_confirmed_at: "2026-10-27T12:00:00Z",
      poster_confirmed_at: "2026-10-27T12:00:00Z", helper_on_the_way_at: "2026-10-28T12:00:00Z", helper_arrived_at: "2026-10-28T12:30:00Z",
      helper_arrival_verified_at: "2026-10-28T12:30:00Z", poster_confirmed_arrival_at: "2026-10-28T12:35:00Z",
      require_photo_proof: true, proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"],
    });
    state.party = true;
    state.tracking = "working";
    renderPage();
    expect(document.body.textContent).not.toMatch(/before photo/i);
    expect(screen.getByRole("button", { name: "Mark it done" })).toBeTruthy();
  });

  it("a Have a Helpr list it job says when it is done (sent for approval) beside Mark it done; other jobs don't", () => {
    const working = {
      helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z", helper_dayof_confirmed_at: "2026-10-27T12:00:00Z",
      poster_confirmed_at: "2026-10-27T12:00:00Z", helper_on_the_way_at: "2026-10-28T12:00:00Z", helper_arrived_at: "2026-10-28T12:30:00Z",
      helper_arrival_verified_at: "2026-10-28T12:30:00Z", poster_confirmed_arrival_at: "2026-10-28T12:35:00Z",
      require_photo_proof: true, proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"],
    };
    state.job = row({ ...working, category: "declutter_help" });
    state.party = true;
    state.tracking = "working";
    const { unmount } = renderPage();
    expect(screen.getByRole("button", { name: "Mark it done" })).toBeTruthy();
    expect(screen.getByText("Mark it done once you've sent the listings to the seller for approval.")).toBeTruthy();
    unmount();
    state.job = row({ ...working, category: "yard_work" });
    renderPage();
    expect(document.querySelector("[data-sell-for-me-done-note]")).toBeNull();
  });

  it("10 minutes after arriving, Mark it done is greyed with the Working card's sentence; at 30 it is live", () => {
    const stamps = {
      helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z", helper_dayof_confirmed_at: "2026-10-27T12:00:00Z",
      poster_confirmed_at: "2026-10-27T12:00:00Z", helper_on_the_way_at: "2026-10-28T12:00:00Z", poster_confirmed_arrival_at: "2026-10-28T12:30:00Z",
      require_photo_proof: true, proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"],
    };
    state.job = row({ ...stamps, helper_arrived_at: new Date(Date.now() - 10 * 60_000).toISOString() });
    state.party = true;
    state.tracking = "working";
    const { unmount } = renderPage();
    expect((screen.getByRole("button", { name: "Mark it done" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("You can mark it done 30 minutes after you arrived (20 min left).")).toBeTruthy();
    unmount();

    state.job = row({ ...stamps, helper_arrived_at: new Date(Date.now() - 31 * 60_000).toISOString() });
    renderPage();
    expect((screen.getByRole("button", { name: "Mark it done" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/^Available in/)).toBeNull();
  });

  it("the tracker reads the tracking row: before photo taken, not started, arrival not yet confirmed", () => {
    state.job = row({
      helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z", helper_dayof_confirmed_at: "2026-10-27T12:00:00Z",
      poster_confirmed_at: "2026-10-27T12:00:00Z", helper_on_the_way_at: "2026-10-28T12:00:00Z", helper_arrived_at: "2026-10-28T12:30:00Z",
      require_photo_proof: true, proof_before_urls: ["b.jpg"], proof_after_urls: [],
    });
    state.party = true;
    state.tracking = "arrived";
    renderPage();
    const tracker = document.querySelector("[data-job-tracker]")?.textContent ?? "";
    // Without the tracking row the line guessed "working" and said to mark it done.
    expect(tracker).not.toMatch(/mark it done/i);
    expect(screen.queryByRole("button", { name: "Mark it done" })).toBeNull();
  });

  it("still asks for the before photo while it is owed", () => {
    state.job = row({
      helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z", helper_dayof_confirmed_at: "2026-10-27T12:00:00Z",
      poster_confirmed_at: "2026-10-27T12:00:00Z", helper_on_the_way_at: "2026-10-28T12:00:00Z", helper_arrived_at: "2026-10-28T12:30:00Z",
      helper_arrival_verified_at: "2026-10-28T12:30:00Z", require_photo_proof: true, proof_before_urls: [], proof_after_urls: [],
    });
    state.party = true;
    state.tracking = "arrived";
    renderPage();
    expect(screen.getByRole("button", { name: "Take the before photo" })).toBeTruthy();
  });

  it("an offered Helpr's See the offer opens that offer's card on Working", () => {
    state.job = row({ helper_id: ME, status: "accepted", helper_confirmed_at: null });
    state.party = true;
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "See the offer" }));
    expect(screen.getByTestId("where").textContent).toBe(`/jobs?tab=working&job=${row().id}&open=1`);
  });
});

// CMP-4 (lead 2026-11-01): the booked Helpr's job page showed only "See the offer"; the instant booking card (Confirm,
// Decline, the 2-hour countdown) was on the Working offer card alone. The page now shows the same card, and no
// "See the offer" or "offered you this job" beside it. The card's own answers are src/test/instantBookScreens.test.tsx.
describe("job page, the booked Helpr's instant booking (CMP-4)", () => {
  const openOffer = () => row({ status: "open", payment_status: "held", direct_offer_status: "pending" });

  it("inside the 2 hours: the card with its countdown, Confirm and Decline, and no See the offer", async () => {
    state.job = openOffer();
    state.party = true;
    state.offeredToMe = true;
    state.instantUntil = new Date(Date.now() + 102 * 60_000 + 30_000).toISOString();
    renderPage();
    await waitFor(() => expect(document.querySelector("[data-instant-booking]")).not.toBeNull()); // its code comes with the booking (jobPageLater.tsx)
    const card = document.querySelector(`[data-instant-booking="${row().id}"]`) as HTMLElement | null;
    expect(card).not.toBeNull();
    expect(card!.closest("[data-job-card]")).not.toBeNull();
    expect(within(card!).getByText("1 h 42 min left to decline")).toBeTruthy();
    expect(within(card!).getByText(/You were booked for .Pressure wash driveway./)).toBeTruthy();
    expect(within(card!).getByRole("button", { name: "Confirm" })).toBeTruthy();
    expect(within(card!).getByRole("button", { name: "Decline" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "See the offer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Apply now" })).toBeNull();
    expect(document.querySelector("[data-viewer-status]")).toBeNull();
    expect(screen.queryByText("You'll get the street address after you accept the job.")).toBeNull();
  });

  // B80 / B111: after the Helpr answers, the pending-offer row is gone (offeredToMe false, so the viewer is no longer
  // "see_offer") while the page keeps the booking card on screen (useMyInstantBooking's latch). Only !instantUntil
  // keeps the "shared once you're offered" line from sitting beside "You're booked": the case that line guards.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | {!isPoster && !isHired && !closedToMe && !instantUntil && viewer.action.kind !== "see_offer" && <p | {!isPoster && !isHired && !closedToMe && viewer.action.kind !== "see_offer" && <p
  it("after the answer (the offer row gone, the card kept): no 'street address is shared' line beside it", async () => {
    state.job = row({ status: "open", payment_status: "held", direct_offer_status: null });
    state.party = true;
    state.offeredToMe = false;
    state.instantUntil = new Date(Date.now() + 60 * 60_000).toISOString();
    renderPage();
    await waitFor(() => expect(document.querySelector("[data-instant-booking]")).not.toBeNull()); // its code comes with the booking (jobPageLater.tsx)
    expect(document.querySelector(`[data-instant-booking="${row().id}"]`)).not.toBeNull();
    expect(screen.queryByText("You'll get the street address after you accept the job.")).toBeNull();
  });

  it("past the 2 hours: the card says they're booked, with no buttons", async () => {
    state.job = openOffer();
    state.party = true;
    state.offeredToMe = true;
    state.instantUntil = new Date(Date.now() - 60_000).toISOString();
    renderPage();
    await waitFor(() => expect(document.querySelector("[data-instant-booking]")).not.toBeNull()); // its code comes with the booking (jobPageLater.tsx)
    const card = document.querySelector(`[data-instant-booking="${row().id}"]`) as HTMLElement;
    expect(within(card).getByText("The 2 hours to decline have ended, so you're booked.")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Decline" })).toBeNull();
  });

  it("a plain direct offer on an open job (no decline window): See the offer and 'offered you', no card", () => {
    state.job = openOffer();
    state.party = true;
    state.offeredToMe = true;
    renderPage();
    expect(document.querySelector("[data-instant-booking]")).toBeNull();
    expect(screen.getByRole("button", { name: "See the offer" })).toBeTruthy();
    expect(document.querySelector("[data-viewer-status]")?.textContent).toMatch(/offered you this job$/);
  });

  it("no instant booking: no card, and the page is as before", () => {
    state.job = row({ helper_id: ME, status: "accepted", helper_confirmed_at: null });
    state.party = true;
    renderPage();
    expect(document.querySelector("[data-instant-booking]")).toBeNull();
    expect(screen.getByRole("button", { name: "See the offer" })).toBeTruthy();
  });

  it("the poster never sees the Helpr's card", () => {
    state.job = row({ customer_id: ME, status: "open", payment_status: "held", direct_offer_status: "pending" });
    state.instantUntil = new Date(Date.now() + 60 * 60_000).toISOString();
    renderPage();
    expect(document.querySelector("[data-instant-booking]")).toBeNull();
  });
});

// Audit 2026-10-28 F7: the offer card in Working printed the street while the job page said only the
// city. Owner rule 2026-11-20 (replacing 08-31's "at the offer"): the street goes out once the Helpr ACCEPTS, and
// the server masks it to the town before then. FTU-1450: the offered Helpr reads the town and "Street address
// after you accept"; a Helpr who only applied sees the city and the line saying when.
// @mutate src/pages/jobs/jobPage/JobPage.tsx |   const streetOpen = isHired && (onCrew ? crewConfirmed : !!job.helper_confirmed_at); |   const streetOpen = isHired;
describe("job page, the street address follows the Working card", () => {
  it("FTU-1450: the offered Helpr sees the town and when the street comes, never an Address row", async () => {
    state.job = row({ helper_id: ME, status: "accepted", helper_confirmed_at: null });
    state.party = true;
    renderPage();
    // JA-16 (audit 11-01): said once, by the tracker, never again as a bold status line under it.
    // @mutate src/pages/jobs/jobPage/viewerState.ts |     return { action: { kind: "see_offer" }, status: null }; |     return { action: { kind: "see_offer" }, status: "Lexi offered you this job" };
    expect(document.querySelector("[data-viewer-status]")).toBeNull();
    // Q2601: the tracker says it as the step ("accept or decline Rhonda's offer"), once.
    await waitFor(() => expect(document.body.textContent!.match(/accept or decline Rhonda's offer/g)?.length).toBe(1));
    expect(document.body.textContent).not.toMatch(/offered you this job/);
    expect(document.querySelector("[data-job-address]")).toBeNull();
    const where = document.querySelector("[data-job-town]");
    expect(factLabel(where)).toBe("Where");
    expect(where?.textContent).toBe("DelcambreStreet address after you accept");
    expect(where?.textContent).not.toContain("123 Main St");
    expect(screen.queryByText("You'll get the street address after you accept the job.")).toBeNull();
  });

  it("V-143: once work has started the When row reads Scheduled for (an early finish is a fact, not an error)", () => {
    state.job = row({ helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-20T12:00:00Z" });
    state.party = true;
    renderPage();
    expect(factLabel(document.querySelector("[data-job-meta]"))).toBe("Scheduled for");
  });

  it("the hired, working Helpr sees the street too", () => {
    state.job = row({ helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-20T12:00:00Z" });
    state.party = true;
    renderPage();
    expect(document.querySelector("[data-job-address]")?.textContent).toContain("123 Main St");
    expect(document.querySelector("[data-job-meta]")?.textContent).not.toContain("123 Main St");
  });

  it("an applicant sees the city only, with the line saying the street comes with an offer", async () => {
    state.job = row();
    state.myApplication = { status: "pending", closed_reason: null };
    renderPage();
    await screen.findByText("You applied · Waiting on Rhonda");
    expectWhenWhere(true);
    expect(screen.getByText("You'll get the street address after you accept the job.")).toBeTruthy();
  });

  it("the poster's page is unchanged (the city in the meta line)", () => {
    state.job = row({ customer_id: ME });
    state.party = true;
    renderPage();
    expectWhenWhere(true);
  });

  // Owner 11-01 kept the category on its own line; owner pick 11-08 (JP1) moved the day, time and town out of a muted
  // line of dots into label/value facts rows under it (When / Where), poster and Helpr alike.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |             {when && <FactRow label={t(WHEN_IS_PLAN_STATUSES.has(job.status ?? "") ? "jobPage.scheduledRow" : "jobPage.whenRow")} data-job-meta="">{when}</FactRow>} |             {false && <FactRow label={t(WHEN_IS_PLAN_STATUSES.has(job.status ?? "") ? "jobPage.scheduledRow" : "jobPage.whenRow")} data-job-meta="">{when}</FactRow>}
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |               <p data-job-category="" className="text-ds-14 font-semibold text-primary">{eyebrow}</p> |               <p data-job-category="" className="text-ds-14 font-semibold text-primary">{eyebrow}{when ? ` · ${when}` : ""}</p>
  it("the head: the category alone on its line, then the When and Where rows (poster and Helpr)", () => {
    for (const job of [row({ customer_id: ME }), row({ helper_id: ME, status: "accepted", helper_confirmed_at: null, date_needed: DAY })]) {
      state.job = job;
      state.party = true;
      const { unmount } = renderPage();
      const head = document.querySelector("[data-job-head]") as HTMLElement;
      const cat = head.querySelector("[data-job-category]")!;
      expect(cat.textContent).not.toContain("9:00 AM");
      const facts = head.querySelector("[data-job-facts]")!;
      expect(facts).toBeTruthy();
      expect(cat.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(facts.querySelector("[data-job-meta]")?.textContent).toBe(`${formatJobDate(DAY)} · 9:00 AM`);
      expect([...facts.querySelectorAll("dt")].map((d) => d.textContent)[0]).toBe("When");
      unmount();
    }
  });
});

describe("/jobs/:id for a signed-in member", () => {
  it("renders the job page instead of redirecting to /home?quickApply", async () => {
    state.job = row();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/jobs/${row().id}`]}>
          <Routes>
            <Route path="/jobs/:id" element={<JobDetail />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("button", { name: "Apply now" })).toBeTruthy();
    expect(screen.queryByTestId("where")).toBeNull();
  });
});

describe("board 57: the poster's open job with no applicants", () => {
  beforeEach(() => { state.party = false; state.applicants = { total: 0, pending: 0 }; state.reach = null; state.near = null; });

  // @mutate src/pages/jobs/jobPage/NoApplicantsYet.tsx | near !== null ? t("jobPage.sentToNear", { n: reach, near }) | false ? ""
  it("GRO-03: says how many of them are within 30 miles, when that is known", async () => {
    state.job = row({ customer_id: ME });
    state.reach = 217;
    state.near = 1;
    renderPage();
    expect(await screen.findByText(/^Sent to 217 Helprs so far\. Within 30 miles: 1\. We'll tell you when someone applies\.$/)).toBeTruthy();
  });

  // Board 184: with the reach known and above 0, the page says how many were already told (a floor).
  it("board 184: 'Sent to N Helprs so far.' when the alerts went out; nothing new at 0 or unknown", async () => {
    state.job = row({ customer_id: ME });
    state.reach = 14;
    renderPage();
    expect(await screen.findByText(/^Sent to 14 Helprs so far\. We'll tell you when someone applies\.$/)).toBeTruthy();
  });

  it("board 184: a reach of 0 keeps the plain line (a fresh post has not been sent yet)", async () => {
    state.job = row({ customer_id: ME });
    state.reach = 0;
    renderPage();
    expect(await screen.findByText(/It's out to Helprs near Delcambre\./)).toBeTruthy();
    expect(screen.queryByText(/Sent to/)).toBeNull();
  });

  // Audit 11-21 (High): "Add a photo" and "Change the price" both opened EditJobDialog, which has no photo field and
  // locks a paid price, so both led nowhere. Every row on the card must do the thing it names, never open the edit.
  // @mutate src/pages/jobs/jobPage/NoApplicantsYet.tsx | go: () => photoInput.current?.click() } | go: () => {} }
  // @mutate src/pages/jobs/jobPage/NoApplicantsYet.tsx |             if (files.length) void photos.add(files); |             void files;
  it("a paid, open job nobody applied to says so, and every row does what it names (no dead edit, no price row)", async () => {
    state.job = row({ customer_id: ME });
    addPhotosCalls.length = 0;
    flowCalls.length = 0;
    renderPage();
    const card = (await screen.findByRole("heading", { name: "No applicants yet" })).closest("section") as HTMLElement;
    expect(screen.getByText(/It's out to Helprs near Delcambre\./)).toBeTruthy();
    expect(screen.queryByText(/quotes/i)).toBeNull();
    expect(within(card).queryByRole("button", { name: /price/i }), "a paid price cannot change: no row may offer it").toBeNull();
    // Inventory floor: the card has its rows (share + add a photo), and none of them opens the edit dialog.
    const rows = within(card).getAllByRole("button");
    expect(rows.length).toBeGreaterThan(1);
    const input = within(card).getByTestId("no-applicants-photo-input") as HTMLInputElement;
    expect(input.type).toBe("file");
    expect(input.accept).toContain("image/jpeg");
    let picked = 0;
    input.addEventListener("click", (e) => { picked++; e.preventDefault(); });
    fireEvent.click(within(card).getByRole("button", { name: /Add a photo/ }));
    expect(picked, "Add a photo did not open the photo picker").toBe(1);
    const file = new File(["x"], "porch.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(addPhotosCalls.map((c) => c.map((f) => f.name))).toEqual([["porch.jpg"]]);
    expect(flowCalls, "a no-applicants row opened the edit dialog, which can't add photos or change a paid price").toEqual([]);
  });

  // Audit 11-21 (G5): with the applicants read failing, the page said "Pick your Helpr" with no list, error or retry.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |           {isPoster && open && applicants.isError && ( |           {false && (
  it("a failed applicants read says so with Try again, never 'No applicants yet'", async () => {
    state.job = row({ customer_id: ME });
    state.applicantsError = true;
    applicantsRefetch.mockClear();
    try {
      renderPage();
      expect(await screen.findByText("We couldn't load your applicants")).toBeTruthy();
      expect(screen.queryByRole("heading", { name: "No applicants yet" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /try again/i }));
      expect(applicantsRefetch).toHaveBeenCalled();
    } finally {
      state.applicantsError = false;
    }
  });

  it("an unpaid post, a post with a photo, or one with applicants does not claim it", async () => {
    state.job = row({ customer_id: ME, payment_status: "unpaid" });
    const { unmount } = renderPage();
    expect(await screen.findByText(/Not posted yet\. Pay to post it/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "No applicants yet" })).toBeNull();
    unmount();
    state.job = row({ customer_id: ME, photos: ["a.jpg"] });
    const r2 = renderPage();
    expect(await screen.findByRole("heading", { name: "No applicants yet" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add a photo/ })).toBeNull();
    r2.unmount();
    state.applicants = { total: 2, pending: 2 };
    state.job = row({ customer_id: ME });
    renderPage();
    expect(await screen.findByText("2 applicants")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "No applicants yet" })).toBeNull();
  });
});

// Audit 2026-10-28 A2-B8: a crew job's helper_id is null, so a member on its roster (group_job_helpers) read as
// "not hired": "This job is no longer available" and the city only. The roster read (useJobPage onCrew) makes them hired.
describe("a crew member's own job page (A2-B8)", () => {
  it("shows the street, the Working card and the tracker, never 'no longer available'", async () => {
    state.job = row({ status: "in_progress", is_group_job: true, helpers_needed: 3, helper_id: null, location: "4412 Highland Rd, Baton Rouge, LA 70808" });
    state.party = true;
    state.myApplication = { status: "accepted", closed_reason: null };
    state.onCrew = true;
    state.crewConfirmed = true; // FTU-1450: the street once the seat is confirmed (owner 11-20)
    renderPage();
    // JA-18: "Open your crew card" (JOB-515, was "See your crew steps") opens the Working card, so no "Open in working" beside it.
    expect(await screen.findByRole("button", { name: "Open your crew card" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open in Jobs" })).toBeNull();
    expect(screen.queryByText("This job is no longer available")).toBeNull();
    expect(document.querySelector("[data-job-address]")?.textContent).toContain("4412 Highland Rd");
    expect(screen.queryByText(/street address is shared once/)).toBeNull();
    expect(document.querySelector("[data-job-tracker]")).not.toBeNull();
  });

  // JOBS-27 (Jobs audit 10-30, h6-crew): the member's page offered only a generic "Manage job"; their steps are on
  // the crew roster in the Working card, so the button names them and opens that card.
  // @mutate src/pages/jobs/jobPage/hiredHelprFace.ts | ?? { ...face, label: wordInLang("jw.crewOpenCard", "Open your crew card") }; | ?? face;
  it("names the crew steps as the button, not a generic Manage job, and opens the Working card", async () => {
    state.job = row({ status: "in_progress", is_group_job: true, helpers_needed: 3, helper_id: null, location: "4412 Highland Rd, Baton Rouge, LA 70808" });
    state.party = true;
    state.myApplication = { status: "accepted", closed_reason: null };
    state.onCrew = true;
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Open your crew card" }));
    expect(screen.queryByRole("button", { name: "Manage job" })).toBeNull();
    expect(screen.getByTestId("where").textContent).toBe(`/jobs?tab=working&job=${row().id}&open=1`);
  });

  // JA-33 (audit 11-01): a member already on the roster, spot confirmed, read "Dana offered you this job" (your move).
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | crewMember={!isPoster && onCrew ? { confirmed: crewConfirmed } : undefined} | crewMember={undefined}
  // @mutate src/components/tracker/jobProgressState.ts |   if (o.viewer === "helpr" && o.crewMember && job.is_group_job === true | if (false && job.is_group_job === true
  it("a crew member's tracker follows their own spot: confirmed, or theirs to confirm", async () => {
    state.job = row({ status: "accepted", is_group_job: true, helpers_needed: 2, helper_id: null });
    state.party = true;
    state.myApplication = { status: "accepted", closed_reason: null };
    state.onCrew = true;
    state.crewConfirmed = true;
    const { unmount } = renderPage();
    const tracker = () => document.querySelector("[data-job-tracker]")?.textContent ?? "";
    await waitFor(() => expect(tracker()).toContain("You're on the crew. Your spot is confirmed"));
    expect(tracker()).not.toMatch(/offered you this job/);
    unmount();
    state.crewConfirmed = false;
    renderPage();
    await waitFor(() => expect(tracker()).toContain("Next: confirm your spot on the crew"));
  });

  // A3-33 (audit 11-01): the member's page says THEIR step, read off their own roster row.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |               : !isPoster && onCrew ? crewMemberLine( |               : false ? crewMemberLine(
  it("A3-33: a crew member's page reads their own step from their roster row", async () => {
    state.job = row({ status: "in_progress", is_group_job: true, helpers_needed: 2, helper_id: null });
    state.party = true;
    state.myApplication = { status: "accepted", closed_reason: null };
    state.onCrew = true;
    state.crewConfirmed = true;
    state.crewSlot = { helper_confirmed_at: "t", helper_on_the_way_at: "t", helper_arrived_at: "t", poster_confirmed_arrival_at: null, helper_completed_at: null };
    renderPage();
    const line = () => document.querySelector("[data-next-step]")?.textContent ?? "";
    await waitFor(() => expect(line()).toMatch(/^Waiting on .+ to confirm you arrived$/));
    expect(line()).not.toMatch(/Your spot is confirmed/);
  });

  // A3-33 (audit 11-01): working, the member's page said "Next: finish and mark it done" but its only button was "See
  // your crew steps". Their own step is the button now; it opens the Working card, which takes it (crewMemberFace).
  // @mutate src/pages/jobs/jobPage/hiredHelprFace.ts |     return crewMemberFace(job.id, o.crewSlot, job, o.open) ?? { ...face, label: wordInLang("jw.crewOpenCard", "Open your crew card") }; |     return { ...face, label: wordInLang("jw.crewOpenCard", "Open your crew card") };
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | review: () => setReviewOpen(true), crewSlot: crewSlot.data, application: myApplication.data, | review: () => setReviewOpen(true), application: myApplication.data,
  it("A3-33: a working crew member's button is 'Mark my part done', not 'See your crew steps'", async () => {
    state.job = row({ status: "in_progress", is_group_job: true, helpers_needed: 2, helper_id: null });
    state.party = true;
    state.myApplication = { status: "accepted", closed_reason: null };
    state.onCrew = true;
    state.crewConfirmed = true;
    const long = new Date(Date.now() - 3 * 3600_000).toISOString();
    state.crewSlot = {
      helper_confirmed_at: long, helper_on_the_way_at: long, helper_arrived_at: long, poster_confirmed_arrival_at: long,
      poster_confirmed_working_at: long, helper_completed_at: null, proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"],
    };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Mark my part done" }));
    expect(screen.queryByRole("button", { name: "See your crew steps" })).toBeNull();
    expect(screen.getByTestId("where").textContent).toBe(`/jobs?tab=working&job=${row().id}&open=1`);
  });

  it("an applicant NOT on the crew still reads as closed out", async () => {
    state.job = row({ status: "in_progress", is_group_job: true, helpers_needed: 3, helper_id: null, location: null });
    state.party = false;
    state.myApplication = { status: "rejected", closed_reason: null };
    renderPage();
    expect(await screen.findByText("Not picked this time")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open in Jobs" })).toBeNull();
  });
});

// LEAD-JOBPAGE-LAYOUT (owner 2026-10-31): ONE screen in the owner's order. The top bar is the back arrow with the
// job's title; then the price, the description, the tracker with the step needed now as the big button; the Helpr
// Guarantee at the very bottom. "Get help now" is off the page (help is the header icon). On a phone the column boxes
// are `contents`, so each part's `order-N` places it in the one stack (jsdom draws no layout: the classes are read).
// Layout V2 (owner 11-01): the order is the DOM's own now (no `order-N`), read by "job page layout V2" below.
// @mutate src/pages/jobs/jobPage/JobPage.tsx | <div data-job-details="" className="space-y-4 lg:col-start-1"> | <div data-job-details="" className="space-y-4">
// @mutate src/pages/jobs/jobPage/JobPage.tsx | <section aria-label={t("jobPage.summary")} data-job-head="" | <section aria-label={t("jobPage.summary")} data-job-head-gone=""
// @mutate src/pages/jobs/jobPage/JobPage.tsx | <div id="guarantee" data-job-guarantee="" className="empty:hidden"> | <div id="guarantee" data-job-guarantee-gone="" className="empty:hidden">
// @mutate src/pages/jobs/jobPage/posterPageActions.tsx |     posterWait === "confirm_still_on" |     false
// @mutate src/pages/jobs/jobPage/JobPage.tsx |       backTo={isPoster ? "/posts" : "/jobs"}\n      titleActions | backTo={isPoster ? "/posts" : "/jobs"}\n      phoneHidesTitle\n      titleActions
describe("job page, one screen in the owner's order (LEAD-JOBPAGE-LAYOUT)", () => {
  it("the title shows in the top bar beside the back arrow on a phone (no phoneHidesTitle), and no Get help now", () => {
    state.job = row({ customer_id: ME, helper_id: POSTER, status: "accepted", helper_confirmed_at: "2026-10-27T12:00:00Z" });
    state.party = true;
    renderPage();
    const src = readFileSync(path.resolve(__dirname, "JobPage.tsx"), "utf8");
    const call = src.slice(src.indexOf("<AppPage\n      title={job.title}"), src.indexOf(">", src.indexOf("<AppPage\n      title={job.title}") + 30));
    expect(call.length).toBeGreaterThan(20);
    expect(call).not.toMatch(/phoneHidesTitle/);
    expect(screen.queryByRole("button", { name: "Get help now" })).toBeNull();
  });

  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |       ? { label: tr("jp.confirmStillOn"), go: () => setConfirmAsk((n) => n + 1) } |       ? { label: tr("jp.confirmStillOn"), go: flows.approve }
  // @mutate src/components/posterConfirmWarning.ts |   if (!isOwner) { |   if (true) {
  // @mutate src/components/posterConfirmWarning.ts |   return helperConfirmedAt\n    ? | return !helperConfirmedAt\n    ?
  // @mutate src/components/JobConfirmation.tsx |     if (owed && (openNow \|\| takeFaceAction(jobId, "confirm"))) setShowConfirmDialog(true); |     if (owed && takeFaceAction(jobId, "confirm")) setShowConfirmDialog(true);
  it("the poster's day-before step is the big button: Confirm it's still on opens its confirm sheet ON the page", async () => {
    state.job = row({
      customer_id: ME, helper_id: POSTER, status: "accepted", helper_confirmed_at: "2026-10-27T12:00:00Z",
      poster_confirmed_at: null, date_needed: jobLocalDateISO(1), start_time: "00:30",
    });
    state.party = true;
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Confirm it's still on" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Confirm the job is still on")).toBeTruthy();
    expect(within(sheet).getByText("Pressure wash driveway")).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Yes, it's still on" })).toBeTruthy();
    // LEAD-CONFIRM-WORDS (owner 10-31): the poster's own consequence, true to the cancel rules (the Helpr confirmed,
    // so a cancel inside 24 hours pays them 25-50%: computeCancellationFee), never the Helpr's no-show line.
    // JOB-629: "late" said as within 24 hours of the start.
    expect(within(sheet).getByText(/^If you cancel within 24 hours of the start, part of the price goes to .+ for holding the time\.$/)).toBeTruthy();
    expect(sheet.textContent ?? "").not.toMatch(/counts as a strike/);
    // Still on the job page: no trip to the Posted card, no request left for it.
    expect(screen.queryByTestId("where")).toBeNull();
    expect(faceRequests).toEqual([]);
    // ONE row (owner 2026-11-01): the confirm leads on the right; Message, Change date or time and Cancel job are behind
    // More options on its left (the open sheet hides the page from roles).
    const row2 = document.querySelector('[data-job-row="poster"]') as HTMLElement;
    const names = barNames(row2, true);
    expect([names[0], names[2], names.length]).toEqual(["More options", "Confirm it's still on", 3]);
    expect(names[1]).toMatch(/^Message /);
  });

});

/** Every action the page offers: the row's buttons, and what its More options lists (opened, then closed again). */
function pageActions(): string[] {
  const rowEl = document.querySelector("[data-job-row]");
  const inRow = rowEl ? within(rowEl as HTMLElement).queryAllByRole("button").map(fullName) : [];
  const more = document.querySelector<HTMLElement>("[data-row-more]");
  if (!more) return inRow;
  fireEvent.click(more);
  const sheet = document.querySelector("[data-row-options]") as HTMLElement;
  const listed = within(sheet).queryAllByRole("button").map(fullName).filter((t) => t && t !== "Close");
  fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
  return [...inRow.filter((t) => t !== "More options"), ...listed];
}
/** Press an action, opening More options first when it is listed there (one tap). */
/** Wait until the bar or its "..." menu offers the action, then press it (opening the menu first when it is there). */
async function pressWhenOffered(name: string) {
  await untilOffered(name);
  pressAction(name);
}
/**
 * Poll (not waitFor: reading the menu opens and closes it, and those DOM changes would re-run waitFor's callback
 * forever) until the bar or its menu offers the action; throws after 3 s.
 */
async function untilOffered(name: string, want = true) {
  const until = Date.now() + 3000;
  for (;;) {
    const offered = pageActions();
    if (offered.includes(name) === want) return;
    if (Date.now() > until) throw new Error(`"${name}" ${want ? "never offered" : "still offered"}: ${JSON.stringify(offered)}`);
    await act(() => new Promise((r) => setTimeout(r, 50)));
  }
}
function pressAction(name: string) {
  const direct = document.querySelector("[data-job-row]") ? within(document.querySelector("[data-job-row]") as HTMLElement).queryByRole("button", { name }) : null;
  if (direct) return fireEvent.click(direct);
  fireEvent.click(screen.getByRole("button", { name: "More options" }));
  fireEvent.click(within(document.querySelector("[data-row-options]") as HTMLElement).getByRole("button", { name }));
}

describe("the poster acts on the job page (LEAD-JOBPAGE-LAYOUT, owner 2026-10-31)", () => {
  // The Manage job card's actions are the page's secondary buttons: message, change the date or time, cancel.
  const booked = () => row({
    customer_id: ME, helper_id: POSTER, status: "accepted", helper_confirmed_at: "2026-10-27T12:00:00Z",
    poster_confirmed_at: "2026-10-27T12:00:00Z", helper_dayof_confirmed_at: null,
  });

  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |     canChange && { key: "change" |     false && { key: "change"
  // @mutate src/pages/jobs/jobPage/JobPageActionRow.tsx |   const more = menuCount > 0 ? ( |   const more = menuCount > 99 ? (
  it("a booked job: [Message | More options], and More options lists Change date or time and Cancel job in one tap", async () => {
    state.job = booked();
    state.party = true;
    renderPage();
    const steps = document.querySelector("[data-job-card]") as HTMLElement;
    const row2 = steps.querySelector('[data-job-row="poster"]') as HTMLElement;
    expect(await within(row2).findByRole("button", { name: "Message Rhonda" })).toBeTruthy();
    // The green one on the RIGHT (owner 11-01 12:00 PM, app-wide).
    expect(barNames(row2)).toEqual(["More options", "Message Rhonda"]);
    // Never a stack of buttons: nothing else under the row.
    expect(screen.queryByRole("button", { name: "Cancel job" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Manage job" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    const sheet = await screen.findByRole("dialog", { name: "More options" });
    expect(within(sheet).getAllByRole("button").map(fullName).filter((t) => t !== "Close")).toEqual(["Change date or time", "Cancel job"]);
    // jsdom has no scrollTo (the sheet's date strip scrolls itself into view).
    Element.prototype.scrollTo ??= () => {};
    fireEvent.click(within(sheet).getByRole("button", { name: "Change date or time" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.queryByTestId("where")).toBeNull();
  });

  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx | label: t("jobPage.cancelJob"), go: flows.cancel, | label: t("jobPage.cancelJob"), go: () => navigate(`/posts?highlight=${id}&manage=1`),
  it("Cancel job runs the card's own cancel flow (on-the-way check, fee quote, refund) ON the page", () => {
    state.job = booked();
    state.party = true;
    renderPage();
    pressAction("Cancel job");
    expect(flowCalls).toEqual(["cancel"]);
    expect(screen.queryByTestId("where")).toBeNull();
    expect(faceRequests).toEqual([]);
  });

  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx | const CANCELLABLE = new Set(["open", "accepted"]); | const CANCELLABLE = new Set(["open", "accepted", "in_progress"]);
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx | (CANCELLABLE.has(status) && !job.helper_on_the_way_at && | (CANCELLABLE.has(status) &&
  // JA-6 (Jobs audit 11-01): nor Change date or time, by the same rule.
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |   const canChange = !!job.date_needed && !job.helper_on_the_way_at && !job.helper_arrived_at | const canChange = !!job.date_needed
  it("no Cancel or Change date or time once the Helpr set off, and an open job with no applicants offers Cancel", () => {
    // Today at 23:30 is "later today" except in the last half hour before Central midnight: pin the clock (jobDayFixtureTimezone).
    pinJobClock();
    onTestFinished(() => { vi.useRealTimers(); });
    state.moreCount = 0;
    for (const over of [{ helper_on_the_way_at: "2026-10-28T12:00:00Z" }, { status: "in_progress", helper_arrived_at: "2026-10-28T12:30:00Z" }]) {
      state.job = { ...booked(), date_needed: jobLocalDateISO(0), start_time: "23:30", ...over };
      state.party = true;
      const { unmount } = renderPage();
      const offered = pageActions();
      expect(offered, JSON.stringify(over)).not.toContain("Cancel job");
      expect(offered, JSON.stringify(over)).not.toContain("Change date or time");
      unmount();
    }
    // An under-way job is never cancelled from the page, even with no set-off or arrival stamp (CANCELLABLE).
    state.job = { ...booked(), status: "in_progress", helper_on_the_way_at: null, helper_arrived_at: null };
    const under = renderPage();
    expect(pageActions()).not.toContain("Cancel job");
    under.unmount();
    state.job = row({ customer_id: ME });
    state.applicants = { total: 0, pending: 0 };
    renderPage();
    expect(pageActions()).toContain("Cancel job");
    expect(screen.queryByRole("button", { name: "Manage job" })).toBeNull();
  });

  // JOBS-3 (lead verdict 10-31): every member of an under-way crew was reported a no-show, so the poster cancels
  // for a full refund here too (guard: src/test/crewAllNoShowCanCancel.test.tsx).
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |  !job.helper_arrived_at) \|\| flows.crewNobodyLeft); |  !job.helper_arrived_at));
  it("an under-way crew with nobody left on it offers Cancel job, which runs the card's cancel", () => {
    state.job = { ...booked(), status: "in_progress", is_group_job: true, helper_id: null, helpers_needed: 2 } as JobPageRow;
    state.party = true;
    state.crewNobodyLeft = true;
    renderPage();
    pressAction("Cancel job");
    expect(flowCalls).toEqual(["cancel"]);
  });

  // JA-32 (audit 11-01): a crew job's page showed no crew. The roster is on the page: each member, their step, a
  // Message per member and the per-member Confirm work (JOBS-3); the tracker never says "accept the offer".
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |             {isPoster && job.is_group_job && posterFlows.ready && CREW_ROSTER_STATUSES.has(job.status ?? "") && ( |             {false && (
  // @mutate src/components/GroupJobHelpers.tsx |               {onMessage && h.helper_id && h.status === "accepted" && ( |               {false && (
  // @mutate src/components/tracker/jobProgressState.ts |   if (poster && crewBookedOnRow(job)) return at(2 | if (false) return at(2
  // @mutate src/components/tracker/jobProgressState.ts | if (o.viewer === "poster" && crewBookedOnRow(job) && base.word === "Hired" && !("crew_progress" in job)) return base; | if (false) return base;
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |               : isPoster && job.is_group_job ? crewPosterStep( |               : false ? crewPosterStep(
  it("a crew job: the roster on the page, with each member's step, Message and Confirm work", async () => {
    const m = (id: string, name: string, over: Record<string, unknown>) => ({
      id: `slot-${id}`, helper_id: id, status: "accepted", helperName: name, helper_confirmed_at: "2026-10-27T12:00:00Z",
      helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, helper_completed_at: null,
      poster_confirmed_completion_at: null, ...over,
    });
    state.job = row({ customer_id: ME, status: "in_progress", is_group_job: true, helpers_needed: 2, date_needed: jobLocalDateISO(-1) });
    state.party = true;
    state.crewRoster = [
      m("44444444-4444-4444-4444-444444444444", "Ann B.", { helper_arrived_at: "t", poster_confirmed_arrival_at: "t", helper_completed_at: "t" }),
      m("55555555-5555-5555-5555-555555555555", "Marcus T.", {}),
    ];
    state.crewNames = { "44444444-4444-4444-4444-444444444444": "Ann B.", "55555555-5555-5555-5555-555555555555": "Marcus T." };
    renderPage();
    await waitFor(() => expect(document.querySelectorAll("[data-crew-member]").length).toBe(2)); // the roster's code comes with a crew job (jobPageLater.tsx)
    const crew = document.querySelector("[data-job-crew]") as HTMLElement;
    expect(crew).toBeTruthy();
    expect(crew.textContent).toContain("Your crew · 2 of 2 accepted"); // JOB-510: both members accepted their spot
    expect(crew.querySelectorAll("[data-crew-member]").length).toBe(2);
    expect(screen.getByRole("button", { name: /Confirm Ann B\.'s work/ })).toBeTruthy();
    // A3-32 (audit 11-01): the line names the poster's step from the roster, never "Waiting on your crew to finish".
    expect(document.querySelector("[data-next-step]")?.textContent).toBe("Next: confirm Ann's work");
    fireEvent.click(screen.getByRole("button", { name: /Message Marcus T\./ }));
    expect(screen.getByTestId("where").textContent).toBe(`/messages?jobId=${encodeURIComponent(row().id)}&userId=55555555-5555-5555-5555-555555555555`);
  });

  it("a booked crew's tracker follows the crew, never 'Waiting on your Helpr to accept the offer'", () => {
    state.job = row({ customer_id: ME, status: "accepted", is_group_job: true, helpers_needed: 2 });
    state.party = true;
    state.crewRoster = [];
    renderPage();
    expect(document.body.textContent).not.toContain("accept the offer");
    expect(document.body.textContent).toContain("Your crew is booked");
    expect(document.querySelector("[data-job-crew]")).toBeTruthy();
  });

  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |       : status === "cancelled" |       : false
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |   const draft = jobIsUnfundedDraft(job); |   const draft = false;
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |     ? { label: t("jp.payToPost"), go: | ? { label: t("jp.postThisAgain"), go:
  // Polish audit 11-27 #9 (shot jobs/combo-dogs.png): the unpaid job said "not posted" 4 times ("Not paid yet...",
  // "Next: not posted yet: pay to post it", "Helprs see the job once it's paid.", the tracker's "Not posted yet") and
  // showed "1 applicant" on a job nobody can see. Now ONE line under the price, then Pay to post.
  // @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   if (progress.unpaid) return null; |   if (false) return null;
  // @mutate src/pages/jobs/jobPage/JobPageParts.tsx | total > 0 && !unposted; | total > 0;
  it("an unpaid job says 'Not posted yet' once, with no Next card, tracker label or applicant count", () => {
    state.job = row({ customer_id: ME, payment_status: "unpaid" });
    state.party = true;
    state.applicants = { total: 1, pending: 1 };
    try {
      renderPage();
      const text = document.body.textContent ?? "";
      expect(screen.getByText("Not posted yet. Pay to post it so Helprs can see it.")).toBeTruthy();
      expect(text.match(/not posted/gi) ?? []).toHaveLength(1);
      expect(text).not.toMatch(/Next:|Helprs see the job once/);
      expect(document.querySelector("[data-applicant-count]")).toBeNull();
      expect(document.querySelector("[data-job-tracker]")).toBeNull();
      // Floor: the one way forward is still there.
      expect(screen.getByRole("button", { name: "Pay to post" })).toBeTruthy();
    } finally {
      state.applicants = { total: 0, pending: 0 };
    }
  });

  it("an unpaid draft (on no Posted list) offers Pay to post and no Edit or Cancel", () => {
    state.job = row({ customer_id: ME, payment_status: "unpaid" });
    renderPage();
    expect(screen.getByRole("button", { name: "Pay to post" })).toBeTruthy();
    // Read through More options too: since the one-row rule, Edit and Cancel would sit in its sheet.
    const offered = pageActions();
    expect(offered).toContain("Pay to post");
    expect(offered).not.toContain("Post this job again");
    expect(offered).not.toContain("Edit job");
    expect(offered).not.toContain("Cancel job");
    // JOB-078: it opens the finish link (keeps the day and time), not the repost copy.
    fireEvent.click(screen.getByRole("button", { name: "Pay to post" }));
    expect(screen.getByTestId("where").textContent).toBe(`/post-job?finish=${row().id}`);
  });

  // F300 (audit 11-10): the unpaid draft still offered "Copy a link to this job", a link to a job nobody can see.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |   const canShare = open && !jobIsUnfundedDraft(job) && |   const canShare = open &&
  it("an unpaid draft offers no share link; a paid open job does", () => {
    // L23 (audit 11-21): with nobody applied, the "No applicants yet" card's own button is the share.
    const shareName = /^(Share this job|Copy a link to this job|Copy link to this job|Copy job link|Share job)$/;
    state.job = row({ customer_id: ME, payment_status: "unpaid" });
    const first = renderPage();
    expect(screen.queryByRole("button", { name: shareName })).toBeNull();
    first.unmount();
    state.job = row({ customer_id: ME, payment_status: "escrow" });
    renderPage();
    expect(screen.getByRole("button", { name: shareName })).toBeTruthy();
  });

  it("a cancelled job: Post this job again", () => {
    state.job = row({ customer_id: ME, status: "cancelled" });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Post this job again" }));
    expect(screen.getByTestId("where").textContent).toBe(`/post-job?rebook=${row().id}`);
  });

  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |   const canEdit = !draft && status === "open" && !job.is_group_job && job.direct_offer_status !== "pending"; |   const canEdit = false;
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx | label: t("jobPage.editJob"), go: flows.edit, | label: t("jobPage.editJob"), go: () => navigate(`/posts?highlight=${id}&manage=1`),
  it("an open job: Edit job opens the card's own edit ON the page", () => {
    state.job = row({ customer_id: ME });
    state.applicants = { total: 0, pending: 0 };
    renderPage();
    pressAction("Edit job");
    expect(flowCalls).toEqual(["edit"]);
    expect(screen.queryByTestId("where")).toBeNull();
    expect(faceRequests).toEqual([]);
  });

  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx | const MORE_ON_CARD = new Set(["in_progress", "revision_requested", "completed", "disputed"]); | const MORE_ON_CARD = new Set<string>([]);
  // @mutate src/pages/jobs/jobPage/JobPageActionRow.tsx | "!flex-none shrink-0 rounded-full"} onClick={() => setOpen(true)}> | "!flex-none shrink-0 rounded-full"} onClick={() => {}}>
  it("a job under way or done: More options opens the card's other steps (no-show, dispute, tip, review) ON the page, in one tap", async () => {
    state.job = { ...booked(), status: "completed", poster_completed_at: "2026-10-28T15:00:00Z", helper_completed_at: "2026-10-28T14:00:00Z" };
    state.party = true;
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    // One tap: the options sheet is open with the card's list host in it (jobStepMenu.tsx draws the actions there).
    expect(await screen.findByRole("dialog", { name: "More options" })).toBeTruthy();
    expect(flowCalls).toEqual(["options-list"]);
    expect(screen.getByTestId("card-panel")).toBeTruthy();
    expect(screen.queryByTestId("where")).toBeNull();
    expect(faceRequests).toEqual([]);
  });

  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |   const panel = cardStepsAll \|\| approveWait ? flows.panel : null; |   const panel = flows.panel;
  it("a booked job not yet under way offers only the page's own actions (no card steps)", async () => {
    state.job = booked();
    state.party = true;
    renderPage();
    await screen.findByRole("button", { name: "Message Rhonda" });
    expect(pageActions()).toEqual(["Message Rhonda", "Change date or time", "Cancel job"]);
    // Nor the card's controls mounted out of sight (their reads), with no step that uses them.
    expect(screen.queryByTestId("card-panel")).toBeNull();
  });

  it("no source on the job page still names a Manage job button", () => {
    for (const f of ["JobPage.tsx", "posterPageActions.tsx"]) {
      const src = blankComments(readFileSync(path.resolve(__dirname, f), "utf8"));
      expect(src.length).toBeGreaterThan(1000);
      expect(src).not.toMatch(/label: [^,]*"Manage job"/);
    }
  });
});

// B93 (owner 2026-11-01, 9:13 to 9:40 AM, and the Jobs audit's JA-3/7/8/9/10/22): the same one row at every stage.
// @mutate src/pages/jobs/jobPage/JobPageActionRow.tsx |   const cells = (stepRight ? [second, leadNode] : [leadNode, second]).filter(Boolean); |   const cells = [leadNode, second].filter(Boolean);
// @mutate src/pages/jobs/jobPage/posterPageActions.tsx |     const cardLead = !step && cardSteps && flows.leadCount > 0 && !disputeOpen; |     const cardLead = false;
// @mutate src/pages/jobs/jobPage/JobPage.tsx | const approveBy = isPoster && (posterWait === "approve" \|\| posterWait === "revision_fixed") && !instantRelease ? approveDeadlineMs(job) : null; | const approveBy = false && isPoster && (posterWait === "approve" \|\| posterWait === "revision_fixed") && !instantRelease ? approveDeadlineMs(job) : null;
// @mutate src/pages/jobs/jobPage/JobPage.tsx | owesReview, review: () => setReviewOpen(true), crewSlot: crewSlot.data, application: myApplication.data, | review: () => setReviewOpen(true), crewSlot: crewSlot.data, application: myApplication.data,
describe("one row of buttons at every stage (B93)", () => {
  const live = { customer_id: ME, helper_id: POSTER, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z",
    helper_dayof_confirmed_at: "2026-10-27T12:00:00Z", poster_confirmed_at: "2026-10-27T12:00:00Z",
    helper_on_the_way_at: "2026-10-28T13:51:00Z" } as const;
  const rowLabels = () => barNames(document.querySelector("[data-job-row]") as HTMLElement);

  it("arrived (JA-3, JA-7, JA-8): never three in a row; the confirm leads on the right, its options one tap away, no duplicate", async () => {
    state.tracking = "arrived";
    state.job = row({ ...live, helper_arrived_at: "2026-10-28T14:20:00Z" });
    state.party = true;
    renderPage();
    // Owner pick 11-08 (JP2): the confirm leads on the right, Message is the one secondary, the rest one tap away.
    await waitFor(() => expect(rowLabels()).toEqual(["More options", "Message Rhonda", "Confirm they've arrived"]));
    expect(screen.getAllByRole("button", { name: "Confirm they've arrived" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Fewer options/ })).toBeNull();
    // Never Message twice: not also in the list.
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    const list = await screen.findByRole("dialog", { name: "More options" });
    expect(within(list).queryByRole("button", { name: "Message Rhonda" })).toBeNull();
  });

  it("Approve and release (JA-9): how long the poster has to check, beside the button", async () => {
    state.moreCount = 0;
    state.job = row({ ...live, helper_arrived_at: "2026-10-28T14:20:00Z", poster_confirmed_working_at: "2026-10-28T14:25:00Z", helper_completed_at: new Date().toISOString() });
    state.party = true;
    renderPage();
    await waitFor(() => expect(rowLabels()).toEqual(["More options", "Message Rhonda", "Approve and release"]));
    // Continue another day (owner 2026-11-01, Yusef's job): "Not finished? Set a day" one tap away, in More options
    // with "Something's not right" (owner pick 11-08, JP2).
    expect(pageActions()).toEqual(expect.arrayContaining(["Not finished? Set a day", "Something's not right"]));
    // The review window is IN the next-step line (owner 11-01, live Done-stage screenshot), never a second panel.
    const line = document.querySelector("[data-next-step]") as HTMLElement;
    await waitFor(() => expect(line.textContent).toMatch(/Rhonda/));
    expect(line.textContent).toMatch(/^Next: approve Rhonda's work · 23h 5\dm left to check the work\. Tap Approve, or tap the three dots at the top if something's not right\. After that, Helpr support steps in\. Your money stays held until you approve\.$/);
    expect(document.querySelector("[data-approve-by]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/to review — then Helpr support steps in/);
  });

  // Jobs audit 1102b rows 7 and 8 (Q2593, Q2594): while a dispute is open the poster's lead was "Approve" (its sheet
  // never mentions the case) and "Not finished? Set a day" was offered to both sides beside "A real person at
  // Louisiana Helpr is looking at the problem". Now See the case leads, Message beside it, and no continue day.
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |     const cardLead = !step && cardSteps && flows.leadCount > 0 && !disputeOpen; |     const cardLead = !step && cardSteps && flows.leadCount > 0;
  // @mutate src/pages/jobs/jobPage/posterPageActions.tsx |       : approveWait && !disputeOpen |       : approveWait
  // @mutate src/pages/jobs/jobPage/useContinueDayActions.tsx | job.status === "in_progress" && !job.has_active_dispute && | job.status === "in_progress" &&
  it("an open dispute on a job marked done: no Approve lead, no continue day, either side (Q2593, Q2594)", async () => {
    state.moreCount = 0;
    // The card has a primary of its own (its Approve): it never leads while the case is open.
    state.leadCount = 1;
    const disputed = { ...live, helper_arrived_at: "2026-10-28T14:20:00Z", poster_confirmed_working_at: "2026-10-28T14:25:00Z", helper_completed_at: new Date().toISOString(), has_active_dispute: true };
    state.job = row(disputed);
    state.party = true;
    const r = renderPage();
    // "See the dispute" leads (on the right), Message beside it (owner pick 11-08, JP2: the case is what happens next).
    await waitFor(() => expect(rowLabels().slice(-1)[0]).toBe("See the dispute"));
    // Message beside it (the Helpr's name, once their profile has loaded).
    expect(rowLabels()[rowLabels().length - 2]).toMatch(/^Message /);
    expect(rowLabels()).not.toContain("Approve and release");
    expect(rowLabels()).not.toContain("Approve");
    // The complaint is already made: no second "Something's not right", no continue day.
    expect(pageActions()).not.toContain("Something's not right");
    expect(pageActions()).not.toContain("Not finished? Set a day");
    pressAction("See the dispute");
    expect(await screen.findByTestId("dispute-case")).toBeTruthy();
    r.unmount();
    // The Helpr's side of the same job.
    state.job = row({ ...disputed, customer_id: POSTER, helper_id: ME, helper_completed_at: null });
    state.tracking = "working";
    renderPage();
    // F291a (audit 11-10): the Helpr's button says what the case sheet lets them do.
    await untilOffered("Add photos");
    expect(pageActions()).not.toContain("Not finished? Set a day");
  });

  it("completed (JA-10): the card's own Review leads the row; Message joins the options", async () => {
    state.leadCount = 1;
    state.moreCount = 1;
    state.job = row({ ...live, status: "completed", payment_status: "payout_pending", helper_arrived_at: "2026-10-28T14:20:00Z",
      helper_completed_at: "2026-10-28T15:00:00Z", poster_completed_at: "2026-10-28T15:10:00Z" });
    state.party = true;
    renderPage();
    await waitFor(() => expect(flowCalls).toContain("lead-host"));
    const rowEl = document.querySelector("[data-job-row]") as HTMLElement;
    // The lead slot is the row's right half; Message + the card's one other action make two, so More options.
    expect(rowEl.lastElementChild?.querySelector("[data-card-lead]")).toBeTruthy();
    expect(barNames(rowEl)).toEqual(["More options"]);
  });

  // A3-40 (lead 11-01) said Tip beside Review was never a third button in the pair. Owner pick 11-08 (JP2): the card's
  // Tip is one of the bar's actions like the rest: no text slot under the bar; it is the bar's one secondary when it is
  // the only other action, else in the "..." menu with the others.
  // @mutate src/pages/jobs/jobPage/JobPageActionRow.tsx | {cardCount > 0 && !loneCard && <div ref={setCardListHost} | {false && <div ref={setCardListHost}
  it("completed: the card's Tip is in the bar or its menu, never a text slot under the bar", async () => {
    state.leadCount = 2;
    state.moreCount = 1;
    state.job = row({ ...live, status: "completed", payment_status: "payout_pending", helper_arrived_at: "2026-10-28T14:20:00Z",
      helper_completed_at: "2026-10-28T15:00:00Z", poster_completed_at: "2026-10-28T15:10:00Z" });
    state.party = true;
    renderPage();
    await waitFor(() => expect(flowCalls).toContain("lead-host"));
    expect(flowCalls).not.toContain("text-host");
    expect(document.querySelector("[data-card-text]")).toBeNull();
    // Message + the card's one other primary (Tip) make two: both in More options, whose list the card fills.
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    await waitFor(() => expect(flowCalls).toContain("options-list"));
  });

  it("the hired Helpr's finished job (JA-22): Leave a review leads; Message and Open in working one tap away", async () => {
    state.owesReview = true;
    state.job = row({ helper_id: ME, status: "completed", payment_status: "payout_pending", helper_completed_at: "2026-10-28T15:00:00Z",
      poster_completed_at: "2026-10-28T15:10:00Z", payout_scheduled_at: new Date(Date.now() + 86_400_000).toISOString() });
    state.party = true;
    renderPage();
    await waitFor(() => expect(rowLabels()).toEqual(["More options", "Leave a review"]));
    // Area 04 #31 (11-18): the payout day alone ("Thu, Nov 19."), never "at 1:16 AM".
    // @mutate src/pages/jobs/jobPage/JobPageParts.tsx | at ? `Approved. Your pay goes out ${payoutDay(at)}.` | at ? `Approved. Your pay goes out ${payoutWhen(at)}.`
    expect(document.querySelector("[data-helpr-paid]")?.textContent).toMatch(/^Approved\. Your pay goes out \w{3}, \w{3} \d{1,2}\.$/);
    // Q2598 (Jobs audit 1102b row 12): the same name alone in More options as in a pair, never "Open in working".
    // @mutate src/lib/i18n/enJobWorking.ts | "jw.page.openInJobs": "Open in Jobs", | "jw.page.openInJobs": "Open in working",
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    const list = within(document.querySelector("[data-row-options]") as HTMLElement);
    expect(await list.findByRole("button", { name: "Open in Jobs" })).toBeTruthy();
    expect(list.queryByText("Open in working")).toBeNull();
  });

  // Audit 12-1 #71: the poster's page had SOS in More options; the hired Helpr's page for the same arrived job did not.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | ...helprMore.actions, sos.action] | ...helprMore.actions]
  it("the hired Helpr on the way or on site has SOS in More options, which opens Are you safe?; none before setting out", async () => {
    state.job = row({ helper_id: ME, status: "in_progress", helper_on_the_way_at: "2026-10-28T12:00:00Z", helper_arrived_at: "2026-10-28T12:30:00Z" });
    state.party = true;
    const { unmount } = renderPage();
    await waitFor(() => expect(rowLabels()).toContain("More options"));
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    const list = within(document.querySelector("[data-row-options]") as HTMLElement);
    fireEvent.click(await list.findByRole("button", { name: "SOS — call 911 or share where you are" }));
    expect(await screen.findByText("Are you safe?")).toBeTruthy();
    unmount();
    // JOB-265 (audit 12-03): on the way counts too (JOB-LIFECYCLE step 7); before setting out there is none.
    state.job = row({ helper_id: ME, status: "in_progress", helper_on_the_way_at: null, helper_arrived_at: null });
    renderPage();
    await waitFor(() => expect(rowLabels().length).toBeGreaterThan(0));
    const more = screen.queryByRole("button", { name: "More options" });
    if (more) fireEvent.click(more);
    expect(screen.queryByRole("button", { name: /^SOS/ })).toBeNull();
  });

  // F287 (audit 11-10): a paid job's Helpr page said only "Approved and paid out to you." beside Message and an
  // "Open in Jobs" that only went back to the list. Now it names what was sent and when, and drops Open in Jobs.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | job.status === "cancelled" \|\| job.payment_status === "released" \|\| waitingApproval \|\| crewOffer ? null : work, ...helprExits.actions, ...helprMore.actions, sos.action] | job.status === "cancelled" ? null : work, ...helprExits.actions, ...helprMore.actions, sos.action]
  // @mutate src/pages/jobs/jobPage/JobPageParts.tsx |       {paid && job.payment_status === "released" ? <PaidOutLine jobId={job.id} fallback={paid} /> |       {paid && false ? <PaidOutLine jobId={job.id} fallback={paid} />
  it("F287: a paid job says 'Paid out $X on <when>' and offers no Open in Jobs", async () => {
    state.paidOut = { cents: 8340, at: "2026-11-09T20:10:00Z" };
    state.job = row({ helper_id: ME, status: "completed", payment_status: "released", helper_completed_at: "2026-11-09T15:00:00Z",
      poster_completed_at: "2026-11-09T15:10:00Z" });
    state.party = true;
    renderPage();
    await waitFor(() => expect(document.querySelector("[data-helpr-paid]")?.textContent).toBe("Paid out $83.40 on Mon, Nov 9 at 2:10 PM."));
    const more = screen.queryByRole("button", { name: "More options" });
    if (more) fireEvent.click(more);
    expect(screen.queryByRole("button", { name: "Open in Jobs" })).toBeNull();
    expect(pageActions()).not.toContain("Open in Jobs");
  });

  it("F287: a paid job with no paid-out row read yet keeps the old words", async () => {
    state.job = row({ helper_id: ME, status: "completed", payment_status: "released" });
    state.party = true;
    renderPage();
    await waitFor(() => expect(document.querySelector("[data-helpr-paid]")?.textContent).toBe("Approved and paid out to you."));
  });
});


/*
 * JOB PAGE LAYOUT V2 (owner 2026-11-01 12:00 PM, mockups 4 and 5) and the next-step line (12:05 PM).
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |         <div data-job-main="" className="flex min-w-0 flex-col gap-4 empty:hidden lg:col-start-1"> |         <div data-job-main="" className="flex min-w-0 flex-col gap-4 empty:hidden lg:col-start-2">
 * @mutate src/pages/jobs/jobPage/JobDetailsText.tsx |   const detailsLong = text.length > 320 |   const detailsLong = text.length > 90000
 * @mutate src/pages/jobs/jobPage/JobPageActionRow.tsx |   const stepRight = cardLead \|\| (!!lead && !plainLead); |   const stepRight = cardLead \|\| leadIsStep;
 * @mutate src/components/tracker/jobProgressState.ts |   if (status === "in_progress" && !job.is_group_job && (job.proof_after_urls |   if (false && status === "in_progress" && !job.is_group_job && (job.proof_after_urls
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |   const offerOut = isPoster && offerIsOut(job); |   const offerOut = false;
 * @mutate src/pages/jobs/jobPage/posterPageActions.tsx |  && job.direct_offer_status !== "pending"; | ;
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | msg, (faceIs === "step" && !!hiredFace.step && !hiredFace.disabled) \|\| job.status === "cancelled" \|\| job.payment_status === "released" \|\| waitingApproval \|\| crewOffer ? null : work, ...helprExits.actions, ...helprMore.actions, sos.action] | msg, (faceIs === "step" && !!hiredFace.step && !hiredFace.disabled) \|\| job.payment_status === "released" \|\| waitingApproval \|\| crewOffer ? null : work, ...helprExits.actions, ...helprMore.actions, sos.action]
 */
describe("job page layout V2 (owner 11-01, mockups 4 and 5)", () => {
  const LONG = "Mow and weed eat an empty lot in New Iberia. The edge of the bank near the water has become overgrown and needs to be weed eaten.";
  const working = () => row({ customer_id: ME, helper_id: POSTER, status: "in_progress", description: LONG,
    helper_confirmed_at: "2026-10-27T12:00:00Z", helper_arrived_at: "2026-10-28T14:20:00Z", poster_confirmed_working_at: "2026-10-28T14:25:00Z",
    poster_confirmed_arrival_at: "2026-10-28T14:22:00Z", proof_before_urls: ["p/b1.jpg"], proof_after_urls: ["p/a1.jpg"] });
  const follows = (a: Element | null, b: Element | null) => {
    expect(a, "first part drawn").not.toBeNull();
    expect(b, "second part drawn").not.toBeNull();
    return !!(a!.compareDocumentPosition(b!) & Node.DOCUMENT_POSITION_FOLLOWING);
  };

  it("in the owner's order: details, the status line + tracker (full width), photos (main column), the card, the Guarantee", async () => {
    state.job = working();
    state.party = true;
    state.moreCount = 2;
    renderPage();
    const page = document.querySelector("[data-job-page]")!;
    const head = page.querySelector("[data-job-head]");
    const details = page.querySelector("[data-job-details]");
    const steps = page.querySelector("[data-job-steps]");
    const photos = page.querySelector("[data-job-main] [data-job-proof-photos]");
    const card = page.querySelector("[data-job-side] [data-job-card]");
    const guarantee = page.querySelector("[data-job-side] [data-job-guarantee]");
    expect(follows(head, details) && follows(details, steps) && follows(steps, photos) && follows(photos, card) && follows(card, guarantee)).toBe(true);
    // Jobs audit 11-21 (G14): two real columns from 1024 up; Details and the tracker are the left column's (the side
    // card is the right column from the top), so neither half stands empty. src/test/jobPageHeadKeepsLeftColumn.test.ts.
    expect((details!.getAttribute("class") ?? "")).toContain("lg:col-start-1");
    expect((steps!.getAttribute("class") ?? "")).toContain("lg:col-start-1");
    expect((page.querySelector("[data-job-main]")!.getAttribute("class") ?? "")).toContain("lg:col-start-1");
    // The right column is sticky on a computer.
    expect((page.querySelector("[data-job-side]")!.getAttribute("class") ?? "")).toMatch(/lg:sticky/);
    // The Helpr's card and the buttons are in the one card, the buttons after the card.
    const rowEl = card!.querySelector('[data-job-row="poster"]');
    expect(follows(card!.querySelector('[aria-label="Your Helpr"]'), rowEl)).toBe(true);
    // Green on the RIGHT: [More options | Message Rhonda].
    await waitFor(() => expect(barNames(rowEl as HTMLElement)).toEqual(["More options", "Message Rhonda"]));
  });

  it("after photos in, not marked done: the poster reads who added them and what it waits on (job 7b1da54b)", async () => {
    state.job = working();
    state.party = true;
    renderPage();
    await waitFor(() => expect(document.querySelector("[data-next-step]")?.textContent).toBe("Rhonda added after photos · waiting for them to mark it done"));
    expect(document.body.textContent).not.toContain("Rhonda is working");
  });

  it("the hired Helpr with after photos in is told the one step left", () => {
    state.job = row({ helper_id: ME, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z", helper_arrived_at: "2026-10-28T14:20:00Z",
      poster_confirmed_working_at: "2026-10-28T14:25:00Z", poster_confirmed_arrival_at: "2026-10-28T14:22:00Z", proof_before_urls: ["p/b1.jpg"], proof_after_urls: ["p/a1.jpg"] });
    state.party = true;
    renderPage();
    expect(document.querySelector("[data-next-step]")?.textContent).toBe("Next: your after photos are in. Mark it done");
  });

  // Fix queue 1203 V-114: up to eight lines on a phone (two hid what decides whether to apply), then Show more.
  it("details: eight lines and Show more on a phone; a short or two-sentence description has no Show more", () => {
    state.job = { ...working(), description: `${LONG} `.repeat(4) };
    state.party = true;
    renderPage();
    const text = document.querySelector("[data-details-text]")!;
    expect(text.getAttribute("class")).toContain("line-clamp-[8]");
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(document.querySelector("[data-details-text]")!.getAttribute("class")).not.toContain("line-clamp-[8]");
    expect(screen.getByRole("button", { name: "Show less" })).toBeTruthy();
    cleanup();
    state.job = working();
    renderPage();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    cleanup();
    state.job = row();
    renderPage();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("JA-48 / JA-49: an offer out shows no 'No applicants yet' or Edit job, and the line waits on that Helpr", () => {
    state.job = row({ customer_id: ME, direct_offer_status: "pending" });
    state.party = true;
    state.applicants = { total: 0, pending: 0 };
    renderPage();
    expect(screen.queryByText(/No applicants yet/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit job" })).toBeNull();
    expect(document.querySelector("[data-next-step]")?.textContent).toMatch(/^Waiting on .+ to accept your offer$/);
  });

  it("JA-27: a no-show put the job back up: the poster's line says so, with the day", () => {
    state.job = row({ customer_id: ME });
    state.party = true;
    state.applicants = { total: 0, pending: 0, noShowAt: `${DAY}T15:00:00Z` };
    renderPage();
    expect(document.querySelector("[data-next-step]")?.textContent).toBe(`No-show reported · reposted ${formatJobDate(DAY)} · waiting for Helprs to apply`);
  });

  it("L27 JA-F2: a cancelled job's hired Helpr is not offered 'Open in working'", () => {
    state.job = row({ helper_id: ME, status: "cancelled", helper_confirmed_at: "2026-10-27T12:00:00Z", cancelled_by: POSTER, cancelled_at: "2026-10-28T12:00:00Z" });
    state.party = true;
    renderPage();
    expect(screen.queryByRole("button", { name: "Open in Jobs" })).toBeNull();
  });
});

// JA-34 (audit 11-01): the Posted / Working card said "28m until the job starts"; the page for the same job had no
// clock. The page now draws the card's own clock (collapsedClocks) under the tracker for a booked job's two parties.
describe("job page: the booked job's clock, as its card shows it (JA-34)", () => {
  const booked = (over: Partial<JobPageRow> = {}) => row({ status: "accepted", helper_confirmed_at: null, ...over });
  it("the poster sees when the job starts", () => {
    state.job = booked({ customer_id: ME, helper_id: POSTER });
    state.party = true;
    renderPage();
    expect(document.querySelector('[data-job-steps] [data-countdown-row="start"]')?.textContent).toMatch(/Starts|until the job starts/);
  });
  it("the hired Helpr sees it too", () => {
    state.job = booked({ helper_id: ME });
    state.party = true;
    renderPage();
    expect(document.querySelector('[data-job-steps] [data-countdown-row="start"]')).not.toBeNull();
  });
  it("an open job (nobody hired) draws no clock", () => {
    state.job = row({ customer_id: ME });
    state.party = true;
    renderPage();
    expect(document.querySelector("[data-job-steps] [data-countdown-row]")).toBeNull();
  });
});

/**
 * JA-30 (Jobs audit 11-01): a disputed job's page says when they hear back AND links to the case.
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | const seeCase: RowAction \| null = party && (isPoster \|\| isHired) && | const seeCase: RowAction \| null = false && party && (isPoster \|\| isHired) &&
 * F291a (audit 11-10): the hired Helpr's name for it is "Add photos" (Area 04 #16, 11-18: was "Add your side", but the case
 * sheet takes photos only, no written side); the poster's stays.
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | t(isHired && job.has_active_dispute ? "jobPage.addYourSide" : "jobPage.seeCase") | t("jobPage.seeCase")
 */
describe("job page, a disputed job (JA-30)", () => {
  it("both parties get the case button (the Helpr's 'Add photos', the poster's 'See the dispute'), which opens the dispute's own case view", async () => {
    for (const viewer of [ME, POSTER]) {
      state.job = row({ customer_id: POSTER, helper_id: ME, status: "disputed", payment_status: "escrow", has_active_dispute: true });
      state.party = true;
      renderPage(viewer);
      // Owner pick 11-08 (JP2): one of the bar's actions (the secondary, or in its "..." menu).
      await pressWhenOffered(viewer === ME ? "Add photos" : "See the dispute");
      expect((await screen.findByTestId("dispute-case")).getAttribute("data-job")).toBe(state.job.id);
      cleanup();
    }
  });

  it("not on a job with no dispute, nor for someone outside the job", () => {
    state.job = row({ customer_id: POSTER, helper_id: ME, status: "in_progress", payment_status: "escrow" });
    state.party = true;
    renderPage();
    expect(pageActions()).not.toContain("See the dispute");
    cleanup();
    state.job = row({ customer_id: POSTER, helper_id: "someone-else", status: "disputed", has_active_dispute: true });
    state.party = false;
    renderPage();
    expect(screen.queryByRole("button", { name: "See the dispute" })).toBeNull();
  });
});

/**
 * Lead 11-01 (B107): at 1440 a stage with nothing in the main column (Done, Cancelled: no photos, crew or fix) left the
 * left column EMPTY beside the side card. Jobs audit 11-21 (G14): the side card is the right column from the FIRST row
 * now, beside the head, Details and the tracker, so an empty main column leaves no dead half either way.
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | lg:col-start-2 lg:row-start-1 lg:row-span-4 lg:self-start | lg:col-start-2 lg:self-start
 */
describe("job page, no dead column at 1440", () => {
  it("a Done job with no photos: the main column is empty (hidden) and the card stands beside the head from the top", () => {
    state.job = row({ customer_id: ME, helper_id: POSTER, status: "completed", payment_status: "released" });
    state.party = true;
    renderPage();
    const main = document.querySelector("[data-job-main]")!;
    const side = document.querySelector("[data-job-side]")!;
    expect(main.childNodes.length).toBe(0);
    expect(main.className.split(/\s+/)).toContain("empty:hidden");
    expect(main.nextElementSibling).toBe(side);
    // The right column from row 1, spanning the left column's rows (head, Details, steps, main).
    expect(side.className.split(/\s+/)).toEqual(expect.arrayContaining(["lg:col-start-2", "lg:row-start-1", "lg:row-span-4"]));
    expect(document.querySelector("[data-job-head]")!.className.split(/\s+/)).toContain("lg:col-start-1");
  });
});

/**
 * JA-49 (lead 11-01, B107): the poster's direct offer out names the offered Helpr and says until when it stands.
 * @mutate src/pages/jobs/jobPage/usePosterHelperId.ts |  ?? (offerPending ? offerTarget.data ?? null : null) : null; |  : null;
 * @mutate src/components/tracker/jobNextStep.ts |     return { who: "them", text: t("ns.waitAccept", { name: other \|\| t("ns.theHelpr") }), by }; |     return { who: "them", text: t("ns.waitAccept", { name: other \|\| t("ns.theHelpr") }) };
 * @mutate src/pages/jobs/jobPage/useJobPage.ts |  completed_at, direct_offer_expires_at, response_deadline, has_active_dispute, |  completed_at, response_deadline, has_active_dispute,
 */
describe("job page, the poster's direct offer out (JA-49)", () => {
  it("names the offered Helpr and the offer's expiry, read through get_job_offer_targets", async () => {
    offerTargetCalls.length = 0;
    const until = new Date(Date.now() + 20 * 3600_000);
    state.job = row({ customer_id: ME, helper_id: null, status: "open", payment_status: "held", direct_offer_status: "pending", direct_offer_expires_at: until.toISOString() });
    state.party = true;
    state.applicants = { total: 0, pending: 0 };
    renderPage();
    await waitFor(() => expect(document.querySelector("[data-job-tracker]")?.textContent).toContain("Waiting on Yusef to accept your offer"));
    const day = until.toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" });
    expect(document.querySelector("[data-job-tracker]")?.textContent).toContain(`Waiting on Yusef to accept your offer · until ${day}`);
    expect(offerTargetCalls.length).toBeGreaterThan(0);
    // One job per read: the page's own (its route id).
    expect(offerTargetCalls.every((c) => c.length === 1)).toBe(true);
    expect(readFileSync(path.resolve("src/pages/jobs/jobPage/useJobPage.ts"), "utf8")).toMatch(/PARTY_COLUMNS =\n\s*"[^"]*\bdirect_offer_expires_at\b/);
  });

  it("no offer out: no offer-target read", () => {
    offerTargetCalls.length = 0;
    state.job = row({ customer_id: ME, status: "open", payment_status: "held", direct_offer_status: null });
    state.party = true;
    renderPage();
    expect(offerTargetCalls).toEqual([]);
  });
});

/**
 * JA-50 (Jobs audit 11-01): a Helpr with a direct offer pending is never told "the street address is shared once
 * you're offered the job" (the viewer state's See the offer hides it; offeredToMe makes it See the offer).
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | !instantUntil && viewer.action.kind !== "see_offer" && <p | !instantUntil && <p
 */
describe("job page, an offered Helpr is not told the address comes with an offer (JA-50)", () => {
  it("a pending direct offer to me: See the offer, and no 'shared once you're offered' line", () => {
    state.job = row({ status: "open", payment_status: "held", direct_offer_status: "pending" });
    state.party = true;
    state.offeredToMe = true;
    renderPage();
    expect(screen.getByRole("button", { name: "See the offer" })).toBeTruthy();
    expect(screen.queryByText("You'll get the street address after you accept the job.")).toBeNull();
  });
});

describe("job page: couldn't finish, continue another day (owner 2026-11-01, Yusef's job)", () => {
  // @mutate src/pages/jobs/jobPage/useContinueDayActions.tsx |       setDay = { key: "continue-set", label: row ? "Set a different day" : CONTINUE_DAY_LABEL, go: open, inMenu: true }; |
  // @mutate src/pages/jobs/jobPage/JobPageParts.tsx | continueStep ?? jobNextStep( | jobNextStep(
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | posterActions.row(continueDay.posterLead ?? posterStep ?? | posterActions.row(posterStep ??
  // @mutate src/pages/jobs/jobPage/useContinueDayActions.tsx |     if (offerSetDay && !job.helper_completed_at) setDay = { key: "continue-ask", label: row ? "Ask for a different day" : CONTINUE_DAY_LABEL, go: open, inMenu: true }; |
  const underWay = (over: Partial<JobPageRow> = {}) => row({
    customer_id: ME, helper_id: POSTER, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z",
    helper_dayof_confirmed_at: "2026-10-27T12:00:00Z", poster_confirmed_at: "2026-10-27T12:00:00Z",
    helper_on_the_way_at: "2026-10-28T12:00:00Z", helper_arrived_at: "2026-10-28T12:30:00Z",
    poster_confirmed_arrival_at: "2026-10-28T12:40:00Z", ...over,
  });
  const setRow = (over: Record<string, unknown> = {}) => ({
    id: "c1", job_id: "33333333-3333-3333-3333-333333333333", proposed_by: ME, new_date: "2026-11-05",
    new_start_time: "09:00:00", note: null, status: "set", helper_confirmed_at: null, ...over,
  });
  beforeEach(() => { continueState.row = null; continueCalls.length = 0; Element.prototype.scrollTo ??= () => {}; });

  it("the Helpr marked it done (Yusef's case): the poster can say it isn't finished and set a day", async () => {
    state.job = underWay({ helper_completed_at: "2026-10-28T15:00:00Z" });
    state.party = true;
    state.moreCount = 0;
    renderPage();
    // Owner pick 11-08 (JP2): one tap away in More options, beside "Something's not right".
    await pressWhenOffered("Not finished? Set a day");
    expect(await screen.findByRole("dialog", { name: "Set a day to finish" })).toBeTruthy();
  });

  it("a set day: both sides read 'Continuing Thu, Nov 5 at 9:00 AM', the poster waiting on the Helpr by name", async () => {
    // The day still ahead (Jobs audit 11-21, G17: once it has passed the poster's line says so, continueDay.test.ts).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-04T18:00:00Z"));
    try {
      continueState.row = setRow();
      state.job = underWay();
      state.party = true;
      renderPage();
      // The When row reads the next visit (Q2680), not day 1.
      await waitFor(() => expect(document.querySelector("[data-job-meta]")?.textContent).toBe("Continuing Thu, Nov 5 at 9:00 AM"));
      expect(document.querySelector("[data-next-step]")?.textContent).toBe("Rhonda comes back Thu, Nov 5 at 9:00 AM · nothing for you to do; Rhonda confirms next"); // F289a
    } finally {
      vi.useRealTimers();
    }
  });

  it("a Helpr's ask: 'Confirm new day' leads on the right (one tap) over Approve", async () => {
    continueState.row = setRow({ status: "proposed", proposed_by: POSTER });
    state.job = underWay({ helper_completed_at: "2026-10-28T15:00:00Z" });
    state.party = true;
    renderPage();
    const btn = await screen.findByRole("button", { name: "Confirm new day" });
    const rowEl = document.querySelector('[data-job-row="poster"]') as HTMLElement;
    const names = barNames(rowEl);
    expect(names[names.length - 1]).toBe("Confirm new day");
    expect(screen.queryByRole("button", { name: "Approve and release" })).toBeNull();
    fireEvent.click(btn);
    await waitFor(() => expect(continueCalls).toEqual(["answer:c1:true"]));
  });

  it("the hired Helpr on a job under way: 'Not finished? Set a day' (one name, Q2593); on a set day, 'Confirm I'll be there' leads", async () => {
    state.job = underWay({ customer_id: POSTER, helper_id: ME });
    state.party = true;
    const { unmount } = renderPage();
    await pressWhenOffered("Not finished? Set a day");
    expect(await screen.findByRole("dialog", { name: "Set a day to finish" })).toBeTruthy();
    unmount();
    continueState.row = setRow({ new_date: jobLocalDateISO(3), proposed_by: POSTER });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Confirm I'll be there" }));
    await waitFor(() => expect(continueCalls).toEqual(["confirm:c1"]));
  });

  // JOBS-14 (audit 12-25): a set day already gone kept "Confirm I'll be there" as the only button, with no way to finish.
  // @mutate src/pages/jobs/jobPage/useContinueDayActions.tsx |     if (row && continueDayToConfirm(row)) { |     if (row?.status === "set" && !row.helper_confirmed_at) {
  it("a set day already gone: the Helpr's row leads with the work, never 'Confirm I'll be there'", async () => {
    continueState.row = setRow({ new_date: jobLocalDateISO(-4), proposed_by: POSTER });
    state.job = underWay({ customer_id: POSTER, helper_id: ME, date_needed: jobLocalDateISO(-9) });
    state.party = true;
    renderPage();
    await screen.findByText(/The new day passed/i);
    await waitFor(() => expect(document.querySelector('[data-job-row="helpr"]')).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Confirm I'll be there" })).toBeNull();
  });

  // B118 follow-up (lead 11-01): with a SET day the bar read day 1 ("Late" on Arrived on a day that had passed).
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | <JobTracker job={!isPoster && onCrew ? withCrewSlotStamps(dayJob, crewSlot.data) : isPoster ? withCrewProgress(dayJob, posterFlows.crewRoster) : dayJob} side= | <JobTracker job={!isPoster && onCrew ? withCrewSlotStamps(dayJob, crewSlot.data) : job} side=
  // @mutate src/lib/continueDayWords.ts |   const dated = { ...job, date_needed: row.new_date, start_time: row.new_start_time.slice(0, 5) }; |   const dated = job;
  // Owner 11-10 ("Mow and Weed Eat" 7b1da54b): the set day passed with no done from the Helpr and the poster had only
  // "Change day" and "Message". Now "Mark done and release" leads, its confirm names the amount, and it runs the flows'
  // finish (the poster's release with posterFinishes; src/test/edge/posterFinishesAndPays.test.ts).
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | continueDay.posterLead ?? posterStep ?? posterFinish.lead ?? (seeCase | continueDay.posterLead ?? posterStep ?? (seeCase
  // @mutate src/pages/jobs/jobPage/usePosterFinish.tsx |         onConfirm={() => { flows.finish(); }} |         onConfirm={() => { flows.approve(); }}
  it("Yusef's job: the set day passed with no done, so 'Mark done and release' leads and its confirm names the $100", async () => {
    continueState.row = setRow({ new_date: jobLocalDateISO(-4), new_start_time: "15:15:00", proposed_by: POSTER, helper_confirmed_at: "2026-11-06T07:43:01Z" });
    state.job = underWay({ budget: 100, title: "Mow and Weed Eat", date_needed: jobLocalDateISO(-9) });
    state.party = true;
    flowCalls.length = 0;
    renderPage();
    const btn = await screen.findByRole("button", { name: "Mark done and release" });
    const rowEl = document.querySelector('[data-job-row="poster"]') as HTMLElement;
    const names = barNames(rowEl);
    expect(names[names.length - 1]).toBe("Mark done and release");
    fireEvent.click(btn);
    const sheet = await screen.findByRole("dialog", { name: "Mark done and release?" });
    expect(sheet.querySelector("[data-poster-finish-amount]")?.textContent).toContain("$100");
    expect(sheet.textContent).toContain("cancels the extra day that was set");
    expect(sheet.textContent).not.toMatch(/continue day/i);
    expect(flowCalls).not.toContain("finish");
    fireEvent.click(within(sheet).getByRole("button", { name: "Mark done and release $100" }));
    await waitFor(() => expect(flowCalls).toContain("finish"));
  });

  // Area 03 H1 (design audit 11-18, money safety): a Helpr who never arrived. The sticky lead is "Report no-show" (the card's
  // NoShowDialog), and "Mark done and release" (which pays the no-show Helpr) is only a "..." menu row, never the lead.
  // Audit 11-21 (G15): the no-show step is a negative action, so it leads OUTLINED, never olive.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |   const noShowLead = !job.is_group_job && NO_ARRIVAL_WAITS.has(posterWait ?? ""); |   const noShowLead = false;
  // @mutate src/pages/jobs/jobPage/JobPage.tsx |     ? { label: t("jp.reportNoShow"), go: posterFlows.noShow, disabled: !posterFlows.ready, plain: true } |     ? { label: t("jp.reportNoShow"), go: posterFlows.finish, disabled: !posterFlows.ready, plain: true }
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | go: posterFlows.noShow, disabled: !posterFlows.ready, plain: true } | go: posterFlows.noShow, disabled: !posterFlows.ready }
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | ...(posterFinish.inMenu ? | ...(false && posterFinish.inMenu ?
  it("a no-show job: Report no-show leads the bar and the release is never the primary action", async () => {
    continueState.row = null;
    state.job = underWay({ budget: 90, date_needed: jobLocalDateISO(-8), helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null });
    state.party = true;
    flowCalls.length = 0;
    renderPage();
    const btn = await screen.findByRole("button", { name: "Report no-show" });
    const rowEl = document.querySelector('[data-job-row="poster"]') as HTMLElement;
    const names = barNames(rowEl);
    expect(names.length).toBeGreaterThan(0);
    expect(names).toContain("Report no-show");
    // G15: outlined, never the olive primary (a negative action dressed as the main one).
    expect(btn.className).not.toMatch(/btn-grad-primary/);
    expect(within(rowEl).queryByRole("button", { name: "Mark done and release" })).toBeNull();
    expect(within(rowEl).queryByRole("button", { name: "Approve and release" })).toBeNull();
    fireEvent.click(btn);
    expect(flowCalls).toContain("no-show");
    expect(flowCalls).not.toContain("finish");
    // The release is still reachable, in the "..." menu.
    expect(pageActions()).toContain("Mark done and release");
  });

  it("no 'Mark done and release' while the set day is still ahead, once the Helpr marked done, or for the Helpr", async () => {
    continueState.row = setRow({ new_date: jobLocalDateISO(3), proposed_by: POSTER });
    state.job = underWay({ date_needed: jobLocalDateISO(-9) });
    state.party = true;
    const a = renderPage();
    await screen.findByRole("button", { name: "Change day" });
    expect(screen.queryByRole("button", { name: "Mark done and release" })).toBeNull();
    a.unmount();
    continueState.row = null;
    state.job = underWay({ date_needed: jobLocalDateISO(-9), helper_completed_at: "2026-10-28T15:00:00Z" });
    const b = renderPage();
    await waitFor(() => expect(document.querySelector('[data-job-row="poster"]')).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Mark done and release" })).toBeNull();
    b.unmount();
    state.job = underWay({ customer_id: POSTER, helper_id: ME, date_needed: jobLocalDateISO(-9) });
    renderPage();
    await waitFor(() => expect(document.querySelector('[data-job-row="helpr"]')).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Mark done and release" })).toBeNull();
  });

  it("a set day: the tracker bar reads the new day, never 'Late' off day 1's passed date", async () => {
    continueState.row = setRow({ new_date: jobLocalDateISO(3), proposed_by: POSTER });
    state.job = underWay({ customer_id: POSTER, helper_id: ME, date_needed: jobLocalDateISO(-1), helper_arrived_at: null });
    state.party = true;
    renderPage();
    await screen.findByRole("button", { name: "Confirm I'll be there" });
    const bar = document.querySelector("[data-job-tracker] [data-job-steps]") as HTMLElement;
    expect(bar).toBeTruthy();
    expect(bar.getAttribute("data-tone")).toBe("progress");
    expect(within(document.querySelector("[data-job-tracker]") as HTMLElement).queryByText("Late")).toBeNull();
  });

  it("a proposed day is not agreed: day 1 stands for the bar (only a set day moves it)", () => {
    const job = { date_needed: jobLocalDateISO(-1), start_time: "09:00" };
    const newDay = jobLocalDateISO(4);
    expect(jobOnContinueDay(job, setRow({ status: "proposed", new_date: newDay }) as never)).toBe(job);
    expect(jobOnContinueDay(job, setRow({ new_date: newDay }) as never)).toEqual({ date_needed: newDay, start_time: "09:00" });
    expect(jobOnContinueDay(job, null)).toBe(job);
  });

  // B118 follow-up (lead 11-01): "Need another day" showed after arrival, before any day-1 work had started.
  // @mutate src/pages/jobs/jobPage/useContinueDayActions.tsx |   const offerSetDay = !refundOpen && (workStarted \|\| !!row); |   const offerSetDay = true;
  it("arrived but not started on day 1: no 'Not finished? Set a day' yet; once working, it shows", async () => {
    state.job = underWay({ customer_id: POSTER, helper_id: ME, poster_confirmed_arrival_at: null });
    state.tracking = "arrived";
    state.party = true;
    const { unmount } = renderPage();
    await waitFor(() => expect(document.querySelector('[data-job-row="helpr"]')).toBeTruthy());
    expect(pageActions()).not.toContain("Not finished? Set a day");
    unmount();
    state.tracking = "working";
    renderPage();
    await untilOffered("Not finished? Set a day");
  });
});

// JA-17 (lead 11-01): an offered Helpr answers on the page, through the Working card's own Accept / Decline and
// handlers (PageOfferPanel), never by being sent off to the Working card with "See the offer".
// @mutate src/pages/jobs/jobPage/PageOfferPanel.tsx | onHelperResponse={actions.handleHelperResponse} | onHelperResponse={() => {}}
// @mutate src/pages/jobs/jobPage/JobPage.tsx |             {!isPoster && !hiredFace && !instantUntil && viewer.action.kind === "see_offer" && ( |             {false && (
// @mutate src/pages/jobs/jobPage/PageOfferPanel.tsx |   const row = q.data?.appliedApps.find((a) => a.job_id === jobId && !!a.job) ?? null; |   const row = q.data?.appliedApps.find((a) => !!a.job) ?? null;
describe("JA-17: Accept and Decline on the job page", () => {
  // The panel is a lazy chunk (the job lists' JobListPage since B52). Its first import took over findBy's 1 s, so whichever test ran first
  // saw only the "See the offer" fallback. Load it once up front; each test then checks the page, not import speed.
  beforeAll(async () => { await import("@/components/job-card/JobListPage"); }, 60_000);
  const offered = () => row({ helper_id: ME, status: "accepted", helper_confirmed_at: null, response_deadline: new Date(Date.now() + 20 * 3_600_000).toISOString() } as Partial<JobPageRow>);
  const workingRow = (jobId: string, id: string) => ({
    id, job_id: jobId, helper_id: ME, status: "pending", message: "I can do it", offer_message: null,
    offer_message_flagged_hidden: false, created_at: "2026-10-30T12:00:00Z", updated_at: "2026-10-30T12:00:00Z",
    job: { ...offered(), id: jobId },
  });

  it("accepts through the Working card's handler, with this job's own row", async () => {
    state.job = offered();
    state.party = true;
    workingApps.rows = [workingRow("44444444-4444-4444-4444-444444444444", "app-other"), workingRow(state.job.id, "app-this")];
    renderPage();
    // The Working card is lazy: the 1 s default timed out on a loaded CI shard (#3987, 1042 ms).
    const accept = await screen.findByRole("button", { name: /Accept job/ }, { timeout: 5000 });
    expect(screen.queryByRole("button", { name: "See the offer" })).toBeNull();
    expect(screen.getByTestId("offer-dialogs")).toBeTruthy();
    fireEvent.click(accept);
    expect(offerAnswers).toEqual([["app-this", true]]);
  });

  it("declines after the card's own confirm", async () => {
    state.job = offered();
    state.party = true;
    workingApps.rows = [workingRow(state.job.id, "app-this")];
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Decline$/ }));
    expect(offerAnswers).toEqual([]);
    fireEvent.click(await screen.findByRole("button", { name: "Decline job" }));
    expect(offerAnswers).toEqual([["app-this", false]]);
  });

  // Q2605 (Jobs audit 1102b row 19): a direct offer asks first too (it declined in one tap beside Accept job).
  it("a direct offer (the Working list's synthetic row) declines after its confirm", async () => {
    state.job = row({ status: "open", direct_offer_status: "pending" });
    state.offeredToMe = true;
    workingApps.rows = [workingRow(state.job.id, `direct-${state.job.id}`)];
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Decline$/ }));
    expect(offerAnswers).toEqual([]);
    fireEvent.click(await screen.findByRole("button", { name: "Decline offer" }));
    expect(offerAnswers).toEqual([[`direct-${state.job.id}`, false]]);
  });

  // Q2601 (Jobs audit 1102b row 15): on the page the Decline / Accept pair sat 16 px inside the page's button column
  // (x 53-322 vs 37-338 at 375): the Working card's own side padding. On the page the offer box has none.
  // @mutate src/pages/jobs/jobPage/PageOfferPanel.tsx | <OfferedActions flush sticky app={app} | <OfferedActions sticky app={app}
  // @mutate src/pages/jobs/appliedJobCard/OfferedActions.tsx | className={`${flush ? "" : "px-4 "}py-3 space-y-2.5`} | className="px-4 py-3 space-y-2.5"
  it("the offer box on the page has no side padding of its own, so the pair lines up with the page's buttons", async () => {
    state.job = offered();
    state.party = true;
    workingApps.rows = [workingRow(state.job.id, "app-this")];
    const { container } = renderPage();
    await screen.findByRole("button", { name: /Accept job/ }, { timeout: 5000 });
    const box = container.querySelector("[data-page-offer] > div");
    expect(box).toBeTruthy();
    expect(box!.className).toMatch(/\bpy-3\b/);
    expect(box!.className).not.toMatch(/\bpx-\d/);
  });

  it("with no Working row for the job, the way to the offer stays (never a blank card)", async () => {
    state.job = offered();
    state.party = true;
    workingApps.rows = [workingRow("44444444-4444-4444-4444-444444444444", "app-other")];
    renderPage();
    await waitFor(() => expect(screen.getByRole("button", { name: "See the offer" })).toBeTruthy());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: /Accept job/ })).toBeNull();
  });
});

/*
 * Auditor 11 (11-01, the owner's job 7b1da54b): with a day set to finish, (2) the Helpr's row led with "Mark job
 * complete" days before the server allows it (continue_day_ahead); (4) the poster's pair was "SOS | Message" with
 * nobody at the job; (5) the header still read day 1.
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |     const doneLocked = (continueDay.doneAhead \|\| !!comeBackNote) && hiredFace.label === DONE_FACE_LABEL; |     const doneLocked = false;
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | ], { noCardSteps: continueDay.doneAhead, menuHost })} | ], { menuHost })}
 * @mutate src/pages/jobs/jobPage/useContinueDayActions.tsx |       posterExtras.push({ key: "continue-change", label: "Change day", go: open }); |       posterExtras.push();
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |   const continuingOn = continueDayHeader(continueDay.row); |   const continuingOn = null as string \| null;
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | <MineFaceNote note={continueDay.doneAheadNote ?? comeBackNote ?? hiredFace?.note} /> | <MineFaceNote note={hiredFace?.note} />
 * Q2680 (audit 1102e row 17): the header and the line under it in one format.
 * @mutate src/lib/continueDayCardWords.ts |   const words = when ? `Continuing ${when}` : "Continuing " + formatJobDate(row.new_date); |   const words = "Continuing " + formatJobDate(row.new_date);
 */
describe("job page: a day set to finish, still ahead (Auditor 11, 11-01)", () => {
  const ahead = jobLocalDateISO(3);
  const underWay = (over: Partial<JobPageRow> = {}) => row({
    customer_id: ME, helper_id: POSTER, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z",
    helper_dayof_confirmed_at: "2026-10-27T12:00:00Z", poster_confirmed_at: "2026-10-27T12:00:00Z",
    helper_on_the_way_at: "2026-10-28T12:00:00Z", helper_arrived_at: "2026-10-28T12:30:00Z",
    poster_confirmed_arrival_at: "2026-10-28T12:40:00Z", poster_confirmed_working_at: "2026-10-28T12:45:00Z", ...over,
  });
  const setDay = (over: Record<string, unknown> = {}) => ({
    id: "c1", job_id: "x", proposed_by: ME, new_date: ahead, new_start_time: "09:00:00", note: null, status: "set",
    helper_confirmed_at: "2026-11-01T12:00:00Z", ...over,
  });
  beforeEach(() => { continueState.row = null; continueCalls.length = 0; Element.prototype.scrollTo ??= () => {}; });

  it("the Helpr: no 'Mark it done' before the day; Message leads and the note says when", async () => {
    state.job = underWay({ customer_id: POSTER, helper_id: ME, proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"] });
    state.tracking = "working";
    state.party = true;
    const { unmount } = renderPage();
    // Without a day the same job leads with the done step (the fixture is the audit's state).
    await waitFor(() => expect(document.querySelector('[data-job-row="helpr"]')).toBeTruthy());
    expect(barNames(document.querySelector('[data-job-row="helpr"]') as HTMLElement)).toContain("Mark it done");
    unmount();
    continueState.row = setDay({ proposed_by: POSTER });
    renderPage();
    await screen.findByText(/You can mark it done on/);
    const names = barNames(document.querySelector('[data-job-row="helpr"]') as HTMLElement);
    expect(names).not.toContain("Mark it done");
    expect(names[names.length - 1]).toBe("Message Rhonda");
    expect(screen.getByText(/You can mark it done on \w{3}, \w{3} \d+, the day you set to finish\./)).toBeTruthy();
  });

  // @mutate src/pages/jobs/jobPage/JobPage.tsx | (continueDay.doneAhead \|\| !!comeBackNote) | continueDay.doneAhead
  it("JOB-486, the Helpr: an agreed come-back time still ahead holds 'Mark it done' the same way", async () => {
    state.job = underWay({ customer_id: POSTER, helper_id: ME, proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"] });
    state.tracking = "working";
    state.party = true;
    state.comeBack = "You can mark it done on Fri, Dec 4 at 2:00 PM, when you agreed to come back.";
    renderPage();
    await screen.findByText(state.comeBack);
    await screen.findByRole("button", { name: "Message Rhonda" });
    const names = barNames(document.querySelector('[data-job-row="helpr"]') as HTMLElement);
    expect(names).not.toContain("Mark it done");
    expect(names[names.length - 1]).toBe("Message Rhonda");
  });

  it("the poster: [Change day | Message], no SOS, and the header reads the continue day", async () => {
    continueState.row = setDay();
    state.job = underWay();
    state.party = true;
    state.moreCount = 1;
    state.leadCount = 0;
    renderPage();
    await screen.findByRole("button", { name: "Change day" });
    const names = barNames(document.querySelector('[data-job-row="poster"]') as HTMLElement);
    expect(names).toEqual(["Change day", "Message Rhonda"]);
    expect(screen.queryByRole("button", { name: "Set a different day" })).toBeNull();
    // Q2680: the header and the line under it use ONE format, the owner's "Thu, Nov 5 at 9:00 AM".
    const [y, m, d] = ahead.split("-").map(Number);
    const mon = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
    const when = `${formatJobDate(ahead).slice(0, 3)}, ${mon} ${d} at 9:00 AM`;
    expect(document.querySelector("[data-job-meta]")?.textContent).toMatch(new RegExp(`^Continuing ${when}`));
    expect(document.querySelector("[data-next-step]")?.textContent).toBe(`Rhonda confirmed ${when}`);
  });
});

// Owner #4 (11-08): the agreed day passed (start + 6 h) without "Mark done": the poster's "Didn't come back" sits in
// More options beside Change day; once sent, the line says Louisiana Helpr is reviewing and no day can be set.
// @mutate src/pages/jobs/jobPage/useContinueDayActions.tsx |   if (continueDayMissedOpen(row, job.helper_completed_at)) { |   if (false) {
// @mutate src/pages/jobs/jobPage/useContinueDayActions.tsx |   if (missedQ.data) { |   if (false) {
describe("owner #4: a missed continue day goes to Louisiana Helpr", () => {
  const lapsedDay = { id: "c1", job_id: "x", proposed_by: ME, new_date: "2026-11-01", new_start_time: "09:00:00", note: null, status: "set", helper_confirmed_at: "2026-11-01T12:00:00Z" };
  const underWay = () => row({
    customer_id: ME, helper_id: POSTER, status: "in_progress", helper_confirmed_at: "2026-10-27T12:00:00Z",
    helper_dayof_confirmed_at: "2026-10-27T12:00:00Z", poster_confirmed_at: "2026-10-27T12:00:00Z",
    helper_on_the_way_at: "2026-10-28T12:00:00Z", helper_arrived_at: "2026-10-28T12:30:00Z",
    poster_confirmed_arrival_at: "2026-10-28T12:40:00Z", poster_confirmed_working_at: "2026-10-28T12:45:00Z",
  });
  beforeEach(() => { continueState.row = null; missedState.open = null; Element.prototype.scrollTo ??= () => {}; });

  it("a lapsed agreed day: the poster's More options holds Didn't come back and opens its sheet", async () => {
    continueState.row = lapsedDay;
    state.job = underWay();
    state.party = true;
    state.moreCount = 1;
    state.leadCount = 0;
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "More options" }));
    fireEvent.click(await screen.findByRole("button", { name: "Didn't come back" }));
    expect(await screen.findByText("Photos of what's left (optional)")).toBeTruthy();
  });

  it("a report sent: the line says Louisiana Helpr is reviewing; no day to set", async () => {
    missedState.open = { reporter_side: "poster", created_at: "2026-11-02T12:00:00Z" };
    state.job = underWay();
    state.party = true;
    renderPage();
    await waitFor(() => expect(document.querySelector("[data-next-step]")?.textContent).toMatch(/Sent to Louisiana Helpr/));
    expect(screen.queryByRole("button", { name: /Set a day|Didn't come back/ })).toBeNull();
  });
});

// A3-44 rest (audit 2026-11-01, B137): the standing Helpr's "Leave series" is one more item in the row's More options
// (owner 2026-11-01 5:42 PM: a menu only when it holds 2+ items), with its confirm; never a second link beside the series line.
// @mutate src/pages/jobs/jobPage/JobPage.tsx | leadIsStep={faceIs === "step"} extras={withLeave.extras} menuHost={menuHost} /> | leadIsStep={faceIs === "step"} extras={extras} menuHost={menuHost} />
// @mutate src/pages/jobs/jobPage/HiredSeriesSection.tsx |               trigger={!leaveInMenu} |               trigger
// @mutate src/pages/jobs/jobPage/JobPage.tsx | go: () => setLeaveOpen(true), danger: true | go: () => {}, danger: true
// @mutate src/pages/jobs/jobPage/HiredSeriesSection.tsx |   const inMenu = canLeave && extras.length >= 1; |   const inMenu = canLeave;
describe("A3-44: Leave series sits in the hired Helpr's More options", () => {
  const TOMORROW = jobLocalDateISO(1);
  const series = (over: Partial<JobPageRow> = {}) => row({
    helper_id: ME, status: "accepted", helper_confirmed_at: "2026-10-27T12:00:00Z", date_needed: TOMORROW, start_time: "09:00",
    parent_job_id: null, recurrence_interval: "weekly", recurrence_days: [6], recurrence_weeks: 4, recurring_helper_id: ME, ...over,
  } as Partial<JobPageRow>);
  beforeEach(() => { seriesRead.endedOn = null; state.party = true; });

  it("the standing Helpr: More options lists Leave series and opens its confirm; no link beside the series line", async () => {
    state.job = series();
    renderPage();
    await screen.findByRole("button", { name: "Confirm you'll be at the job" });
    // Open the list once and wait for the series read (never a click inside waitFor: it loops on its own mutations).
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    const sheet = document.querySelector("[data-row-options]") as HTMLElement;
    await within(sheet).findByRole("button", { name: "Leave series" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    // Fix queue 1203 FTU-1737: beside the step (it opens the Working card), no "Open in Jobs".
    const listed = pageActions();
    expect(listed).toEqual(expect.arrayContaining(["Message Rhonda", "Leave series"]));
    expect(listed).not.toContain("Open in Jobs");
    expect(within(document.querySelector("[data-job-series]") as HTMLElement).queryByRole("button", { name: "Leave series" })).toBeNull();
    pressAction("Leave series");
    expect(await screen.findByRole("alertdialog", { name: /Leave "Pressure wash driveway"\?/ })).toBeTruthy();
  });

  it("with no other extra, Leave series is never a lone menu item: it stays the link (withLeaveSeries)", () => {
    const leave = { key: "leave-series" };
    expect(withLeaveSeries([], true, leave)).toEqual({ extras: [], inMenu: false });
    expect(withLeaveSeries([{ key: "message" }], true, leave)).toEqual({ extras: [{ key: "message" }, leave], inMenu: true });
    expect(withLeaveSeries([{ key: "message" }], false, leave)).toEqual({ extras: [{ key: "message" }], inMenu: false });
  });

  it("a Helpr who is not the standing Helpr, or an ended series: no Leave series anywhere", async () => {
    state.job = series({ recurring_helper_id: POSTER } as Partial<JobPageRow>);
    const { unmount } = renderPage();
    await screen.findByRole("button", { name: "Confirm you'll be at the job" });
    expect(pageActions()).not.toContain("Leave series");
    expect(screen.queryByRole("button", { name: "Leave series" })).toBeNull();
    unmount();
    seriesRead.endedOn = "2026-11-20";
    state.job = series();
    renderPage();
    await screen.findByText(/ · ended /);
    expect(pageActions()).not.toContain("Leave series");
    expect(screen.queryByRole("button", { name: "Leave series" })).toBeNull();
  });
});

/**
 * Q2599 part (Jobs audit 1102b row 13): on Posted the poster's card sat alone in the main column, so at 1440 the
 * Helpr's page split in two (a short card left with empty space under it, "Your pay / Apply" right) while every other
 * stage is one full-width card. The poster's card is now in the side card for every Helpr, so the main column is empty
 * and the card spans the page (the B107 empty-main rule).
 *
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |             {!isPoster && job.customer_id && <PostedBy posterId={job.customer_id} />} |             {isHired && job.customer_id && <PostedBy posterId={job.customer_id} />}
 */
describe("Q2599: the Helpr's Posted page is one column", () => {
  it("the poster's card is in the side card, and the main column holds nothing", async () => {
    state.job = row();
    renderPage();
    const posted = await screen.findByRole("region", { name: "Posted by" });
    expect(posted.closest("[data-job-side] [data-job-card]")).not.toBeNull();
    expect(document.querySelector("[data-job-main]")!.children.length).toBe(0);
  });
});

/**
 * W-RESCHED (walk 12-29): the poster asked to move Thu to Sat; the Helpr opened the job from the notice and the page said
 * only "Confirm on Wed", nothing to answer. The poster's own page said nothing of the request they had made.
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {dateChange.open && <PageScheduleChange | {false && <PageScheduleChange
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | continueDay.step ?? dateChange.step ?? ( | continueDay.step ?? (
 * @mutate src/pages/jobs/jobPage/PageScheduleChange.tsx | step: open && data?.responder_id === userId ? | step: open ?
 */
describe("job page, a new date asked for", () => {
  const booked = (helprIsMe: boolean) => row({
    customer_id: helprIsMe ? POSTER : ME, helper_id: helprIsMe ? ME : POSTER, status: "accepted", helper_confirmed_at: "2026-10-27T12:00:00Z",
  });
  const ask = (by: string, of: string) => ({ id: "ask-1", job_id: "33333333-3333-3333-3333-333333333333", requested_by: by, responder_id: of,
    old_date: DAY, old_start_time: "09:00:00", new_date: jobLocalDateISO(13), new_start_time: "10:00:00", status: "pending", expires_at: "2099-01-01T00:00:00Z" });
  beforeEach(() => { dateAsk.answers.length = 0; state.party = true; });
  const withAsk = (open: Record<string, unknown> | null) => { dateAsk.open = open; onTestFinished(() => { dateAsk.open = null; }); };

  for (const helprIsMe of [true, false]) {
    it(`${helprIsMe ? "the Helpr" : "the poster"} asked to move it answers on the page, and the next step says so`, async () => {
      withAsk(ask(POSTER, ME));
      state.job = booked(helprIsMe);
      renderPage(ME);
      fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
      await waitFor(() => expect(dateAsk.answers).toEqual([["ask-1", true]]));
      expect(screen.getByRole("button", { name: "Decline" })).toBeTruthy();
      expect(document.querySelector('[data-job-steps] [data-next-step="you"]')?.textContent).toMatch(/answer the new date or time/i);
    });

    it(`${helprIsMe ? "the Helpr" : "the poster"} who asked sees it waiting and can take it back`, async () => {
      withAsk(ask(ME, POSTER));
      state.job = booked(helprIsMe);
      renderPage(ME);
      fireEvent.click(await screen.findByRole("button", { name: "Withdraw request" }));
      await waitFor(() => expect(dateAsk.answers).toEqual([["ask-1", "withdraw"]]));
      expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
      expect(document.querySelector("[data-job-steps]")?.textContent).not.toMatch(/answer the new date/i);
    });
  }

  it("draws nothing with no request open", async () => {
    withAsk(null);
    state.job = booked(true);
    renderPage(ME);
    await act(async () => {});
    expect(document.querySelector("[data-job-schedule-change]")).toBeNull();
  });
});

/**
 * W-CREWDISP (walk 12-29): a report about one crew member. Her page said "Waiting on E2E to confirm your work" and its
 * button "Add photos"; nothing said there was a report to answer.
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | label: reportAboutMe ? t("jobPage.answerReport") : | label:
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | crewReport && { aboutMe: !!crewReport.report_words, answered: !!crewReport.answer } | null
 */
describe("job page, a crew member's part was reported", () => {
  it("the member it is about is told to answer, and the button opens the case", async () => {
    crewSides.rows = [{ helper_id: ME, report_words: "A new scratch", answer: null, report_photos: [], name: "Hallie H." }];
    onTestFinished(() => { crewSides.rows = []; });
    state.job = row({ customer_id: POSTER, helper_id: null, is_group_job: true, helpers_needed: 2, status: "disputed", has_active_dispute: true });
    state.party = true;
    state.onCrew = true;
    state.crewConfirmed = true;
    state.crewSlot = { id: "s", job_id: "j", helper_id: ME, status: "accepted", helper_confirmed_at: "t", helper_on_the_way_at: "t", helper_arrived_at: "t", poster_confirmed_arrival_at: "t", helper_completed_at: "t" };
    renderPage(ME);
    expect(document.querySelector('[data-job-steps] [data-next-step="you"]')?.textContent).toMatch(/answer the report about your part.*Pay is on hold/is);
    await pressWhenOffered("Answer the report");
    expect(await screen.findByTestId("dispute-case")).toBeTruthy();
  });
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | {crewReports.isError && ( | {false && (
  it("a report that did not load says so", () => {
    crewSides.failed = true;
    onTestFinished(() => { crewSides.failed = false; });
    state.job = row({ customer_id: POSTER, helper_id: null, is_group_job: true, helpers_needed: 2, status: "disputed", has_active_dispute: true });
    state.party = true; state.onCrew = true; state.crewConfirmed = true;
    renderPage(ME);
    expect(document.querySelector("[data-crew-report-error]")?.textContent).toContain("We couldn't load the report on this job");
  });
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | !!job.helper_completed_at && !job.poster_completed_at && !disputed; | !!job.helper_completed_at && !job.poster_completed_at;
  it("a Helpr whose finished job is disputed still reaches their card, where a report they opened is taken back", () => {
    state.job = row({ customer_id: POSTER, helper_id: ME, status: "disputed", payment_status: "escrow", has_active_dispute: true, helper_completed_at: "2026-10-28T15:00:00Z" });
    state.party = true;
    renderPage(ME);
    expect(pageActions()).toContain("Open in Jobs");
  });
});

/**
 * W-CREWOFFERPAGE (walk 12-29): an offered crew spot had Accept on its page and no way to say no, and no answer-by time.
 * @mutate src/pages/jobs/jobPage/useHelprPageExits.tsx | actions: [{ key: "crew-decline", label: t("jw.crewTurnDown"), go: () => setCancelOpen(true) }], | actions: [],
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | crewSlot: onCrew ? crewSlot.data : null, | crewSlot: null,
 */
describe("job page, a crew spot offered to me", () => {
  const offered = (over: Record<string, unknown> = {}) => {
    state.job = row({ customer_id: POSTER, helper_id: null, is_group_job: true, helpers_needed: 2, status: "accepted" });
    state.party = true;
    state.onCrew = true;
    state.crewConfirmed = false;
    state.crewSlot = { id: "s", job_id: "j", helper_id: ME, status: "accepted", helper_confirmed_at: null, helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, helper_completed_at: null, response_deadline: new Date(Date.now() + 20 * 3_600_000).toISOString(), ...over };
    renderPage(ME);
  };
  it("yes and no side by side, with the answer-by time; no asks first", async () => {
    offered();
    expect(document.querySelector('[data-job-steps] [data-next-step="you"]')?.textContent).toMatch(/accept your spot on the crew · by /i);
    const bar = document.querySelector('[data-job-row="helpr"]')!;
    expect([...bar.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Can't make it", "Accept my spot"]);
    fireEvent.click(within(bar as HTMLElement).getByRole("button", { name: "Can't make it" }));
    expect((await screen.findByRole("alertdialog")).textContent).toMatch(/Turn down this spot\?.*isn't a strike/s);
  });
  it("once accepted there is no such button", () => {
    offered({ helper_confirmed_at: "2026-10-27T12:00:00Z" });
    expect(screen.queryByRole("button", { name: "Can't make it" })).toBeNull();
  });
});
