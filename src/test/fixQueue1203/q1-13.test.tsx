/**
 * Fix queue 12-03, packet Q1-13 (Jobs: day of the job: on the way, arrival, photos, working).
 * One test per finding, each named by its id. Behaviour on a real database (each migration applied 3x,
 * NEW_MIGRATION=skip RED):
 *   JOB-253           src/test/pglite/arrivalWithoutJobPinNeedsPoster.pglite.mjs (no job pin: a claim, not verified,
 *                     solo and crew; a pinned job at the door still verifies)
 *   JOB-169, JOB-237  src/test/pglite/dayOfAndDirectOfferNoticesEmail.pglite.mjs (each listed notice queues one email)
 *   JOB-255           src/test/fixQueue1203/q1-13.edge.test.ts (the real arrival-confirm-reminder's scan) and
 *                     src/test/pglite/arrivalNoticeSaysWhenPosterMustConfirm.pglite.mjs (the real mark_helper_arrival,
 *                     then the poster's notice: verified, no location, no job pin, already confirmed)
 *   JOB-256 (Helpr)   src/test/fixQueue1203/q1-13-tracking.test.tsx (the real JobTracking, per en-route mode)
 * Here: the effective (newest) SQL definitions, the step cards and the job page mount the pet sheet, the arrival copy,
 * the Working chip mapping, and the poster's "not sharing" line.
 *
 * @mutate supabase/migrations/20261221203110_arrival_and_done_follow_the_step_order.sql |     -- claim: the poster's "Confirm they've arrived" moves the job on.\n    v_verified := false; |     -- claim: the poster's "Confirm they've arrived" moves the job on.\n    v_verified := true;
 * @mutate supabase/migrations/20261221212002_ftu0442_review_reminder_titles.sql |     WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!', 'New job offer') THEN 'new_offers' |
 * @mutate src/pages/jobs/appliedJobCard/steps/WorkingStep.tsx | {job.category === "pet_care" && <JobPetCareSheet jobId={app.job_id} />} | {null}
 * @mutate src/pages/jobs/appliedJobCard/steps/EnRouteStep.tsx | notice={job.category === "pet_care" ? <JobPetCareSheet jobId={app.job_id} /> : undefined} | notice={undefined}
 * @mutate src/lib/i18n/enJobLines.ts |   "jl.petBehavior": "Behavior", |   "jl.petBehavior": "Behaviour",
 * @mutate src/pages/jobs/JobPetCareSheet.tsx |         href={`tel:${dial}`} |         href={undefined}
 * @mutate src/pages/jobs/JobPetCareSheet.tsx | value={withCallLink(p.emergency_contact)} | value={p.emergency_contact}
 * @mutate supabase/migrations/20261217110650_job14_notice_words_say_the_next_step.sql |     IF NEW.helper_arrival_verified_at IS NOT NULL THEN |     IF true THEN
 * @mutate supabase/migrations/20261228101502_job_day_notices_one_rule.sql | \|\| 'Is ' \|\| v_helper_name \|\| ' at the door?'; | \|\| v_helper_name \|\| ' has arrived';
 * @mutate src/lib/arrivalGate.ts |     case "gps_verified":\n    case "already_verified": |     case "gps_verified":\n    case "no_job_coordinates":\n    case "already_verified":
 * @mutate src/lib/activityBuckets.ts |   if (filter === "accepted" \|\| filter === "in_progress") return "active"; |
 * @mutate src/pages/jobs/jobPage/OnTheWayNow.tsx | {t("jl.nowNotSharing", { name })} | {null}
 * @mutate src/lib/arrivalGate.ts |       return `${t("trk.verdict.noPin")} ${t("trk.verdict.thenPoster")}`; |       return `You're checked in. This job's address has no map pin, so your location can't be matched to it. ${thenPoster}`;
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | const saidYes = crewConfirmed \|\| (job.helper_id === userId && !!job.helper_confirmed_at); | const saidYes = job.helper_id === userId && !!job.helper_confirmed_at;
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   if (!saidYes \|\| !live \|\| job.category !== "pet_care") return null; |   if (!live \|\| job.category !== "pet_care") return null;
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |           {isHired && <HiredPetCare job={job} userId={userId} crewConfirmed={crewConfirmed} />} |
 * @mutate src/lib/enRouteLocation.ts |     if (!stopped && document.visibilityState === "visible") onReturn(); |     if (!stopped) onReturn();
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

const mocks = vi.hoisted(() => ({
  pets: [] as Array<Record<string, unknown>>,
  position: null as Record<string, unknown> | null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: vi.fn(async () => ({ data: mocks.pets, error: null })) },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/pages/jobs/jobPage/onTheWayPosition", () => ({ fetchOnTheWayPosition: vi.fn(async () => mocks.position) }));
vi.mock("@/components/TrackingMap", () => ({ TrackingMap: () => <div data-testid="map" /> }));
// The step cards' own asks are not under test; the pet sheet is, so it renders a marker.
vi.mock("@/pages/jobs/appliedJobCard/steps/HelperPhotoAsk", () => ({ HelperPhotoAsk: () => null }));
vi.mock("@/pages/jobs/appliedJobCard/steps/ListForSellerPanel", () => ({ ListForSellerPanel: () => null }));
vi.mock("@/pages/jobs/appliedJobCard/steps/PayoutPrimary", () => ({ PayoutPrimary: () => null, PayoutUnlockNote: () => null, SellForMeDoneNote: () => null }));
vi.mock("@/pages/jobs/appliedJobCard/DirectionsButton", () => ({ DirectionsButton: () => null }));

import { JobPetCareSheet } from "@/pages/jobs/JobPetCareSheet";
import { arrivalVerdictFromRpc, arrivalVerdictMessage } from "@/lib/arrivalGate";
import { enTracker } from "@/lib/i18n/enTracker";
import { esTracker } from "@/lib/i18n/esTracker";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { whenAppReturns } from "@/lib/enRouteLocation";
import { workingChipForFilter, WORKING_CHIPS } from "@/lib/activityBuckets";
import { OnTheWayNow } from "@/pages/jobs/jobPage/OnTheWayNow";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { enJobLines } from "@/lib/i18n/enJobLines";
import { esJobLines } from "@/lib/i18n/esJobLines";
import { EnRouteStep } from "@/pages/jobs/appliedJobCard/steps/EnRouteStep";
import { OnSiteStep } from "@/pages/jobs/appliedJobCard/steps/OnSiteStep";
import { WorkingStep } from "@/pages/jobs/appliedJobCard/steps/WorkingStep";
import type { HelperStepProps } from "@/pages/jobs/appliedJobCard/steps/stepContract";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import { HiredPetCare } from "@/pages/jobs/jobPage/JobPageParts";
import { supabase } from "@/integrations/supabase/client";

const withClient = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

afterEach(() => {
  cleanup();
  mocks.pets = [];
  mocks.position = null;
});

const defs = effectiveDefs("supabase/migrations");
const body = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");

const PET = {
  id: "pet-1", name: "Biscuit", species: "dog", breed: "Beagle", age_years: 3, weight_lbs: 22, color_markings: null,
  photo_url: null, feeding_schedule: "1 cup at 7 AM", medical_notes: "Pill with dinner", behavioral_notes: "Pulls on leash",
  vet_name: "Dr. Roy", vet_phone: "337-555-0100", emergency_contact: "Sam 337-555-0101", microchip_id: null,
};

describe("Q1-13 Day of the job", () => {
  it("JOB-258: the pet's care sheet stays on the card from On the way through working, and on the job page, in plain words", async () => {
    // FTU-0511 is the same finding.
    mocks.pets = [PET];
    const props = {
      app: { id: "app-1", job_id: "job-1", status: "accepted", posterName: "Sam" },
      job: { id: "job-1", status: "in_progress", category: "pet_care", location: "", require_photo_proof: false },
      userId: "helper-1",
      tracker: null, messageChip: null, exitChip: null, reportChip: null, sosChip: null, abortedNotice: null,
    } as unknown as HelperStepProps;
    const payout = { hasPhotos: false, busy: false, tooEarly: false, minutesLeft: 0, onComplete: () => {} };
    for (const ui of [<EnRouteStep key="e" {...props} />, <OnSiteStep key="o" {...props} payout={payout} />, <WorkingStep key="w" {...props} payout={payout} />]) {
      withClient(ui);
      expect(await screen.findByText("Biscuit")).toBeTruthy();
      expect(screen.getByText(/Pill with dinner/)).toBeTruthy();
      expect(screen.getByText(/337-555-0100/)).toBeTruthy();
      cleanup();
    }
    // Copy: "The pet", not "Your charge" (a card charge in a money app); US spelling; "3 yrs", not "3y".
    withClient(<JobPetCareSheet jobId="job-1" />);
    // FTU-0529 (Q3-22): a sentence-case heading that says whose pet it is.
    expect(await screen.findByText("Pet you're caring for")).toBeTruthy();
    expect(screen.queryByText(/Your charge/)).toBeNull();
    expect(screen.getByText(/Behavior:/)).toBeTruthy();
    expect(screen.queryByText(/Behaviour/)).toBeNull();
    expect(screen.getByText(/3 yrs/)).toBeTruthy();
    // FTU-0511: the vet's phone and the emergency contact's number are tap-to-call links; the words around stay text.
    const calls = screen.getAllByRole("link") as HTMLAnchorElement[];
    expect(calls.map((a) => a.getAttribute("href"))).toEqual(["tel:3375550100", "tel:3375550101"]);
    expect(calls[1].textContent).toBe("337-555-0101");
    expect(screen.getByText(/Sam/)).toBeTruthy();
    expect(screen.getByText(/Dr\. Roy/)).toBeTruthy();
    cleanup();
    // Free text with no number stays plain text, no link.
    mocks.pets = [{ ...PET, vet_phone: null, emergency_contact: "Ask the neighbor" }];
    withClient(<JobPetCareSheet jobId="job-1" />);
    expect(await screen.findByText(/Ask the neighbor/)).toBeTruthy();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    // Every sheet word is in English and Spanish (packet copy rule).
    const petKeys = Object.keys(enJobLines).filter((k) => k.startsWith("jl.pet"));
    expect(petKeys.length).toBeGreaterThan(8);
    for (const k of petKeys) {
      const es = (esJobLines as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe((enJobLines as Record<string, string>)[k]);
    }
    // The job page mounts it for the hired Helpr while the job is live (HiredPetCare), and only then.
    expect(src("src/pages/jobs/jobPage/JobPage.tsx")).toContain("{isHired && <HiredPetCare job={job} userId={userId} crewConfirmed={crewConfirmed} />}");
    // SEC-10 (12-25): from the Helpr's yes, until the job is done.
    cleanup();
    mocks.pets = [PET];
    const row = { id: "job-1", helper_id: "helper-1", helper_confirmed_at: "2026-12-20T12:00:00Z", category: "pet_care", status: "in_progress" } as unknown as JobPageRow;
    withClient(<HiredPetCare job={row} userId="helper-1" crewConfirmed={false} />);
    expect(await screen.findByText("Biscuit")).toBeTruthy();
    cleanup();
    // A crew member's yes is on their roster row, never on the job, and their job is still open while spots are left.
    const crewRow = { helper_id: null, helper_confirmed_at: null, is_group_job: true };
    for (const status of ["open", "accepted", "in_progress"]) {
      withClient(<HiredPetCare job={{ ...row, ...crewRow, status } as JobPageRow} userId="crew-1" crewConfirmed />);
      expect(await screen.findByText("Biscuit"), status).toBeTruthy();
      cleanup();
    }
    for (const [over, uid, crewConfirmed] of [
      [{}, "someone-else", false], [{ helper_confirmed_at: null }, "helper-1", false], [{ status: "completed" }, "helper-1", false], [{ category: "cleaning" }, "helper-1", false],
      [crewRow, "crew-1", false], [{ ...crewRow, status: "open" }, "crew-1", false], [{ ...crewRow, status: "completed" }, "crew-1", true], [{ ...crewRow, status: "cancelled" }, "crew-1", true],
    ] as const) {
      vi.mocked(supabase.rpc).mockClear();
      withClient(<HiredPetCare job={{ ...row, ...over } as JobPageRow} userId={uid} crewConfirmed={crewConfirmed} />);
      await new Promise((r) => setTimeout(r, 30));
      expect(screen.queryByText("Biscuit"), JSON.stringify(over) + uid).toBeNull();
      expect(vi.mocked(supabase.rpc), JSON.stringify(over) + uid).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("JOB-253: a job with no map pin never counts as a GPS-verified arrival (solo and crew), and the Helpr is told the poster confirms", () => {
    // The crew RPC was restated by Q1-29's 20261206175918 (crew GPS arrival notices); its no-pin branch is unchanged.
    // JOB-281 (20261217110340) restated mark_helper_arrival's near-miss notice; its no-pin branch is unchanged.
    // JOB-494 (20261217110540, same train) restated the crew RPC for the roster update; its no-pin branch is unchanged.
    const newest: Record<string, RegExp> = { mark_helper_arrival: /^(20261203220648|20261217110340|20261221203110)_/, rpc_group_member_mark_arrival: /^(20261206175918|20261217110540)_/ };
    for (const fn of ["mark_helper_arrival", "rpc_group_member_mark_arrival"]) {
      expect(defs.get(fn)?.file, fn).toMatch(newest[fn]);
      const b = body(fn);
      const branch = b.slice(b.indexOf("v_job.latitude IS NULL OR v_job.longitude IS NULL"), b.indexOf("v_basis := 'no_job_coordinates'"));
      expect(branch, fn).toContain("v_verified := false");
      expect(branch, fn).not.toContain("v_verified := true");
    }
    const v = arrivalVerdictFromRpc({ arrival_recorded: true, verified: false, basis: "no_job_coordinates", poster_confirmation_required: true })!;
    const copy = arrivalVerdictMessage(v);
    expect(copy).toContain("Confirm they've arrived");
    expect(copy).not.toMatch(/location is confirmed|You can start working/);
    // Its words are the i18n keys, so Spanish has them too (review: no hardcoded English).
    expect(copy).toBe(`${enTracker["trk.verdict.noPin"]} ${enTracker["trk.verdict.thenPoster"]}`);
    expect(src("src/lib/arrivalGate.ts")).toContain('return `${t("trk.verdict.noPin")} ${t("trk.verdict.thenPoster")}`;');
    // The real verified case is unchanged (10-08 rule).
    expect(arrivalVerdictMessage({ ...v, basis: "gps_verified", verified: true })).toMatch(/You can start working/);
  });

  it("JOB-253: a Spanish Helpr reads the whole no-pin arrival toast in Spanish", async () => {
    try {
      setLang("es");
      await ensureLangLoaded();
      const v = arrivalVerdictFromRpc({ arrival_recorded: true, verified: false, basis: "no_job_coordinates", poster_confirmation_required: true })!;
      const copy = arrivalVerdictMessage(v);
      expect(copy).toBe(`${esTracker["trk.verdict.noPin"]} ${esTracker["trk.verdict.thenPoster"]}`);
      expect(copy).toContain("no tiene un punto en el mapa");
      expect(copy).toContain('"Confirmar que llegó"');
      expect(copy).not.toMatch(/checked in|map pin|Confirm they've arrived/);
    } finally {
      __resetLangForTests();
    }
  });

  it("JOB-256: whenAppReturns calls back when the page comes back into view, and stops when told", () => {
    const back = vi.fn();
    let state: DocumentVisibilityState = "hidden";
    const spy = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
    try {
      const stop = whenAppReturns(back);
      document.dispatchEvent(new Event("visibilitychange"));
      expect(back).not.toHaveBeenCalled();
      state = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
      expect(back).toHaveBeenCalledTimes(1);
      stop();
      document.dispatchEvent(new Event("visibilitychange"));
      expect(back).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("JOB-255: the poster's arrival notice says 'nothing for you to do' only when the location confirmed it, and asks for the tap otherwise", () => {
    const def = defs.get("notify_poster_on_status_change");
    // Restated by 20261209233500 (Q4-67 JOB-298: the done branch is checked first); the arrival lines are unchanged.
    expect(def?.file).toMatch(/^(20261203233936|20261209233500|20261217110420|20261217110650)_/); // JOB-275/293 and JOB-627 restated it
    const b = body("notify_poster_on_status_change");
    const arrived = b.slice(
      b.indexOf("NEW.helper_arrived_at IS DISTINCT FROM OLD.helper_arrived_at"),
      // The branch after it: the Helpr's done since 20261209233500 (Q4-67 JOB-298), before that the in_progress one.
      b.indexOf("ELSIF NEW.helper_completed_at IS DISTINCT FROM OLD.helper_completed_at"),
    );
    expect(arrived.length).toBeGreaterThan(200);
    expect(arrived).not.toContain("marked the job complete");
    const verified = arrived.slice(arrived.indexOf("IF NEW.helper_arrival_verified_at IS NOT NULL THEN"), arrived.indexOf("ELSIF NEW.poster_confirmed_arrival_at IS NOT NULL THEN"));
    const claim = arrived.slice(arrived.lastIndexOf("ELSE", arrived.indexOf("' at the door?'")), arrived.lastIndexOf("END IF;"));
    expect(verified).toContain(`' has arrived for "' || NEW.title || '". Their location confirmed they''re there. Nothing for you to do; they mark it done when they finish.'`);
    // JWO-24 (20261228101502): a question, with the distance when there is one, in the crew notice's words.
    expect(claim).toContain(`'Is ' || v_helper_name || ' at the door?'`);
    expect(claim).toMatch(/' checked in for "' \|\| NEW\.title \|\| '"'[\s\S]*' ft from the map pin'[\s\S]*'\. If they''re there, tap Confirm they''ve arrived so they can start\.'/);
    expect(claim).not.toMatch(/has arrived for/);
    expect(claim).not.toMatch(/nothing for you to do/i);
    // Plain copy: no em dash in the new sentences.
    expect(verified + claim).not.toContain("\u2014");
    // Spanish for both (the bell renders server notices through noticeEs).
    expect(noticeInSpanish(`Yusef B. checked in for "Feed the cats". Tap Confirm they've arrived on the job so they can start.`))
      .toBe('Yusef B. marcó su llegada a "Feed the cats". Toque Confirmar que llegó en el trabajo para que pueda empezar.');
    expect(noticeInSpanish(`Yusef B. has arrived for "Walk the dog". Their location confirmed they're there. Nothing for you to do; they mark it done when they finish.`))
      .toBe('Yusef B. llegó para "Walk the dog". Su ubicación confirmó que está ahí. Usted no tiene que hacer nada; lo marcan como terminado al acabar.');
    // The 09-19 "poster's tap in every case" wording is gone from the rule's own header and the tracker's gate comment.
    const rule = readFileSync(resolve(ROOT, "supabase/functions/_shared/arrivalRule.ts"), "utf8");
    expect(rule).toContain('THE RULE TODAY (owner, 2026-10-08 pop-up, "GPS skips it")');
    expect(rule).not.toMatch(/requires it in EVERY case/);
    const view = readFileSync(resolve(ROOT, "src/components/JobTrackingView.tsx"), "utf8");
    expect(view).not.toMatch(/IN EVERY CASE/);
    expect(view).toContain("THE DOOR OPENS ON EITHER STAMP");
  });

  it("JOB-169: a direct job offer is on the email list under the Job offers switch", () => {
    // 20261207154035 (FTU-0567, Q3-16) restates it verbatim but for the 'You''re booked' title; 20261209214119 (Q4-61
    // JOB-610) restates that verbatim but for the 'Running late' line; 20261209235000 (job visits) verbatim but for the
    // visit titles' line; 20261217110200 (JOB-180) verbatim but for the offer endings.
    // 20261217110430 (JOB-377) restates it with the review notices' line and keeps JOB-180's offer endings.
    // 20261221212002 (FTU-0442) carries JOB-171's hire offer (20261221202007) and the named review reminders' line.
    expect(defs.get("jobs_notice_email_type")?.file).toMatch(/^20261221212002_/);
    const m = body("jobs_notice_email_type");
    expect(m).toMatch(/WHEN p_type = 'new_offers' AND p_title IN \('You got a direct job offer!', 'New job offer'\) THEN 'new_offers'/);
    // Restated over 20261203183925 (JOB-371), so review-nag-cron's reminders stay on the list.
    expect(m).toMatch(/WHEN p_type = 'review' AND p_title IN \('How was your experience\?', 'Last reminder — how was your experience\?'\) THEN 'review'/);
    // The title is the one the sender writes, with that type.
    const sender = body("notify_helper_on_direct_offer");
    expect(sender).toContain("'You got a direct job offer!'");
    expect(sender).toContain("'new_offers'");
  });

  it("JOB-237: the confirm reminders, the Nudge, 'Job reposted', the T-12h alert and the start reminders are on the email list", () => {
    const m = body("jobs_notice_email_type");
    for (const title of ["Still on for tomorrow?", "Confirm you''ll be there", "Please confirm", "Job reposted", "Your Helpr hasn''t confirmed yet"]) {
      expect(m, title).toMatch(new RegExp(`p_type IN \\('job_update', 'job_updates', 'warning'\\) AND p_title IN \\([^)]*'${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'[^)]*\\) THEN 'job_updates'`));
    }
    for (const title of ["Starting soon", "Your job starts in 2 hours", "You have a job today", "Time to head out"]) {
      expect(m, title).toMatch(new RegExp(`p_type = 'job_update' AND p_title IN \\([^)]*'${title}'[^)]*\\) THEN 'work_status'`));
    }
  });

  it("FTU-0318: accepting lands Working on the Active chip, and every legacy filter maps to the chip that lights", () => {
    const offers = src("src/components/job-card/activityActions/useOfferHandlers.ts");
    expect(offers).not.toContain('setStatusFilter("accepted")');
    expect(offers.match(/setStatusFilter\("active"\)/g)?.length).toBe(2);
    expect(workingChipForFilter("accepted")).toBe("active");
    expect(workingChipForFilter("in_progress")).toBe("active");
    expect(workingChipForFilter("offered")).toBe("needs_you");
    expect(workingChipForFilter("direct_offer")).toBe("needs_you");
    expect(workingChipForFilter("pending")).toBe("applied");
    expect(workingChipForFilter("not_selected")).toBe("all");
    expect(workingChipForFilter("something_else")).toBe("all");
    // Every chip and All pass through.
    for (const c of [...WORKING_CHIPS, "all"]) expect(workingChipForFilter(c)).toBe(c);
    // Working normalises every later set too (accept, a ?job= bucket, back/forward), not only the first read.
    const page = src("src/components/job-card/JobListPage.tsx");
    expect(page).toMatch(/const setStatusFilter = useCallback\(\s*\(f: string\) => setStatusFilterRaw\(tab === "applied" \? workingChipForFilter\(f\) : f\)/);
  });

  it("JOB-256: the poster is told when the Helpr on the way isn't sharing their location", async () => {
    const job = {
      id: "job-1", latitude: 30.2, longitude: -92.0, helper_on_the_way_at: new Date().toISOString(), helper_arrived_at: null,
      status: "in_progress",
    } as unknown as JobPageRow;
    mocks.position = { status: "on_the_way", latitude: null, longitude: null };
    withClient(<OnTheWayNow job={job} helperFirst="Lexi" trackingStatus="on_the_way" />);
    expect(await screen.findByText("Lexi isn't sharing their location right now.")).toBeTruthy();
    cleanup();
    // With a position, the map shows and the line does not.
    mocks.position = { status: "on_the_way", latitude: 30.21, longitude: -92.01 };
    withClient(<OnTheWayNow job={job} helperFirst="Lexi" trackingStatus="on_the_way" />);
    expect(await screen.findByTestId("map")).toBeTruthy();
    expect(screen.queryByText(/isn't sharing/)).toBeNull();
  });
});
