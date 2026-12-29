/**
 * /jobs/:id for a signed-in member: the job page (boards 15/42 phone, 168/169 desktop). Before this a signed-in visitor
 * was bounced to /home?quickApply=<id>; the job now has a page of its own and that quick-apply sheet is what Apply opens.
 * One layout, two sides (spec §1.4, every member is both): the POSTER sees budget, how the money is held, a four-step
 * tracker and applicants; anyone else sees what they would take home (5% + 70c, helprFlatFee.ts via JobPrice's
 * computeNet) and Apply. Every number is real or hidden (§1.5); no street address before a hire (§1.6): city only.
 */
import { InstantBookPanel } from "@/components/jobs/InstantBookPanel";
import { useFeature } from "@/hooks/useFeature";
import { InstantBookingCard } from "@/components/jobs/InstantBookingCard";
import { Link, useNavigate } from "react-router-dom";
import { Briefcase } from "lucide-react";
import { NO_SHOW_ROW_ANCHOR } from "@/lib/reliabilityLadder";
import AppPage from "@/components/AppPage";
import { CountdownRows } from "@/components/job-card/CountdownRows";
import { collapsedClocks } from "@/components/job-card/collapsedClocks";
import { Button } from "@/components/ui/button";
import { noArrivalStep } from "./noArrivalStep";
import { ErrorState } from "@/components/ui/ErrorState";
import { JobCardSkeleton } from "@/components/ui/skeletons/JobCardSkeleton";
import { JobHeaderShare, MenuShareProvider, useJobMenuShare } from "./menuShare";
import { JobClosedForMe } from "./JobClosedForMe";
import { ScopeVideo } from "@/components/jobs/ScopeVideo";
import { safeScopeVideoUrl } from "@/lib/scopeVideo";
import { DeclutterGallery } from "@/components/declutter/DeclutterGallery";
import { getCategoryIcon } from "@/lib/categoryIcons";
import { getCity } from "@/lib/locationUtils";
import { formatJobDate, hasJobStarted } from "@/lib/dateUtils";
import { FactRow, whenLine } from "./jobFacts"; import { OpenJobFacts, SaveJobControl } from "./openJobFacts";
import { jobEyebrow, WHEN_IS_PLAN_STATUSES } from "./jobEyebrow";
import { useJobPage, useMyInstantBooking, useOfferedToMe, useOwesReview } from "./useJobPage";
import { seriesSummary } from "@/lib/format";
import { JobTracker, PosterPrice, PosterMoneyNotes, HelprPrice, HelprMoneyNotes, PostedBy, HiredHelpr, RevisionAsk, HiredPetCare, DeclutterJobOrigin } from "./JobPageParts";
import { OnTheWayNow, showsNow } from "./OnTheWayNow";
import { JobPageActionRow, type RowAction } from "./JobPageActionRow";
import { useHelprSos } from "./useHelprSos";
import { ReportJobControl } from "./ReportJobControl";
import { useExpiredRepost } from "./ExpiredRepost";
import { StickyActionSpacer } from "@/components/ui/StickyActionBar";
import { ViewerPrimaryBar, type ViewerPrimary } from "./ViewerPrimaryBar";
import { useMemberCard } from "./useMemberCard";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { approveDeadlineMs, reviewTimeLeft } from "./reviewTimeLeft";
import { GroupJobHelpers } from "@/components/GroupJobHelpers";
import { mapsSearchUrl } from "@/lib/mapsLink";
import { canLeaveSeries, HiredSeriesSection, useJobSeriesState, withLeaveSeries } from "./HiredSeriesSection";
import { NoApplicantsYet } from "./NoApplicantsYet";
import { HelprGuaranteePanel } from "@/components/guarantee/HelprGuaranteePanel";
import { jobPageViewerState } from "./viewerState";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { lazy, Suspense, useState } from "react";
import { usePosterHelperId } from "./usePosterHelperId";
import { CARD, HIDE_WHEN_BLANK } from "./blankCard";
import { JobDetailsText } from "./JobDetailsText";
import { CREW_ROSTER_STATUSES, DONE_FACE_LABEL, NO_ARRIVAL_WAITS } from "./jobPageSets";
import { posterStatusLine } from "@/components/job-card/jobStatusLine";
import type { Job } from "@/components/job-card/activityConstants";
import { usePageConfirmArrival } from "./usePageConfirmArrival";
import { usePageMarkFixDone } from "./usePageMarkFixDone"; import { MarkFixDoneConfirm } from "@/components/jobs/MarkFixDoneConfirm"; import { JobUnavailable } from "./JobUnavailable"; import { JobVisitSlot } from "./JobVisitSlot";
import { hiredHelprFace } from "./hiredHelprFace";
import { ApplyNextLine, HelprIdNeededLine, HelprPayoutHeldNotice, useHelprPageMore } from "./hiredPageMore";
import { HAS_HELPR, usePosterPageActions } from "./posterPageActions";
import { usePosterPageFlows } from "./usePosterPageFlows";
import { useContinueDayActions } from "./useContinueDayActions";
import { continueDayHeader, jobOnContinueDay } from "@/lib/continueDay";
import { useCardReconfirm } from "./useCardReconfirm";
import { usePosterFinish } from "./usePosterFinish";
import { useCaseOpen } from "./useCaseOpen";
import { useThreadClosed } from "./useThreadClosed";
import { JobTipLine } from "./JobTipLine";
import { useHelprPageExits } from "./useHelprPageExits";
import { PageScheduleChange, usePageScheduleChange } from "./PageScheduleChange";
import { MineFaceNote } from "@/components/job-card/MineJobFace";
import { doneFloorStart, useDoneFloorMinutesLeft } from "@/components/job-card/useDoneFloor";
import { PageApplySheet, usePageApply } from "./PageApplySheet";
import { JobProofPhotos } from "@/components/jobs/JobProofPhotos";
import { JobPhotoAsk } from "@/components/jobs/JobPhotoAsk";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobs";
import "@/lib/i18n/enJobPoster";
import "@/lib/i18n/enJobWorking";
import { useAgeGate } from "@/hooks/useAgeGate";
import { jobIsOverdue, jobIsUnfundedDraft } from "@/components/job-card/activityFilters";
import { isSellForMeJob, sellForMeDoneNote } from "@/lib/declutter/sellForMe";
import { NOT_RIGHT_LABEL } from "@/lib/releaseCopy";
import { crewPosterStep } from "@/components/tracker/crewPosterStep";
import { crewMemberLine, withCrewSlotStamps } from "@/components/tracker/crewMemberLine";
import { withCrewProgress } from "@/lib/crewProgress";
import { useCrewSlot } from "@/hooks/useCrewSlot";
import { useCrewSides } from "@/components/job-card/crewSidesData";
import { offerIsOut } from "./useWithdrawOffer";
import { RefundsSwitchProvider } from "@/components/refund/RefundsSwitch";
import { RefundRequestPanel } from "@/components/refund/RefundRequestPanel";
import { useRefundRequest } from "@/components/refund/refundParts";
import { useComeBackNote } from "@/components/refund/useComeBackNote";
import { tierFeePercent } from "@/lib/subscriptionTiers";
import { takesApplications } from "@/lib/takesApplications";
import { finishPostHref } from "@/pages/post-job/finishPostLink";

const DisputeTimelineDialog = lazy(() => import("@/components/DisputeTimelineDialog").then((m) => ({ default: m.DisputeTimelineDialog })));
const ReviewForm = lazy(() => import("@/components/ReviewPanel").then((m) => ({ default: m.ReviewForm })));
// JA-17: the Working card's Accept / Decline on this page; loaded only for a Helpr with an offer.
// From the job lists' chunk (it holds useActivityActions already), never a chunk of its own: see JobListPage.tsx.
const PageOfferPanel = lazy(() => import("@/components/job-card/JobListPage").then((m) => ({ default: m.PageOfferPanel })));

export default function JobPage({ id, userId }: { id: string; userId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Jobs in Spanish (A3-3): the page's headings, states and links follow the member's language.
  const { t, lang } = useLanguage();
  const { job: q, applicants, isPoster, myApplication, tracking, onCrew, crewConfirmed, closedForMe, notOpenYet } = useJobPage(id, userId);
  const offeredToMe = useOfferedToMe(id, !isPoster && q.data?.job.direct_offer_status === "pending");
  // A3-33 (audit 11-01): a crew member's own roster row (the Working card's read, shared by its query key).
  const crewSlot = useCrewSlot(id, userId, !isPoster && onCrew);
  // W-CREWDISP: an open report on a crew job: is it about this member, and have they answered? (their own row, RLS)
  const crewReports = useCrewSides(id, !isPoster && onCrew && q.data?.job.status === "disputed");
  const crewReport = crewReports.data?.[0] ?? null;
  const reportAboutMe = !!crewReport?.report_words && !crewReport.answer;
  const cardReconfirm = useCardReconfirm(q.data?.job, isPoster); // JOB-110: a hold only the poster can place again
  // CMP-4: the booked Helpr's instant booking (Confirm / Decline, the 2-hour countdown), the Working offer card's own.
  // Instant book is off for everyone (owner 11-01, switch 'instant_book'): no Book now list, no booking card.
  const instantBookOn = useFeature("instant_book");
  // The offer read is shared (useOfferedToMe), so the cached row is ignored too while the switch is off.
  const bookedUntil = useMyInstantBooking(id, instantBookOn && !isPoster && q.data?.job.direct_offer_status === "pending");
  const instantUntil = instantBookOn ? bookedUntil : null;
  // Q1586(c): the same under-18 grey-out as every other Apply; a tap says why, before the sheet and its uploads (JOBS-17).
  const { gate: ageGate, gatedProps: ageGatedProps } = useAgeGate();
  const trackingStatus = tracking.data ?? null;
  // The poster's "First L." (the same card PostedBy draws, so the read is shared), for "Waiting on Lexi".
  const posterId = q.data?.job.customer_id ?? null;
  const { card: posterCard, first: posterFirst } = useMemberCard(posterId, !isPoster);
  // The hired Helpr's first name, off the card the poster's Message button reads (posterPageActions), so the tracker
  // names who the page names: "Eli is working" (B49, 10-31). JA-49 (B107): a direct offer out names the OFFERED Helpr
  // (no helper_id yet; offered_to_helper_id is not selectable, so the poster reads get_job_offer_targets, as Messages does).
  const helperId = usePosterHelperId(id, isPoster, q.data?.job);
  const { card: helperCard, first: helperFirst } = useMemberCard(helperId);
  // Q2693: the Helpr who cancelled (their closed application), named as the page names people ("Eli cancelled ...").
  const cancelledHelprId = isPoster && q.data?.job.status === "open" ? applicants.data?.helprCancelled?.helperId ?? null : null;
  const cancelledHelprFirst = useMemberCard(cancelledHelprId).first;
  // Area 11 H3: a job cancelled after a no-show names who didn't show (report_helper_no_show clears helper_id).
  const noShowHelprId = isPoster && q.data?.job.status === "cancelled" && !q.data?.job.helper_id ? applicants.data?.noShowHelperId ?? null : null;
  const noShowHelprFirst = useMemberCard(noShowHelprId).first;
  // The poster's Instant Release (the card's own read, PostedJobActions): the work is approved for them, so no clock.
  const { profile: ownProfile } = useCurrentUser();
  const instantRelease = !!(ownProfile as { auto_release_on_complete?: boolean } | null)?.auto_release_on_complete;
  // JA-22 (Jobs audit 11-01): the hired Helpr's finished, paid job leads with "Leave a review" (the Working card's own
  // owesReview: paid or paying out, a poster to review, the window open, no review of theirs yet).
  const owed = useOwesReview(q.data?.job, userId, !isPoster);
  const owesReview = owed.owes;
  const [reviewOpen, setReviewOpen] = useState(false);
  const [caseOpen, setCaseOpen] = useCaseOpen(id);
  const [menuHost, setMenuHost] = useState<HTMLElement | null>(null); // the top bar's "..." slot (owner pick 11-08, JP2)
  const menuShare = useJobMenuShare(q.data?.job); // L23: share is a line in that menu when there is one (menuShare.tsx)
  const seriesState = useJobSeriesState(isPoster ? null : q.data?.job);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const sos = useHelprSos(q.data?.job, !isPoster, onCrew ? crewSlot.data ?? null : undefined); // #71; JOB-257 crew slot
  const helprExits = useHelprPageExits({ job: q.data?.job, userId, hired: !isPoster, crewSlot: onCrew ? crewSlot.data : null, onCancelled: () => navigate("/jobs") });
  const helprMore = useHelprPageMore({ job: q.data?.job, userId, hired: !isPoster, posterName: posterCard.data?.name ?? "", onChanged: () => void q.refetch() }); // FTU-0514
  const dateChange = usePageScheduleChange(q.data?.job, userId, isPoster ? "poster" : q.data?.job.helper_id === userId ? "helper" : null);
  const arrival = usePageConfirmArrival(isPoster ? q.data?.job : null, helperFirst ?? "");
  // Q2668: the hired Helpr's "Mark it done" on a job sent back for a fix (the Working card's own resolve_revision).
  const fixDone = usePageMarkFixDone(isPoster ? null : id, posterFirst, () => void q.refetch());
  const apply = usePageApply(isPoster ? null : q.data?.job, posterCard.data);
  // The Working card's own 30 minutes: Mark it done is greyed here too (useDoneFloor).
  const doneFloorMinutes = useDoneFloorMinutesLeft(doneFloorStart(q.data?.job.poster_confirmed_working_at, q.data?.job.helper_arrived_at));
  // The Posted card's own approve, cancel, edit and step flows, on this page (LEAD-JOBPAGE-LAYOUT, money half).
  const posterFlows = usePosterPageFlows({ jobId: id, enabled: isPoster, trackingStatus, onChanged: () => void q.refetch() });
  // Q2694 (lead 11-02): while a refund request is open, ITS line is the page's one next step (the side card's panel,
  // the same read by its query key): the tracker drops its own "Next:" line on both sides and Approve leaves the
  // poster's row, as during a dispute. Off with the refund_requests switch, as the panel is.
  const refundsOn = useFeature("refund_requests");
  const pj = q.data?.job;
  const refundParty = !!pj?.helper_id && !pj.is_group_job && (pj.customer_id === userId || pj.helper_id === userId);
  const refundAsk = useRefundRequest(id, refundsOn && refundParty);
  // JOB-486: the Helpr's done waits for an agreed come-back time (completion_before_come_back).
  const comeBackNote = useComeBackNote(id, pj, refundsOn && refundParty && pj?.helper_id === userId && (pj?.status === "in_progress" || pj?.status === "revision_requested"));
  const refundOpen = refundsOn && refundParty && refundAsk.data?.status === "open";
  const threadClosed = useThreadClosed(isPoster ? null : q.data?.job); // JWO-18: "See the chat", never "Message", once it has closed
  const repost = useExpiredRepost(q.data?.job, isPoster); // F116: an expired listing's one action under its line (desktop)
  const posterActions = usePosterPageActions({
    job: q.data?.job, userId, enabled: isPoster, flows: posterFlows, refundOpen,
    posterWait: isPoster && q.data ? posterStatusLine(q.data.job as unknown as Job, applicants.data?.pending ?? 0).id : null,
    open: q.data?.job.status === "open", pending: applicants.data?.pending ?? 0, total: applicants.data?.total ?? 0, onChanged: () => void q.refetch(),
  });

  // Couldn't finish: continue another day (owner 2026-11-01, Yusef's job): the poster's and the hired Helpr's controls.
  const continueDay = useContinueDayActions({
    job: q.data?.job,
    side: isPoster ? "poster" : q.data?.job.helper_id && q.data.job.helper_id === userId ? "helpr" : null,
    otherFirst: isPoster ? helperFirst : posterFirst,
    trackingStatus, refundOpen,
    onChanged: () => void q.refetch(),
  });
  // Owner 11-10: past its day with no done from the Helpr, the poster marks it done and releases (usePosterFinish).
  // Audit 11-21 (G15): releasing is still in More options when the Helpr never checked in (Area 03 H1 moved it off the
  // main button); the confirm now warns first, naming the no-show report instead.
  const finishBeforeArrival = isPoster && !!q.data && !q.data.job.is_group_job
    && NO_ARRIVAL_WAITS.has(posterStatusLine(q.data.job as unknown as Job, applicants.data?.pending ?? 0).id);
  const posterFinish = usePosterFinish({ job: q.data?.job, enabled: isPoster, day: continueDay.row, helperFirst, flows: posterFlows, refundOpen, notArrived: finishBeforeArrival });

  if (q.isPending) {
    return (
      <AppPage title={t("jobPage.title")} backTo="/jobs">
        <div role="status" aria-busy="true" aria-label={t("jobPage.loading")}><JobCardSkeleton /></div>
      </AppPage>
    );
  }
  if (q.isError) {
    return (
      <AppPage title={t("jobPage.title")} backTo="/jobs">
        <ErrorState variant="inline" title={t("jobPage.loadFailed")} body={t("jobPage.checkConnection")} onRetry={() => void q.refetch()} />
      </AppPage>
    );
  }
  if (!q.data) {
    // #33: the Helpr applied, the job closed to them: the Working row's own name, date and words (JobClosedForMe).
    if (closedForMe?.isPending || closedForMe?.data || notOpenYet?.isPending) return <JobClosedForMe closedForMe={closedForMe} checking={notOpenYet?.isPending} />;
    // FTU-1757: posted but not paid yet, so it isn't filled, expired or taken down. A failed read keeps the plain words.
    return <JobUnavailable jobId={id} userId={userId} waitsOnPayment={notOpenYet?.data === true} />;
  }

  const { job, party } = q.data;
  const hasPhoto = (job.photos ?? []).some((u) => !!u);
  const hasVideo = !!safeScopeVideoUrl(job.scope_video_url);
  // A crew member is hired through the roster (helper_id is null on a crew job, A2-B8): street, tracker, Working card.
  const isHired = !isPoster && ((!!job.helper_id && job.helper_id === userId) || onCrew);
  // FTU-1450 (owner 11-20): the street once accepted (or a confirmed crew seat); before that the town and when it comes.
  const streetOpen = isHired && (onCrew ? crewConfirmed : !!job.helper_confirmed_at);
  const eyebrow = jobEyebrow(job.category);
  // The offered or hired Helpr (helper_id is set from the offer on): the street, as on their Working card.
  // The city here; the street once, on the Address line below for the offered or hired Helpr (F7, JOBS2-39: it was printed twice in a row).
  // A SET continue day (Auditor 11, 11-01): the first line is the next visit, "Continuing Thu 11/5 at 9 AM" (Q2680).
  const continuingOn = continueDayHeader(continueDay.row);
  const when = continuingOn ?? whenLine(job);
  const town = job.location ? getCity(job.location) : "";
  const open = job.status === "open";
  const pending = applicants.data?.pending ?? 0;
  const total = applicants.data?.total ?? 0;
  // The Apply sheet (with its note field and the server's own checks) is the
  // quick-apply flow; the page opens it rather than growing a second one.
  const canApply = !isPoster && !party && takesApplications(job); // JOB-134: a crew job's free spot too

  // Every viewer state, one table (viewerState.ts): applied, offered, hired, declined, closed, own job.
  const viewer = jobPageViewerState({ isPoster, userId: userId ?? null, job, myApplication: myApplication.data, posterFirst, onCrew, offeredToMe });
  // Q2595 (1102b row 9): someone never hired, on a job that is over (expired, cancelled, filled by someone else), has no
  // pay to read and no address coming: no money box, no address line, a way on (Browse jobs). Q2673 (1102e row 5): a
  // Helpr who cancelled has given the job up, even though it is open again: no pay, no "street address is shared" line.
  // JFI-15: nor one whose application was turned down or closed; an offer made again is "see_offer", never "none".
  const applicationClosed = myApplication.data?.status === "rejected";
  const closedToMe = !isPoster && !isHired && !instantUntil && viewer.action.kind === "none" && ((!party && !takesApplications(job)) || applicationClosed);
  // The job's own Working card, in its live bucket, opened (F10): `?job=` names a job on Working (`?highlight=` there
  // is an application id), and `open=1` expands the card instead of only pulsing it.
  const highlight = `/jobs?tab=working&job=${encodeURIComponent(job.id)}&open=1`;
  // The poster's own line, the one the Posted card and this page's tracker print (posterStatusLine): when it asks
  // them to confirm the Helpr arrived, the button here does it (F14), instead of sending them to the card.
  const posterWait = isPoster ? posterStatusLine(job as unknown as Job, pending).id : null;
  // The hired Helpr (F26): the Working card's own next-step button, plus Message and the street address.
  const messagePoster = () => navigate(job.customer_id ? `/messages?jobId=${encodeURIComponent(job.id)}&userId=${job.customer_id}` : "/messages");
  const openWorking = () => navigate(highlight);
  const dayJob = jobOnContinueDay(job, continueDay.row, trackingStatus); // Q2789: a SET continue day reads the new day (date; day 1's check-ins only once the row reaches them)
  const hiredFace = isHired && viewer.action.kind === "open_working"
    ? hiredHelprFace(dayJob, { userId, posterFirst, trackingStatus, doneFloorMinutes, open: openWorking, message: messagePoster, owesReview, review: () => setReviewOpen(true), crewSlot: crewSlot.data, application: myApplication.data, markFixDone: () => fixDone.setAsking(true), markingFix: fixDone.marking })
    : null;
  // The poster's own step on this page, over posterPageActions' (undefined: theirs).
  // Area 03 H1 (design audit 11-18, money safety): a Helpr who never arrived (No-show? / hasn't checked in) puts
  // "Report no-show" in the sticky main button, never "Mark done and release" (that paid the no-show Helpr in one
  // tap); the release moves into the "..." menu below (guard: src/test/area03JobsPoster.test.tsx). The report is the card's own NoShowDialog (posterFlows.noShow).
  const noShowLead = !job.is_group_job && NO_ARRIVAL_WAITS.has(posterWait ?? "");
  const posterStep = posterWait === "confirm_arrival"
    ? { label: arrival.confirming ? t("jp.confirming") : t("jp.confirmArrived"), go: arrival.ask, disabled: arrival.confirming }
    : noShowLead
    ? { label: t("jp.reportNoShow"), go: posterFlows.noShow, disabled: !posterFlows.ready, plain: true }
    : jobIsUnfundedDraft(job)
    // JOBS-9: an unpaid job is on no list (owner 2026-09-27), so Manage job opened a list without it. Area 03 H2: it says
    // what it does, "Pay to post" (the copy, paid at its own checkout; owner 2026-09-27: no "finish paying" on a server
    // row), never "Post this job again" on a job that reads open.
    ? { label: t("jp.payToPost"), go: () => navigate(finishPostHref(job.id)) } // JOB-078: the finish link, not the repost one
    // LEAD-JOBPAGE-LAYOUT (owner 2026-10-31): the step due now, or the next useful thing; never "Manage job"
    // (posterPageActions.tsx: confirm, approve, cancel and the card's steps all on this page).
    : cardReconfirm.step;
  // The hired Helpr's row (owner 2026-11-01, the poster's rules, JobPageActionRow.tsx): the Working card's step leads on
  // the right, Message and "Open in working" beside it (one, or More options); when the face's button IS Message or Open
  // in working, it leads and the other sits beside it. JA-30: while a dispute is open "See the case" opens the case itself
  // (DisputeTimelineDialog); owner pick 11-08 (JP2): it is the primary while no step of the page's own is due, Message beside it.
  const seeCase: RowAction | null = party && (isPoster || isHired) && (job.status === "disputed" || !!job.has_active_dispute)
    ? { key: "see-case", label: reportAboutMe ? t("jobPage.answerReport") : t(isHired && job.has_active_dispute ? "jobPage.addYourSide" : "jobPage.seeCase"), go: () => setCaseOpen(true) } : null;
  const { row: hiredRow, leaveInMenu } = (() => {
    if (!hiredFace) return { row: null, leaveInMenu: false };
    const msg: RowAction | null = job.customer_id && !job.is_group_job ? { key: "message", label: threadClosed ? t("jp.seeChat") : `Message ${posterFirst ?? "them"}`, go: messagePoster, inMenu: threadClosed } : null;
    // Q2598 (Jobs audit 1102b row 12, JA-18 / A3-12): ONE name for this menu, "Open in Jobs", alone or in a pair
    // (it read "Open in Jobs" in a pair and "Open in working" in More options).
    const work: RowAction = { key: "working", label: t("jw.page.openInJobs"), go: openWorking };
    // JA-18: a face that opens the Working card ("See your crew steps") IS "Open in working": never both.
    // A continue day still ahead (Auditor 11, 11-01): the server refuses "done" until that day (continue_day_ahead),
    // so the row never leads with Mark job complete then; Message leads and the note under it says when.
    const doneLocked = (continueDay.doneAhead || !!comeBackNote) && hiredFace.label === DONE_FACE_LABEL;
    const faceIs = doneLocked ? (msg ? "message" : "working") : hiredFace.onClick === messagePoster ? "message" : hiredFace.onClick === openWorking ? "working" : "step";
    const lead: RowAction = faceIs === "message" && msg ? msg
      : faceIs === "working" ? { ...work, label: doneLocked ? work.label : hiredFace.label }
      : { key: "step", label: hiredFace.label, go: hiredFace.onClick, disabled: !!hiredFace.disabled };
    // No Open in Jobs on a cancelled job (L27 JA-F2), a paid one (F287) or one awaiting approval (polish 11-27 #112);
    // FTU-1737: nor beside a live tracker step (face.step), which opens the Working card itself (JA-18).
    const disputed = job.status === "disputed" || !!job.has_active_dispute;
    // W-CREWOFFERPAGE: an offered crew spot is a yes or a no, side by side, as a one-Helpr offer is.
    const crewOffer = helprExits.actions.some((a) => a.key === "crew-decline");
    const waitingApproval = !!job.helper_completed_at && !job.poster_completed_at && !disputed; // disputed: taking a report back is on that card
    const extras = [faceIs === "step" ? seeCase : null, msg, (faceIs === "step" && !!hiredFace.step && !hiredFace.disabled) || job.status === "cancelled" || job.payment_status === "released" || waitingApproval || crewOffer ? null : work, ...helprExits.actions, ...helprMore.actions, sos.action].filter((a): a is RowAction => !!a && a.key !== lead.key);
    // Continue another day: a set day the Helpr has not confirmed leads; "Not finished? Set a day" sits with the others.
    // A3-44: "Leave series" joins More options only when that makes 2+ items (owner 5:42 PM); else it stays a link.
    const leaveAction: RowAction = { key: "leave-series", label: "Leave series", go: () => setLeaveOpen(true), danger: true };
    const canLeave = canLeaveSeries(job, userId, seriesState.data?.series_ended_on ?? null, isPoster);
    // Owner pick 11-08 (JP2): "Not finished? Set a day" is in the "..." menu with the others, never a link under the bar.
    const dayExtras = [...continueDay.helprExtras, ...(continueDay.setDay ? [continueDay.setDay] : [])];
    if (continueDay.helprLead) {
      const withLeaveDay = withLeaveSeries([...(faceIs === "step" ? [] : [lead]), ...extras, ...dayExtras], canLeave, leaveAction);
      return { row: <JobPageActionRow tag="helpr" lead={continueDay.helprLead} leadIsStep extras={withLeaveDay.extras} menuHost={menuHost} />, leaveInMenu: withLeaveDay.inMenu };
    }
    if (seeCase && faceIs !== "step") {
      const withLeaveCase = withLeaveSeries([lead, ...extras, ...dayExtras], canLeave, leaveAction);
      return { row: <JobPageActionRow tag="helpr" lead={seeCase} leadIsStep extras={withLeaveCase.extras} menuHost={menuHost} />, leaveInMenu: withLeaveCase.inMenu };
    }
    // F291 (audit 11-10): on a cancelled job the Helpr's row leads with a way to other work ("Find a job"), Message beside it.
    if (job.status === "cancelled") {
      const findAnother: RowAction = { key: "find-another", label: "Find a job", go: () => navigate("/browse") };
      const withLeaveGone = withLeaveSeries([...(faceIs === "step" ? [] : [lead]), ...extras, ...dayExtras], canLeave, leaveAction);
      return { row: <JobPageActionRow tag="helpr" lead={findAnother} leadIsStep={false} extras={withLeaveGone.extras} menuHost={menuHost} />, leaveInMenu: withLeaveGone.inMenu };
    }
    const withLeave = withLeaveSeries([...extras, ...dayExtras], canLeave, leaveAction);
    return { row: <JobPageActionRow tag="helpr" lead={lead} leadIsStep={faceIs === "step"} extras={withLeave.extras} menuHost={menuHost} />, leaveInMenu: withLeave.inMenu };
  })();
  // JA-17: after an answer on the page, re-read the job, my application and the pending-offer row (useOfferedToMe).
  const refetchPage = () => {
    void q.refetch();
    void myApplication.refetch();
    void queryClient.invalidateQueries({ queryKey: [...queryKeys.jobs.all, "page-offered-to-me", job.id] });
  };
  // Shown only while the Working row is read, or if it has none for this job: the old way to the offer.
  const seeOffer = <Button variant="primary" size="lg" className="w-full rounded-full text-ds-16" onClick={() => navigate(highlight)}>{wordInLang("jw.page.seeOffer", "See the offer")}</Button>;
  // Everyone else's one button: Apply, View application, Open in working.
  const primary: ViewerPrimary | null = isPoster || hiredFace
    ? null
      // CMP-4: an instant booking is answered on its card below, never "See the offer" (or Apply after a decline).
    : instantUntil
      ? null
    : viewer.action.kind === "open_working"
      ? { label: t("jw.page.openInJobs"), go: openWorking }
      // JA-17: an offer is answered on this page (PageOfferPanel below), never by leaving it for the Working card.
      : viewer.action.kind === "see_offer"
        ? null
        : viewer.action.kind === "view_application"
          ? { label: t("jw.page.viewApp"), go: () => navigate(highlight) }
          : viewer.action.kind === "apply" && canApply
            // The apply sheet opens over THIS page (F9), the flow Home runs (PageApplySheet).
            ? { label: t("jw.page.apply"), go: ageGate("apply", () => void apply.flow.handleApplyRequest(job.id)), gated: ageGatedProps("apply") }
            : closedToMe
              ? { label: t("jw.page.browse"), go: () => navigate("/browse") }
              : null;

  // JA-48 / JA-49: an offer or a booking out to one Helpr; the page waits on them, never on "more applicants".
  // Q2604: a Hire's offer (accepted, not confirmed) is out too, and says until when (response_deadline).
  const offerOut = isPoster && offerIsOut(job);
  const offerUntil = job.status === "accepted" ? job.response_deadline ?? null : job.direct_offer_expires_at ?? null;
  // JA-27: a no-show put this job back up (the closed application's time); null when there was none.
  const noShowAt = isPoster && open ? applicants.data?.noShowAt ?? null : null;
  const noShowRepostedOn = noShowAt === null ? null : noShowAt ? formatJobDate(noShowAt.slice(0, 10)) : "";
  // Q2693 (audit 1102e row 2): the hired Helpr cancelled and the job went back up: the poster's line says who and when.
  const cancelledRow = isPoster && open && !job.helper_id ? applicants.data?.helprCancelled ?? null : null;
  const helprCancelled = cancelledRow ? { name: cancelledHelprFirst, at: cancelledRow.at } : null;
  // Board 57: the poster's open, paid job nobody has applied to yet (never while an offer or booking is out, JA-48/49).
  // S38 (audit 11-21): its card is the page's one status card (no "Waiting for Helprs to apply" card above it; a no-show
  // or a Helpr's cancel keeps the steps card, which says so), and its Copy link is the page's one share (L23).
  const noApplicantsCard = isPoster && open && !offerOut && (job.payment_status === "escrow" || job.payment_status === "held") && !applicants.isLoading && !!applicants.data && total === 0;
  const cardIsStatus = noApplicantsCard && !noShowAt && !helprCancelled;
  const canShare = open && !jobIsUnfundedDraft(job) && !(noShowAt != null && hasJobStarted(job.date_needed, job.start_time ?? null)); // FTU-0382: nobody can apply to a past date
  const share = canShare && !menuShare.inMenu && !noApplicantsCard ? <JobHeaderShare job={job} /> : null;
  // The review window, IN the next-step line (owner 11-01: "Next: approve Yusef's work · 23h 52m left, then Helpr
  // support steps in"); nothing releases on a timer (owner 2026-10-23), so the words say who steps in.
  // F274: a sent fix is timed by revision_acceptance_deadline, a fix not sent yet has no clock (approveDeadlineMs).
  const approveBy = isPoster && (posterWait === "approve" || posterWait === "revision_fixed") && !instantRelease ? approveDeadlineMs(job) : null; // JOB-292: fix-sent too
  const approveLeft = approveBy == null ? null : reviewTimeLeft(approveBy);
  const posterDetails = job.description?.trim() ?? "";
  const helprPrice = isPoster || closedToMe ? null : <HelprPrice job={job} noShow={myApplication.data?.closed_reason === "no_show"} />;
  // Q2599 (owner 11-02, mockup 4 overruled here): the price is in the header row at EVERY width, beside the title
  // block as on a phone; never a separate "Job price" / "Your pay" box in the side card at computer size.
  const price = isPoster ? <PosterPrice job={job} /> : helprPrice;
  const moneyNotes = isPoster
    ? <PosterMoneyNotes job={job} total={total} loading={applicants.isLoading} />
    : closedToMe ? null : <HelprMoneyNotes job={job} hired={isHired} noShow={myApplication.data?.closed_reason === "no_show"} />;

  /*
   * JOB PAGE LAYOUT V2 (owner 2026-11-01 12:00 PM, mockups 4 and 5 in ~/Documents/Louisiana Helpr):
   *  1. the title in the top bar, the category, day and town under it (and on a phone the price on the right);
   *  2. Details FIRST (a phone shows two lines and "Show more");
   *  3. the status line (the NEXT STEP, owner 12:05 PM) and the tracker, full width;
   *  4. the main column: Photos from the job, the job's own photos, the crew, what to fix;
   *  5. the side card (sticky on a computer): the price and the one money sentence, the other person's card, and the
   *     buttons SIDE BY SIDE with the green one on the RIGHT (JobPageActionRow); the Helpr Guarantee small under it.
   * Guard: src/test/jobPageLayoutV2.test.tsx.
   */
  return (
    <MenuShareProvider value={canShare ? menuShare.ctx : null}>
    <AppPage
      title={job.title}
      backTo={isPoster ? "/posts" : "/jobs"}
      titleActions={<>{share}{!isPoster && !isHired && job.status === "open" && <SaveJobControl jobId={job.id} userId={userId} />}{!isPoster && <ReportJobControl jobId={job.id} posterId={job.customer_id ?? null} posterFirst={posterFirst} hired={isHired} job={job} />}<span ref={setMenuHost} data-job-menu-host="" className="contents" /></>}
    >
      <div data-job-page="" data-layout="v2" className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-x-6 lg:gap-y-5">
        {/* Audit 11-21 (G14): two real columns from 1024 up, head / Details / tracker / main LEFT, the side card RIGHT from
            the top (sticky); the capped head beside an empty half is gone. Guard: jobPageHeadKeepsLeftColumn.test.ts. */}
        <section aria-label={t("jobPage.summary")} data-job-head="" className="space-y-2 lg:col-start-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              {/* Owner 11-01: the category on its own line (semibold primary); the day, time and place are the facts
                  rows below (owner pick 11-08, JP1: label/value rows, not a muted line of dots). */}
              <p data-job-category="" className="text-ds-14 font-semibold text-primary">{eyebrow}</p>
            </div>
            {price}
          </div>
          {moneyNotes}
          {(isPoster || isHired) && <JobTipLine job={job} userId={userId} posterFirst={posterFirst} />}{/* JWO-21 */}
          <dl data-job-facts="" className="border-y border-border">
            {when && <FactRow label={t(WHEN_IS_PLAN_STATUSES.has(job.status ?? "") ? "jobPage.scheduledRow" : "jobPage.whenRow")} data-job-meta="">{when}</FactRow>}
            {/* JA-20: the hired Helpr's street opens Maps; JA-25: not once the job is cancelled. The street once,
                here, for the hired Helpr (F7, JOBS2-39); the town for everyone else. */}
            {streetOpen && job.location && job.status !== "cancelled" ? (
              <FactRow label={t("jobPage.addressRow")} data-job-address="">
                <a href={mapsSearchUrl(job.location)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{job.location}</a>
              </FactRow>
            ) : town ? <FactRow label={t("jobPage.whereRow")} data-job-town="">{town}{isHired && !streetOpen && job.status !== "cancelled" && <span data-job-street-later="" className="block text-ds-13 text-muted-foreground">{t("jobPage.streetAfterAccept")}</span>}</FactRow> : null}
            {/* JOBS-18: every visit, before they apply or answer; the hired Helpr and the poster read it in HiredSeriesSection (A3-44). */}
            {!isHired && !isPoster && seriesSummary(job) && <FactRow label={t("jobPage.visitsRow")} data-job-series="">{`${seriesSummary(job)} · ${t("jw.payPerVisit")}`}</FactRow>}{!isHired && !isPoster && <OpenJobFacts job={job} />}
          </dl>
        </section>

        {(posterDetails || hasVideo) && (
          <div data-job-details="" className="space-y-4 lg:col-start-1">
            {/* The poster's scope video (A2-B6), for the poster and the Helpr alike; nothing when there is none. */}
            {hasVideo && <ScopeVideo url={job.scope_video_url} />}
            {posterDetails && <JobDetailsText text={posterDetails} />}
          </div>
        )}

        {!cardIsStatus && (
        <section aria-label={t("jobPage.where")} data-job-steps="" className={`${CARD} space-y-4 p-4 empty:hidden lg:col-start-1 lg:p-5`}>
          {/* Owner 2026-11-01: "Yusef is on the way · since 8:51 AM" and where he is, ABOVE the tracker. */}
          {/* JOB-268: a SET continue day reads the new day (dayJob), "on the way back"; a proposed day hides the block. */}
          {/* G6: no "on the way since Mon, Nov 9" over a no-show; the next line is the card's sentence (continueStep). */}
          {isPoster && (!continueDay.row || continueDay.row.status === "set") && !noShowLead && <OnTheWayNow job={dayJob} helperFirst={helperFirst} trackingStatus={trackingStatus} back={!!continueDay.row} />}
          <JobTracker job={!isPoster && onCrew ? withCrewSlotStamps(dayJob, crewSlot.data) : isPoster ? withCrewProgress(dayJob, posterFlows.crewRoster) : dayJob} side={isPoster ? "poster" : isHired ? "helpr" : null} trackingStatus={trackingStatus}
            hideNext={refundOpen || (isPoster && (!continueDay.row || continueDay.row.status === "set") && !noShowLead && posterWait !== "confirm_arrival" && showsNow(dayJob, trackingStatus)) || (isPoster && open && applicants.isError)}
            otherFirst={isPoster ? helperFirst ?? noShowHelprFirst : posterFirst}
            pendingApplicants={isPoster && applicants.data ? pending : undefined}
            offerOut={offerOut} offerUntil={offerUntil} noShowRepostedOn={noShowRepostedOn} approveLeft={approveLeft} helprCancelled={helprCancelled}
            crewMember={!isPoster && onCrew ? { confirmed: crewConfirmed } : undefined}
            continueStep={continueDay.step ?? dateChange.step ?? (isPoster && noShowLead ? noArrivalStep(job as unknown as Job, pending, helperFirst)
              : isPoster && job.is_group_job ? crewPosterStep(posterFlows.crewRoster, posterFlows.crewNames ?? {}, job)
              : !isPoster && onCrew ? crewMemberLine(crewSlot.data, job.status, posterFirst, jobIsOverdue(job), crewReport && { aboutMe: !!crewReport.report_words, answered: !!crewReport.answer }) : null)} />
          {/* JA-34 (audit 11-01): the card's own clock ("28m until the job starts"), so the page knows what its card knows. */}
          {(isPoster || isHired) && job.status === "accepted" && <CountdownRows variant="bare" clocks={collapsedClocks({ ...job, status: job.status }, isPoster)} />}
          {repost.inline}{isHired && <HelprIdNeededLine job={job} />}{/* FTU-0322 */}{isHired && <HelprPayoutHeldNotice job={job} hired />}{/* FTU-1738 */}
        </section>
        )}
        {dateChange.open && <PageScheduleChange job={job} userId={userId} side={isPoster ? "poster" : "helper"} otherFirst={isPoster ? helperFirst : posterFirst} />}
        {crewReports.isError && (
          <div data-crew-report-error="" className="lg:col-start-1">
            <ErrorState variant="inline" title={wordInLang("jw.page.reportFailed", "We couldn't load the report on this job")} body={t("jobPage.checkConnection")} onRetry={() => void crewReports.refetch()} />
          </div>
        )}
        {cardReconfirm.note}
        {noApplicantsCard && <NoApplicantsYet job={job} onBoost={posterFlows.canBoost && !jobIsUnfundedDraft(job) ? posterFlows.boost : null} />}

        <div data-job-main="" className="flex min-w-0 flex-col gap-4 empty:hidden lg:col-start-1">
          {(isPoster || isHired) && <RevisionAsk job={job} side={isPoster ? "poster" : "helpr"} posterFirst={posterFirst} />}
          {isHired && <HiredPetCare job={job} userId={userId} crewConfirmed={crewConfirmed} />}{/* Owner 12-09: visits Helprs asked for, answered here (lazy). */}<JobVisitSlot show={isPoster && open} jobId={job.id} userId={userId} side="poster" job={job} />
          {/* The Helpr's photos, as soon as they're submitted: the job's two parties only, off the party read. Big, in the main column (mockup 4). */}
          {party && (isPoster || isHired) && ((job.proof_before_urls ?? []).some(Boolean) || (job.proof_after_urls ?? []).some(Boolean)) && (
            <section aria-label={t("jobPage.photos")} className={`${CARD} p-4 lg:p-5`}>
              <JobProofPhotos beforeUrls={job.proof_before_urls} afterUrls={job.proof_after_urls} />
            </section>
          )}
          {/* PRO-01: the photo answer stays here so it can be changed at any time. */}{isPoster && job.status === "completed" && (job.is_group_job || (job.proof_after_urls ?? []).some(Boolean)) && <JobPhotoAsk jobId={job.id} />}
          {/* JA-32 (audit 11-01): a crew's roster on the page itself. */}
          {isPoster && job.is_group_job && posterFlows.ready && CREW_ROSTER_STATUSES.has(job.status ?? "") && (
            <section aria-label={t("jobPage.crew")} data-job-crew="" className={`${CARD} p-4`}>
              <GroupJobHelpers jobId={job.id} helpersNeeded={job.helpers_needed || 2} isOwner jobStatus={job.status}
                initialHelpers={posterFlows.crewRoster ?? []} dateNeeded={job.date_needed} startTime={job.start_time} createdAt={job.created_at}
                onCancelJob={posterFlows.cancel}
                onMessage={(helprId) => navigate(helprId ? `/messages?jobId=${encodeURIComponent(job.id)}&userId=${helprId}` : "/messages")} />
            </section>
          )}
          {/* A real photo or nothing (audit #8): the poster's own photos of the job. */}
          {hasPhoto && (
            <div data-job-photos="">
              <DeclutterGallery urls={job.photos ?? []} category={job.category} title={job.title} icon={job.category === "other" ? Briefcase : getCategoryIcon(job.category)} shape="banner" />
            </div>
          )}
          {(isHired || isPoster) && <HiredSeriesSection job={job} userId={userId} isPoster={isPoster && !isHired}
            leaveInMenu={leaveInMenu} leaveOpen={leaveOpen} onLeaveOpenChange={setLeaveOpen} />}
          {/* CMP-4: the poster's top 3 with Book now, or who is booked and until when. Nothing when nobody qualifies. */}
          {instantBookOn && isPoster && !job.is_group_job && job.status === "open" && <InstantBookPanel jobId={job.id} />}
          {/* Audit 11-21 (G5): the applicants read failed and the page showed "Pick your Helpr" with no list, no error
              and no retry, so the poster could not tell whether anyone applied. Say so, with Try again; the tracker's
              next step waits for the count (hideNext above). */}
          {isPoster && open && applicants.isError && (
            <div data-applicants-error="">
              <ErrorState variant="inline" title={wordInLang("jw.page.applicantsFailed", "We couldn't load your applicants")} body={t("jobPage.checkConnection")} onRetry={() => void applicants.refetch()} />
            </div>
          )}
        </div>

        {/* G14: column 2 from row 1 (row-span-4: head, Details, steps, main). Sticky top-2: the scroll area starts under the
            top bar, so top-24 set the card 88px below the head (166 vs 78 at 1440). */}
        <aside aria-label={t("jobPage.side")} data-job-side="" className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-2 lg:col-start-2 lg:row-start-1 lg:row-span-4 lg:self-start">
          <section data-job-card="" className={`${CARD} space-y-4 p-4 ${HIDE_WHEN_BLANK} lg:p-5`}>
            {/* CMP-4: the booked Helpr's card, the same one the Working offer card shows (InstantBookingCard). */}
            {!isPoster && instantUntil && <InstantBookingCard jobId={job.id} title={job.title} declineUntil={instantUntil} sticky />}
            {viewer.status && !(!isPoster && instantUntil) && <p data-viewer-status="" className="text-ds-14 font-semibold text-foreground">{viewer.status}</p>}
            {/* Owner 2026-11-01: the other person's card sits ABOVE the buttons. */}
            {isPoster && job.helper_id && !job.is_group_job && HAS_HELPR.has(job.status ?? "") && <HiredHelpr helprId={job.helper_id} />}<DeclutterJobOrigin jobId={job.id} show={isPoster || isHired} />{/* DEC-534 */}
            {/* Q2599 (Jobs audit 1102b row 13): every Helpr, hired or not, sees the poster's card here. On Posted it sat
                alone in the main column, so the page split in two at 1440 (a short card left, pay and Apply right)
                while every other stage is one full-width card. */}
            {!isPoster && job.customer_id && <PostedBy posterId={job.customer_id} />}
            {/* Reported as a no-show (closed_reason 'no_show'): where the strikes are explained. */}
            {myApplication.data?.closed_reason === "no_show" && <Link to={`/rules#${NO_SHOW_ROW_ANCHOR}`} className="text-ds-14 font-medium text-primary underline underline-offset-2">{wordInLang("jw.page.noShowHow", "How no-show strikes work")}</Link>}
            {/* The note sent with a new day is shown here to the two parties only, never in a notice (Q223). */}
            {continueDay.row?.note && (
              <p data-continue-day-note="" className="text-ds-14 text-muted-foreground break-words">{wordInLang("jw.page.dayNote", `Note with the new day: ${continueDay.row.note}`, { note: continueDay.row.note })}</p>
            )}
            {/* Q2694 (audit 1102e row 6): an open refund request on the page itself, both sides (amount, reason, answer-by;
                the Helpr's Answer opens Accept / Say no), the Working and Posted cards' own panel behind the same switch. */}
            {party && (isPoster || isHired) && !!job.helper_id && !job.is_group_job && (
              <RefundsSwitchProvider>
                <div data-job-refund="" className="-mx-4 empty:hidden lg:-mx-5">
                  <RefundRequestPanel job={{ ...job, status: job.status ?? "" }} userId={userId} expanded
                    otherName={isPoster ? helperCard.data?.name : posterCard.data?.name}
                    feeFallbackPercent={isPoster ? null : tierFeePercent(ownProfile?.subscription_tier, ownProfile?.subscription_expires_at ?? null)} />
                </div>
              </RefundsSwitchProvider>
            )}
            {/* Owner pick 11-08 (JP2): "Something's not right" and "Not finished? Set a day" are in the "..." menu. */}
            {isPoster && !repost.hideRow && posterActions.row(continueDay.posterLead ?? posterStep ?? posterFinish.lead ?? (seeCase ? { label: seeCase.label, go: seeCase.go } : undefined), [
              ...continueDay.posterExtras,
              // Area 03 H1: on a no-show the release is a menu row, never the lead; FTU-0381: nor while the job is under way.
              ...(posterFinish.inMenu ? [{ key: "finish", label: t("jp.markDoneRelease"), go: posterFinish.inMenu.go, disabled: posterFinish.inMenu.disabled, inMenu: true }] : []),
              ...(posterActions.notRight ? [{ key: "not-right", label: NOT_RIGHT_LABEL, go: posterActions.notRight, inMenu: true }] : []),
              ...(continueDay.setDay ? [continueDay.setDay] : []),
            ], { noCardSteps: continueDay.doneAhead, menuHost })}
            {continueDay.sheet}{continueDay.missedSheet}{posterFinish.sheet}{hiredFace && helprExits.dialogs}{hiredFace && helprMore.dialogs}
            {isPoster && posterActions.panel}
            {hiredRow}
            {/* The one button (Apply, View application, Open in Jobs, Browse jobs) in the same sticky bar (JP2). */}
            {primary && <ViewerPrimaryBar primary={primary} waitingOn={viewer.action.kind === "view_application" && userId && job.customer_id ? { jobId: job.id, posterId: job.customer_id, viewerId: userId, posterFirst } : null} />}
            {!isPoster && !hiredFace && !instantUntil && viewer.action.kind === "see_offer" && (
              <Suspense fallback={seeOffer}>
                <PageOfferPanel jobId={job.id} posterFirst={posterFirst} onChanged={refetchPage} fallback={seeOffer} />
              </Suspense>
            )}
            {!isPoster && <MineFaceNote note={continueDay.doneAheadNote ?? comeBackNote ?? hiredFace?.note} />}
            {/* LEAD-LIST-FOR-SELLER: the Working card's done rule, said here too (its panel lives on that card). */}
            {isHired && isSellForMeJob(job.category) && !job.helper_completed_at && hiredFace && (
              <p data-sell-for-me-done-note="" className="text-center text-ds-13 text-muted-foreground">{sellForMeDoneNote(lang)}</p>
            )}
            {/* V-112: under Apply, that it is free and what happens next. */}
            {primary && viewer.action.kind === "apply" && canApply && <ApplyNextLine posterFirst={posterFirst} />}
            {/* Owner 12-09: "Ask to see the job first", and the visit once asked (lazy, its own chunk). */}<JobVisitSlot show={!isPoster && !isHired && open && !closedToMe && !instantUntil && viewer.action.kind !== "see_offer"} jobId={job.id} userId={userId} side="helpr" posterFirst={posterFirst} job={job} />
            {/* Not beside an instant booking's "You're booked" (B80), nor to a Helpr already offered it (JA-50). */}
            {!isPoster && !isHired && !closedToMe && !instantUntil && viewer.action.kind !== "see_offer" && <p className="text-ds-13 text-muted-foreground">{t("jw.page.addrLater")}</p>}
          </section>
          {/* Helpr Guarantee (owner 2026-10-27), small, under the card (mockups 4 and 5). */}
          <div id="guarantee" data-job-guarantee="" className="empty:hidden">
            <HelprGuaranteePanel job={job} userId={userId} side={isPoster ? "poster" : isHired ? "helpr" : null} />
          </div>
        </aside>
      </div>
      <StickyActionSpacer className="sm:hidden" />{/* the room the phone's sticky bar covers, once, at the page's end */}
      {!isPoster && <PageApplySheet apply={apply} />}{sos.sheet}
      {isHired && <MarkFixDoneConfirm open={fixDone.asking} onOpenChange={fixDone.setAsking} posterFirst={posterFirst} busy={fixDone.marking} onConfirm={() => void fixDone.mark()} />}
      {reviewOpen && job.customer_id && (
        <Suspense fallback={null}>
          {/* The Working card's own review of the poster (ActivityDialogs' helper mount). */}
          <ReviewForm revieweeRole="poster" open onClose={() => { setReviewOpen(false); owed.refetch(); }}
            jobId={job.id} revieweeId={job.customer_id} revieweeName={posterCard.data?.name ?? ""} />
        </Suspense>
      )}
      {caseOpen && party && (
        <Suspense fallback={null}>
          <DisputeTimelineDialog jobId={job.id} jobTitle={job.title} userId={userId} open
            onClose={() => setCaseOpen(false)} onUpdated={() => void q.refetch()} />
        </Suspense>
      )}
      {posterActions.dialogs}{arrival.askDialog}
    </AppPage>
    </MenuShareProvider>
  );
}
