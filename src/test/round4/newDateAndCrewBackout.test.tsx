/**
 * JOB-417 and JOB-505 (owner 2026-12-22): after a no-show or a back-out past the start the poster has 24 hours to pick
 * a new date, and every screen says until when; a crew member can leave until 2 hours before the start.
 * Server halves: src/test/pglite/newDateAndCrewBackout.pglite.mjs and src/test/edge/auto-expire-jobs-cancel-email.test.ts.
 *
 * @mutate supabase/functions/_shared/noShowGrace.ts | PICK_NEW_DATE_HOURS = 24 | PICK_NEW_DATE_HOURS = 2
 * @mutate src/components/job-card/BackoutBanner.tsx | if (fullRefund && newDateLine) return newDateLine; |
 * @mutate src/lib/crewLifecycle.ts | new Date(start.getTime() - ON_MY_WAY_LEAD_MS) : null; | start : null;
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx | (confirmedMember ? !backoutClosesAt \|\| Date.now() < backoutClosesAt.getTime() : !startPassed) | !startPassed
 * @mutate src/pages/jobs/appliedJobCard/helperCancelCopy.ts | job.start_time \|\| "23:59" | job.start_time
 */
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pickNewDateByLabel, pickNewDateLine } from "@/lib/pickNewDate";
import { backoutMoneyLine } from "@/components/job-card/BackoutBanner";
import { noShowRefundLine } from "@/components/job-card/NoShowDialog";
import { crewBackoutClosesAt, crewBackoutNote } from "@/lib/crewLifecycle";
import { helperCancelDescription } from "@/pages/jobs/appliedJobCard/helperCancelCopy";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const REPORTED = "2032-12-22T21:15:00.000Z"; // 3:15 PM in Louisiana
const at = (iso: string) => Date.parse(iso);
const job = { no_show_reported_at: REPORTED, parent_job_id: null };
const spanish = async () => { act(() => setLang("es")); await ensureLangLoaded(); };
afterEach(() => __resetLangForTests());

describe("JOB-417: 24 hours to pick a new date", () => {
  it("names the moment, and stops at it", () => {
    expect(pickNewDateByLabel(job, at("2032-12-23T21:14:00Z"))).toBe("Thu, Dec 23 at 3:15 PM");
    expect(pickNewDateByLabel(job, at("2032-12-23T21:15:00Z"))).toBeNull();
    expect(pickNewDateByLabel({ ...job, parent_job_id: "series" }, at("2032-12-22T22:00:00Z"))).toBeNull();
    expect(pickNewDateByLabel({ no_show_reported_at: null }, at("2032-12-22T22:00:00Z"))).toBeNull();
  });
  it("is the banner's money line while it runs", () => {
    const line = pickNewDateLine(job, at("2032-12-22T22:00:00Z"));
    expect(backoutMoneyLine("helper_cancelled", true, true, line)).toBe(
      "Pick a new date by Thu, Dec 23 at 3:15 PM, or the job is cancelled and you get every cent back, fees included.");
    expect(backoutMoneyLine("helper_cancelled", true, false, null)).not.toMatch(/Pick a new date by/);
  });
  it("is in the no-show sheet for a one-time job only", () => {
    expect(noShowRefundLine(5000)).toBe("If you don't pick a new date within 24 hours, you get a full refund of $50.");
    expect(noShowRefundLine(5000, true)).toBe("This visit closes when the day is over, and you get a full refund of $50 for it.");
  });
  it("reads in Spanish", async () => {
    await spanish();
    expect(pickNewDateLine(job, at("2032-12-22T22:00:00Z"))).toMatch(/^Elija una nueva fecha antes del .*23.* a las 3:15/);
    expect(noShowRefundLine(null)).toBe("Si no elige una nueva fecha en 24 horas, recibe un reembolso completo.");
  });
});

describe("a late back-out after the start", () => {
  const booked = { title: "Mow", date_needed: "2032-12-22", start_time: "09:00:00" };
  it("tells the Helpr what the poster can do next", () => {
    expect(helperCancelDescription(booked, new Date("2032-12-22T14:00:00Z"))).toMatch(/reopens for other Helprs right away/);
    expect(helperCancelDescription(booked, new Date("2032-12-22T16:00:00Z"))).toMatch(/can pick a new date/);
    // No start time: the server reads the whole day as time left.
    expect(helperCancelDescription({ ...booked, start_time: null }, new Date("2032-12-22T16:00:00Z"))).toMatch(/reopens/);
  });
  it("keeps Cancel job on the card and the job page after the start", () => {
    const src = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
    expect(src("src/pages/jobs/jobPage/useHelprPageExits.tsx")).toContain("const canCancel = !job.helper_on_the_way_at;");
    expect(src("src/pages/jobs/appliedJobCard/ConfirmedSection.tsx")).toMatch(/\]\),\s*<JobActionChip\s*key="cancel"/);
  });
});

describe("JOB-505: leaving a crew closes 2 hours before the start", () => {
  const crew = { date_needed: "2032-12-22", start_time: "15:00:00" };
  it("closes at start minus 2 hours, and says so before and after", () => {
    expect(crewBackoutClosesAt(crew)?.toISOString()).toBe("2032-12-22T19:00:00.000Z");
    expect(crewBackoutNote(crew, at("2032-12-22T18:59:00Z"))).toBe("You can leave this crew until Wed, Dec 22 at 1:00 PM.");
    expect(crewBackoutNote(crew, at("2032-12-22T19:00:00Z"))).toMatch(/^Less than 2 hours to the start/);
  });
  it("the card's Leave crew reads the same moment, and the server's refusal has words", () => {
    const src = readFileSync(resolve(process.cwd(), "src/pages/jobs/appliedJobCard/CrewMemberSection.tsx"), "utf8");
    expect(src.length).toBeGreaterThan(15000);
    expect(src).toContain("(confirmedMember ? !backoutClosesAt || Date.now() < backoutClosesAt.getTime() : !startPassed)");
    expect(rpcErrorMessage("helper_cancel_booking", { message: "crew_backout_closed" } as never)).toMatch(/^Less than 2 hours to the start/);
  });
  it("reads in Spanish", async () => {
    await spanish();
    expect(crewBackoutNote(crew, at("2032-12-22T18:00:00Z"))).toMatch(/^Puede dejar este equipo hasta el /);
  });
});

describe("the server's notices have Spanish", () => {
  const by = "Pick a new date by Wed, Dec 23 at 3:15 PM, or the job is cancelled and you get every cent back, fees included.";
  it.each([
    `You reported a no-show on "Mow the lawn". ${by}`,
    `Your Helpr can't make "Mow the lawn", and the start time has passed. ${by}`,
    `Your Helpr had to drop "Mow the lawn": My truck broke down. They never started, and the start time has passed. ${by}`,
    '"Move a couch" starts soon with the 2 of 3 Helprs who accepted. You can still hire for an open spot until 15 minutes before the start. You only pay for the Helprs who work it. Most of an empty spot\'s share comes back to your card after the job.',
    '"Move a couch" is starting with the 2 of 3 Helprs who accepted. You only pay for the Helprs who work it. Most of an empty spot\'s share comes back to your card after the job.',
    "Pick a new date",
    "Your crew is starting",
  ])("%s", (english) => {
    const es = noticeInSpanish(english);
    expect(es).toBeTruthy();
    expect(es).not.toBe(english);
    expect(es).not.toMatch(/Pick|Helpr can't/);
  });
});
