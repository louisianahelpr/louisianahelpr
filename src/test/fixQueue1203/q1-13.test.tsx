/**
 * Fix queue 12-03, packet Q1-13 (Jobs: day of the job: on the way, arrival, photos, working).
 * One test per finding, each named by its id. Behaviour on a real database (each migration applied 3x,
 * NEW_MIGRATION=skip RED):
 *   JOB-253           src/test/pglite/arrivalWithoutJobPinNeedsPoster.pglite.mjs (no job pin: a claim, not verified,
 *                     solo and crew; a pinned job at the door still verifies)
 *   JOB-169, JOB-237  src/test/pglite/dayOfAndDirectOfferNoticesEmail.pglite.mjs (each listed notice queues one email)
 *   JOB-255           src/test/fixQueue1203/q1-13.edge.test.ts (the real arrival-confirm-reminder's scan)
 *   JOB-256 (Helpr)   src/test/fixQueue1203/q1-13-tracking.test.tsx (the real JobTracking, per en-route mode)
 * Here: the effective (newest) SQL definitions, the step cards and the job page mount the pet sheet, the arrival copy,
 * the Working chip mapping, and the poster's "not sharing" line.
 *
 * @mutate supabase/migrations/20261203220648_arrival_without_job_pin_needs_poster.sql |     -- claim: the poster's "Confirm they've arrived" moves the job on.\n    v_verified := false; |     -- claim: the poster's "Confirm they've arrived" moves the job on.\n    v_verified := true;
 * @mutate supabase/migrations/20261203220649_day_of_and_direct_offer_notices_email.sql |     WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!') THEN 'new_offers' |
 * @mutate src/pages/jobs/appliedJobCard/steps/WorkingStep.tsx | {job.category === "pet_care" && <JobPetCareSheet jobId={app.job_id} />} | {null}
 * @mutate src/pages/jobs/appliedJobCard/steps/EnRouteStep.tsx | notice={job.category === "pet_care" ? <JobPetCareSheet jobId={app.job_id} /> : undefined} | notice={undefined}
 * @mutate src/pages/jobs/JobPetCareSheet.tsx | label="Behavior" | label="Behaviour"
 * @mutate src/lib/arrivalGate.ts |     case "gps_verified":\n    case "already_verified": |     case "gps_verified":\n    case "no_job_coordinates":\n    case "already_verified":
 * @mutate src/lib/activityBuckets.ts |   if (filter === "accepted" \|\| filter === "in_progress") return "active"; |
 * @mutate src/pages/jobs/jobPage/OnTheWayNow.tsx | {t("jl.nowNotSharing", { name })} | {null}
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
import { workingChipForFilter, WORKING_CHIPS } from "@/lib/activityBuckets";
import { OnTheWayNow } from "@/pages/jobs/jobPage/OnTheWayNow";
import { EnRouteStep } from "@/pages/jobs/appliedJobCard/steps/EnRouteStep";
import { OnSiteStep } from "@/pages/jobs/appliedJobCard/steps/OnSiteStep";
import { WorkingStep } from "@/pages/jobs/appliedJobCard/steps/WorkingStep";
import type { HelperStepProps } from "@/pages/jobs/appliedJobCard/steps/stepContract";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";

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
    expect(await screen.findByText("The pet")).toBeTruthy();
    expect(screen.queryByText(/Your charge/)).toBeNull();
    expect(screen.getByText(/Behavior:/)).toBeTruthy();
    expect(screen.queryByText(/Behaviour/)).toBeNull();
    expect(screen.getByText(/3 yrs/)).toBeTruthy();
    // The job page mounts it for the hired Helpr while the job is live.
    const page = src("src/pages/jobs/jobPage/JobPage.tsx");
    expect(page).toContain('import { JobPetCareSheet } from "@/pages/jobs/JobPetCareSheet";');
    expect(page).toMatch(/isHired && job\.helper_id === userId && job\.category === "pet_care" && \(job\.status === "accepted" \|\| job\.status === "in_progress"\) && <JobPetCareSheet jobId=\{job\.id\} \/>/);
  });

  it("JOB-253: a job with no map pin never counts as a GPS-verified arrival (solo and crew), and the Helpr is told the poster confirms", () => {
    for (const fn of ["mark_helper_arrival", "rpc_group_member_mark_arrival"]) {
      expect(defs.get(fn)?.file, fn).toMatch(/^20261203220648_/);
      const b = body(fn);
      const branch = b.slice(b.indexOf("v_job.latitude IS NULL OR v_job.longitude IS NULL"), b.indexOf("v_basis := 'no_job_coordinates'"));
      expect(branch, fn).toContain("v_verified := false");
      expect(branch, fn).not.toContain("v_verified := true");
    }
    const v = arrivalVerdictFromRpc({ arrival_recorded: true, verified: false, basis: "no_job_coordinates", poster_confirmation_required: true })!;
    const copy = arrivalVerdictMessage(v);
    expect(copy).toContain("Confirm they've arrived");
    expect(copy).not.toMatch(/location is confirmed|You can start working/);
    // The real verified case is unchanged (10-08 rule).
    expect(arrivalVerdictMessage({ ...v, basis: "gps_verified", verified: true })).toMatch(/You can start working/);
  });

  it("JOB-169: a direct job offer is on the email list under the Job offers switch", () => {
    expect(defs.get("jobs_notice_email_type")?.file).toMatch(/^20261203220649_/);
    const m = body("jobs_notice_email_type");
    expect(m).toMatch(/WHEN p_type = 'new_offers' AND p_title IN \('You got a direct job offer!'\) THEN 'new_offers'/);
    // The title is the one the sender writes, with that type.
    const sender = body("notify_helper_on_direct_offer");
    expect(sender).toContain("'You got a direct job offer!'");
    expect(sender).toContain("'new_offers'");
  });

  it("JOB-237: the confirm reminders, the Nudge, 'Job reposted', the T-12h alert and the start reminders are on the email list", () => {
    const m = body("jobs_notice_email_type");
    for (const title of ["Still on for tomorrow?", "Confirm you''ll be there", "Please confirm", "Job reposted", "Your Helpr hasn''t confirmed yet"]) {
      expect(m, title).toMatch(new RegExp(`p_type IN \\('job_update', 'job_updates', 'warning'\\) AND p_title IN \\([^)]*'${title.replace(/\?/g, "\\?")}'[^)]*\\) THEN 'job_updates'`));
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
