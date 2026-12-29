/**
 * A3-32 (audit 11-01): THE POSTER'S CREW LINE NAMES THE NEXT STEP.
 *
 * The poster of a crew read "Your crew is booked. Each Helpr's step is under Your crew" 29 minutes before the start
 * with a member unconfirmed, "Waiting on your crew to finish" while a member's Confirm work sat on them, and "approve
 * your Helpr's work" (singular) at the end. crewPosterStep reads the roster in the order the poster acts; the page
 * passes it as the tracker's step (JobPage.test.tsx "a crew job"), and a crew's approval is plural (jobNextStep).
 *
 * @mutate src/components/tracker/crewPosterStep.ts |   if (arrived) return { who: "you", text: wordInLang("jl.crewConfirmArrived", `Confirm ${first(arrived)} arrived`, { name: first(arrived) }) }; |
 * @mutate src/components/tracker/crewPosterStep.ts |   const done = hired.find((r) => r.helper_completed_at && !r.poster_confirmed_completion_at); |   const done = hired.find((r) => r.helper_completed_at);
 * @mutate src/components/tracker/crewPosterStep.ts |   if (unconfirmed && start && now < start.getTime()) { |   if (unconfirmed) {
 * @mutate src/components/tracker/crewPosterStep.ts |   const hired = (roster ?? []).filter((r) => r.status === "accepted"); |   const hired = roster ?? [];
 * @mutate src/components/tracker/jobNextStep.ts | text: o.crew ? t("ns.approveCrew") : other ? | text: other ?
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | approveLeft, crew: job.is_group_job === true }); | approveLeft });
 * @mutate src/pages/jobs/jobPage/usePosterPageFlows.tsx |     crewNames: job.is_group_job ? helperNames : undefined, |     crewNames: undefined,
 */
import { describe, it, expect, onTestFinished, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { crewPosterStep, type CrewRosterRow } from "@/components/tracker/crewPosterStep";
import { jobProgress } from "@/components/tracker/jobProgressState";
import { withCrewProgress } from "@/lib/crewProgress";
import { jobNextStep } from "@/components/tracker/jobNextStep";
import type { JobProgressState } from "@/components/tracker/jobProgressState";

const YUSEF = "11111111-1111-1111-1111-111111111111";
const MARCUS = "22222222-2222-2222-2222-222222222222";
const names = { [YUSEF]: "Yusef H.", [MARCUS]: "Marcus T." };
const m = (id: string, over: Partial<CrewRosterRow> = {}): CrewRosterRow => ({
  helper_id: id, status: "accepted", helper_confirmed_at: "t", helper_arrived_at: null, poster_confirmed_arrival_at: null,
  helper_completed_at: null, poster_confirmed_completion_at: null, ...over,
});
// Thu 2037-10-22 9:00 AM Louisiana (14:00Z); "now" is 29 minutes before it.
const job = { date_needed: "2037-10-22", start_time: "09:00" };
const BEFORE = Date.parse("2037-10-22T13:31:00Z");
const AFTER = Date.parse("2037-10-22T15:00:00Z");

describe("A3-32: the crew's next step, from the roster", () => {
  it("before the start: waiting on the member who hasn't confirmed, by the start", () => {
    expect(crewPosterStep([m(YUSEF), m(MARCUS, { helper_confirmed_at: null })], names, job, BEFORE)).toEqual({
      who: "them", text: "Waiting on Marcus to confirm their spot", by: "by Thu 9:00 AM",
    });
    // Past the start that wait is over; once someone has left, the tracker keeps its own words.
    expect(crewPosterStep([m(YUSEF, { helper_on_the_way_at: "t" }), m(MARCUS, { helper_confirmed_at: null })], names, job, AFTER)).toBeNull();
  });

  // JWO-10 (jobs audit 12-27): the start passed, nobody had left, and the bar ticked On the way and Arrived.
  // @mutate src/components/tracker/crewPosterStep.ts |   if (!setOut && job.start_time && start && now >= start.getTime()) { |   if (false) {
  it("JWO-10: the start passed and nobody has left: message them, then report from 30 minutes", () => {
    const crew = [m(YUSEF), m(MARCUS)];
    expect(crewPosterStep(crew, names, job, Date.parse("2037-10-22T14:10:00Z"))).toEqual({
      who: "you", text: "Message your crew. Nobody has said they're on the way", by: "you can report a no-show from Thu 9:30 AM",
    });
    expect(crewPosterStep(crew, names, job, AFTER)).toEqual({
      who: "you", text: "Message your crew, or report who didn't come", by: "nobody has said they're on the way",
    });
    expect(crewPosterStep(crew, names, { ...job, start_time: null }, AFTER)).toBeNull();
  });

  // @mutate src/components/tracker/crewPosterStep.ts |   if (job.status === "disputed" \|\| job.has_active_dispute) return null; |
  it("W-CREWDISP: with a problem reported there is nothing to confirm, so the tracker's dispute line stands", () => {
    const done = [m(YUSEF, { helper_arrived_at: "t", poster_confirmed_arrival_at: "t", helper_completed_at: "t" }), m(MARCUS)];
    expect(crewPosterStep(done, names, { ...job, status: "in_progress" }, AFTER)?.text).toBe("Confirm Yusef's work");
    expect(crewPosterStep(done, names, { ...job, status: "disputed" }, AFTER)).toBeNull();
    expect(crewPosterStep(done, names, { ...job, status: "in_progress", has_active_dispute: true }, AFTER)).toBeNull();
  });

  // @mutate src/components/tracker/jobStepFromWait.ts |   crew_overdue: CREW_OVERDUE, |   crew_overdue: OVERDUE_AT(6),
  it("W-CREWTICK: past the day the bar stops where the roster stopped, never ticking a step nobody took", () => {
    const now = AFTER + 3 * 86_400_000;
    vi.useFakeTimers({ toFake: ["Date"], now });
    onTestFinished(() => { vi.useRealTimers(); });
    const stageOf = (crew: CrewRosterRow[] | null) => {
      const row = { id: "j", is_group_job: true, status: "in_progress", payment_status: "escrow", helper_id: null, ...job };
      return jobProgress(withCrewProgress(row, crew) as never, { viewer: "poster", now: new Date(now) });
    };
    // Steps: 4 On the way, 5 Arrived, 6 Working; the current step is not ticked.
    const cases: [CrewRosterRow[] | null, number][] = [
      [[m(YUSEF)], 4], [[m(YUSEF, { helper_confirmed_at: null })], 1],
      [[m(YUSEF, { helper_on_the_way_at: "t" }), m(MARCUS)], 5], [[m(YUSEF, { helper_arrived_at: "t" })], 6], [null, 6],
    ];
    for (const [crew, stage] of cases) expect(stageOf(crew), JSON.stringify(crew)).toMatchObject({ stage, tone: "problem" });
  });

  it("under way: a member waiting on the poster's arrival confirm comes first, then a member's work", () => {
    const arrived = m(YUSEF, { helper_arrived_at: "t" });
    const done = m(MARCUS, { helper_arrived_at: "t", poster_confirmed_arrival_at: "t", helper_completed_at: "t" });
    expect(crewPosterStep([done, arrived], names, job, AFTER)).toEqual({ who: "you", text: "Confirm Yusef arrived" });
    expect(crewPosterStep([done, m(YUSEF)], names, job, AFTER)).toEqual({ who: "you", text: "Confirm Marcus's work" });
    // Work confirmed: nothing of the poster's left on that member.
    expect(crewPosterStep([{ ...done, poster_confirmed_completion_at: "t" }, m(YUSEF, { helper_on_the_way_at: "t" })], names, job, AFTER)).toBeNull();
  });

  it("only hired members count, and an empty roster says nothing", () => {
    expect(crewPosterStep([m(MARCUS, { status: "pending", helper_confirmed_at: null })], names, job, BEFORE)).toBeNull();
    expect(crewPosterStep([], names, job, BEFORE)).toBeNull();
    expect(crewPosterStep(undefined, names, job, BEFORE)).toBeNull();
  });

  it("a crew's approval is plural; a one-Helpr job keeps the name", () => {
    const p = { stage: 7, waitingOnYou: true, tone: "progress", word: "Done", next: "x", held: false } as unknown as JobProgressState;
    expect(jobNextStep(p, { side: "poster", crew: true })?.text).toBe("Approve your crew's work");
    expect(jobNextStep(p, { side: "poster", otherFirst: "Yusef" })?.text).toBe("Approve Yusef's work");
  });

  it("the page wires it: the tracker reads the crew flag, and the flows hand the roster's names", () => {
    const parts = readFileSync(resolve(__dirname, "../pages/jobs/jobPage/JobPageParts.tsx"), "utf8");
    expect(parts).toMatch(/approveLeft, crew: job\.is_group_job === true \}\)/);
    const flows = readFileSync(resolve(__dirname, "../pages/jobs/jobPage/usePosterPageFlows.tsx"), "utf8");
    expect(flows).toMatch(/crewNames: job\.is_group_job \? helperNames : undefined,/);
  });
});
