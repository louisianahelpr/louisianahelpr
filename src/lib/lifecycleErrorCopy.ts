/**
 * THE WORDS behind src/lib/lifecycleErrors.ts: the plain sentence for every
 * code our lifecycle RPCs raise (LIFECYCLE_REASONS) and for every custom code
 * a client-called RPC raises (RPC_ERROR_COPY).
 *
 * Q1158/Q654 (B48, 11-03): about 120 KB of copy that only an error ever reads.
 * lifecycleErrors.ts sits on every signed-in first screen (88 importers), so
 * while the copy lived there each phone downloaded it before the first draw.
 * It is fetched on its own now: on the first tap or key press, after a short
 * timer, or the first time a message is asked for before then
 * (loadLifecycleErrorCopy in lifecycleErrors.ts). Import it ONLY from
 * lifecycleErrors.ts's loader, the admin console's lazy table and tests: a
 * static import from a first-screen module puts the bytes back on boot
 * (src/test/lifecycleErrorCopyIsLazy.test.ts).
 *
 * Every message is the same text it was in lifecycleErrors.ts; the rules for
 * each table are on the table.
 */
import { JOB_STARTS_TOO_SOON_COPY } from "./offerDeadline";
import { UNDER_18_APPLY_COPY } from "./ageGate";
import { BEFORE_PHOTO_GATE_REASON } from "./beforePhotoGate";
import { DECLUTTER_ERROR_COPY as DC } from "./declutter/errors";
import { QUOTE_ERROR_COPY as QC } from "./quotes/errorCopy";
import { RENTALS_ERROR_COPY as RC } from "./rentals/errorCopy";

export const LIFECYCLE_REASONS: Record<string, string> = {
  // Continue another day (20261101231015, Auditor 11 11-01): trg_refuse_done_before_continue_day refuses "done"
  // before the day set to finish, whichever write marks it (the date is on the page beside the toast).
  continue_day_ahead: "You can mark it done on the day you set to finish.",
  // Owner 11-08 (20261108160000): the new day's check-ins open 2 hours before its start.
  continue_day_not_yet: "You can check in from 2 hours before the day you set to finish.",
  // Board 141: a cancel, back-out or no-show report while a refund request on
  // the job waits or is being settled (trg_refuse_job_move_while_refund_requested).
  refund_request_live:
    "There's a refund request on this job. Answer it, or withdraw it if you asked, before you change the booking.",
  // Board 141 (Q2326): the Helpr agreed to come back and finish; marking it
  // done waits for the agreed time (trg_refuse_done_before_come_back).
  completion_before_come_back:
    "You agreed to come back and finish this job. Mark it done once you have, from the agreed time.",
  // report_helper_no_show
  job_not_funded:
    "You can report a no-show once the job's payment is secured. This one isn't funded yet.",
  job_not_started:
    "It's not the scheduled start time yet — you can report a no-show once it passes.",
  already_reported: "You have already reported this Helpr as a no-show for this job.",
  // Q2291: the server's Louisiana-only address rule (jobs_address_in_louisiana).
  job_address_not_louisiana: "Helpr is in Louisiana only for now. Use a Louisiana address.",
  // Board 66/172 slice 4: the category is locked once people have applied.
  category_locked_after_applications: "People have applied to this kind of work, so the category stays. Post a new job for different work.",
  // JPO-10: a repeating job's first visit is one of its repeat days (jobs_series_keeps_its_visits, 20261228100813).
  series_first_visit_not_a_repeat_day: "This job doesn't repeat on that day. Pick one of its days for the first visit.",
  no_helper_assigned: "No Helpr has been assigned to this job yet.",
  not_authorized: "Only the person who posted this job can do that.",
  job_not_found: "We couldn't find that job.",
  // change_request_daily_cap, a BEFORE INSERT trigger on both change-request
  // tables (20261012045427, Q1501): 5 asks per person per job in a day.
  change_request_rate_limited: "You've asked to change this job a lot today. Wait a while, or message them to sort it out.",
  // dispute paths
  dispute_already_open: "There's already an open dispute on this job.",
  dispute_window_closed:
    "The dispute window for this job has closed. Contact support and we'll take a look.",
  // No RPC raises this today. It used to say a dispute opens once the work is
  // complete, which is the opposite of the rule (owner, 2026-09-14: done is
  // final), so it now says only what the code means.
  job_not_completed: "This job hasn't been marked complete yet.",
  // open_dispute_as, migration 20260915025607: a party filing (or appending
  // to) a dispute on a completed job. Done is final (owner, 2026-09-14).
  job_already_completed: "This job is finished, so it can't be disputed.",
  // rpc_open_dispute, migration 20260907032552. QA filed a dispute with the
  // description box empty on 2026-09-06 and it was accepted: the stored reason
  // was the literal "Other:" and an escrow froze for 72 hours on it. The RPC
  // rejects that now, so the dialog needs a sentence for it — a caller that
  // somehow gets past the client gate should be told what is missing, not
  // handed raw Postgres prose.
  dispute_needs_description:
    "Tell us what happened first — a dispute holds someone's payment, and an admin decides it from your description.",
  // Arrival and completion, migration 20260919155016 (owner, 2026-09-19: a
  // Helpr may always record an arrival; the poster confirms it in EVERY case,
  // GPS-verified or not). `mark_helper_arrival` no longer refuses a far or
  // fix-less arrival at all, so arrival_too_far / arrival_location_required /
  // arrival_location_invalid are gone from this table with the RAISEs that
  // produced them — see scripts/migration-raise-codes-allowlist.json.
  // SINCE 20261008203441 (owner, 2026-10-08, "GPS skips it") a GPS-verified
  // arrival clears both gates on its own; these fire only when the location
  // did not verify it, and then the poster's tap is the blocker.
  // enforce_helper_completion_gates — the Helpr's completion write.
  completion_requires_confirmed_arrival:
    "The person who posted taps \"Confirm they've arrived\" or your location shows you're here, before you can mark it complete.",
  // enforce_job_tracking_arrival_gate — the tracker's next step.
  tracker_requires_arrival:
    "The person who posted taps \"Confirm they've arrived\" or your location shows you're here, before you can start working.",
  // enforce_poster_working_confirm_order, 20261008203441 (Q1571).
  working_confirm_before_working: "Your Helpr hasn't tapped Start working yet — you can confirm once they do.",
  // enforce_job_tracking_arrival_gate — the Before photo, migration
  // 20260919195158 (owner, 2026-09-19: "if a before photo is required they
  // can't press the working button until its done"). A DISTINCT code from
  // tracker_requires_arrival on purpose: the two gates are cleared by two
  // different people's controls, and a Helpr shown the arrival sentence for a
  // missing photo would go and pester the poster for a tap that changes
  // nothing. Same string on both sides of the wire — the client's disabled
  // "Start working" renders BEFORE_PHOTO_GATE_REASON, so the sentence the
  // Helpr reads before the tap and the one the server sends if they get past
  // it cannot drift.
  tracker_requires_before_photo: BEFORE_PHOTO_GATE_REASON,
  tracker_requires_completion: "Mark the job complete first.",
  tracker_not_assigned_helper: "Only the Helpr assigned to this job can update its tracker.",
  // enforce_jobs_arrival_integrity — the poster's "Confirm they've arrived".
  // Since 20260919155016 a Helpr's check-in always stamps helper_arrived_at, so
  // this is reachable only by confirming a job whose Helpr has not tapped
  // Arrived at all.
  arrival_confirm_before_arrival:
    "Your Helpr hasn't marked arrived yet — you can confirm once they check in.",
  // open_dispute_as, migration 20260915034822. The new-dispute path used to
  // stamp `disputed` without checking the job was still disputable, so a filing
  // that raced a cancellation or a payout either froze an escrow that had
  // already been refunded or handed the filer `enforce_job_status_transition`'s
  // raw Postgres prose. It raises a terse code now, and this is its sentence.
  dispute_job_not_disputable:
    "This job has already been resolved or closed, so it can't be disputed. Refresh to see where it stands — if that looks wrong, contact support.",
  // open_dispute_as refuses a re-file while a decided dispute's split has not
  // executed (20260915034822).
  dispute_already_decided:
    "An admin has already decided this dispute and its payment is being settled, so it can't be reopened. Refresh to see the decision — if that looks wrong, contact support.",
  // rpc_withdraw_dispute / rpc_decide_dispute, 20260915034822: an admin
  // settlement holds this escrow for a few minutes. A designed refusal — see
  // EXPECTED_REFUSALS below.
  dispute_settlement_in_progress:
    "An admin is settling this dispute's payment right now, so it can't be changed. Refresh in a few minutes to see the result.",
  // rpc_decide_dispute, 20260926034348 (Q342 review M1): the card holder's bank
  // holds this job's payment in a card dispute, so no split could move it.
  dispute_job_charged_back:
    "The card holder's bank is holding this job's payment in a card dispute, so a decision here couldn't move any money. Settle it by hand once the bank rules.",
  // open_dispute_as refuses a job whose escrow cancel_escrow is refunding
  // (payment_status 'cancelling'), 20260915034822.
  dispute_payment_being_cancelled:
    "This job's payment is being cancelled and refunded, so it can't be disputed. Refresh to see where it stands — if that looks wrong, contact support.",
  // enforce_helper_award_gate, 20261003193541 (Q1180): an offer is not a
  // booking. Nothing starts, finishes or is disputed until the Helpr's accept
  // is complete, whoever tries (arrival, a status PATCH, a dispute).
  accept_required:
    "This job isn't booked yet: its offer hasn't been accepted. Nothing can start, finish or be disputed until it is.",
};

// Sentences more than one RPC needs, written once so they cannot drift.
const JOB_GONE = "This job no longer exists. Refresh and check.";
const NO_LONGER_BOOKED_STATUS = "You're no longer booked on this job, so your status can't be updated.";
const JOB_NOT_ACTIVE_STATUS = "This job isn't active any more, so your status can't be updated.";
const ACCEPT_REASONS = {
  job_not_open: "This job is no longer open — it may already be assigned.",
  application_not_found: "This application no longer exists — the applicant may have withdrawn.",
  application_not_pending: "This applicant can no longer be accepted.",
  not_authorized: "You can only accept applicants on a job you posted.",
  // Q345: the two of you are blocked (either direction). Never says who blocked.
  applicant_blocked: "This person can no longer be hired for this job.",
} as const;

/**
 * PER-RPC copy for every custom code a client-called RPC raises.
 *
 * WHY PER RPC, NOT PER CODE. One code means different things behind different
 * doors. `job_already_completed` from `rpc_open_dispute` means "you can't
 * dispute a finished job"; the same code surfacing through `helper_abort_job`
 * means "you can't cancel it, it was just marked complete". `not_authorized`
 * is "only the person who posted this job" on a no-show report and "you're no
 * longer booked on this job" on a Helpr's cancel. A single code→copy table
 * says the wrong thing at one of the two.
 *
 * Every entry here is checked against the migrations by
 * `src/test/rpcErrorCopyCoverage.test.ts`: each code a client-called RPC can
 * raise (its latest definition plus the functions it calls) must be mapped
 * here or allowlisted there with a reason, every call site must read this
 * table through `rpcErrorMessage` / `rpcErrorCode`, and an entry for a code
 * the RPC no longer raises fails too.
 *
 * Copy rules: never addressed to one role, "Helpr" spelled so, and done is
 * final — nothing here sends anyone to support about a completed job.
 *
 * ADMIN-ONLY RPCs ARE NOT HERE. An RPC whose definition refuses anyone without
 * the admin role keeps its words in ADMIN_RPC_ERROR_COPY
 * (src/components/admin/adminRpcErrorCopy.ts), which only the admin console's
 * lazy chunks import: this table rides in a chunk every signed-in first screen
 * downloads, and an admin's refusal copy is bytes no member ever reads.
 * src/test/rpcErrorCopyCoverage.test.ts holds both tables to the same rules and
 * fails if an admin-gated RPC's copy is put back here.
 */
export const RPC_ERROR_COPY = {
  // Q4-08 JOB-238 (20261206043000): the day-before "still on" confirm. JobConfirmation reads the code with
  // rpcErrorCode and shows these words in the reader's language (jw.confirmGone / jw.confirmNotOpen /
  // jw.confirmSignedOut); a cancelled or reassigned job, or a window already shut, all read as the job being gone.
  confirm_job_still_on: {
    job_not_found: "We couldn't save that. This job may have been cancelled. Refresh the page.",
    job_not_live: "We couldn't save that. This job may have been cancelled. Refresh the page.",
    not_your_job: "We couldn't save that. This job may have been cancelled. Refresh the page.",
    confirm_closed: "We couldn't save that. This job may have been cancelled. Refresh the page.",
    confirm_not_open: "You can confirm starting at midnight the day before.",
    not_signed_in: "You're signed out. Sign in and try again.",
  },
  // JOB-289 (20261221202009): the approve sheet's "Something's not right".
  rpc_request_fix: {
    not_authenticated: "You're signed out. Sign in and try again.",
    job_not_found: "Couldn't send that. The job may already be done or cancelled. Refresh the page.",
    job_not_in_progress: "Couldn't send that. The job may already be done or cancelled. Refresh the page.",
    fix_already_asked: "You already asked for a fix. They haven't sent it yet.",
    fix_needs_description: "Describe what needs fixing so the Helpr knows where to start.",
    fix_photos_invalid: "Those photos couldn't be used. Take them off, add them again, and send.",
    crew_job_no_revision: "On a crew job, use Report a problem. It reaches everyone on the crew.",
  },
  // useOfferHandlers — accepting an applicant (single and group).
  accept_application: {
    ...ACCEPT_REASONS,
    // 20261005184940: an offer is never sent into a job that starts within 15 minutes.
    job_starts_too_soon: JOB_STARTS_TOO_SOON_COPY,
    invalid_deadline: "That answer-by time has already passed. Pick a longer window and try again.",
  },
  // JPO-09: hiring for one day of an "any day this week" job (20261228084542).
  accept_application_on_day: {
    ...ACCEPT_REASONS,
    job_starts_too_soon: "That day starts too soon for your Helpr to answer an offer. Pick a later day.",
    invalid_deadline: "That answer-by time has already passed. Pick a longer window and try again.",
    day_not_in_window: "That day isn't one of the days on your post anymore. Refresh, then pick a day.",
  },
  // Hiring an applicant at the day/time they suggested (owner 2026-10-23, 20261023134752).
  accept_application_at_suggested_time: {
    ...ACCEPT_REASONS,
    job_starts_too_soon: JOB_STARTS_TOO_SOON_COPY,
    invalid_deadline: "That answer-by time has already passed. Pick a longer window and try again.",
    no_suggested_time: "This applicant didn't suggest a different time. Close this and hire them as usual.",
    suggestion_not_allowed: "This job now keeps one time for everyone, so their suggested time can't be used. Message them about your time instead.",
    suggestion_too_soon: "Their suggested time is less than 2 hours away. Message them to pick a later time, or hire someone else.",
  },
  accept_group_application: {
    job_starts_too_soon: JOB_STARTS_TOO_SOON_COPY,
    ...ACCEPT_REASONS,
    // Q1390: a spot a block closed counts as taken too.
    roster_full: "Every spot on this job is taken, so no one else can be added.",
    not_a_group_job: "This job isn't set up as a group job any more. Refresh and try again.",
    invalid_helpers_needed:
      "This job doesn't say how many people it needs. Edit the job to set that, then try again.",
  },
  // PhotoProof — a crew member's OWN before/after photos (Q407: a crew has no
  // lead, so each member's proof lives on their own roster row).
  rpc_group_member_set_proof: {
    not_authenticated: "Sign in again to add your photos.",
    not_on_this_crew: "You're not on this job's crew any more, so you can't add photos to it.",
    part_already_done: "You already marked your part done, so its photos are part of the record now.",
  },
  // CrewMemberSection — a crew member's own steps on their roster row (Q1382).
  rpc_group_member_confirm: {
    not_authenticated: "Sign in again to accept your spot.",
    not_on_this_crew: "You're not on this job's crew any more.",
    job_not_confirmable: "This job isn't live any more, so your spot can't be accepted. Refresh the page.",
    helper_unknown: "We couldn't read your account right now. Try again in a moment.",
    // Q2399: the poster's card is only held; capture_hold charges it first (cardHoldCapture.ts).
    payment_not_captured: "This job is waiting on payment. We've let the person who posted it know.",
  },
  rpc_group_member_on_the_way: {
    not_authenticated: "Sign in again to update your status.",
    not_on_this_crew: NO_LONGER_BOOKED_STATUS,
    job_not_active: "You can head out once the job is booked. At the start time it goes ahead with whoever's on the crew.",
    helper_not_confirmed: "Accept your spot first, then mark yourself on the way.",
    // JOB-498 (20261206175918): the single job's window, 2 hours before the start.
    on_the_way_too_early: "I'm on my way turns on 2 hours before the job starts.",
    // FTU-0743 (audit 12-03): the ID check opens its sheet (crewLifecycle.ts); the toast says the same, not "try again".
    identity_required_to_start: "Verify your ID with Stripe first. It takes about 2 minutes, once.",
  },
  rpc_group_member_mark_arrival: {
    not_authenticated: "Sign in again to check in.",
    not_on_this_crew: NO_LONGER_BOOKED_STATUS,
    job_not_active: "You can check in once the job is booked. At the start time it goes ahead with whoever's on the crew.",
    helper_not_confirmed: "Accept your spot first, then check in.",
    // JOB-527 (20261217110540): arrival needs On the way first.
    on_the_way_required: "Tap I'm on my way first, then check in when you get there.",
    // FTU-0743 (audit 12-03): the ID check opens its sheet (crewLifecycle.ts); the toast says the same, not "try again".
    identity_required_to_start: "Verify your ID with Stripe first. It takes about 2 minutes, once.",
  },
  rpc_group_member_mark_done: {
    not_authenticated: "Sign in again to mark your part done.",
    not_on_this_crew: "You're not on this job's crew any more, so you can't mark a part done.",
    part_not_completable: "Your part couldn't be marked done. Refresh the page and check where the job stands.",
    // A crew spot closed while the last Done ran (20261006031350): nothing was
    // finished, so the member just tries again.
    crew_changed_under_completion: "The crew changed while you were marking done. Refresh the page and try again.",
    // The per-member completion gates are raised by the roster TRIGGER
    // (enforce_group_member_completion_gates), which this inventory does not
    // follow; their copy is CREW_DONE_GATE_COPY in src/lib/crewLifecycle.ts.
  },
  // GroupJobHelpers — the poster's per-member "Confirm they've arrived".
  rpc_poster_confirm_member_arrival: {
    not_authenticated: "Sign in again to confirm an arrival.",
    not_the_poster: "Only the person who posted this job can confirm a Helpr arrived.",
    job_not_active: "This job isn't active any more, so arrivals can't be confirmed.",
    not_on_this_crew: "That Helpr isn't on this crew any more. Refresh the page.",
    arrival_confirm_before_arrival: "That Helpr hasn't checked in yet. You can confirm once they tap I've arrived.",
  },
  // GroupJobHelpers — the poster takes a member off a crew still staffing (JOB-495, 20261206175919).
  rpc_poster_remove_crew_member: {
    not_authenticated: "Sign in again to change your crew.",
    job_not_found: "This job isn't available any more. Refresh the page.",
    not_the_poster: "Only the person who posted this job can change its crew.",
    crew_already_booked: "Your crew is booked now, so nobody can be taken off it here. Message them instead.",
    not_on_this_crew: "That Helpr isn't on this crew any more. Refresh the page.",
    quote_changed: "The amount for your Helpr's time changed while this was open, so nobody was taken off. Check the new amount and confirm again.",
    crew_spot_already_settled: "This spot was already settled, so nobody can be taken off it here. Message us and we'll help.",
  },
  // GroupJobHelpers — the poster's per-member "Confirm work" (JOBS-3, 20261101044659).
  rpc_poster_approve_member: {
    not_authenticated: "Sign in again to confirm a Helpr's work.",
    job_not_found: "This job isn't available any more. Refresh the page.",
    not_authorized: "Only the person who posted this job can confirm a Helpr's work.",
    not_a_crew_job: "This job has one Helpr. Approve the job itself instead.",
    job_not_active: "This job isn't under way any more, so a Helpr's work can't be confirmed on its own.",
    job_not_funded: "The payment for this job isn't being held, so nobody can be paid from it.",
    job_disputed: "This job has a dispute, so an admin decides who is paid.",
    not_on_this_crew: "That Helpr isn't on this crew any more. Refresh the page.",
    helper_not_done: "This Helpr hasn't marked their part done yet.",
    already_approved: "You already confirmed this Helpr's work.",
    crew_share_not_frozen: "This Helpr is paid when you approve the whole job.",
  },
  // CrewProblem — the poster reports one member's finished part (JWO-23, 20261228095932), then rpc_open_dispute's own.
  rpc_report_crew_member_problem: {
    not_authenticated: "Sign in again to report a problem.",
    job_not_found: "This job isn't available any more. Refresh the page.",
    not_authorized: "Only the person who posted this job can report a crew member's work.",
    not_a_crew_job: "This job has one Helpr. Use Something's not right on the job instead.",
    dispute_already_open: "A problem is already reported on this job, and your crew's pay is on hold. Open See the dispute to add to it.",
    job_not_active: "This job isn't under way any more, so a Helpr's part can't be reported on its own.",
    not_on_this_crew: "That Helpr isn't on this crew any more. Refresh the page.",
    already_approved: "This Helpr's work is already confirmed, so it can't be put on hold here. Message us and we'll help.",
    dispute_needs_description: LIFECYCLE_REASONS.dispute_needs_description,
    dispute_already_decided: LIFECYCLE_REASONS.dispute_already_decided,
    dispute_payment_being_cancelled: LIFECYCLE_REASONS.dispute_payment_being_cancelled,
    dispute_evidence_invalid_url: "A photo couldn't be attached to this report. Remove it and try again.",
    // open_dispute_as's own: the job closed between opening this form and sending it.
    dispute_job_not_disputable: "This job is already settled or closed, so a Helpr's part can't be reported. Refresh the page.",
    job_already_completed: "This job is already finished and confirmed, so a Helpr's part can't be reported. Message us and we'll help.",
    dispute_refile_cooldown: "You took back a report on this job a short while ago. Wait before reporting again: 10 minutes after the first time, an hour after the second, a full day after that.",
  },
  // GroupJobHelpers — the poster's per-member "Didn't show" (JOBS-3, 20261101031804).
  rpc_poster_report_member_no_show: {
    not_authenticated: "Sign in again to report a no-show.",
    job_not_found: "This job isn't available any more. Refresh the page.",
    crew_changed_under_completion: "The crew changed while you were reporting. Refresh the page and try again.",
    not_authorized: "Only the person who posted this job can report a crew member as a no-show.",
    not_a_crew_job: "This job has one Helpr. Use Report no-show on the job instead.",
    job_not_active: "This job isn't active any more, so a no-show can't be reported.",
    job_not_funded: "A no-show can only be reported on a paid job.",
    // F284 (20261111214523): a timed job opens 30 minutes after its start, as the one-Helpr report.
    job_not_started: "It's too early to report a no-show. You can report one from 30 minutes after the start time, or once the day is over if the job has no set time.",
    already_reported: "You already reported this crew member as a no-show.",
    not_on_this_crew: "That Helpr isn't on this crew any more. Refresh the page.",
    helper_never_accepted: "This Helpr never confirmed their spot, so it closes on its own with no strike.",
    helper_already_done: "This Helpr marked their part done, so they can't be a no-show.",
    helper_already_arrived: "This Helpr checked in on this job, so they can't be reported as a no-show.",
    helper_near_miss_pending: "This Helpr checked in near the job, a little way from its map pin. If they're there, confirm their arrival; if not, contact support.",
  },
  // useOfferHandlers — responding to a direct offer.
  respond_to_direct_offer: {
    offer_expired: "This offer expired — the job is open to everyone again.",
    offer_not_pending: "This offer isn't yours to respond to any more.",
    not_your_offer: "This offer isn't yours to respond to any more.",
    job_not_open: "This job is no longer open.",
    job_not_found: "This job is no longer available.",
    // Q345: blocked in either direction. Never says who blocked.
    applicant_blocked: "This offer is no longer available to you.",
    // Q1185: the accept now completes through complete_job_accept, and is
    // refused up front for what the deferred completion would refuse.
    offer_not_active: "This offer is no longer available — it may have expired or gone to someone else.",
    helper_unknown: "We couldn't read your account right now. Try again in a moment.",
    credential_tier_required: "You don't have the credentials this job requires. Add your license or insurance in your profile to accept it.",
    // Q1401: the listing closes at the job's start (job_offer_cutoff), not its day.
    job_date_has_passed: "This job has already started, so the offer can't be accepted.",
    // Q2399: the poster's card is only held; capture_hold charges it first (cardHoldCapture.ts).
    payment_not_captured: "This job is waiting on payment. We've let the person who posted it know.",
    job_expired: "This posting has expired.",
    job_not_funded: "This job's payment isn't secured right now, so the offer can't be accepted yet.",
    account_restricted: "Your account is restricted right now, so you can't accept jobs.",
    // CMP-4: a decline of an instant booking is the instant decline (20261101071621).
    not_authenticated: "Sign in again to continue.",
    booking_not_pending: "This booking already ended. Refresh the page to see where it stands.",
    decline_window_closed: "The 2 hours to decline have ended, so you're booked.",
  },
  // Review N2: the yes with the day the card showed. respond_to_direct_offer answers inside it, in its own words.
  accept_direct_offer_on_day: {
    offer_day_changed: "The day changed, please look again.",
    offer_expired: "This offer expired — the job is open to everyone again.",
    offer_not_pending: "This offer isn't yours to respond to any more.",
    not_your_offer: "This offer isn't yours to respond to any more.",
    job_not_open: "This job is no longer open.",
    job_not_found: "This job is no longer available.",
    // Q345: blocked in either direction. Never says who blocked.
    applicant_blocked: "This offer is no longer available to you.",
    // Q1185: the accept now completes through complete_job_accept, and is
    // refused up front for what the deferred completion would refuse.
    offer_not_active: "This offer is no longer available — it may have expired or gone to someone else.",
    helper_unknown: "We couldn't read your account right now. Try again in a moment.",
    credential_tier_required: "You don't have the credentials this job requires. Add your license or insurance in your profile to accept it.",
    // Q1401: the listing closes at the job's start (job_offer_cutoff), not its day.
    job_date_has_passed: "This job has already started, so the offer can't be accepted.",
    // Q2399: the poster's card is only held; capture_hold charges it first (cardHoldCapture.ts).
    payment_not_captured: "This job is waiting on payment. We've let the person who posted it know.",
    job_expired: "This posting has expired.",
    job_not_funded: "This job's payment isn't secured right now, so the offer can't be accepted yet.",
    account_restricted: "Your account is restricted right now, so you can't accept jobs.",
    // CMP-4: a decline of an instant booking is the instant decline (20261101071621).
    not_authenticated: "Sign in again to continue.",
    booking_not_pending: "This booking already ended. Refresh the page to see where it stands.",
    decline_window_closed: "The 2 hours to decline have ended, so you're booked.",
  },
  // CMP-4 instant book (20261101063725, 20261101065105, 20261101071621). Guard: src/test/instantBookScreens.test.tsx.
  rpc_my_instant_book_floors: {
    not_authenticated: "Sign in again to see your instant book settings.",
  },
  rpc_set_instant_book_floor: {
    not_authenticated: "Sign in again to save this.",
    account_restricted: "Your account is restricted right now, so you can't change this.",
    invalid_category: "Choose a kind of work from the list.",
    floor_out_of_range: "Pick an amount between $10 and $1,000.",
    too_many_categories: "You can pick up to 3 kinds of work. Remove one to add another.",
    feature_disabled: "Instant book is turned off right now.",
  },
  instant_book_candidates: {
    account_restricted: "Your account is restricted right now, so you can't book a Helpr.",
    not_authorized: "Only the person who posted this job can book a Helpr for it.",
    feature_disabled: "Instant book is turned off right now.",
  },
  rpc_instant_book: {
    not_authenticated: "Sign in again to book a Helpr.",
    account_restricted: "Your account is restricted right now, so you can't book a Helpr.",
    not_authorized: "Only the person who posted this job can book a Helpr for it.",
    instant_book_unavailable: "That Helpr can't be booked now. Pick another, or wait for applications.",
    feature_disabled: "Instant book is turned off right now.",
  },
  rpc_instant_book_decline: {
    not_authenticated: "Sign in again to continue.",
    not_your_offer: "This booking isn't yours anymore.",
    booking_not_pending: "This booking already ended. Refresh the page to see where it stands.",
    decline_window_closed: "The 2 hours to decline have ended, so you're booked.",
  },
  // Continue another day (owner 2026-11-01, 20261101231015): the job page's sheet and buttons (useContinueDayActions).
  propose_job_continue_day: {
    not_authenticated: "Sign in again to set a day.",
    account_restricted: "Your account is restricted right now, so you can't change this job.",
    not_authorized: "Only the person who posted this job or its Helpr can set another day.",
    job_not_found: "This job is no longer available.",
    users_blocked: "You can't set a day with this person.",
    continue_day_invalid: "Pick a day and a time.",
    continue_day_not_in_progress: "Another day can be set only while the job is under way.",
    continue_day_note_too_long: "Keep the note under 300 characters.",
    continue_day_too_far: "Pick a day within the next 30 days.",
    continue_day_too_soon: "Pick a time at least an hour from now.",
    // Jobs audit 11-08 #11 (20261108203000).
    continue_day_refund_open: "A refund request on this job is still open. Answer or withdraw it before setting another day.",
  },
  // Owner #4 (11-08): "Didn't come back" (poster) / "Can't come back" (Helpr), 20261108214605.
  report_continue_day_missed: {
    not_authenticated: "Sign in again to send this.",
    account_restricted: "Your account is restricted right now, so you can't change this job.",
    job_not_found: "This job is no longer available.",
    not_a_party: "Only the person who posted this job or its Helpr can send this.",
    continue_day_missed_not_live: "This job isn't in progress any more. Refresh the page.",
    continue_day_missed_marked_done: "The Helpr marked it done. Approve it, ask for a fix, or open a dispute instead.",
    continue_day_missed_already_reported: "This was already sent. Louisiana Helpr is reviewing the job.",
    continue_day_missed_no_day: "There's no agreed day to report. Refresh the page.",
    continue_day_missed_too_soon: "You can send this once the day you agreed has passed.",
    continue_day_missed_photos_poster_only: "Only the person who posted the job can add photos here.",
    continue_day_missed_too_many_photos: "Add up to 5 photos.",
    continue_day_missed_bad_photo: "One photo didn't upload properly. Remove it and try again.",
    continue_day_missed_note_too_long: "Keep the note under 1,000 characters.",
  },
  answer_job_continue_day: {
    not_authenticated: "Sign in again to answer.",
    account_restricted: "Your account is restricted right now, so you can't change this job.",
    not_authorized: "Only the person who posted this job can answer this day.",
    users_blocked: "You can't answer this person.",
    continue_day_not_found: "That day was already answered or changed. Refresh the page.",
    continue_day_in_past: "That time has passed. Pick a new day.",
  },
  confirm_job_continue_day: {
    not_authenticated: "Sign in again to confirm.",
    account_restricted: "Your account is restricted right now, so you can't change this job.",
    not_authorized: "Only this job's Helpr can confirm the new day.",
    continue_day_not_found: "That day was changed. Refresh the page.",
    continue_day_not_set: "The new day isn't set yet. It needs a yes from the person who posted the job first.",
    // JOBS-14 (20261226064431).
    continue_day_passed: "That day has started, so there's nothing to confirm. Mark the job done, or ask for a different day.",
  },
  // useOfferHandlers — the Helpr's Accept (Q1180).
  accept_job_offer: {
    offer_not_active: "This offer is no longer available — it may have expired or gone to someone else.",
    offer_expired: "This offer is no longer available — it may have expired.",
    group_job_not_supported: "Crew jobs are confirmed from the crew card.",
    not_authorized: "This offer isn't yours to respond to.",
    job_not_found: "This job is no longer available.",
    account_restricted: "Your account is restricted right now, so you can't accept jobs.",
    helper_unknown: "We couldn't read your account right now. Try again in a moment.",
    job_not_funded: "This job's payment isn't secured right now, so the offer can't be accepted yet.",
    // Q2399: the poster's card is only held; capture_hold charges it first (cardHoldCapture.ts).
    payment_not_captured: "This job is waiting on payment. We've let the person who posted it know.",
  },
  // PaymentSuccess (src/lib/cardHoldRead.ts) — the poster's own card hold (Q2399).
  get_my_job_card_hold: {
    feature_disabled: "Your card hold can't be shown right now. Open the job to see its payment.",
  },
  // useOfferHandlers — declining an accepted offer.
  decline_job_offer: {
    offer_not_active: "This job isn't yours to respond to any more — someone else may have been booked.",
    application_not_found: "This offer no longer exists — the job may have been removed.",
    not_authorized: "This offer isn't yours to respond to.",
  },
  // useApplyFlow — the apply rate limits.
  apply_to_job: {
    rate_limit_minute: "Slow down — you can apply again in a minute.",
    rate_limit_hour: "You've applied to a lot of jobs this hour — try again in a bit.",
    rate_limit_day: "You've hit today's application limit — check back tomorrow.",
    // Q1586(c), 20261013010621: a saved birthday under 18.
    under_18: UNDER_18_APPLY_COPY,
  },
  // "Suggest another time" on the apply sheet (owner 2026-10-23, 20261023134752). Its own refusals
  // only; everything apply_to_job raises inside it is read through apply_to_job's copy at the call site.
  apply_to_job_with_time: {
    // Raised by the apply_to_job it runs inside (same words as apply_to_job's).
    rate_limit_minute: "Slow down — you can apply again in a minute.",
    rate_limit_hour: "You've applied to a lot of jobs this hour — try again in a bit.",
    rate_limit_day: "You've hit today's application limit — check back tomorrow.",
    under_18: UNDER_18_APPLY_COPY,
    suggestion_not_allowed: "This job keeps one time for everyone, so a different time can't be suggested. Choose \"Yes, that works\" to apply.",
    suggestion_date_invalid: "Pick a day from today to 90 days out for the time you suggest.",
    suggestion_same_as_job: "That's the job's own day and time. Choose \"Yes, that works\" instead.",
    // JOB-135 (12-03, 20261208001500): the hire's own 2-hour floor, refused at apply.
    suggestion_too_soon: "Pick a time at least 2 hours from now.",
  },
  // src/lib/phoneSave.ts — the one way a member saves their phone (Q1586(a)).
  save_my_phone: {
    account_restricted: "Your account is restricted right now, so you can't change your phone number.",
    not_authenticated: "Please sign in again to save your phone number.",
    profile_not_found: "We couldn't find your profile to save that to. Refresh and try again.",
  },
  // CancellationDialog.
  poster_cancel_job: {
    not_cancellable:
      "This job couldn't be cancelled — it may have already been cancelled, finished, or opened as a dispute. Refresh and check.",
    not_authorized: "Only the person who posted this job can cancel it.",
    job_not_found: JOB_GONE,
    not_authenticated: "Please sign in again to cancel this job.",
    // Boards 66/172 slice 2 (20261021130723): the fee moved a tier since the dialog quoted it; nothing was cancelled.
    quote_changed: "The amount for your Helpr's time changed while this was open, so nothing was cancelled. Check the new amount and confirm again.",
    // Jobs audit 11-08 #1 (20261108200000): the Helpr already started (in progress, on site, or a continue day).
    work_started:
      "Your Helpr already started this job, so it can't be cancelled. If something's wrong, use Report a problem on the job to open a dispute. Your payment stays on hold until it's sorted.",
  },
  // EndSeriesControl — the poster ends a recurring series; a Helpr on it leaves.
  end_recurring_series: {
    not_authorized: "Only the person who posted this series, or a Helpr with upcoming dates on it, can do that.",
    not_a_series: "This job isn't a recurring series, so there is nothing to end. Refresh and check.",
    job_not_found: JOB_GONE,
    not_authenticated: "Please sign in again to end this series.",
  },
  // ScheduleChangeControl — asking for a new date/time on a booked job (Q407 8).
  request_job_schedule_change: {
    not_authorized: "Only the two people on this job can ask to change its date or time.",
    schedule_change_not_one_time: "A crew job or a recurring series keeps its schedule. A series' dates change from the series itself.",
    schedule_change_not_booked: "This job isn't booked any more, so its date or time can't be changed this way. Refresh and check.",
    schedule_change_too_late: "The job has already started, so its date or time can't be changed now.",
    schedule_change_in_past: "Pick a date and time that are still ahead.",
    schedule_change_too_soon: "Pick a start at least an hour from now, so they have time to answer.",
    schedule_change_same: "That's the date and time the job already has.",
    schedule_change_invalid: "Pick a date for the new time.",
    // JOB-625: either side asks, so it names nobody (a Helpr read about "the Helpr" who was themselves).
    schedule_change_clash: "That time overlaps another booked job. Pick a different time.",
    account_restricted: "Your account is restricted, so you can't ask for changes right now.",
    job_not_found: JOB_GONE,
    not_authenticated: "Please sign in again to ask for a change.",
  },
  // Board 66/172 slice 3: whoever asked takes a pending request back.
  withdraw_job_schedule_change: {
    not_authorized: "Only the person who asked can take this request back.",
    request_not_found: "That request no longer exists. Refresh to see the job as it is.",
    account_restricted: "Your account is restricted, so you can't change requests right now.",
    not_authenticated: "Please sign in again to take this request back.",
  },
  respond_job_schedule_change: {
    not_authorized: "Only the other person on this job can answer this request.",
    request_not_found: "That request no longer exists. Refresh to see the job as it is.",
    account_restricted: "Your account is restricted, so you can't answer requests right now.",
    not_authenticated: "Please sign in again to answer this request.",
  },
  // EnterReferralCodeCard — a friend's code within 7 days of joining (owner 2026-10-25).
  claim_my_referral_code: {
    account_restricted: "Your account is restricted right now, so you can't add a referral code.",
  },
  // FindHelprs — "Find a Helpr" by skill and town (Q2437, owner 2026-10-27). Guests may look (F071, 20261109212142),
  // so it no longer raises not_signed_in or email_not_confirmed.
  find_helprs: {
    account_restricted: "Your account is restricted right now, so you can't browse Helprs.",
    search_too_long: "That search is too long. Try a shorter skill or town.",
  },
  // SeriesDatesPanel — picking visit dates on a series (Q407 5).
  claim_series_dates: {
    not_authorized: "You can pick dates once the person who posted this series offers them to you, or once you have dates on it.",
    not_a_series: "This job isn't a recurring series. Refresh and check.",
    series_ended: "This series has ended, so there are no dates left to pick.",
    applicant_blocked: "You can't pick dates on this series.",
    account_restricted: "Your account is restricted, so you can't pick up dates right now.",
    job_not_found: JOB_GONE,
    not_authenticated: "Please sign in again to pick dates.",
    helper_unknown: "We couldn't read your account right now. Try again in a moment.",
  },
  // SeriesDatesPanel — handing dates back (Q407 6).
  give_up_series_dates: {
    not_your_dates: "Those dates aren't yours to give up, or their visits are already booked. Cancel a booked visit from its own card.",
    not_authorized: "Only someone on this series can give up its dates. Refresh and check.",
    not_a_series: "This job isn't a recurring series. Refresh and check.",
    job_not_found: JOB_GONE,
    not_authenticated: "Please sign in again to give up dates.",
  },
  // SeriesDatesPanel — the poster offers the open dates to someone who applied.
  offer_series_dates: {
    not_an_applicant: "You can offer dates only to someone who applied to this series, or who has finished a job for you before.",
    series_not_hired_yet: "Hire someone from your applicants first. Then you can offer the open dates.",
    series_one_helpr: "This series has one Helpr for every visit, so you can offer only a date they gave up.",
    nothing_to_offer: "Every upcoming date already has a Helpr, so there is nothing to offer.",
    helper_unavailable: "That person's account is restricted right now, so they can't take dates.",
    series_blocked: "You can't offer dates to someone you've blocked or who has blocked you.",
    series_ended: "This series has ended, so there are no dates to offer.",
    not_authorized: "Only the person who posted this series can offer its dates.",
    not_a_series: "This job isn't a recurring series. Refresh and check.",
    account_restricted: "Your account is restricted, so you can't offer dates right now.",
    job_not_found: JOB_GONE,
    not_authenticated: "Please sign in again to offer dates.",
  },
  // ConfirmedSection and CrewMemberSection: cancelling a booking.
  helper_cancel_booking: {
    // JOB-505: a crew member who took their spot can leave until 2 hours before the start.
    crew_backout_closed:
      "Less than 2 hours to the start, so you can't leave the crew here. Message the person who posted this job if something comes up.",
    job_already_started:
      "The start time has passed, so this can't be cancelled here — message the person who posted this job, or contact support if you can't reach them.",
    not_cancellable:
      "This booking can't be cancelled any more — the job has already moved on. Refresh to see where it stands.",
    job_not_found: JOB_GONE,
    not_authorized: "You're no longer booked on this job, so there's nothing to cancel.",
    // Q706: an offer the Helpr has not accepted is declined, not cancelled.
    offer_not_accepted: "You haven't accepted this offer yet, so there's no booking to cancel. Decline the offer instead.",
  },
  // ActiveJobSection — Cancel job once work is underway.
  helper_abort_job: {
    not_abortable: "This job has already moved on. Refresh the page and take another look.",
    // Raised by open_dispute_as (via rpc_open_dispute) when the job was
    // marked complete in the moment before this Cancel job landed. Done is
    // final (owner, 2026-09-14): say what happened, no support detour.
    job_already_completed: "This job was just marked complete, so it can't be cancelled.",
    // Also open_dispute_as: a reason that ends in a colon reads as empty.
    dispute_needs_description: "Add a little more about why you can't finish, then try again.",
    job_not_found: JOB_GONE,
    not_authorized: "You're no longer booked on this job, so it can't be cancelled from here.",
    // open_dispute_as (via the abort-dispute path), 20260915034822.
    dispute_job_not_disputable: "This job has already been resolved or closed, so it can't be disputed. Refresh to see where it stands — if that looks wrong, contact support.",
    dispute_already_decided: "An admin has already decided this dispute and its payment is being settled, so it can't be reopened. Refresh to see the decision — if that looks wrong, contact support.",
    dispute_payment_being_cancelled: "This job's payment is being cancelled and refunded, so it can't be disputed. Refresh to see where it stands — if that looks wrong, contact support.",
    dispute_evidence_invalid_url: "A photo couldn't be attached to this dispute. Remove it and try again.",
    // rpc_open_dispute's Q1244 cooldown (20261005062746): Cancel job files through it.
    dispute_refile_cooldown: "You withdrew a dispute on this job recently. Wait before filing again: 10 minutes after your first withdrawal, an hour after the second, a full day after that. Or message the other party.",
  },
  // JobTracking — "I'm on my way" and arrival check-in.
  // JOB-610 (Q4-61, 20261209214119): RunningLateSheet's "Tell <name>".
  helper_running_late: {
    not_authenticated: "You're signed out. Sign in and try again.",
    invalid_minutes: "Pick 10, 20 or 30 minutes and try again.",
    not_your_job: NO_LONGER_BOOKED_STATUS,
    job_not_active: JOB_NOT_ACTIVE_STATUS,
    no_poster: "The person who posted this job closed their account, so there's nobody to tell.",
  },
  helper_mark_on_the_way: {
    job_not_found: JOB_GONE,
    not_the_assigned_helper: NO_LONGER_BOOKED_STATUS,
    job_not_active: JOB_NOT_ACTIVE_STATUS,
    helper_not_confirmed: "Accept this job first, then mark yourself on the way.",
    // 20261008203441 (Q1570): the Helpr's own day-before tap, then 2 h before the start.
    helper_not_dayof_confirmed: "Tap Confirm first, then you can head out.",
    on_the_way_too_early: "I'm on my way turns on 2 hours before the job starts.",
  },
  nudge_confirm: {
    job_not_found: JOB_GONE,
    not_a_party: "Only the two people on this job can nudge each other.",
  },
  mark_helper_arrival: {
    job_not_found: JOB_GONE,
    not_the_assigned_helper: NO_LONGER_BOOKED_STATUS,
    job_not_active: JOB_NOT_ACTIVE_STATUS,
    // 20260919155016: the RPC no longer refuses ANYTHING about the location —
    // it records the arrival and returns a verdict (`arrivalVerdictFromRpc` in
    // arrivalGate.ts). The three location codes that used to live here went
    // with the RAISEs; the structural refusals remain.
    // JOB-262 (20261221203110): arrival needs On the way first, inside its 2-hour window.
    on_the_way_required: "Tap I'm on my way first, then check in when you get there.",
    arrival_too_early: "You can check in from 2 hours before the job starts.",
  },
  // JobTracking — the Helpr's "I'm Done". The client pre-checks arrival, proof
  // and the 30-minute floor and shows those toasts first; these are the table
  // copy for a race that reaches the RPC anyway (20260915073143).
  rpc_helper_mark_done: {
    job_not_found: JOB_GONE,
    not_the_assigned_helper: "You're no longer the Helpr on this job, so you can't mark it done.",
    job_not_completable: "This job isn't active any more, so it can't be marked done. Refresh the page.",
    completion_requires_confirmed_arrival: LIFECYCLE_REASONS.completion_requires_confirmed_arrival,
    // JOB-262 (20261221203110): done needs the Working step first.
    completion_requires_working: "Tap Start working first, then mark the job done when you finish.",
    completion_requires_proof_photos: "Add before and after photos before marking the job done.",
    completion_min_work_time: "You can mark it done 30 minutes after you arrived.",
    // LEAD-LIST-FOR-SELLER (20261101034159): a Have a Helpr list it job is done once its listings are sent.
    completion_requires_listings_sent: "Send the listings to the seller for approval first, then mark the job done.",
  },
  // userBlocks — block and settle shared jobs.
  block_user_and_settle: {
    invalid_target: "You can't block this account.",
  },
  // RecipientPicker — gift-card recipient name search.
  search_profiles_by_name: {
    rate_limit_minute: "Too many searches in a row. Wait a minute, or type their email address instead.",
    rate_limit_day: "You've reached today's search limit. Type their email address instead, or try again tomorrow.",
  },
  // The "Louisiana Helpr Team" thread (20261011161100): the user's reply. The
  // admin's side (admin_send_team_message) is in src/components/admin/adminRpcErrorCopy.ts.
  send_team_reply: {
    empty_message: "Write a message first.",
    message_too_long: "That message is too long. Messages are limited to 4,000 characters.",
    no_team_thread: "This conversation can't take new messages right now.",
    not_authenticated: "Your session ended. Sign in again to send this.",
  },
  // useLifecycleHandlers — the shared lifecycle sentences, unchanged.
  report_helper_no_show: {
    job_not_found: LIFECYCLE_REASONS.job_not_found,
    not_authorized: LIFECYCLE_REASONS.not_authorized,
    no_helper_assigned: LIFECYCLE_REASONS.no_helper_assigned,
    job_not_funded: LIFECYCLE_REASONS.job_not_funded,
    // F284 (20261111202421): a timed job opens 30 minutes after its start; the sheet names the clock time.
    job_not_started: "It's too early to report a no-show. You can report one from 30 minutes after the start time, or once the day is over if the job has no set time.",
    already_reported: LIFECYCLE_REASONS.already_reported,
    // Q1180 (20261003193541): an offer that was never accepted is not a no-show.
    helper_never_accepted: "This Helpr never accepted the offer, so it can't be a no-show. You can pick someone else from your applicants.",
    // JOB-254 (20261206163413): refused only once the arrival is ESTABLISHED (their location was checked at the job,
    // or the poster confirmed it); a bare I've arrived claim no longer blocks a no-show. The app hides No-show then;
    // a stale card can still send it.
    helper_already_arrived:
      "Your Helpr's arrival on this job is already confirmed, so it can't be reported as a no-show.",
    // VN-33(b): their location was recorded near the job in the last 12h.
    helper_near_miss_pending:
      "Your Helpr checked in near the job, but a little way from its map pin. If they're there, tap Confirm they've arrived. If not, contact support.",
  },
  // DisputeDialog.
  rpc_open_dispute: {
    dispute_needs_description: LIFECYCLE_REASONS.dispute_needs_description,
    job_already_completed: LIFECYCLE_REASONS.job_already_completed,
    // open_dispute_as refusals, 20260915034822.
    dispute_job_not_disputable: "This job has already been resolved or closed, so it can't be disputed. Refresh to see where it stands — if that looks wrong, contact support.",
    dispute_already_decided: "An admin has already decided this dispute and its payment is being settled, so it can't be reopened. Refresh to see the decision — if that looks wrong, contact support.",
    dispute_payment_being_cancelled: "This job's payment is being cancelled and refunded, so it can't be disputed. Refresh to see where it stands — if that looks wrong, contact support.",
    dispute_evidence_invalid_url: "A photo couldn't be attached to this dispute. Remove it and try again.",
    // Q1244 (20261005062746): no open/withdraw loop on one job.
    dispute_refile_cooldown: "You withdrew a dispute on this job recently. Wait before filing again: 10 minutes after your first withdrawal, an hour after the second, a full day after that. Or message the other party.",
  },
  // DisputeTimelineDialog — adding evidence to an open dispute, from either side (JOB-456).
  rpc_add_dispute_evidence: {
    dispute_evidence_empty: "Attach between one and ten photos, then try again.",
    dispute_evidence_invalid_url: "Only photos you uploaded to this dispute can be attached. Remove that photo and try again.",
    dispute_evidence_limit: "This dispute already holds as much evidence as it can take, so no more photos can be added.",
    dispute_evidence_not_allowed: "This dispute isn't taking new evidence any more — it may already have been decided. Refresh to see where it stands.",
  },
  // DisputeAnswerBox (JOB-456, 20261207105243): the poster's side on a dispute they did not file.
  rpc_answer_dispute: {
    dispute_answer_length: "Write your side in 1000 characters or fewer.",
    dispute_answer_not_open: "This dispute is no longer open. Refresh to see where it stands.",
    dispute_answer_own_dispute: "You opened this dispute, so your words are already on it.",
  },
  // Shops (docs/specs/local-shops-prep.md): the shops_* RPCs keep their words in
  // src/lib/shops/rpcErrorCopy.ts (SHOPS_RPC_ERROR_COPY), loaded only with the
  // Shops screens, so the shared signed-in bundle does not carry them (/posts
  // critical-path budget, 2026-10-17), as the Helpr task RPCs do.
  // Declutter (docs/specs/declutter-auctions.md): the words live in
  // src/lib/declutter/errors.ts (DECLUTTER_ERROR_COPY, exact against the
  // migrations); each RPC maps exactly the codes it can raise.
  // Slice 5 (20261017055505): the Helpr task RPCs (helpr_*) keep their words in
  // src/lib/helprTasks/errorCopy.ts (HELPR_TASK_RPC_ERROR_COPY), loaded only with
  // the delivery screens, so the shared signed-in bundle does not carry them
  // (/posts critical-path budget, 2026-10-17).
  // Slice 4 (20261015042253): pickup, handover, porch, no-shows, problems, reviews.
  // D-NEW11 "I'm on my way" (the pickup-day card).
  declutter_on_my_way: {
    account_restricted: DC.account_restricted,
    item_not_found: DC.item_not_found,
    not_a_pickup: "This order isn't a pickup that's waiting.",
    not_authenticated: DC.not_authenticated,
    not_booked_yet: DC.not_booked_yet,
    not_pickup_day: "You can tell the seller on the day of your pickup.",
  },
  declutter_book_pickup: {
    account_restricted: DC.account_restricted,
    invalid_slot: DC.invalid_slot,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    not_booked_yet: DC.not_booked_yet,
    order_not_paid: DC.order_not_paid,
    problem_open: DC.problem_open,
    reschedule_used: DC.reschedule_used,
    // DBU-04 review: the buyer can't move a porch pickup to another day once it is out (BookingPanel says it in both languages).
    seller_set_out: "It's out on the porch, so you can't pick another day. Can't come? Message the seller. They can move it.",
  },
  // Porch pickup day (20261028225038, owner 2026-10-28).
  declutter_book_porch_day: {
    account_restricted: DC.account_restricted,
    invalid_day: DC.invalid_day,
    item_not_found: DC.item_not_found,
    not_a_porch_pickup: DC.not_a_porch_pickup,
    not_authenticated: DC.not_authenticated,
    not_booked_yet: DC.not_booked_yet,
    order_not_paid: DC.order_not_paid,
    problem_open: DC.problem_open,
    reschedule_used: DC.reschedule_used,
    seller_set_out: DC.seller_set_out,
  },
  declutter_porch_days: {
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  // A3-76 (20261102015451): did the caller's own side already review this order.
  declutter_i_reviewed: {
    not_authenticated: DC.not_authenticated,
  },
  // Q4-34 DEC-505 (20261208035019): did both sides of this order review it (the caller's own first).
  declutter_both_reviewed: {
    not_authenticated: DC.not_authenticated,
  },
  // A1-B2 (20261029161237): what the buyer's card was charged, read for at most 200 of their own orders at once.
  declutter_my_paid_cents: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    too_many_orders: "There are too many orders to total at once. Open an order to see what you paid for it.",
  },
  // A3-112 follow-up (20261102033426): what was sent back to the buyer's card, for at most 200 of their own orders.
  declutter_my_refunded_cents: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    too_many_orders: "There are too many orders to total at once. Open an order to see what was refunded on it.",
  },
  // Shipping S3/S4 (20261102023246, 20261102025148): the seller's label and Packed, the buyer's tracking.
  declutter_my_ship_label: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    order_not_found: "We couldn't find this shipped order. Refresh the page.",
  },
  // Return label (20261103212046): the buyer's label for an item an admin asked to come back.
  declutter_my_return_label: {
    feature_disabled: DC.feature_disabled,
    order_not_found: "There's no return label for this order.",
  },
  declutter_my_ship_tracking: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    order_not_found: "We couldn't find this shipped order. Refresh the page.",
  },
  declutter_mark_packed: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    label_not_ready: DC.label_not_ready,
    not_authenticated: DC.not_authenticated,
    order_not_found: "We couldn't find this shipped order. Refresh the page.",
  },
  // Shipping (20261102054848): may this seller offer shipping (no shipping debt left unpaid).
  declutter_seller_can_ship: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
  },
  declutter_confirm_handover: {
    account_restricted: DC.account_restricted,
    delivery_not_done: DC.delivery_not_done,
    // An old build still sends the removed code method (owner 2026-10-18: no codes).
    invalid_method: "Handovers no longer use a code. Update the app, then tap \"I got it\" when you have the item.",
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    no_delivery_fee: DC.no_delivery_fee,
    not_authenticated: DC.not_authenticated,
    // A seller delivery before it was marked delivered or its day (20261028202844, #7).
    not_delivered_yet: DC.not_delivered_yet,
    order_not_paid: DC.order_not_paid,
    problem_open: DC.problem_open,
    wrong_side: DC.wrong_side,
    // A meetup or door pickup: "I got it" waits for a booked time and the hour before it (20261030061753, audit 1030 DB-3).
    got_it_too_early: DC.got_it_too_early,
    not_booked_yet: "No time is booked yet. Book a time, then tap \"I got it\" when you have the item.",
    // BUY-17, DBU-09 (20261230002531): with no porch photo, "I have it" waits for the booked pickup to start.
    porch_photo_not_in: DC.porch_photo_not_in,
    not_put_out_reported: DC.not_put_out_reported,
  },
  declutter_item_address: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
  },
  // Deep audit #2 + #58 (20261028195840): the seller's pickup windows, for a listing or an order.
  declutter_item_pickup_windows: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_free_ask_weekdays: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_item_pickup_places: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_order_pickup_windows: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_leave_review: {
    account_restricted: DC.account_restricted,
    already_reviewed: DC.already_reviewed,
    comment_too_long: DC.comment_too_long,
    invalid_stars: DC.invalid_stars,
    invalid_tags: DC.invalid_tags,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    not_handed_over: DC.not_handed_over,
    review_contact_info: DC.review_contact_info,
    review_window_closed: DC.review_window_closed,
    sale_refunded: DC.sale_refunded,
    other_side_gone: DC.other_side_gone,
  },
  declutter_porch_photo: {
    account_restricted: DC.account_restricted,
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    location_required: DC.location_required,
    no_delivery_fee: DC.no_delivery_fee,
    not_a_porch_pickup: DC.not_a_porch_pickup,
    not_at_pickup: DC.not_at_pickup,
    not_booked_yet: DC.not_booked_yet,
    order_not_paid: DC.order_not_paid,
    photo_not_uploaded: DC.photo_not_uploaded,
    photo_too_old: DC.photo_too_old,
    pickup_spot_needed: DC.pickup_spot_needed,
    // Audit 1a #4 (20261029201542): the seller's photo before the buyer's booked day.
    porch_day_not_yet: DC.porch_day_not_yet,
    // DEC-171 (20261211004102): the seller's photo after the booked day.
    porch_day_over: DC.porch_day_over,
    // DEC-171 (Q4-78 review, 20261211060000): a retake after the booked day.
    porch_photo_closed: DC.porch_photo_closed,
    // BUY-17 (20261103202118): the buyer's pickup photo waits for the seller's porch photo.
    porch_photo_not_in: "The seller hasn't posted the porch photo yet. You can take your pickup photo once it's in.",
    problem_open: DC.problem_open,
  },
  declutter_porch_note: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_a_porch_pickup: DC.not_a_porch_pickup,
    not_authenticated: DC.not_authenticated,
    note_too_long: DC.note_too_long,
    photo_first: DC.photo_first,
  },
  declutter_seller_picked_up: {
    account_restricted: DC.account_restricted,
    before_pickup_time: DC.before_pickup_time,
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    // Anti-lying #1 (20261028235709): a "Picked up" photo is taken where the handover is.
    location_required: "Turn on location so we can confirm where you took the photo.",
    no_delivery_fee: DC.no_delivery_fee,
    no_show_reported: DC.no_show_reported,
    not_a_door_pickup: DC.not_a_door_pickup,
    not_at_meetup: DC.not_at_meetup,
    not_at_pickup: DC.not_at_pickup,
    not_authenticated: DC.not_authenticated,
    not_booked_yet: DC.not_booked_yet,
    order_not_paid: DC.order_not_paid,
    photo_not_uploaded: DC.photo_not_uploaded,
    photo_too_old: DC.photo_too_old,
    pickup_spot_needed: DC.pickup_spot_needed,
    problem_open: DC.problem_open,
    wrong_side: DC.wrong_side,
  },
  // DEC-492 (20261215195441): a member's one appeal of a Declutter strike.
  declutter_appeal_strike: {
    not_authenticated: DC.not_authenticated,
    strike_not_found: "This strike is no longer on your account, so there's nothing to appeal.",
    strike_already_appealed: "You already appealed this strike. We'll tell you what we decide.",
    note_required: "Tell us what happened, in 10 to 1,000 characters.",
    photo_not_uploaded: DC.photo_not_uploaded,
  },
  declutter_answer_no_show: {
    account_restricted: DC.account_restricted,
    note_required: DC.note_required,
    photo_not_uploaded: DC.photo_not_uploaded,
    problem_already_open: DC.problem_already_open,
    too_many_photos: "Add up to 3 photos.",
    item_not_found: DC.item_not_found,
    no_show_answer_late: DC.no_show_answer_late,
    no_show_not_reported: DC.no_show_not_reported,
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
    wrong_side: DC.wrong_side,
  },
  // DEC-175 (20261215210440): the buyer's answer to the seller's "missed it again".
  declutter_answer_buyer_no_show: {
    account_restricted: DC.account_restricted,
    note_required: DC.note_required,
    photo_not_uploaded: DC.photo_not_uploaded,
    problem_already_open: DC.problem_already_open,
    too_many_photos: "Add up to 3 photos.",
    item_not_found: DC.item_not_found,
    no_show_answer_late: DC.no_show_answer_late,
    no_show_not_reported: "The seller hasn't said you missed this pickup.",
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
    wrong_side: DC.wrong_side,
  },
  // FTU-0810 (fix queue 12-03 Q4-95): the seller's "I missed it" (20261210231722), and what declutter_close_paid_order raises.
  declutter_seller_missed_it: {
    account_restricted: DC.account_restricted,
    already_paid_out: DC.already_paid_out,
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    refund_amount_unknown: DC.refund_amount_unknown,
    refund_payment_unknown: DC.refund_payment_unknown,
    item_not_found: DC.item_not_found,
    no_show_not_reported: DC.no_show_not_reported,
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
    problem_open: DC.problem_open,
    wrong_side: DC.wrong_side,
  },
  declutter_cancel_after_no_helpr: {
    refund_payment_unknown: DC.refund_payment_unknown,
    // BUY-36 (20261031231150): reached through the steps it runs (the close, the confirm, the debt take, the lock).
    invalid_payout: DC.invalid_payout,
    account_restricted: DC.account_restricted,
    already_paid_out: DC.already_paid_out,
    // From the close (declutter_close_paid_order): the task of an order no Helpr took is already closed, so these
    // three are not reached; if one is, the sale is not one this cancel can close.
    delivery_not_done: DC.not_a_no_helpr_order,
    invalid_method: DC.not_a_no_helpr_order,
    invalid_status: DC.not_a_no_helpr_order,
    order_not_paid: DC.order_not_paid,
    refund_amount_unknown: DC.refund_amount_unknown,
    item_not_found: DC.item_not_found,
    not_a_no_helpr_order: DC.not_a_no_helpr_order,
    not_authenticated: DC.not_authenticated,
    pickup_booked: DC.pickup_booked,
    problem_open: DC.problem_open,
    wrong_side: "Only the buyer can cancel this sale.",
  },
  // DEC-383 (20261210180000): either side calls off a booked free pickup before its time.
  declutter_cancel_free_pickup: {
    account_restricted: DC.account_restricted,
    free_pickup_time_came: DC.free_pickup_time_came,
    item_not_found: DC.item_not_found,
    no_show_waiting: DC.no_show_waiting,
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
    // An open report on the order: the admin decides it first (20261211180000).
    problem_open: DC.problem_open,
    // From the close (declutter_close_paid_order): a free order takes its own branch and returns before the payout,
    // refund and Helpr-task steps, so these are not reached (problem_open is raised by this function itself, above); if one is, the order is not one this cancel can close.
    already_paid_out: DC.already_paid_out,
    delivery_not_done: DC.order_not_paid,
    invalid_method: DC.order_not_paid,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.order_not_paid,
    refund_amount_unknown: DC.refund_amount_unknown,
    refund_payment_unknown: DC.refund_payment_unknown,
  },
  declutter_report_helpr_no_show: {
    account_restricted: DC.account_restricted,
    already_handed_over: DC.already_handed_over,
    item_not_found: DC.item_not_found,
    no_helpr_booked: DC.no_helpr_booked,
    not_a_helpr_delivery: DC.not_a_helpr_delivery,
    not_authenticated: DC.not_authenticated,
    problem_open: DC.problem_open,
    too_early: "You can report this 15 minutes after the pickup time.",
    wrong_side: "Only the seller reports this.",
  },
  declutter_helpr_answer_no_show: {
    account_restricted: DC.account_restricted,
    already_answered: DC.already_answered,
    item_not_found: DC.item_not_found,
    no_show_answer_late: DC.no_show_answer_late,
    no_show_not_reported: "The seller hasn't reported anything on this delivery.",
    not_authenticated: DC.not_authenticated,
    note_required: DC.note_required,
    photo_not_uploaded: DC.photo_not_uploaded,
    task_not_found: DC.task_not_found,
  },
  // 20261106211136: a shop delivery's answer (the shop is "the shop", not "the seller").
  shop_helpr_answer_no_show: {
    // 20261106211136: reached through helpr_task_lock (declutter_lock_order on a Declutter task).
    item_not_found: DC.item_not_found,
    account_restricted: DC.account_restricted,
    already_answered: DC.already_answered,
    // SHO-004 review 3 (20261209050000): the booked Helpr answers an open report while Shops is paused, so this is only
    // ever a stranger or a closed report. Same words as SHOPS_ERROR_COPY.feature_disabled (shb.err.featurePaused); a
    // literal, so this lazy table does not pull the whole Shops error table in.
    feature_disabled: "Shops is paused for now. Orders you already have still finish.",
    no_show_answer_late: DC.no_show_answer_late,
    no_show_not_reported: "The shop hasn't reported anything on this delivery.",
    not_authenticated: DC.not_authenticated,
    note_required: DC.note_required,
    photo_not_uploaded: DC.photo_not_uploaded,
    task_not_found: DC.task_not_found,
  },
  declutter_report_no_show: {
    // DEC-175 (20261215210440): the seller's second report no longer closes the order here (the sweep does, after the
    // buyer's 24 hours), so the close's own codes are no longer reached from this call.
    account_restricted: DC.account_restricted,
    problem_taken_back: DC.problem_taken_back,
    already_confirmed: DC.already_confirmed,
    no_show_reported: DC.no_show_reported,
    // DEC-175 (20261215210440): the seller says the buyer missed it again; the buyer answers that on the order.
    buyer_no_show_reported: "The seller says you didn't come. Answer that on this order.",
    seller_confirmed: DC.seller_confirmed,
    already_picked_up: DC.already_picked_up,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    not_booked_yet: DC.not_booked_yet,
    order_not_paid: DC.order_not_paid,
    problem_open: DC.problem_open,
    seller_set_out: DC.seller_set_out,
    too_early: DC.too_early,
    porch_photo_first: DC.porch_photo_first,
  },
  declutter_report_problem: {
    account_restricted: DC.account_restricted,
    invalid_reason: DC.invalid_reason,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    note_required: DC.note_required,
    order_not_paid: DC.order_not_paid,
    photo_not_uploaded: DC.photo_not_uploaded,
    // D2-3 (20261029225634): a second report is refused, never dropped.
    problem_already_open: DC.problem_already_open,
    problem_already_reported: DC.problem_already_reported,
    // B100 (20261030134109): the member who took back their report on this sale.
    problem_taken_back: DC.problem_taken_back,
    sale_final: DC.sale_final,
    too_many_photos: DC.too_many_photos,
  },
  // B100 (20261030134109): the reporter takes back an open problem until Louisiana Helpr decides.
  declutter_withdraw_problem: {
    account_restricted: DC.account_restricted,
    // declutter_lock_order: the order behind the problem is gone.
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    problem_already_decided: DC.problem_already_decided,
    problem_has_refund_request: DC.problem_has_refund_request,
    problem_has_return: DC.problem_has_return,
    problem_not_found: DC.problem_not_found,
  },
  // D2-3 (20261029225634): the other side adds theirs to an open problem.
  declutter_problem_add_side: {
    account_restricted: DC.account_restricted,
    // declutter_lock_order: the order behind the problem is gone.
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    note_required: DC.note_required,
    photo_not_uploaded: DC.photo_not_uploaded,
    problem_already_decided: DC.problem_already_decided,
    problem_not_found: DC.problem_not_found,
    problem_side_is_yours: DC.problem_side_is_yours,
    too_many_problem_photos: DC.too_many_problem_photos,
  },
  // F360a (20261111204024): the reporting buyer saves "Refund me" or "Swap / fix it" on an OPEN problem.
  declutter_problem_set_wants: {
    account_restricted: DC.account_restricted,
    invalid_choice: "Pick Refund me or Fix it or swap it.",
    // A problem that is not the caller's own buyer report reads as gone (the RPC's own not-found).
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    problem_not_open: "This problem was already decided, so what you'd like can't change now.",
  },
  // Audit 1030 DB-1 (20261030044444): the order card's problem read (the two sides and admins).
  declutter_order_problem: {
    not_authenticated: DC.not_authenticated,
    problem_not_found: DC.problem_not_found,
  },
  // Board 141, Declutter side (20261026155251): a refund request after the handover.
  declutter_refund_request_view: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  // A3-81 (20261102002217): Home's read of the refund requests waiting on the member (raises only without a session).
  declutter_my_refund_todos: {
    not_authenticated: DC.not_authenticated,
  },
  declutter_ask_refund: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    invalid_reason: DC.invalid_reason,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    note_required: DC.note_required,
    photo_not_uploaded: DC.photo_not_uploaded,
    problem_open: DC.problem_open,
    refund_already_asked: DC.refund_already_asked,
    refund_before_handover: DC.refund_before_handover,
    refund_window_over: DC.refund_window_over,
    too_many_problem_photos: DC.too_many_problem_photos,
  },
  declutter_answer_refund: {
    refund_payment_unknown: DC.refund_payment_unknown,
    account_restricted: DC.account_restricted,
    already_refunded: DC.already_refunded,
    invalid_payout: DC.invalid_payout,
    invalid_reason: DC.invalid_reason,
    order_not_handed_over: DC.order_not_handed_over,
    payout_missing: DC.payout_missing,
    refund_amount_unknown: DC.refund_amount_unknown,
    feature_disabled: DC.feature_disabled,
    invalid_amount: DC.invalid_amount,
    invalid_answer: DC.invalid_answer,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    part_refund_unavailable: DC.part_refund_unavailable,
    payout_already_sent: DC.payout_already_sent,
    refund_already_answered: DC.refund_already_answered,
    refund_answer_late: DC.refund_answer_late,
    refund_not_found: DC.refund_not_found,
    // A3-74 (20261102041000): the seller's optional words and photos on a part offer or a no.
    note_too_long: DC.note_too_long,
    photo_not_uploaded: DC.photo_not_uploaded,
    too_many_problem_photos: DC.too_many_problem_photos,
  },
  declutter_answer_refund_offer: {
    refund_payment_unknown: DC.refund_payment_unknown,
    account_restricted: DC.account_restricted,
    already_refunded: DC.already_refunded,
    feature_disabled: DC.feature_disabled,
    invalid_amount: DC.invalid_amount,
    invalid_answer: DC.invalid_answer,
    invalid_payout: DC.invalid_payout,
    invalid_reason: DC.invalid_reason,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    order_not_handed_over: DC.order_not_handed_over,
    part_refund_unavailable: DC.part_refund_unavailable,
    payout_already_sent: DC.payout_already_sent,
    payout_missing: DC.payout_missing,
    refund_already_answered: DC.refund_already_answered,
    refund_amount_unknown: DC.refund_amount_unknown,
    refund_answer_late: DC.refund_answer_late,
    refund_not_found: DC.refund_not_found,
  },
  // DEC-250 (20261209231500): the buyer asks Louisiana Helpr to decide a refund the seller said no to.
  declutter_refund_ask_admin: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    note_too_long: DC.note_too_long,
    problem_open: DC.problem_open,
    problem_taken_back: DC.problem_taken_back,
    refund_already_answered: DC.refund_already_answered,
    refund_not_found: DC.refund_not_found,
    sale_final: DC.sale_final,
  },
  declutter_withdraw_refund: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    refund_already_answered: DC.refund_already_answered,
    refund_not_found: DC.refund_not_found,
  },  declutter_refund_item_returned: {
    refund_payment_unknown: DC.refund_payment_unknown,
    account_restricted: DC.account_restricted,
    already_refunded: DC.already_refunded,
    feature_disabled: DC.feature_disabled,
    invalid_amount: DC.invalid_amount,
    invalid_payout: DC.invalid_payout,
    invalid_reason: DC.invalid_reason,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    order_not_handed_over: DC.order_not_handed_over,
    part_refund_unavailable: DC.part_refund_unavailable,
    payout_already_sent: DC.payout_already_sent,
    payout_missing: DC.payout_missing,
    photo_not_uploaded: DC.photo_not_uploaded,
    photo_too_old: DC.photo_too_old,
    refund_already_answered: DC.refund_already_answered,
    refund_amount_unknown: DC.refund_amount_unknown,
    refund_not_found: DC.refund_not_found,
  },
  // Declutter returns (20261030071818_declutter_returns.sql).
  declutter_accept_refund_with_return: {
    account_restricted: DC.account_restricted,
    drop_off_not_offered: DC.drop_off_not_offered,
    no_return_needed: DC.no_return_needed,
    feature_disabled: DC.feature_disabled,
    invalid_return_day: DC.invalid_return_day,
    invalid_return_time: DC.invalid_return_time,
    invalid_return_way: DC.invalid_return_way,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    payout_already_sent: DC.payout_already_sent,
    refund_already_answered: DC.refund_already_answered,
    refund_answer_late: DC.refund_answer_late,
    refund_not_found: DC.refund_not_found,
  },
  declutter_return_dropped_off: {
    account_restricted: DC.account_restricted,
    before_return_day: DC.before_return_day,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    location_required: DC.location_required,
    not_a_drop_off: DC.not_a_drop_off,
    not_at_pickup: DC.not_at_pickup,
    not_authenticated: DC.not_authenticated,
    photo_not_uploaded: DC.photo_not_uploaded,
    photo_too_old: DC.photo_too_old,
    refund_not_found: DC.refund_not_found,
  },
  declutter_set_return_address: {
    account_restricted: DC.account_restricted,
    address_not_found: DC.address_not_found,
    address_required: DC.address_required,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_a_collect: DC.not_a_collect,
    not_authenticated: DC.not_authenticated,
    refund_not_found: DC.refund_not_found,
  },

  declutter_set_porch_time: {
    account_restricted: DC.account_restricted,
    invalid_porch_time: DC.invalid_porch_time,
    item_not_found: DC.item_not_found,
    not_a_porch_pickup: DC.not_a_porch_pickup,
    not_booked_yet: DC.not_booked_yet,
  },
  declutter_add_item_photo: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    photo_not_uploaded: DC.photo_not_uploaded,
    too_many_photos: DC.too_many_photos,
    under_18: DC.under_18,
  },
  declutter_answer_question: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    question_not_found: DC.question_not_found,
    under_18: DC.under_18,
  },
  // Q2278: the item page's questions read (20261021122157); the switch is its only refusal.
  declutter_item_questions: {
    feature_disabled: DC.feature_disabled,
  },
  // AUD31-15: the caller's own question ids on an item (20261031183631); the switch is its only refusal.
  declutter_my_question_ids: {
    feature_disabled: DC.feature_disabled,
  },
  declutter_ask_question: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    own_item: DC.own_item,
    question_rate_limited: DC.question_rate_limited,
    under_18: DC.under_18,
  },
  declutter_attest_item: {
    account_restricted: DC.account_restricted,
    attestation_incomplete: DC.attestation_incomplete,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_buy_now: {
    account_restricted: DC.account_restricted,
    card_required: DC.card_required,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    free_item_claim_it: DC.free_item_claim_it,
    item_not_available: DC.item_not_available,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    offer_not_open: DC.offer_not_open,
    own_item: DC.own_item,
    price_changed: DC.price_changed,
    sale_mode_unavailable: DC.sale_mode_unavailable,
    under_18: DC.under_18,
  },
  // The Free section (20261027170717): claim a free item, and finish an all-free cart.
  // The Free change (Q2487, 20261030064021): ask for a free item; the giver picks. (declutter_claim_free, still called by
  // installed builds, now asks through declutter_request_free.)
  declutter_request_free: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    free_claim_limit: DC.free_claim_limit,
    free_paused: DC.free_paused,
    item_not_available: DC.item_not_available,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    not_free: DC.not_free,
    own_item: DC.own_item,
    sale_mode_unavailable: DC.sale_mode_unavailable,
    under_18: DC.under_18,
  },
  // Owner 11-01 (20261101174857): the ask carries the pickup time the asker picked.
  declutter_request_free_at: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    free_claim_limit: DC.free_claim_limit,
    free_paused: DC.free_paused,
    item_not_available: DC.item_not_available,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    not_free: DC.not_free,
    own_item: DC.own_item,
    pickup_time_unavailable: DC.pickup_time_unavailable,
    sale_mode_unavailable: DC.sale_mode_unavailable,
    under_18: DC.under_18,
  },
  declutter_withdraw_free_request: {
    not_authenticated: DC.not_authenticated,
    request_not_found: DC.request_not_found,
  },
  declutter_free_requests_for_item: {
    item_not_found: DC.item_not_found,
  },
  // B112 (20261101200349): the seller's porch days for the caller's own checkout.
  declutter_checkout_porch_days: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
  },
  declutter_pick_free_request: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    item_not_available: DC.item_not_available,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    offer_not_open: DC.offer_not_open,
    request_not_found: DC.request_not_found,
    request_not_open: DC.request_not_open,
    request_time_passed: DC.request_time_passed,
    request_time_too_soon: DC.request_time_too_soon,
    requester_unavailable: DC.requester_unavailable,
    under_18: DC.under_18,
  },
  declutter_checkout_free: {
    account_restricted: DC.account_restricted,
    cart_empty: DC.cart_empty,
    checkout_page_open: DC.checkout_page_open,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    handover_unavailable: DC.handover_unavailable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    not_free_order: DC.not_free_order,
    porch_unavailable: DC.porch_unavailable,
    // Owner 2026-10-28 (20261028235247): a way the giver did not tick.
    handover_not_offered: DC.handover_not_offered,
    // D-NEW14 (20261030164712): a giver with saved porch places, and no place picked yet.
    porch_place_needed: DC.porch_place_needed,
    under_18: DC.under_18,
  },
  // Owner 2026-10-28: the ways the seller ticks on step 4 (20261028235247).
  // LEAD-DELIVER-OFF-ALL (20261031180550): what declutter_assert_member, the switch and the ban check raise.
  declutter_stop_my_seller_delivery: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // FTUD-28 (20261212040000): "I'll deliver" off, with the seller's pick for delivery-only listings.
  declutter_stop_my_seller_delivery_to: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_choice: "Pick porch pickup or a safe meeting spot for those listings.",
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // FTUD-281 (20261212001030): the reviewee's one public reply to a Declutter review.
  declutter_reply_to_review: {
    account_restricted: DC.account_restricted,
    already_replied: "You already replied to this review.",
    feature_disabled: DC.feature_disabled,
    invalid_reply: "A reply is 1 to 500 characters.",
    not_authenticated: DC.not_authenticated,
    review_not_found: "This review can't be answered right now. It may have been removed.",
  },
  declutter_set_handovers: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_handovers: DC.invalid_handovers,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // Owner 2026-10-28 (Q2462, 20261028235249): the handover chat, and the seller adding a way to a listed item.
  declutter_open_handover_talk: {
    account_restricted: DC.account_restricted,
    talk_blocked: DC.talk_blocked,
    feature_disabled: DC.feature_disabled,
    handover_way_open: DC.handover_way_open,
    no_agreed_sale: DC.no_agreed_sale,
    not_authenticated: DC.not_authenticated,
    talk_recently_closed: DC.talk_recently_closed,
  },
  declutter_send_handover_message: {
    account_restricted: DC.account_restricted,
    talk_blocked: DC.talk_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_message: DC.invalid_message,
    message_rate_limited: DC.message_rate_limited,
    not_authenticated: DC.not_authenticated,
    talk_closed: DC.talk_closed,
    talk_not_found: DC.talk_not_found,
  },
  // The paid-order chat (20261030004216, D2-1). No switch gate: a paid sale carries on with Declutter off.
  declutter_my_order_talks: {
    not_authenticated: DC.not_authenticated,
  },
  declutter_order_talk_view: {
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
  },
  // The delivery chat (BUY-36, 20261031231948).
  helpr_task_talk_view: {
    // Shops (20261106203016): a shop task checks its own switch (helpr_task_source_require_feature).
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    task_not_found: "We couldn't find that delivery.",
  },
  helpr_task_send_message: {
    // Shops (20261106203016): a shop task checks its own switch (helpr_task_source_require_feature).
    feature_disabled: DC.feature_disabled,
    // BUY-36 (20261031231150): reached through the steps it runs (the close, the confirm, the debt take, the lock).
    item_not_found: DC.item_not_found,
    account_restricted: DC.account_restricted,
    invalid_message: DC.invalid_message,
    message_rate_limited: DC.message_rate_limited,
    not_authenticated: DC.not_authenticated,
    talk_blocked: DC.talk_blocked,
    talk_closed: DC.talk_closed,
    task_not_found: "We couldn't find that delivery.",
  },
  declutter_send_order_message: {
    account_restricted: DC.account_restricted,
    invalid_message: DC.invalid_message,
    item_not_found: DC.item_not_found,
    message_rate_limited: DC.message_rate_limited,
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
    // F389 (20261112060000): a chat photo that is not the sender's own uploaded photo for this order.
    photo_not_uploaded: DC.photo_not_uploaded,
    talk_blocked: DC.talk_blocked,
    talk_closed: DC.talk_closed,
  },
  declutter_add_handover: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_handovers: DC.invalid_handovers,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // Wanted posts + fair-price hint (20261016053541).
  declutter_close_wanted: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    wanted_not_found: DC.wanted_not_found,
  },
  // Audit 10-30 #9, #12: edit, post again, remove, and which listings can answer.
  declutter_update_wanted: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_category: DC.invalid_category,
    invalid_max_price: DC.invalid_max_price,
    invalid_radius: DC.invalid_radius,
    invalid_wanted_text: DC.invalid_wanted_text,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
    wanted_not_found: DC.wanted_not_found,
    wanted_not_open: DC.wanted_not_open,
  },
  declutter_reopen_wanted: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
    wanted_not_found: DC.wanted_not_found,
    wanted_open_limit: DC.wanted_open_limit,
  },
  declutter_remove_wanted: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    wanted_not_found: DC.wanted_not_found,
  },
  declutter_block_talk_writer: {
    not_authenticated: DC.not_authenticated,
    talk_not_found: DC.talk_not_found,
    wanted_block_shared_job: DC.wanted_block_shared_job,
  },
  declutter_block_wanted_poster: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    wanted_not_found: DC.wanted_not_found,
    wanted_block_shared_job: DC.wanted_block_shared_job,
  },
  declutter_my_reply_listings: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
    wanted_not_found: DC.wanted_not_found,
  },
  // DEC-414 (20261206172031): the post a seller's alert points at, by exact miles. A gone post is zero rows, not a raise.
  declutter_wanted_for_answer: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // Wanted photos (20261030064727, owner 2026-10-30).
  declutter_add_wanted_photo: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    photo_not_uploaded: DC.photo_not_uploaded,
    under_18: DC.under_18,
    wanted_not_found: DC.wanted_not_found,
    wanted_not_open: DC.wanted_not_open,
    wanted_too_many_photos: DC.wanted_too_many_photos,
  },
  declutter_remove_wanted_photo: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    wanted_not_found: DC.wanted_not_found,
  },
  declutter_create_wanted: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_category: DC.invalid_category,
    invalid_max_price: DC.invalid_max_price,
    invalid_radius: DC.invalid_radius,
    invalid_wanted_text: DC.invalid_wanted_text,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
    wanted_area_unknown: DC.wanted_area_unknown,
    wanted_open_limit: DC.wanted_open_limit,
    wanted_rate_limited: DC.wanted_rate_limited,
  },
  declutter_wanted_browse: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
    wanted_area_unknown: DC.wanted_area_unknown,
  },
  declutter_wanted_reply: {
    account_restricted: DC.account_restricted,
    already_replied: DC.already_replied,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_reply_amount: DC.invalid_reply_amount,
    item_not_available: DC.item_not_available,
    item_not_found: DC.item_not_found,
    listing_has_open_offer: DC.listing_has_open_offer,
    listing_too_far: DC.listing_too_far,
    not_authenticated: DC.not_authenticated,
    reply_rate_limited: DC.reply_rate_limited,
    under_18: DC.under_18,
    wanted_busy: DC.wanted_busy,
    wanted_not_found: DC.wanted_not_found,
  },
  // DEC-430: a free listing tells a Wanted post it's free (no offer).
  declutter_wanted_point_free: {
    account_restricted: DC.account_restricted,
    already_replied: DC.already_replied,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    item_not_available: DC.item_not_available,
    item_not_found: DC.item_not_found,
    item_not_free: DC.item_not_free,
    listing_too_far: DC.listing_too_far,
    not_authenticated: DC.not_authenticated,
    reply_rate_limited: DC.reply_rate_limited,
    under_18: DC.under_18,
    wanted_busy: DC.wanted_busy,
    wanted_not_found: DC.wanted_not_found,
  },
  // DEC-440: the seller's Send for a listing still in review (held, then sent once it is live).
  declutter_wanted_queue_answer: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_reply_amount: DC.invalid_reply_amount,
    item_not_available: DC.item_not_available,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_my_wanted: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
  },
  declutter_price_hint: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
  },
  // The Browse map's pins (20261028151144): a rough area, never the seller's house.
  declutter_map_pins: {
    declutter_pin_secret_missing: "We couldn't load the map. Try again in a moment.",
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
  },
  declutter_create_item: {
    account_restricted: DC.account_restricted,
    area_looks_like_address: DC.area_looks_like_address,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_floor_price: DC.invalid_floor_price,
    invalid_location: DC.invalid_location,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // LEAD-POST-SLOW (a), 20261031160546: the same rules with the id the app picked at the first photo. item_id_taken
  // never reaches the seller: createDraft reuses the seller's own draft, says "Already posted" for the seller's own
  // posted item (LEAD-RESUME-REPOSTS), and only for an id that isn't the seller's makes a fresh one.
  declutter_create_item_with_id: {
    account_restricted: DC.account_restricted,
    area_looks_like_address: DC.area_looks_like_address,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_floor_price: DC.invalid_floor_price,
    invalid_location: DC.invalid_location,
    item_id_taken: "Something went wrong saving your listing. Tap Post it again.",
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_create_move_drafts: {
    account_restricted: DC.account_restricted,
    area_looks_like_address: DC.area_looks_like_address,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_floor_price: DC.invalid_floor_price,
    invalid_items: DC.invalid_items,
    invalid_location: DC.invalid_location,
    invalid_move_out_date: DC.invalid_move_out_date,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    move_draft_limit: DC.move_draft_limit,
    not_authenticated: DC.not_authenticated,
    too_many_items: DC.too_many_items,
    under_18: DC.under_18,
  },
  declutter_make_offer: {
    account_restricted: DC.account_restricted,
    card_required: DC.card_required,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_offer_amount: DC.invalid_offer_amount,
    item_not_available: DC.item_not_available,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    offer_already_open: DC.offer_already_open,
    // An offer at or above the seller's lowest price is accepted at once (declutter_take_item), which can find it closed.
    offer_not_open: DC.offer_not_open,
    offer_rate_limited: DC.offer_rate_limited,
    offer_too_low: DC.offer_too_low,
    offers_off: DC.offers_off,
    other_side_unavailable: DC.other_side_unavailable,
    own_item: DC.own_item,
    sale_mode_unavailable: DC.sale_mode_unavailable,
    under_18: DC.under_18,
  },
  declutter_my_cart: {
    not_authenticated: DC.not_authenticated,
  },
  declutter_link_setup_job: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    job_already_funded: DC.job_already_funded,
    not_authenticated: DC.not_authenticated,
  },
  declutter_my_item_review: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
  },
  declutter_my_move_out_date: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
  },
  declutter_my_offers: {
    not_authenticated: DC.not_authenticated,
  },
  // Q5-01 DEC-020 (20261211191500): the saved items the member can no longer open. It raises nothing (a signed-out
  // caller gets no rows), so only the generic words apply.
  declutter_my_watch_gone: {},
  // Audit 1028 D1-1 (20261029205908): editing a live listing.
  declutter_edit_listing: {
    account_restricted: DC.account_restricted,
    attestation_required: DC.attestation_required,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_handovers: DC.invalid_handovers,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_publish_item: {
    account_restricted: DC.account_restricted,
    attestation_required: DC.attestation_required,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_floor_price: DC.invalid_floor_price,
    item_not_a_draft: DC.item_not_a_draft,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    photos_required: DC.photos_required,
    pickup_windows_required: DC.pickup_windows_required,
    sale_mode_unavailable: DC.sale_mode_unavailable,
    under_18: DC.under_18,
  },
  // LEAD-LIST-FOR-SELLER (20261101034159).
  declutter_approve_listed_for_me: {
    // Each listing's own refusal comes back in its row (the per-listing block catches it), in these words.
    attestation_incomplete: DC.attestation_incomplete,
    attestation_required: DC.attestation_required,
    // FTUD batch: the approval now saves the listing's ways through declutter_set_handovers.
    invalid_handovers: DC.invalid_handovers,
    item_not_editable: DC.item_not_editable,
    invalid_floor_price: DC.invalid_floor_price,
    item_not_a_draft: DC.item_not_a_draft,
    item_not_found: DC.item_not_found,
    photos_required: DC.photos_required,
    pickup_windows_required: DC.pickup_windows_required,
    sale_mode_unavailable: DC.sale_mode_unavailable,
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_items: DC.invalid_items,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // DEC-522 review (20261203171626): the seller takes a waiting listing as her own draft, to edit before it goes up.
  declutter_edit_listed_for_me: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // LEAD-LIST-FOR-SELLER (20261101034159).
  declutter_decline_listed_for_me: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
  },
  // LEAD-LIST-FOR-SELLER (20261101034159).
  declutter_helpr_add_listing_photo: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_a_draft: DC.item_not_a_draft,
    item_not_found: DC.item_not_found,
    job_not_open: "This job is closed, so its listings can't be changed.",
    not_your_job: "Only the Helpr hired for this job can write its listings.",
    photo_not_uploaded: DC.photo_not_uploaded,
    too_many_photos: DC.too_many_photos,
  },
  // Declutter manager mode (20261101181005): the seller's private offer.
  declutter_manager_offer: {
    account_restricted: DC.account_restricted,
    already_has_manager: "You already have someone managing your Declutter (or an offer waiting). End it first.",
    feature_disabled: DC.feature_disabled,
    invalid_share: "Pick a percent from 0 to 100, or a dollar amount per sold item.",
    manager_blocked: "You can't ask this person.",
    manager_not_found: "We couldn't find that person.",
    no_parts_chosen: "Choose at least one thing for them to handle.",
    not_authenticated: DC.not_authenticated,
  },
  // Declutter manager mode (20261101181005): the person answers the offer.
  declutter_manager_respond: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    manager_blocked: "You can't manage this seller's Declutter.",
    not_your_offer: "This offer isn't yours to answer.",
    offer_not_pending: "This offer was already answered or taken back.",
  },
  // Declutter manager mode, owner 11-01: the seller OKs a draft her manager sent (she attests, and it posts as hers).
  declutter_manager_approve: {
    attestation_incomplete: DC.attestation_incomplete,
    attestation_required: DC.attestation_required,
    feature_disabled: DC.feature_disabled,
    item_not_a_draft: DC.item_not_a_draft,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    not_found: "This draft isn't waiting for you any more.",
    not_waiting: "This draft was already posted or sent back.",
    photos_required: DC.photos_required,
    pickup_windows_required: DC.pickup_windows_required,
    sale_mode_unavailable: DC.sale_mode_unavailable,
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    invalid_floor_price: DC.invalid_floor_price,
    under_18: DC.under_18,
  },
  // Declutter manager mode, owner 11-01: the seller sends a draft back to her manager with a note.
  declutter_manager_send_back: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    not_found: "This draft isn't waiting for you any more.",
    not_waiting: "This draft was already posted or sent back.",
  },
  // Declutter manager mode (20261101181005): either side ends it.
  declutter_manager_end: {
    not_your_grant: "Only the seller or their manager can end this.",
  },
  // Declutter manager mode (20261101181005): the seller changes the parts.
  declutter_manager_set_permissions: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    grant_ended: "This has already ended.",
    no_parts_chosen: "Choose at least one thing for them to handle, or end their access.",
    not_your_grant: "Only the seller can change what their manager handles.",
  },
  // Declutter manager mode (20261101181005): what the manager sees of the seller.
  declutter_managed_overview: {
    feature_disabled: DC.feature_disabled,
    not_your_seller: "You're not managing this seller's Declutter any more.",
  },
  // Declutter manager mode (20261101181005): the manager's switcher.
  declutter_my_manager_grants: {
    feature_disabled: DC.feature_disabled,
  },
  // Declutter manager mode (20261101181005): every action the manager takes for the seller. The seller RPC it runs
  // can refuse with its own codes; managerMode.ts falls back to that RPC's words.
  declutter_manage: {
    account_restricted: DC.account_restricted,
    // Review 11-19 #3 (20261120015456): a manager lowering a price during the seller's running shop sale.
    sale_running: DC.sale_running,
    act_as_seller_failed: "That didn't go through, and nothing was changed. Try again.",
    act_as_seller_not_restored: "That didn't go through, and nothing was changed. Try again.",
    area_looks_like_address: DC.area_looks_like_address,
    attestation_required: DC.attestation_required,
    card_required: DC.card_required,
    counter_same_amount: DC.counter_same_amount,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    delivery_not_done: DC.delivery_not_done,
    feature_disabled: DC.feature_disabled,
    got_it_too_early: DC.got_it_too_early,
    invalid_action: DC.invalid_action,
    invalid_floor_price: DC.invalid_floor_price,
    invalid_handovers: DC.invalid_handovers,
    invalid_input: DC.invalid_input,
    invalid_location: DC.invalid_location,
    invalid_message: DC.invalid_message,
    invalid_method: DC.invalid_method,
    invalid_offer_amount: DC.invalid_offer_amount,
    // DEC-078 / FTU-1191: raised by declutter_set_offer_rules (20261203173255), which the manager path calls.
    floor_required: DC.floor_required,
    invalid_offer_rules: DC.invalid_offer_rules,
    invalid_payout: DC.invalid_payout,
    invalid_pickup_windows: DC.invalid_pickup_windows,
    invalid_price: DC.invalid_price,
    invalid_status: DC.invalid_status,
    item_id_taken: "That listing already exists. Refresh and try again.",
    item_in_review: DC.item_in_review,
    item_not_available: DC.item_not_available,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    listing_no_pickup_spot: DC.listing_no_pickup_spot,
    message_rate_limited: DC.message_rate_limited,
    no_delivery_fee: DC.no_delivery_fee,
    not_authenticated: DC.not_authenticated,
    not_booked_yet: DC.not_booked_yet,
    not_delivered_yet: DC.not_delivered_yet,
    not_found: "That's no longer one of the seller's listings, offers or sales.",
    not_your_seller: "You're not managing this seller's Declutter any more.",
    not_your_turn: DC.not_your_turn,
    offer_expired: DC.offer_expired,
    offer_not_found: DC.offer_not_found,
    offer_not_open: DC.offer_not_open,
    offer_too_low: DC.offer_too_low,
    offers_off: DC.offers_off,
    order_not_paid: DC.order_not_paid,
    other_side_unavailable: DC.other_side_unavailable,
    permission_off: "The seller hasn't turned this part on for you.",
    waiting_for_seller: "The seller is reviewing this draft. You can change it if they send it back.",
    photo_not_found: DC.photo_not_found,
    photo_not_uploaded: DC.photo_not_uploaded,
    porch_photo_not_in: DC.porch_photo_not_in,
    price_above_listed: DC.price_above_listed,
    problem_open: DC.problem_open,
    question_not_found: DC.question_not_found,
    talk_blocked: DC.talk_blocked,
    talk_closed: DC.talk_closed,
    too_few_photos: DC.too_few_photos,
    too_many_photos: DC.too_many_photos,
    under_18: DC.under_18,
    unknown_action: "That can't be done for the seller.",
    wrong_side: DC.wrong_side,
  },
  // LEAD-LIST-FOR-SELLER (20261101034159).
  declutter_helpr_create_listing: {
    account_restricted: DC.account_restricted,
    area_looks_like_address: DC.area_looks_like_address,
    feature_disabled: DC.feature_disabled,
    invalid_floor_price: DC.invalid_floor_price,
    invalid_location: DC.invalid_location,
    job_not_open: "This job is closed, so its listings can't be changed.",
    listing_rate_limited: "That is a lot of listings in an hour. Try again later.",
    not_authenticated: DC.not_authenticated,
    not_your_job: "Only the Helpr hired for this job can write its listings.",
    too_many_listings: "This job already has 100 listings waiting.",
  },
  // LEAD-LIST-FOR-SELLER (20261101034159).
  declutter_helpr_delete_listing: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_a_draft: DC.item_not_a_draft,
    item_not_found: DC.item_not_found,
    job_not_open: "This job is closed, so its listings can't be changed.",
    not_your_job: "Only the Helpr hired for this job can write its listings.",
  },
  // LEAD-LIST-FOR-SELLER (20261101034159).
  declutter_helpr_job_listings: {
    feature_disabled: DC.feature_disabled,
    not_your_job: "Only the Helpr hired for this job can write its listings.",
  },
  // Q5-41 DEC-557 (20261211230000).
  declutter_manager_share_sales: {
    not_authenticated: DC.not_authenticated,
  },
  // LEAD-LIST-FOR-SELLER (20261101034159): the Helpr edits an unsent draft.
  declutter_helpr_update_listing: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    invalid_floor_price: DC.invalid_floor_price,
    item_not_a_draft: DC.item_not_a_draft,
    item_not_found: DC.item_not_found,
    job_not_open: "This job is closed, so its listings can't be changed.",
    not_your_job: "Only the Helpr hired for this job can write its listings.",
  },
  // LEAD-LIST-FOR-SELLER (20261101034159).
  declutter_helpr_send_listings: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    job_not_open: "This job is closed, so its listings can't be changed.",
    not_your_job: "Only the Helpr hired for this job can write its listings.",
    nothing_to_send: "Add a listing first, then send it to the seller.",
    photos_required: DC.photos_required,
  },
  // LEAD-LIST-FOR-SELLER (20261101034159).
  declutter_listed_for_me: {
    feature_disabled: DC.feature_disabled,
  },
  declutter_remove_item_photo: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    photo_not_found: DC.photo_not_found,
    // DC-8 (20261030061927): the last photo of a listing on sale stays.
    too_few_photos: DC.too_few_photos,
    under_18: DC.under_18,
  },
  // DEC-330 (20261213071322): a draft's or live listing's photos in a new order.
  declutter_set_photo_order: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    photos_changed: DC.photos_changed,
    under_18: DC.under_18,
  },
  declutter_respond_offer: {
    offers_off: DC.offers_off,
    account_restricted: DC.account_restricted,
    card_required: DC.card_required,
    counter_same_amount: DC.counter_same_amount,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_action: DC.invalid_action,
    invalid_offer_amount: DC.invalid_offer_amount,
    item_in_review: DC.item_in_review,
    item_not_available: DC.item_not_available,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    not_your_turn: DC.not_your_turn,
    offer_expired: DC.offer_expired,
    offer_not_found: DC.offer_not_found,
    offer_not_open: DC.offer_not_open,
    offer_too_low: DC.offer_too_low,
    other_side_unavailable: DC.other_side_unavailable,
    under_18: DC.under_18,
  },
  // Q4-112 (DEC-089, 20261211050000): the seller ends their own offer to savers on one item.
  declutter_cancel_saver_offer: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_action: DC.invalid_action,
    not_authenticated: DC.not_authenticated,
    offer_not_found: DC.offer_not_found,
    under_18: DC.under_18,
  },
  declutter_my_handover: {
    item_not_found: DC.item_not_found,
  },
  declutter_listing_manage_state: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_pause_listing: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_relist_listing: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    pickup_windows_required: DC.pickup_windows_required,
    under_18: DC.under_18,
  },
  // 20261028180400: a taken-down listing back to a draft (owner 2026-10-28).
  // A2-8 (20261028221904): the buyer takes an item out of their cart.
  declutter_remove_cart_item: {
    checkout_open: DC.checkout_open,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    not_in_cart: DC.not_in_cart,
  },
  declutter_reopen_listing: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_seller_item_private: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
  },
  declutter_seller_moving_sale: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
  },
  declutter_set_auto_free_days: {
    account_restricted: DC.account_restricted,
    already_free: "This item is already free.",
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_choice: "Pick Never, 7, 14, 21 or 30 days.",
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_auto_free_days_state: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_set_ship_options: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_choice: "Pick a box, or turn shipping off.",
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    ship_not_free_items: "Free items are picked up, not shipped.",
    ship_pickup_only_category: "Electronics and appliances are pickup only.",
    ship_restricted_unconfirmed: "First confirm nothing in it is on the USPS restricted list.",
    ship_small_only: "Only small items can ship.",
    under_18: DC.under_18,
  },
  declutter_ship_options_state: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_set_keep_up: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_choice: "Something went wrong. Try again.",
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_keep_up_state: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_set_haul_away_opt_in: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_choice: "Something went wrong. Try again.",
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_haul_away_opt_in_state: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_set_listing_drops: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_input: DC.invalid_input,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // Declutter top 5 #1 (owner 11-19, 20261120010630): the seller's offer to the people who saved a listing.
  declutter_send_saver_offer: {
    account_restricted: DC.account_restricted,
    below_your_lowest: DC.below_your_lowest,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_input: "Pick 10, 15 or 20% off, then send.",
    invalid_offer_amount: "This price is too low to take anything off.",
    item_not_available: "Only a listing that is for sale now can send an offer.",
    item_not_found: DC.item_not_found,
    no_savers: DC.no_savers,
    not_authenticated: DC.not_authenticated,
    offer_too_low: "Offers must be at least half the price. Pick a smaller discount.",
    saver_offer_rate_limited: DC.saver_offer_rate_limited,
    under_18: DC.under_18,
  },
  // Owner 2026-11-25 (Depop-style, 20261126002822): the seller turns "Auto-offer new savers" on or off.
  declutter_set_auto_liker_offer: {
    account_restricted: DC.account_restricted,
    below_your_lowest: DC.below_your_lowest,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_input: "Pick 10, 15 or 20% off.",
    invalid_offer_amount: "This price is too low to take anything off.",
    item_not_available: "Only a listing that is for sale can send offers.",
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    offer_too_low: "Offers must be at least half the price. Pick a smaller discount.",
    under_18: DC.under_18,
  },
  // Declutter top 5 #4 (20261120014036): the shop-wide sale's two buttons.
  declutter_start_shop_sale: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_input: "Pick between 5% and 50% off.",
    shop_sale_dates: DC.shop_sale_dates,
    not_authenticated: DC.not_authenticated,
    sale_already_set: DC.sale_already_set,
    under_18: DC.under_18,
  },
  declutter_end_shop_sale: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    sale_not_found: DC.sale_not_found,
  },
  // VD-3 (20261212044559): the recent sold examples under the sell form price.
  declutter_recent_sold: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
  },
  // Declutter top 5 #5 (20261120015456): bulk discount and away mode.
  declutter_bulk_discount: {
    account_restricted: DC.account_restricted,
    sale_running: DC.sale_running,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_input: "Pick between 5% and 50% off, for 1 to 100 listings.",
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // DSE-04 review (20261228120821): declutter_bulk_discount, on listings still at the price shown.
  declutter_bulk_discount_once: {
    account_restricted: DC.account_restricted,
    sale_running: DC.sale_running,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_input: "Pick between 5% and 50% off, for 1 to 100 listings.",
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_go_away: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    finish_sales_first: DC.finish_sales_first,
    invalid_away_date: DC.invalid_away_date,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_come_back: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    not_away: DC.not_away,
    // DEC-348 (20261211003000): I'm back keeps away mode on and says why.
    pickup_windows_required: DC.pickup_windows_required,
    away_seller_out: DC.away_seller_out,
  },
  // FTUD-15 / FTUD-16 (20261212030000): the saver floors read on Selling and the sale sheet's "This lowers 3 of 5".
  declutter_saver_offer_floors: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_input: "We couldn't check your listings' lowest prices. Try again.",
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_shop_sale_preview: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_input: "Pick between 5% and 50% off.",
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // Declutter top 5 #2 (20261120012050): the Selling home's read, members only.
  declutter_selling_home: {
    not_authenticated: DC.not_authenticated,
  },
  declutter_set_listing_price: {
    account_restricted: DC.account_restricted,
    sale_running: DC.sale_running,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_floor_price: DC.invalid_floor_price,
    invalid_price: DC.invalid_price,
    item_not_editable: DC.item_not_editable,
    price_above_listed: DC.price_above_listed,
    item_not_found: DC.item_not_found,
    // DEC-361 (20261211004000): no private row and no saved pickup address for this spot.
    listing_no_pickup_spot: DC.listing_no_pickup_spot,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_set_offer_rules: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    // DEC-078 / FTU-1191 (20261203173255): auto answers need a lowest price below the price.
    floor_required: DC.floor_required,
    invalid_offer_rules: DC.invalid_offer_rules,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_set_move_out_date: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_move_out_date: DC.invalid_move_out_date,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_my_moving_sale: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
  },
  declutter_set_moving_sale: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_sale_dates: DC.invalid_sale_dates,
    invalid_sale_name: DC.invalid_sale_name,
    no_moving_sale: DC.no_moving_sale,
    not_authenticated: DC.not_authenticated,
    sale_name_contact_info: DC.sale_name_contact_info,
    under_18: DC.under_18,
  },
  declutter_set_pickup_windows: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_pickup_windows: DC.invalid_pickup_windows,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // Owner 2026-10-28: the seller's nightly price-drop step (20261028160637).
  declutter_set_drop_pct: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_drop_pct: DC.invalid_drop_pct,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  // The seller's porch weekdays (20261029161347).
  declutter_my_porch_days: {
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
  },
  declutter_set_porch_days: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    invalid_porch_days: DC.invalid_porch_days,
    not_authenticated: DC.not_authenticated,
  },
  // D-NEW14 porch places (20261030164712).
  declutter_my_porch_places: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_save_porch_place: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_place_hours: DC.invalid_place_hours,
    invalid_porch_days: DC.invalid_porch_days,
    invalid_porch_place: DC.invalid_porch_place,
    not_authenticated: DC.not_authenticated,
    porch_place_not_found: DC.porch_place_not_found,
    porch_places_full: DC.porch_places_full,
    under_18: DC.under_18,
  },
  // FTU-0850 (20261211171158): a pickup spot the map couldn't find, posted as rough and confirmed from home.
  declutter_mark_rough_pickup_point: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_location: DC.invalid_location,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_mark_seller_set_point: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_location: DC.invalid_location,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_item_spot_set_by_seller: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
  },
  declutter_my_unconfirmed_spots: {
    not_authenticated: DC.not_authenticated,
  },
  declutter_confirm_pickup_spot: {
    account_restricted: DC.account_restricted,
    location_required: "Turn on location so we can set the spot.",
    not_authenticated: DC.not_authenticated,
    spot_far_from_address: DC.spot_far_from_address,
  },
  declutter_delete_porch_place: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    porch_place_not_found: DC.porch_place_not_found,
    under_18: DC.under_18,
  },
  declutter_seller_porch_places: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_set_porch_place: {
    account_restricted: DC.account_restricted,
    cart_empty: DC.cart_empty,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    porch_place_unavailable: DC.porch_place_unavailable,
    under_18: DC.under_18,
  },
  declutter_order_place: {
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_set_porch_ok: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_porch_choice: DC.invalid_porch_choice,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_set_watch: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    own_item: DC.own_item,
    under_18: DC.under_18,
  },
  declutter_update_draft: {
    account_restricted: DC.account_restricted,
    area_looks_like_address: DC.area_looks_like_address,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_floor_price: DC.invalid_floor_price,
    invalid_location: DC.invalid_location,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    under_18: DC.under_18,
  },
  declutter_setup_helpr: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  declutter_withdraw_item: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  // A2-5 (20261028192719): "Mark sold elsewhere" keeps the listing as history.
  declutter_mark_sold_elsewhere: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_editable: DC.item_not_editable,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  // Haul-away (20261017070827): its RPCs' words are HAUL_AWAY_RPC_ERROR_COPY in
  // src/lib/declutter/haulAwayErrors.ts, loaded only with the haul-away code (Q178).
  // "Suggest a category" (I1, migration 20261015051141).
  suggest_category: {
    account_restricted: "Your account can't send suggestions right now.",
    feature_disabled: "Suggesting a category isn't available yet.",
    invalid_area: "Something went wrong sending your suggestion. Please try again.",
    invalid_suggestion: "Use 2 to 40 letters, starting with a letter. No links or contact details.",
    not_authenticated: "Sign in to suggest a category.",
    rate_limited: "You've sent 5 suggestions today. Try again tomorrow.",
  },
  // Quotes on jobs (20261015091114_job_quotes.sql): the words live in
  // src/lib/quotes/errorCopy.ts (QUOTE_ERROR_COPY, exact against the
  // migration); each RPC maps exactly the codes it can raise. Read at each
  // call in src/lib/quotes/api.ts.
  book_accepted_quote: {
    account_restricted: QC.account_restricted,
    applicant_blocked: QC.applicant_blocked,
    feature_disabled: QC.feature_disabled,
    no_agreed_quote: QC.no_agreed_quote,
    not_authenticated: QC.not_authenticated,
    under_18: QC.under_18,
    unknown_request: QC.unknown_request,
  },
  cancel_quote_request: {
    account_restricted: QC.account_restricted,
    checkout_open: QC.checkout_open,
    feature_disabled: QC.feature_disabled,
    not_authenticated: QC.not_authenticated,
    request_booked: QC.request_booked,
    request_closed: QC.request_closed,
    under_18: QC.under_18,
    unknown_request: QC.unknown_request,
  },
  create_quote_request: {
    account_restricted: QC.account_restricted,
    feature_disabled: QC.feature_disabled,
    invalid_credential_tier: QC.invalid_credential_tier,
    invalid_date: QC.invalid_date,
    invalid_photo: QC.invalid_photo,
    invalid_tax_kind: QC.invalid_tax_kind,
    invalid_window: QC.invalid_window,
    invalid_zip: QC.invalid_zip,
    job_start_too_soon: QC.job_start_too_soon,
    not_authenticated: QC.not_authenticated,
    too_many_open_requests: QC.too_many_open_requests,
    too_many_photos: QC.too_many_photos,
    under_18: QC.under_18,
  },
  get_my_job_quotes: {
    account_restricted: QC.account_restricted,
    feature_disabled: QC.feature_disabled,
    not_authenticated: QC.not_authenticated,
    under_18: QC.under_18,
  },
  get_my_quote_requests: {
    account_restricted: QC.account_restricted,
    feature_disabled: QC.feature_disabled,
    not_authenticated: QC.not_authenticated,
    under_18: QC.under_18,
  },
  get_quotes_for_request: {
    account_restricted: QC.account_restricted,
    feature_disabled: QC.feature_disabled,
    not_authenticated: QC.not_authenticated,
    under_18: QC.under_18,
    unknown_request: QC.unknown_request,
  },
  list_open_quote_requests: {
    account_restricted: QC.account_restricted,
    feature_disabled: QC.feature_disabled,
    not_authenticated: QC.not_authenticated,
    under_18: QC.under_18,
  },
  respond_to_job_quote: {
    account_restricted: QC.account_restricted,
    applicant_blocked: QC.applicant_blocked,
    feature_disabled: QC.feature_disabled,
    invalid_action: QC.invalid_action,
    job_start_too_soon: QC.job_start_too_soon,
    not_authenticated: QC.not_authenticated,
    not_your_turn: QC.not_your_turn,
    price_required: QC.price_required,
    quote_closed: QC.quote_closed,
    quote_expired: QC.quote_expired,
    quote_unavailable: QC.quote_unavailable,
    under_18: QC.under_18,
    unknown_quote: QC.unknown_quote,
  },
  submit_job_quote: {
    account_restricted: QC.account_restricted,
    already_quoted: QC.already_quoted,
    cannot_quote_own_request: QC.cannot_quote_own_request,
    feature_disabled: QC.feature_disabled,
    invalid_photo: QC.invalid_photo,
    license_required: QC.license_required,
    not_authenticated: QC.not_authenticated,
    quotes_closed: QC.quotes_closed,
    rate_limited: QC.rate_limited,
    suggestion_date_invalid: QC.suggestion_date_invalid,
    suggestion_same_as_job: QC.suggestion_same_as_job,
    suggestion_too_soon: QC.suggestion_too_soon,
    under_18: QC.under_18,
    unknown_request: QC.unknown_request,
  },
  switch_quote_request_to_set_price: {
    account_restricted: QC.account_restricted,
    feature_disabled: QC.feature_disabled,
    invalid_budget: QC.invalid_budget,
    not_authenticated: QC.not_authenticated,
    request_closed: QC.request_closed,
    under_18: QC.under_18,
    unknown_request: QC.unknown_request,
  },
  withdraw_job_quote: {
    account_restricted: QC.account_restricted,
    feature_disabled: QC.feature_disabled,
    not_authenticated: QC.not_authenticated,
    quote_closed: QC.quote_closed,
    under_18: QC.under_18,
    unknown_quote: QC.unknown_quote,
  },
  // Rentals S1 (20261017205605): the words live in src/lib/rentals/errorCopy.ts
  // (RENTALS_ERROR_COPY, exact against the migration, rentalsErrorCopy.test.ts);
  // each RPC maps exactly the codes it can raise (rpcErrorCopyCoverage).
  rentals_accept_invite: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    invite_not_found: RC.invite_not_found,
    not_authenticated: RC.not_authenticated,
    own_invite: RC.own_invite,
    under_18: RC.under_18,
  },
  rentals_add_unit: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    property_not_found: RC.property_not_found,
    too_many_units: RC.too_many_units,
    under_18: RC.under_18,
    unit_exists: RC.unit_exists,
  },
  // Saved homes (20261019185722): the heart on a Homes card.
  rentals_set_saved_home: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    listing_not_found: RC.listing_not_found,
    not_authenticated: RC.not_authenticated,
    own_listing: RC.own_listing,
    too_many_saved_homes: RC.too_many_saved_homes,
  },
  rentals_approve_request: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    request_not_found: RC.request_not_found,
    under_18: RC.under_18,
  },
  // The Homes audit of 12-27: who joined (20261228141430), fixing a property (20261228141831), ending a repair
  // (20261228141834), putting back a forgiven rent (20261228141830).
  rentals_confirm_tenant: {
    account_restricted: RC.account_restricted,
    answer_required: RC.answer_required,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    tenancy_not_found: RC.tenancy_not_found,
    under_18: RC.under_18,
  },
  rentals_unwaive_rent_charge: {
    account_restricted: RC.account_restricted,
    charge_not_found: RC.charge_not_found,
    charge_not_restorable: RC.charge_not_restorable,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
  },
  rentals_update_property: {
    account_restricted: RC.account_restricted,
    address_is_approved: RC.address_is_approved,
    bad_property_address: RC.bad_property_address,
    bad_property_name: RC.bad_property_name,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    property_not_found: RC.property_not_found,
    property_taken_down: RC.property_taken_down,
    under_18: RC.under_18,
    zip_not_in_louisiana: RC.zip_not_in_louisiana,
  },
  rentals_remove_property: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    place_in_use: RC.place_in_use,
    property_not_found: RC.property_not_found,
    property_taken_down: RC.property_taken_down,
    under_18: RC.under_18,
  },
  rentals_rename_unit: {
    account_restricted: RC.account_restricted,
    bad_unit_name: RC.bad_unit_name,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    unit_exists: RC.unit_exists,
    unit_not_found: RC.unit_not_found,
  },
  rentals_remove_unit: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    place_in_use: RC.place_in_use,
    under_18: RC.under_18,
    unit_not_found: RC.unit_not_found,
  },
  rentals_close_request: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    repair_has_a_job: RC.repair_has_a_job,
    request_not_found: RC.request_not_found,
    under_18: RC.under_18,
  },
  rentals_decline_visit: {
    account_restricted: RC.account_restricted,
    contact_info_not_allowed: RC.contact_info_not_allowed,
    feature_disabled: RC.feature_disabled,
    no_visit_proposed: RC.no_visit_proposed,
    not_authenticated: RC.not_authenticated,
    request_not_found: RC.request_not_found,
    too_long: RC.too_long,
    under_18: RC.under_18,
    visit_time_changed: RC.visit_time_changed,
  },
  rentals_create_property: {
    bad_property_address: RC.bad_property_address,
    bad_property_name: RC.bad_property_name,
    zip_not_in_louisiana: RC.zip_not_in_louisiana,
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    too_many_properties: RC.too_many_properties,
    under_18: RC.under_18,
  },
  rentals_decline_request: {
    repair_has_a_job: RC.repair_has_a_job,
    account_restricted: RC.account_restricted,
    contact_info_not_allowed: RC.contact_info_not_allowed,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    reason_required: RC.reason_required,
    request_not_found: RC.request_not_found,
    too_long: RC.too_long,
    under_18: RC.under_18,
  },
  // Either side ends a tenancy, or the landlord cancels an unused invite (no
  // ban or age check: leaving only removes access).
  rentals_end_tenancy: {
    lease_end_day_required: RC.lease_end_day_required,
    bad_lease_end_day: RC.bad_lease_end_day,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    tenancy_not_found: RC.tenancy_not_found,
  },
  // HOM-03 (20261228140254): the emergency tap, then its details.
  rentals_report_emergency: {
    account_restricted: RC.account_restricted,
    bad_category: RC.bad_category,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    tenancy_not_found: RC.tenancy_not_found,
    too_many_requests: RC.too_many_requests,
    under_18: RC.under_18,
  },
  rentals_add_request_details: {
    account_restricted: RC.account_restricted,
    bad_category: RC.bad_category,
    bad_description: RC.bad_description,
    bad_photo_path: RC.bad_photo_path,
    contact_info_not_allowed: RC.contact_info_not_allowed,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    request_not_found: RC.request_not_found,
    too_long: RC.too_long,
    too_many_photos: RC.too_many_photos,
    under_18: RC.under_18,
  },
  rentals_file_request: {
    account_restricted: RC.account_restricted,
    bad_category: RC.bad_category,
    bad_description: RC.bad_description,
    bad_photo_path: RC.bad_photo_path,
    bad_urgency: RC.bad_urgency,
    contact_info_not_allowed: RC.contact_info_not_allowed,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    tenancy_not_found: RC.tenancy_not_found,
    too_long: RC.too_long,
    too_many_photos: RC.too_many_photos,
    too_many_requests: RC.too_many_requests,
    under_18: RC.under_18,
  },
  // Homes -> Rent listings (20261019043000).
  rentals_add_listing_photo: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    listing_not_editable: RC.listing_not_editable,
    listing_not_found: RC.listing_not_found,
    photo_already_attached: RC.photo_already_attached,
    photo_not_uploaded: RC.photo_not_uploaded,
    too_many_photos: "A listing can have up to 25 photos.",
  },
  rentals_remove_listing_photo: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    listing_not_found: RC.listing_not_found,
    too_few_photos: "A listing that is showing keeps at least 5 photos. Pause it first to remove more.",
    listing_not_editable: "This listing is sold or removed, so its photos stay as they are.",
  },
  rentals_save_listing: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    bad_listing: RC.bad_listing,
    identity_not_verified: RC.identity_not_verified,
    listing_not_editable: RC.listing_not_editable,
    listing_not_found: RC.listing_not_found,
    ownership_not_approved: "You can list this home once an admin has checked your ownership proof.",
    unit_already_listed: RC.unit_already_listed,
    unit_not_found: RC.unit_not_found,
    wording_flagged: RC.wording_flagged,
  },
  rentals_set_listing_status: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    bad_status: RC.bad_status,
    identity_not_verified: RC.identity_not_verified,
    listing_not_editable: RC.listing_not_editable,
    listing_not_found: RC.listing_not_found,
    ownership_not_approved: "You can list this home once an admin has checked your ownership proof.",
    too_few_photos: RC.too_few_photos,
    wording_flagged: RC.wording_flagged,
    listing_fee_not_ready: RC.listing_fee_not_ready,
    sale_wording_flagged: RC.sale_wording_flagged,
    listing_taken_down: "Louisiana Helpr removed an earlier listing for this home, so it can't go live again. Contact support if you think that was a mistake.",
  },
  rentals_save_sale_listing: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    bad_listing: "Check the listing: every box needs a valid answer (price, beds, baths).",
    identity_not_verified: RC.identity_not_verified,
    listing_not_editable: "This listing was sold or removed. Start a new one.",
    listing_not_found: RC.listing_not_found,
    ownership_not_approved: "You can list this home once an admin has checked your ownership proof.",
    property_already_listed: RC.property_already_listed,
    property_not_found: RC.property_not_found,
    sale_wording_flagged: RC.sale_wording_flagged,
  },
  rentals_invite_tenant: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    identity_not_verified: RC.identity_not_verified,
    not_authenticated: RC.not_authenticated,
    ownership_not_approved: RC.ownership_not_approved,
    too_many_open_invites: RC.too_many_open_invites,
    under_18: RC.under_18,
    unit_not_found: RC.unit_not_found,
  },
  rentals_set_auto_approve: {
    account_restricted: RC.account_restricted,
    bad_limit: RC.bad_limit,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    property_not_found: RC.property_not_found,
    under_18: RC.under_18,
  },
  // Homes rent tracker, pay direct (20261019073106).
  rentals_set_rent_plan: {
    rent_starts_too_early: RC.rent_starts_too_early,
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    tenancy_not_found: RC.tenancy_not_found,
    bad_rent_plan: RC.bad_rent_plan,
  },
  rentals_add_rent_payment: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    tenancy_not_found: RC.tenancy_not_found,
    bad_rent_payment: RC.bad_rent_payment,
    payment_over_balance: RC.payment_over_balance,
  },
  rentals_decide_rent_payment: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    payment_not_found: RC.payment_not_found,
    payment_already_decided: RC.payment_already_decided,
    reason_required: "Write why (3 to 300 characters). Your tenant will see it.",
  },
  rentals_waive_rent_charge: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    charge_not_found: RC.charge_not_found,
  },
  rentals_correct_rent_payment: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    payment_not_found: RC.payment_not_found,
    payment_not_correctable: RC.payment_not_correctable,
    bad_rent_payment: RC.bad_rent_payment,
    reason_required: "Write why (3 to 300 characters). Your tenant will see it.",
  },
  rentals_dispute_rent_payment: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    payment_not_found: RC.payment_not_found,
    payment_not_disputable: RC.payment_not_disputable,
    reason_required: "Write why (3 to 300 characters). Your landlord will see it.",
  },
  // Homes deposit tracker, track only (20261019082216).
  rentals_set_deposit: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    tenancy_not_found: RC.tenancy_not_found,
    bad_deposit: RC.bad_deposit,
    deposit_settled: RC.deposit_settled,
    deposit_already_recorded: RC.deposit_already_recorded,
  },
  rentals_set_forwarding_address: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    tenancy_not_found: RC.tenancy_not_found,
    bad_address: RC.bad_address,
    deposit_settled: "This deposit was already settled, so the address can't change.",
  },
  rentals_settle_deposit: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    tenancy_not_found: RC.tenancy_not_found,
    deposit_not_found: RC.deposit_not_found,
    deposit_settled: RC.deposit_settled,
    tenancy_not_ended: RC.tenancy_not_ended,
    bad_settlement: RC.bad_settlement,
  },
  // Homes lease, our Louisiana template only (20261019110137).
  rentals_lease_save: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    tenancy_not_found: RC.tenancy_not_found,
    bad_lease_fields: RC.bad_lease_fields,
    lease_awaiting_signature: RC.lease_awaiting_signature,
  },
  rentals_lease_send: {
    lease_adults_not_joined: RC.lease_adults_not_joined,
    lease_adults_missing: RC.lease_adults_missing,
    lease_terms_impossible: RC.lease_terms_impossible,
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    lease_not_found: RC.lease_not_found,
    lease_not_open: RC.lease_not_open,
    lease_changed: RC.lease_changed,
    lease_incomplete: RC.lease_incomplete,
    lease_consent_required: RC.lease_consent_required,
    lease_initials_required: RC.lease_initials_required,
    bad_signature: RC.bad_signature,
    bad_lease_fields: RC.bad_lease_fields,
  },
  rentals_lease_withdraw: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    lease_not_found: RC.lease_not_found,
    lease_not_open: RC.lease_not_open,
  },
  rentals_lease_discard: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    lease_not_found: RC.lease_not_found,
    lease_not_open: RC.lease_not_open,
  },
  rentals_lease_request_changes: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    lease_not_found: RC.lease_not_found,
    lease_not_open: RC.lease_not_open,
    bad_change_request: RC.bad_change_request,
  },
  rentals_lease_sign: {
    lease_you_signed: RC.lease_you_signed,
    lease_name_not_on_lease: RC.lease_name_not_on_lease,
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
    lease_not_found: RC.lease_not_found,
    lease_not_open: RC.lease_not_open,
    lease_consent_required: RC.lease_consent_required,
    lease_initials_required: RC.lease_initials_required,
    bad_signature: RC.bad_signature,
    lease_changed: RC.lease_changed,
  },
  rentals_submit_ownership_proof: {
    account_restricted: RC.account_restricted,
    already_approved: RC.already_approved,
    bad_proof_path: RC.bad_proof_path,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    property_not_found: RC.property_not_found,
    under_18: RC.under_18,
  },
  rentals_submit_landlord_id: {
    account_restricted: RC.account_restricted,
    already_verified: RC.already_verified,
    bad_id_path: RC.bad_id_path,
    feature_disabled: RC.feature_disabled,
    id_photo_missing: RC.id_photo_missing,
    not_authenticated: RC.not_authenticated,
    under_18: RC.under_18,
  },
  rentals_cancel_request_job: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    job_not_cancellable: RC.job_not_cancellable,
    not_authenticated: RC.not_authenticated,
    request_not_found: RC.request_not_found,
    // Raised inside poster_cancel_job, which rentals_cancel_request_job calls only after its own checks
    // (the caller's own open, never-funded job, row-locked); if one is ever reached the job moved under us.
    job_not_cancelled: RC.job_not_cancellable,
    job_not_found: RC.job_not_cancellable,
    not_authorized: RC.job_not_cancellable,
    not_cancellable: RC.job_not_cancellable,
    // Jobs audit 11-08 #1 (20261108200000): poster_cancel_job refuses once the Helpr started (on site, working, or a set
    // continue day); the landlord's linked job is past cancelling the same way.
    work_started: RC.job_not_cancellable,
  },
  rentals_confirm_visit: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    no_visit_proposed: RC.no_visit_proposed,
    not_authenticated: RC.not_authenticated,
    request_not_found: RC.request_not_found,
    under_18: RC.under_18,
    visit_time_changed: RC.visit_time_changed,
    visit_time_passed: RC.visit_time_passed,
    tenancy_not_found: RC.tenancy_not_found,
  },
  rentals_propose_visit: {
    account_restricted: RC.account_restricted,
    feature_disabled: RC.feature_disabled,
    job_not_found: RC.job_not_found,
    not_authenticated: RC.not_authenticated,
    visit_time_invalid: RC.visit_time_invalid,
  },
  rentals_tenant_answer_fixed: {
    account_restricted: RC.account_restricted,
    answer_required: RC.answer_required,
    contact_info_not_allowed: RC.contact_info_not_allowed,
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    note_too_long: RC.note_too_long,
    request_not_found: RC.request_not_found,
    under_18: RC.under_18,
  },
  rentals_withdraw_request: {
    feature_disabled: RC.feature_disabled,
    not_authenticated: RC.not_authenticated,
    request_not_found: RC.request_not_found,
  },
  // SMS alerts (20261021193738): SmsAlertsCard in Notification settings.
  set_sms_consent: {
    account_restricted: "Your account is restricted right now, so you can't turn on text alerts. You can still turn them off.",
    feature_disabled: "Text alerts aren't available on your account yet.",
    invalid_phone: "Enter a 10-digit US mobile number.",
    not_authenticated: "Sign in again to change text alerts.",
  },
  get_my_sms_consent: {
    not_authenticated: "Sign in again to see your text alert settings.",
  },
  // Q2337 (20261102084156): the code from the confirmation text, typed into SmsAlertsCard. A wrong code is an
  // answer ({status:'wrong_code'}), not an error, so only the refusals are here.
  confirm_sms_code: {
    account_restricted: "Your account is restricted right now, so you can't turn on text alerts.",
    feature_disabled: "Text alerts aren't available on your account yet.",
    not_authenticated: "Sign in again to confirm your phone.",
  },
  // Q2423: the one-time "Add your phone" prompt (20261027183058). Its read fails quietly (no prompt) and its
  // dismiss is logged, so these words only reach a member through a shared error path.
  sms_phone_prompt_due: {
    invalid_moment: "We couldn't check your text alerts. Try again.",
    not_authenticated: "Sign in again to see your text alert settings.",
  },
  dismiss_sms_phone_prompt: {
    not_authenticated: "Sign in again to change your text alert settings.",
  },
  // Q2604: the poster's Withdraw offer (20261102103429_poster_withdraws_an_offer.sql).
  rpc_poster_withdraw_offer: {
    offer_being_accepted: "Your Helpr is accepting this offer right now, so it can't be withdrawn. Check the job again in a minute.",
    offer_not_active: "This offer was already answered or has ended. The job shows where it stands now.",
    group_job_not_supported: "A crew's spots can't be withdrawn here.",
    not_your_job: "Only the person who posted this job can withdraw its offer.",
    not_authenticated: "Sign in again to withdraw this offer.",
  },
  // PRO-01 (20261228061016): the customer's yes to their job's photos. A restricted account can still take a yes back.
  set_my_job_photo_choice: {
    account_restricted: "Your account is restricted right now, so you can't share these photos. You can still turn this off.",
    not_your_job: "Only the person who posted this job can choose this.",
    not_signed_in: "Sign in again to change this.",
  },
} satisfies Record<string, Record<string, string>>;
