/**
 * A3-33 (audit 11-01): A CREW MEMBER'S JOB PAGE SAYS THEIR OWN STEP.
 *
 * The member's page read only "confirmed" off the job row: checked in and waiting on the poster it said "You're on
 * the crew. Your spot is confirmed · Job time has arrived", and with the work already confirmed "With Dana for
 * approval", since the slot read never selected poster_confirmed_completion_at. crewMemberLine reads the member's
 * own row through crewMemberStep; the page passes it as the tracker's step (JobPage.test.tsx "A3-33").
 *
 * @mutate src/components/tracker/crewMemberLine.ts |       return { who: "them", text: wordInLang("jl.crewWaitArrived", `Waiting on ${poster} to confirm you arrived`, { name: poster }) }; |       return null;
 * @mutate src/components/tracker/crewMemberLine.ts |       return slot.poster_confirmed_completion_at |       return false
 * @mutate src/components/tracker/crewMemberLine.ts |       return { who: "you", text: wordInLang("jl.crewFinish", "Mark your part done when you finish") }; |       return null;
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx | wordInLang("jw.crewDoneWait", "Your part is done. The person who posted this job confirms your work next."), | wordInLang("jw.crewDoneWait", "Your part is done. The job is finished once every crew member marks theirs."),
 * @mutate src/lib/crewLifecycle.ts | proof_before_urls, proof_after_urls, poster_confirmed_completion_at, response_deadline"; | proof_before_urls, proof_after_urls, response_deadline";
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { crewMemberLine } from "@/components/tracker/crewMemberLine";
import { CREW_SLOT_COLUMNS } from "@/lib/crewLifecycle";
import { enJobLines } from "@/lib/i18n/enJobLines";
import { esJobLines } from "@/lib/i18n/esJobLines";

const s = (over: Record<string, string | null> = {}) => ({
  helper_confirmed_at: "t", helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null,
  helper_completed_at: null, poster_confirmed_completion_at: null, ...over,
});

describe("A3-33: the member's own step", () => {
  it("each step of their own row, in the page's words", () => {
    expect(crewMemberLine(s({ helper_confirmed_at: null }), "accepted", "Dana")).toBeNull();
    expect(crewMemberLine(s(), "open", "Dana")?.text).toBe("You're on the crew. Waiting for the rest of the crew to be hired");
    expect(crewMemberLine(s(), "accepted", "Dana")).toEqual({ who: "you", text: "Tap I'm on my way when you leave" });
    expect(crewMemberLine(s({ helper_on_the_way_at: "t" }), "accepted", "Dana")).toEqual({ who: "you", text: "Tap I've arrived when you get there" });
    expect(crewMemberLine(s({ helper_on_the_way_at: "t", helper_arrived_at: "t" }), "in_progress", "Dana")).toEqual({ who: "them", text: "Waiting on Dana to confirm you arrived" });
    expect(crewMemberLine(s({ helper_arrived_at: "t", poster_confirmed_arrival_at: "t" }), "in_progress", "Dana")).toEqual({ who: "you", text: "Mark your part done when you finish" });
    expect(crewMemberLine(s({ helper_arrived_at: "t", poster_confirmed_arrival_at: "t", helper_completed_at: "t" }), "in_progress", "Dana"))
      .toEqual({ who: "them", text: "You marked your part done. Waiting on Dana to confirm your work" });
    expect(crewMemberLine(s({ helper_arrived_at: "t", poster_confirmed_arrival_at: "t", helper_completed_at: "t", poster_confirmed_completion_at: "t" }), "in_progress", "Dana"))
      .toEqual({ who: "info", text: "Dana confirmed your work" });
    expect(crewMemberLine(null, "in_progress", "Dana")).toBeNull();
  });

  // @mutate src/components/tracker/crewMemberLine.ts |       return slot.response_deadline && Date.parse(slot.response_deadline) > Date.now() |       return false
  it("W-CREWOFFERPAGE: an offered spot says by when; past it, or with none, the tracker's own line stands", () => {
    const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    const offered = (deadline: string | null) => crewMemberLine(s({ helper_confirmed_at: null, response_deadline: deadline }), "accepted", "Dana");
    expect(offered(at(20))).toMatchObject({ who: "you", text: "Accept your spot on the crew", by: expect.stringMatching(/^by \w{3} \d{1,2}:\d{2} [AP]M$/) });
    expect(offered(at(-1))).toBeNull();
    expect(offered(null)).toBeNull();
  });

  // @mutate src/components/tracker/crewMemberLine.ts |     if (report?.aboutMe && !report.answered) { |     if (false) {
  // @mutate src/components/tracker/crewMemberLine.ts |   if (jobStatus === "disputed") { |   if (false) {
  it("W-CREWDISP: an open report says whose move it is and that the pay is on hold, never 'waiting to confirm your work'", () => {
    const done = s({ helper_arrived_at: "t", poster_confirmed_arrival_at: "t", helper_completed_at: "t" });
    const about = crewMemberLine(done, "disputed", "Dana", false, { aboutMe: true, answered: false });
    expect(about).toMatchObject({ who: "you", text: "Answer the report about your part" });
    expect(about?.body).toMatch(/Pay is on hold/);
    // Answered, or about someone else with their own part done: the tracker's own dispute line.
    expect(crewMemberLine(done, "disputed", "Dana", false, { aboutMe: true, answered: true })).toBeNull();
    expect(crewMemberLine(done, "disputed", "Dana", false, { aboutMe: false, answered: false })).toBeNull();
    // @mutate src/components/tracker/crewMemberLine.ts |     if (!slot.helper_confirmed_at) return null;\n |
    const deadline = new Date(Date.now() + 72_000_000).toISOString();
    expect(crewMemberLine(s({ helper_confirmed_at: null, response_deadline: deadline }), "disputed", "Dana", false, null)).toBeNull();
    // Still at work: their own step stays, and says the pay is on hold.
    const working = crewMemberLine(s(), "disputed", "Dana", false, null);
    expect(working).toMatchObject({ who: "you", text: "Tap I'm on my way when you leave" });
    expect(working?.body).toMatch(/You can still finish your part\. Pay is on hold/);
  });

  // W-ESCREW: every line both crew readers can say is in the Spanish dictionary, read off their own source.
  it("every crew line has its Spanish, with the same blanks", () => {
    let n = 0;
    for (const f of ["crewMemberLine.ts", "crewPosterStep.ts"]) {
      const src = blankComments(readFileSync(resolve(__dirname, "../components/tracker", f), "utf8"));
      for (const [, body] of src.matchAll(/(?:text|by|body):\s*([^\n]*)/g)) expect(body, f).not.toMatch(/^["`]/);
      for (const [, key] of src.matchAll(/wordInLang\("(jl\.[A-Za-z]+)"/g)) {
        n++;
        const [en, es] = [enJobLines[key as keyof typeof enJobLines], esJobLines[key as keyof typeof esJobLines]];
        expect(en, key).toBeTruthy();
        expect(es, key).toBeTruthy();
        expect(es, key).not.toBe(en);
        expect([...es.matchAll(/\{\w+\}/g)].map(String).sort(), key).toEqual([...en.matchAll(/\{\w+\}/g)].map(String).sort());
      }
    }
    expect(n).toBeGreaterThan(22);
  });

  it("the slot read selects the poster's work confirm, so the member can see it", () => {
    expect(CREW_SLOT_COLUMNS.split(",").map((c) => c.trim())).toContain("poster_confirmed_completion_at");
  });

  it("the member's card no longer says the job finishes when every member marks theirs (per-member pay, JOBS-3)", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../pages/jobs/appliedJobCard/CrewMemberSection.tsx"), "utf8"));
    expect(src).not.toContain("once every crew member marks theirs");
    expect(src).toContain('wordInLang("jw.crewDoneWait", "Your part is done. The person who posted this job confirms your work next.")');
    expect(src).toContain("Your work is confirmed. Your pay goes out on its own.");
  });
});
