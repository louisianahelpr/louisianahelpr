/**
 * Fix queue 12-03, packet Q1-29 (Jobs: crew jobs and repeating jobs). One test per finding, each named by its id.
 * Behaviour on a real database (each migration applied 3x, NEW_MIGRATION=skip RED):
 *   JOB-494, JOB-497, JOB-498  src/test/pglite/crewLifecycleNoticesAndWindow.pglite.mjs
 *   JOB-495                    src/test/pglite/posterRemoveCrewMember.pglite.mjs
 * Here: the effective (newest) SQL definitions, the crew step and roster rules, the SOS rules each side reads, the
 * greyed "I'm on my way" and its note, and the client removal path.
 *
 * @mutate src/components/SosShareButton.tsx |   return (!!slot.helper_on_the_way_at \|\| !!slot.helper_arrived_at) && !slot.helper_completed_at && !job.poster_completed_at; |   return false;
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx |     sosOfferedForSlot(slot, job) ? <SosShareButton key="sos" onOpen={() => setSosOpen(true)} /> : null, |     null,
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx |           <SosShareSheet jobId={app.job_id} open={sosOpen} onOpenChange={setSosOpen} />\n |
 * @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx | const showSos = job.is_group_job ? sosOfferedForCrew(ctx.crewRoster, job) : sosOffered(job); | const showSos = sosOffered(job);
 * @mutate src/pages/posts/postedJobCard/PostedJobActions.tsx |     crewBooked: crewIsBooked(job, crewRoster),\n    crewRoster, |     crewBooked: crewIsBooked(job, crewRoster),
 * @mutate src/pages/jobs/jobPage/useHelprSos.tsx | (crewSlot !== undefined ? sosOfferedForSlot(crewSlot, job) : sosOffered(job)) | sosOffered(job)
 * @mutate src/components/SosShareButton.tsx |         text: t("cp.sosShareNoLoc"), |         text: "I'm currently on a Helpr job. My phone couldn't share my location.",
 * @mutate src/lib/crewLifecycle.ts |   return !!slot.helper_arrived_at && (!!slot.poster_confirmed_arrival_at \|\| !!slot.helper_arrival_verified_at); |   return !!slot.helper_arrived_at && !!slot.poster_confirmed_arrival_at;
 * @mutate src/lib/crewLifecycle.ts |   if (slot.poster_confirmed_arrival_at \|\| (slot.helper_arrived_at && slot.helper_arrival_verified_at)) return "Working"; |   if (slot.poster_confirmed_arrival_at) return "Working";
 * @mutate src/lib/crewLifecycle.ts |       helper_arrival_verified_at: h.helper_arrival_verified_at ?? null,\n |
 * @mutate src/components/tracker/crewPosterStep.ts |     (r) => r.helper_arrived_at && !r.poster_confirmed_arrival_at && !r.helper_arrival_verified_at && !r.helper_completed_at, |     (r) => r.helper_arrived_at && !r.poster_confirmed_arrival_at && !r.helper_completed_at,
 * @mutate src/components/GroupJobHelpers.tsx |     !h.helper_arrival_verified_at &&\n |
 * @mutate src/hooks/useActivityData.ts | helper_arrived_at, helper_arrival_verified_at, poster_confirmed_arrival_at, | helper_arrived_at, poster_confirmed_arrival_at,
 * @mutate supabase/migrations/20261217110540_crew_roster_update_revoked_and_arrival_needs_on_the_way.sql |     'poster_confirmation_required', NOT v_verified,\n    'arrival_established', v_verified |     'poster_confirmation_required', true,\n    'arrival_established', false
 * @mutate supabase/migrations/20261217110540_crew_roster_update_revoked_and_arrival_needs_on_the_way.sql |       'basis', 'already_verified',\n      'poster_confirmation_required', false,\n      'arrival_established', true |       'basis', 'already_verified',\n      'poster_confirmation_required', true,\n      'arrival_established', false
 * @mutate supabase/migrations/20261206175918_crew_gps_arrival_notices_and_on_the_way_window.sql |   IF v_row.helper_on_the_way_at IS NULL AND v_job.customer_id IS NOT NULL THEN |   IF false THEN
 * @mutate supabase/migrations/20261206175918_crew_gps_arrival_notices_and_on_the_way_window.sql |         v_name \|\| ' confirmed their spot', |         'Someone confirmed their spot',
 * @mutate supabase/migrations/20261222200206_early_crew_member_approved_alone.sql |         v_name \|\| ' finished their part', |         'A crew member finished their part',
 * @mutate supabase/migrations/20261222200206_early_crew_member_approved_alone.sql |         'Your crew finished', |         'Your Helpr marked the job complete',
 * @mutate supabase/migrations/20261206175918_crew_gps_arrival_notices_and_on_the_way_window.sql |       'You''re confirmed on site', |       'Arrival confirmed',
 * @mutate supabase/migrations/20261206175918_crew_gps_arrival_notices_and_on_the_way_window.sql |       RAISE EXCEPTION 'on_the_way_too_early' USING ERRCODE = '23514',\n        HINT = 'I''m on my way turns on 2 hours before the job starts.'; |       NULL;
 * @mutate supabase/migrations/20261222200202_backout_closes_and_late_backout_after_start.sql |     IF v_job.status::text NOT IN ('open', 'accepted', 'in_progress') THEN |     IF v_job.status::text NOT IN ('open', 'accepted') THEN
 * @mutate supabase/migrations/20261222200202_backout_closes_and_late_backout_after_start.sql |     IF v_slot_on_the_way_at IS NOT NULL OR v_slot_arrived_at IS NOT NULL THEN |     IF false THEN
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx | onClick={onSetOut} disabled={busy \|\| !!onTheWayLock} | onClick={onSetOut} disabled={busy}
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx |     (job.status === "open" \|\| job.status === "accepted" \|\| job.status === "in_progress") && |     (job.status === "open" \|\| job.status === "accepted") &&
 * @mutate src/lib/crewLifecycle.ts |   return job.start_time ? new Date(start.getTime() - ON_MY_WAY_LEAD_MS) : start; |   return null;
 * @mutate src/pages/jobs/jobPage/crewMemberFace.ts |       if (lock) return { label: "I'm on my way", tone: "primary", onClick: () => {}, disabled: true, note: lock }; |
 * @mutate src/lib/lifecycleErrorCopy.ts |     // JOB-498 (20261206175918): the single job's window, 2 hours before the start.\n    on_the_way_too_early: "I'm on my way turns on 2 hours before the job starts.", |
 * @mutate src/components/GroupJobHelpers.tsx |       await posterRemoveCrewMember(jobId, id, feeCents); |       await supabase.from("group_job_helpers").delete().eq("id", id);
 * @mutate supabase/migrations/20261206175919_poster_remove_crew_member_tells_them.sql | DROP POLICY IF EXISTS "Job owner can remove group helpers while staffing" ON public.group_job_helpers; |
 * @mutate supabase/migrations/20261222200207_removing_crew_member_late_is_a_late_cancel.sql |   IF v_member IS NOT NULL THEN | IF false THEN
 * @mutate src/lib/crewLifecycle.ts |   if (!d \|\| d.removed !== true \|\| d.slot_id !== slotId) { |   if (!d) {
 * @mutate supabase/migrations/20261222200202_backout_closes_and_late_backout_after_start.sql |         \|\| CASE WHEN v_job.status::text = 'accepted' AND v_remaining > 0 |         \|\| CASE WHEN v_job.status::text IN ('accepted', 'in_progress') AND v_remaining > 0
 * @mutate supabase/migrations/20261222200202_backout_closes_and_late_backout_after_start.sql | THEN '". The rest of your crew is still on. If the spot stays empty, that spot''s share is refunded to you once the job is done.' | THEN '". The rest of your crew is still on. You can hire someone from your applicants for the open spot before it starts.'
 * @mutate src/components/SosShareButton.tsx |   if (!(crewSlot !== undefined ? sosOfferedForSlot(crewSlot, job) : sosOffered(job))) return null; |   if (!sosOffered(job)) return null;
 * @mutate src/components/messages/chatView/DealCard.tsx |   if (crewPair) return { ...job, crewSlot: crewSlot.data ?? null }; |
 * @mutate src/components/messages/ChatHeader.tsx | <SafetyShieldButton job={safetyJob} crewSlot={safetyJob.crewSlot} /> | <SafetyShieldButton job={safetyJob} />
 * @mutate src/lib/crewPairThread.ts |   return convo.viewerIsPoster ? job.customer_id === uid : job.customer_id === convo.otherUserId; |   return false;
 * @mutate src/lib/crewLifecycle.ts |   return step === "arrive" \|\| step === "awaiting_poster" \|\| step === "finish"; |   return false;
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx |     showCrewReport(step, slot, job) && onOpenDispute ? ( |     false && onOpenDispute ? (
 * @mutate src/pages/jobs/AppliedJobCard.tsx |  navigate={navigate} onOpenDispute={() => onDispute(job)} /> |  navigate={navigate} />
 * @mutate src/components/job-card/ActivityDialogs.tsx |  \|\| (props.disputeJob.is_group_job && props.disputeJob.customer_id !== props.user.id) ? "helper" | ? "helper"
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { SafetyShieldButton, sosOffered, sosOfferedForCrew, sosOfferedForSlot } from "@/components/SosShareButton";
import {
  CrewActionError,
  crewArrivalEstablished,
  crewMemberStatusLabel,
  crewMemberStep,
  crewOnTheWayLockNote,
  crewOnTheWayOpensAt,
  crewRosterPill,
  posterRemoveCrewMember,
  showCrewReport,
} from "@/lib/crewLifecycle";
import { crewPosterStep } from "@/components/tracker/crewPosterStep";
import { isCrewPairThread } from "@/lib/crewPairThread";
import { crewMemberFace } from "@/pages/jobs/jobPage/crewMemberFace";
import { crewLeaveDescription } from "@/pages/jobs/appliedJobCard/crewLeaveCopy";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";
import type { CrewSlot } from "@/lib/crewLifecycle";

const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const MIGRATIONS = resolve(ROOT, "supabase/migrations");
const defs = effectiveDefs(MIGRATIONS);
const body = (name: string): string => {
  const d = defs.get(name);
  expect(d, `${name} has a definition`).toBeTruthy();
  return blankSqlComments(d!.stmt);
};

const slot = (over: Partial<CrewSlot> = {}): CrewSlot => ({
  id: "s1",
  job_id: "j1",
  helper_id: "h1",
  status: "accepted",
  helper_confirmed_at: "2026-12-10T12:00:00Z",
  helper_on_the_way_at: null,
  helper_arrived_at: null,
  helper_arrival_verified_at: null,
  poster_confirmed_arrival_at: null,
  poster_confirmed_working_at: null,
  helper_completed_at: null,
  proof_before_urls: null,
  proof_after_urls: null,
  ...over,
});

afterEach(() => mocks.rpc.mockReset());

describe("fix queue 12-03 Q1-29: crew jobs", () => {
  it("JOB-257 FTU-0512: crew members and the crew's poster get SOS, read off each member's own row", () => {
    // The job's own stamps are null on every crew job, so the shared rule alone never offered it.
    const crewJob = { helper_on_the_way_at: null, helper_arrived_at: null, helper_completed_at: null, poster_completed_at: null };
    expect(sosOffered(crewJob)).toBe(false);
    expect(sosOfferedForSlot(slot({ helper_arrived_at: "t" }), crewJob)).toBe(true);
    expect(sosOfferedForSlot(slot({ helper_on_the_way_at: "t" }), crewJob)).toBe(true); // JOB-265: from on the way
    expect(sosOfferedForSlot(slot(), crewJob)).toBe(false);
    expect(sosOfferedForSlot(slot({ helper_arrived_at: "t", helper_completed_at: "t" }), crewJob)).toBe(false);
    expect(sosOfferedForSlot(slot({ helper_arrived_at: "t" }), { poster_completed_at: "t" })).toBe(false);
    expect(sosOfferedForSlot(null, crewJob)).toBe(false);
    // The poster: any member on the way or on site and not done.
    expect(sosOfferedForCrew([slot(), slot({ helper_arrived_at: "t" })], crewJob)).toBe(true);
    expect(sosOfferedForCrew([slot(), slot({ helper_arrived_at: "t", helper_completed_at: "t" })], crewJob)).toBe(false);
    expect(sosOfferedForCrew(undefined, crewJob)).toBe(false);

    // The member's Working card: the chip in More, the sheet in the dialogs slot (the More panel unmounts).
    const card = src("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx");
    expect(card).toContain('sosOfferedForSlot(slot, job) ? <SosShareButton key="sos" onOpen={() => setSosOpen(true)} /> : null,');
    expect(card).toContain("<SosShareSheet jobId={app.job_id} open={sosOpen} onOpenChange={setSosOpen} />");
    // The member's job page passes their slot; the poster's card and job page read the roster.
    expect(src("src/pages/jobs/jobPage/useHelprSos.tsx")).toContain("(crewSlot !== undefined ? sosOfferedForSlot(crewSlot, job) : sosOffered(job))");
    expect(src("src/pages/jobs/jobPage/JobPage.tsx")).toContain("useHelprSos(q.data?.job, !isPoster, onCrew ? crewSlot.data ?? null : undefined)");
    expect(src("src/pages/posts/postedJobCard/steps/InProgressStep.tsx")).toContain(
      "const showSos = job.is_group_job ? sosOfferedForCrew(ctx.crewRoster, job) : sosOffered(job);",
    );
    expect(src("src/pages/posts/postedJobCard/PostedJobActions.tsx")).toMatch(/crewBooked: crewIsBooked\(job, crewRoster\),\s*crewRoster,/);

    // Neutral share words, true for the poster at home too, in English and Spanish, with no em dash.
    const sos = src("src/components/SosShareButton.tsx");
    expect(sos).not.toContain("I'm currently on a Helpr job");
    expect(sos).toContain('text: t("cp.sosShareNoLoc"),');
    expect(sos).toContain('text: t("cp.sosShareText"),');
    expect(enChatParts["cp.sosShareText"]).toBe("I have a Louisiana Helpr job going on. This is where I am right now:");
    for (const k of ["cp.sosShareTitle", "cp.sosShareTitleLoc", "cp.sosShareText", "cp.sosShareNoLoc"] as const) {
      expect(enChatParts[k]).not.toMatch(/—/);
      expect(esChatParts[k], `${k} in Spanish`).toBeTruthy();
    }
  });

  it("FTU-0512: a crew member's chat shield reads their own row, and their card has Report a problem once they set out", () => {
    // The chat header's shield: the job's stamps are null on a crew, so it must read the member's row when given one.
    const crewJob = { id: "j1", helper_on_the_way_at: null, helper_arrived_at: null, helper_completed_at: null, poster_completed_at: null };
    const shield = (slotRow: CrewSlot | null | undefined) => {
      const { container, unmount } = render(<MemoryRouter><SafetyShieldButton job={crewJob} crewSlot={slotRow} /></MemoryRouter>);
      const shown = !!container.querySelector("[data-sos-shield]");
      unmount();
      return shown;
    };
    expect(shield(undefined)).toBe(false);
    expect(shield(null)).toBe(false);
    expect(shield(slot())).toBe(false);
    expect(shield(slot({ helper_on_the_way_at: "t" }))).toBe(true);
    expect(shield(slot({ helper_arrived_at: "t", helper_completed_at: "t" }))).toBe(false);
    // Single jobs are unchanged: no crewSlot, the job's own stamps.
    const single = render(<MemoryRouter><SafetyShieldButton job={{ ...crewJob, helper_arrived_at: "t" }} /></MemoryRouter>);
    expect(single.container.querySelector("[data-sos-shield]")).not.toBeNull();
    single.unmount();

    // Which threads are a crew pair: the crew's poster and someone else, from either side; never a single job.
    const crew = { is_group_job: true, customer_id: "P" };
    expect(isCrewPairThread(crew, { viewerIsPoster: false, otherUserId: "P" }, "M")).toBe(true);
    expect(isCrewPairThread(crew, { viewerIsPoster: true, otherUserId: "M" }, "P")).toBe(true);
    expect(isCrewPairThread(crew, { viewerIsPoster: false, otherUserId: "X" }, "M")).toBe(false);
    expect(isCrewPairThread(crew, { viewerIsPoster: true, otherUserId: "M" }, "X")).toBe(false);
    expect(isCrewPairThread({ is_group_job: false, customer_id: "P" }, { viewerIsPoster: false, otherUserId: "P" }, "M")).toBe(false);
    expect(isCrewPairThread(crew, { viewerIsPoster: true, otherUserId: null }, "P")).toBe(false);
    const deal = src("src/components/messages/chatView/DealCard.tsx");
    expect(deal).toContain("const crewPair = !!job && isCrewPairThread(job, convo, uid);");
    expect(deal).toContain("const memberId = convo.viewerIsPoster ? convo.otherUserId : uid;");
    expect(deal).toContain("useCrewSafetySlot(convo.jobId, memberId, crewPair)");
    expect(deal).toMatch(/\.from\("group_job_helpers"\)\s*\.select\("helper_on_the_way_at,helper_arrived_at,helper_completed_at"\)\s*\.eq\("job_id", jobId\)\s*\.eq\("helper_id", memberId as string\)/);
    expect(deal).toContain("if (crewPair) return { ...job, crewSlot: crewSlot.data ?? null };");
    expect(src("src/components/messages/ChatHeader.tsx")).toContain("<SafetyShieldButton job={safetyJob} crewSlot={safetyJob.crewSlot} />");

    // Report a problem on the member's card: from their "I'm on my way" until their work is confirmed.
    const live = { status: "in_progress", poster_completed_at: null, disputed_at: null };
    expect(showCrewReport("confirm", {}, live)).toBe(false);
    expect(showCrewReport("waiting_for_crew", {}, live)).toBe(false);
    expect(showCrewReport("set_out", {}, live)).toBe(false);
    expect(showCrewReport("arrive", {}, live)).toBe(true);
    expect(showCrewReport("awaiting_poster", {}, live)).toBe(true);
    expect(showCrewReport("finish", {}, live)).toBe(true);
    expect(showCrewReport("done", {}, live)).toBe(true);
    expect(showCrewReport("done", { poster_confirmed_completion_at: "t" }, live)).toBe(false);
    // JWO-23: an open report hides it; one taken back (disputed_at stays) does not.
    expect(showCrewReport("finish", {}, { ...live, status: "disputed" })).toBe(false);
    expect(showCrewReport("finish", {}, { ...live, disputed_at: "t" } as unknown as typeof live)).toBe(true);
    expect(showCrewReport("finish", {}, { ...live, status: "completed" })).toBe(false);
    expect(showCrewReport("finish", {}, { ...live, poster_completed_at: "t" })).toBe(false);
    const card = src("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx");
    expect(card).toMatch(/showCrewReport\(step, slot, job\) && onOpenDispute \? \(\s*<JobActionChip\s*key="report"/);
    expect(card).toMatch(/hapticLight\(\);\s*onOpenDispute\(\);/);
    expect(src("src/pages/jobs/AppliedJobCard.tsx")).toContain(
      "<CrewMemberSection app={app} job={job} userId={userId} isExpanded={isExpanded} navigate={navigate} onOpenDispute={() => onDispute(job)} />",
    );
    // The dialog files a crew member as the Helpr side (they are not jobs.helper_id).
    expect(src("src/components/job-card/ActivityDialogs.tsx")).toContain(
      'side={props.disputeJob.helper_id === props.user.id || (props.disputeJob.is_group_job && props.disputeJob.customer_id !== props.user.id) ? "helper" : "poster"}',
    );
    expect(enJobWorking["jw.crewReport"]).toBe("Report a problem");
    expect(esJobWorking["jw.crewReport"]).toBeTruthy();
    expect(enJobWorking["jw.crewReportAria"]).not.toMatch(/—/);
  });

  it("JOB-494: a GPS-verified crew arrival lets the member finish; the poster owes no tap", () => {
    const arrivedClaim = { helper_confirmed_at: "t", helper_on_the_way_at: "t", helper_arrived_at: "t", poster_confirmed_arrival_at: null, helper_completed_at: null };
    expect(crewMemberStep(arrivedClaim, "in_progress")).toBe("awaiting_poster");
    expect(crewMemberStep({ ...arrivedClaim, helper_arrival_verified_at: "t" }, "in_progress")).toBe("finish");
    expect(crewMemberStep({ ...arrivedClaim, poster_confirmed_arrival_at: "t" }, "in_progress")).toBe("finish");
    expect(crewArrivalEstablished({ helper_arrived_at: null, poster_confirmed_arrival_at: null, helper_arrival_verified_at: "t" })).toBe(false);
    // The poster's roster pill and next step.
    expect(crewMemberStatusLabel(arrivedClaim)).toBe("Arrived");
    expect(crewMemberStatusLabel({ ...arrivedClaim, helper_arrival_verified_at: "t" })).toBe("Working");
    expect(crewRosterPill({ status: "accepted", ...arrivedClaim, helper_arrival_verified_at: "t" })).toBe("Working");
    const names = { h1: "Yusef Ali" };
    expect(crewPosterStep([{ helper_id: "h1", status: "accepted", ...arrivedClaim }], names, {})?.text).toBe("Confirm Yusef arrived");
    expect(crewPosterStep([{ helper_id: "h1", status: "accepted", ...arrivedClaim, helper_arrival_verified_at: "t" }], names, {})).toBeNull();
    expect(src("src/components/GroupJobHelpers.tsx")).toMatch(/!h\.poster_confirmed_arrival_at &&\s*!h\.helper_arrival_verified_at &&/);
    // The roster read carries the column (the poster's card reads it from useActivityData).
    expect(src("src/hooks/useActivityData.ts")).toContain("helper_arrived_at, helper_arrival_verified_at, poster_confirmed_arrival_at,");

    // The server's verdict follows NOT verified, on the first tap and the already_verified retry.
    const arrival = body("rpc_group_member_mark_arrival");
    expect(arrival).toMatch(/'poster_confirmation_required', NOT v_verified,\s*'arrival_established', v_verified/);
    expect(arrival).toMatch(/'basis', 'already_verified',\s*'poster_confirmation_required', false,\s*'arrival_established', true/);
    expect(arrival).not.toMatch(/'poster_confirmation_required', true,\s*'arrival_established', false/);
    // The notice names the member, and asks for the tap only for a claim.
    expect(arrival).toMatch(/CASE WHEN v_verified THEN v_name \|\| ' has arrived' ELSE 'Is ' \|\| v_name \|\| ' at the door\?' END/);
    expect(arrival).not.toContain("a crew member marked themselves arrived");
  });

  it("JOB-497: the poster hears a member's confirm, on the way, done and the whole crew done; the member hears the poster's confirm", () => {
    const confirm = body("rpc_group_member_confirm");
    expect(confirm).toMatch(/IF v_row\.helper_confirmed_at IS NULL THEN\s*SELECT j\.title, j\.customer_id INTO v_job/);
    expect(confirm).toMatch(/v_name \|\| ' confirmed their spot',/);
    const otw = body("rpc_group_member_on_the_way");
    expect(otw).toMatch(/IF v_row\.helper_on_the_way_at IS NULL AND v_job\.customer_id IS NOT NULL THEN[\s\S]*v_name \|\| ' is on the way',[\s\S]*'transit_updates'/);
    const done = body("rpc_group_member_mark_done");
    expect(done).toMatch(/v_name \|\| ' finished their part',/);
    expect(done).toMatch(/'Your crew finished',[\s\S]*approve by '[\s\S]*interval '24 hours'/);
    const posterConfirm = body("rpc_poster_confirm_member_arrival");
    expect(posterConfirm).toMatch(/IF v_row\.poster_confirmed_arrival_at IS NULL AND _helper_id IS NOT NULL THEN/);
    expect(posterConfirm).toMatch(/'You''re confirmed on site',\s*v_name \|\| ' confirmed you arrived for "'/);
    // Every new notice carries the job (job_id), so a deleted job's notices clear and the bell links to it.
    for (const sql of [confirm, otw, done, posterConfirm]) {
      expect(sql).toMatch(/INSERT INTO public\.notifications \(user_id, title, message, type, link, job_id\)/);
    }
  });

  it("JOB-498: crew I'm on my way waits for the 2-hour window, and one member setting out no longer locks the rest in", () => {
    const otw = body("rpc_group_member_on_the_way");
    expect(otw).toMatch(/v_start - interval '2 hours'/);
    expect(otw).toMatch(/RAISE EXCEPTION 'on_the_way_too_early'/);
    expect(otw).toMatch(/NOT public\.job_posted_by_seed\(v_job\.customer_id\)/);
    expect(RPC_ERROR_COPY.rpc_group_member_on_the_way.on_the_way_too_early).toBe("I'm on my way turns on 2 hours before the job starts.");
    const cancel = body("helper_cancel_booking");
    expect(cancel).toMatch(/IF v_job\.status::text NOT IN \('open', 'accepted', 'in_progress'\) THEN/);
    expect(cancel).toMatch(/IF v_slot_on_the_way_at IS NOT NULL OR v_slot_arrived_at IS NOT NULL THEN\s*RAISE EXCEPTION 'not_cancellable'/);
    // Q1-29 review: a member can now leave an in_progress crew, but accept_group_application admits only open and
    // accepted jobs, so the poster's notice promises a hire only while the crew is still accepted.
    expect(body("accept_group_application")).toMatch(/v_job_status NOT IN \('open', 'accepted'\) THEN\s*RAISE EXCEPTION 'job_not_open'/);
    const accepted = cancel.match(/WHEN v_job\.status::text = 'accepted' AND v_remaining > 0\s*THEN '([^\n]*)'\n/);
    const inProgress = cancel.match(/WHEN v_job\.status::text = 'in_progress' AND v_remaining > 0\s*THEN '([^\n]*)'\n/);
    expect(accepted?.[1]).toMatch(/hire someone from your applicants/);
    expect(inProgress?.[1], "an in_progress crew's leave notice").toBeTruthy();
    expect(inProgress![1]).not.toMatch(/hire/i);
    expect(inProgress![1]).toMatch(/share is refunded to you once the job is done/);

    // When it turns on: start minus 2 hours, Louisiana time (December is UTC-6; a fixed date more than five years out so it never ages past).
    const job = { date_needed: "2032-12-10", start_time: "15:00:00" };
    expect(crewOnTheWayOpensAt(job)?.toISOString()).toBe("2032-12-10T19:00:00.000Z");
    expect(crewOnTheWayLockNote(job, Date.parse("2032-12-10T14:00:00Z"))).toBe("This button turns on at 1:00 PM");
    expect(crewOnTheWayLockNote(job, Date.parse("2032-12-08T14:00:00Z"))).toBe("This button turns on at 1:00 PM on Dec 10");
    expect(crewOnTheWayLockNote(job, Date.parse("2032-12-10T19:30:00Z"))).toBeNull();
    expect(crewOnTheWayLockNote({ date_needed: "2032-12-10", start_time: null }, Date.parse("2032-12-09T14:00:00Z"))).toBe("This button turns on Dec 10");
    expect(crewOnTheWayLockNote({ date_needed: null }, 0)).toBeNull();
    for (const k of ["jw.crewTurnsOnAt", "jw.crewTurnsOnAtDay", "jw.crewTurnsOnDay"] as const) {
      expect(esJobWorking[k], `${k} in Spanish`).toMatch(/\{(time|day)\}/);
      expect(enJobWorking[k]).toMatch(/^This button turns on/);
    }

    // The card greys the button; the job page's button is greyed with the same note; leaving follows the member's slot.
    const card = src("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx");
    expect(card).toContain("onClick={onSetOut} disabled={busy || !!onTheWayLock}");
    expect(card).toMatch(/\(job\.status === "open" \|\| job\.status === "accepted" \|\| job\.status === "in_progress"\) &&/);
    const face = crewMemberFace("j1", slot(), { status: "accepted", ...job }, () => {}, Date.parse("2032-12-10T14:00:00Z"));
    expect(face).toMatchObject({ label: "I'm on my way", disabled: true, note: "This button turns on at 1:00 PM" });
    const live = crewMemberFace("j1", slot(), { status: "accepted", ...job }, () => {}, Date.parse("2032-12-10T19:30:00Z"));
    expect(live?.disabled).toBeFalsy();

    // Q1-29 review: the member's own leave / turn-down dialog makes no hiring promise on an in_progress crew.
    for (const turningDown of [false, true]) {
      const inProg = crewLeaveDescription({ status: "in_progress", title: "Move a couch" }, turningDown);
      expect(inProg).not.toMatch(/reopens for other Helprs/);
      expect(inProg).toMatch(/The rest of the crew carries on\./);
      expect(crewLeaveDescription({ status: "accepted", title: "Move a couch" }, turningDown)).toMatch(/Your spot on "Move a couch" reopens for other Helprs right away/);
    }
    expect(crewLeaveDescription({ status: "in_progress", title: "x" }, true)).toMatch(/Turning it down isn't a strike\.$/);
    expect(enJobWorking["jw.crewLeaveInProgress"]).toBe(crewLeaveDescription({ status: "in_progress", title: "x" }, false));
    expect(esJobWorking["jw.crewLeaveInProgress"]).toMatch(/El resto del equipo sigue\./);
    // The dialog is CrewLeaveDialog's, on the card and the job page alike (W-CREWOFFERPAGE).
    expect(card).toContain('turningDown={step === "confirm"}');
    expect(readFileSync(resolve(process.cwd(), "src/pages/jobs/appliedJobCard/CrewLeaveDialog.tsx"), "utf8")).toContain("description={crewLeaveDescription(job, turningDown)}");
  });

  it("JOB-495: taking a member off a crew goes through one server call that tells them; the browser writes no notice", async () => {
    const roster = src("src/components/GroupJobHelpers.tsx");
    expect(roster).not.toMatch(/from\(\s*["']notifications["']\s*\)/);
    expect(roster).not.toMatch(/from\(\s*["']group_job_helpers["']\s*\)\s*\.delete\(/);
    expect(roster).toContain("await posterRemoveCrewMember(jobId, id, feeCents);");

    // The wrapper: right RPC and arguments; a body that does not name the slot is not proof the removal landed.
    mocks.rpc.mockResolvedValueOnce({ data: { removed: true, slot_id: "slot-1", member_told: true }, error: null });
    await expect(posterRemoveCrewMember("job-1", "slot-1")).resolves.toBeUndefined();
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_poster_remove_crew_member", { _job_id: "job-1", _slot_id: "slot-1" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(posterRemoveCrewMember("job-1", "slot-1")).rejects.toBeInstanceOf(CrewActionError);
    mocks.rpc.mockResolvedValueOnce({ data: { removed: true, slot_id: "slot-2" }, error: null });
    await expect(posterRemoveCrewMember("job-1", "slot-1")).rejects.toBeInstanceOf(CrewActionError);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "crew_already_booked", code: "23514" } });
    await expect(posterRemoveCrewMember("job-1", "slot-1")).rejects.toMatchObject({ copy: RPC_ERROR_COPY.rpc_poster_remove_crew_member.crew_already_booked });

    // The server side: poster only, staffing only, the notice in the same transaction, the policy gone.
    const rpc = body("rpc_poster_remove_crew_member");
    expect(rpc).toMatch(/IF v_job\.customer_id IS DISTINCT FROM v_uid THEN\s*RAISE EXCEPTION 'not_the_poster'/);
    expect(rpc).toMatch(/IF v_job\.status <> 'open' THEN\s*RAISE EXCEPTION 'crew_already_booked'/);
    expect(rpc).toMatch(/IF v_member IS NOT NULL THEN[\s\S]*INSERT INTO public\.notifications \(user_id, title, message, type, link, job_id\)/);
    const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
    const ops: string[] = [];
    for (const f of files) {
      const code = blankSqlComments(readFileSync(resolve(MIGRATIONS, f), "utf8"));
      for (const m of code.matchAll(/(CREATE|DROP) POLICY(?: IF EXISTS)? "Job owner can remove group helpers while staffing"/g)) ops.push(m[1]);
    }
    expect(ops.length).toBeGreaterThan(1);
    expect(ops[ops.length - 1], "the roster DELETE policy is the newest word on it").toBe("DROP");
  });
});
