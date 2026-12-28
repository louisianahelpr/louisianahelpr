// @mutate src/lib/offerDeadline.ts |     return !!start && start.getTime() >= now.getTime() + MOVE_NOTICE_MS; |     return !!start;
// @mutate src/components/job-card/activityFilters.ts |   if (hasDateWindow(j)) return jobIsOverdue({ ...j, date_needed: jobLastDay(j), date_window_end: null }); |
// @mutate src/lib/offerDeadline.ts |   const cutoff = jobOfferCutoff(jobLastDay(job), job?.start_time); |   const cutoff = jobStartDateTime(jobLastDay(job), job?.start_time ?? null);
// @mutate src/components/ResponseDeadlineDialog.tsx |     : postedJob && picksDay\n    ? { ...postedJob, date_needed: jobLastDay(postedJob), date_window_end: null }\n |
// @mutate src/lib/offerDeadline.ts | >= 24 * 3_600_000) | >= 0)
// @mutate src/components/ResponseDeadlineDialog.tsx |     : postedJob && day\n    ? { ...postedJob, date_needed: day, date_window_end: null } |     : postedJob && false\n    ? { ...postedJob, date_needed: day, date_window_end: null }
// @mutate src/components/ResponseDeadlineDialog.tsx | /^(couldn['’]t send\|no se pudo enviar)/i | /^(couldn't send\|no se pudo enviar)/i
/**
 * JPO-09: on an "any day this week" job the Hire sheet books a day the poster picks, the next one still ahead by default.
 * It used to open on the first day only, so once that day had gone nobody who applied could be hired.
 * JPO-28: a refusal that already says "Couldn't send" is said once.
 * JPO-18: Edit job promises a notice only for what is always told.
 *
 * The server side: src/test/pglite/windowHiresAndEditNotices.pglite.mjs.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ResponseDeadlineDialog } from "@/components/ResponseDeadlineDialog";
import { bookableDays, hiringClosed, windowBookedDay } from "@/lib/offerDeadline";
import { jobIsOverdue } from "@/components/job-card/activityFilters";
import type { Job } from "@/components/job-card/activityConstants";
import { derivePosterWait } from "@/components/job-card/jobStatusLine";
import { blankComments } from "@/test/helpers/blankNonCode";
import { applicantsToldLine } from "@/pages/posts/editJobParts";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

const NOW = new Date("2037-12-27T18:00:00Z"); // noon in Louisiana, Sunday
const WINDOW = { id: "j1", title: "Rake leaves", date_needed: "2037-12-26", date_window_end: "2038-01-01", start_time: "09:00", payment_status: "escrow" };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture ?? (() => false);
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("JPO-09: which days can still be booked", () => {
  it("every day of the window still ahead, and none that has gone", () => {
    expect(bookableDays(WINDOW, NOW)).toEqual(["2037-12-28", "2037-12-29", "2037-12-30", "2037-12-31", "2038-01-01"]);
  });
  it("today only with 2 hours' notice, or any time that day", () => {
    expect(bookableDays({ ...WINDOW, start_time: "13:00" }, NOW)[0]).toBe("2037-12-28");
    expect(bookableDays({ ...WINDOW, start_time: "15:00" }, NOW)[0]).toBe("2037-12-27");
    expect(bookableDays({ ...WINDOW, start_time: null }, NOW)[0]).toBe("2037-12-27");
  });
  it("a one-day job is its one day", () => {
    expect(bookableDays({ date_needed: "2037-12-30", date_window_end: null, start_time: "09:00" }, NOW)).toEqual(["2037-12-30"]);
  });
});

describe("JPO-09: the poster's card on the second day of the week", () => {
  const job = { ...WINDOW, status: "open", helper_id: null, expires_at: "2038-01-02T06:00:00Z" } as never as Job;
  it("still leads to the people who applied; it said 'Day passed' over Cancel alone", () => {
    expect(derivePosterWait(job, 2, NOW)).toBe("applicants");
    expect(jobIsOverdue({ ...job, date_window_end: null })).toBe(true);
    vi.setSystemTime(new Date("2038-01-03T18:00:00Z"));
    expect(derivePosterWait(job, 2, new Date())).toBe("overdue_unhired");
  });
});

describe("Review N4: when nobody can be hired any more", () => {
  const at = (over: object, now = NOW) => hiringClosed({ ...WINDOW, ...over }, now);
  it("an any-time day is open until it ends: one-day jobs and the last day of a week", () => {
    expect(at({ date_needed: "2037-12-27", date_window_end: null, start_time: null })).toBe(false); // noon, any time today
    expect(at({ date_window_end: "2037-12-27", start_time: null })).toBe(false);
    expect(at({ date_window_end: "2037-12-27", start_time: null }, new Date("2037-12-28T06:00:00Z"))).toBe(true); // midnight
  });
  it("a set hour closes it at that hour, on the last day", () => {
    expect(at({ date_needed: "2037-12-27", date_window_end: null })).toBe(true); // 9 AM has gone
    expect(at({ date_window_end: "2037-12-27" })).toBe(true);
    expect(at({})).toBe(false); // Jan 1 is ahead
  });
  it("with every hour gone the Hire sheet stands on the last day, never on the first", () => {
    render(<ResponseDeadlineDialog open helperName="Eli H." onConfirm={() => {}} onClose={() => {}} job={{ ...WINDOW, date_needed: "2037-12-24", date_window_end: "2037-12-27" }} />);
    expect(document.body.textContent).toMatch(/Dec 27/);
    expect(document.body.textContent).not.toMatch(/Dec 24/);
    expect(document.body.textContent).toMatch(/starts too soon/);
  });
  it("every control on the card and the job page asks this, Boost too", () => {
    for (const [file, call] of [["src/pages/posts/postedJobCard/steps/OpenStep.tsx", "hiringClosed(job)"], ["src/pages/posts/postedJobCard/posterFaceAction.ts", "hiringClosed(a.job)"], ["src/pages/jobs/jobPage/posterPageActions.tsx", "hiringClosed(job)"], ["src/pages/jobs/jobPage/JobPageParts.tsx", "hiringClosed(job)"], ["src/pages/jobs/jobPage/usePosterPageFlows.tsx", "&& hiringClosed(job))"]]) expect(blankComments(readFileSync(file, "utf8")), file).toContain(call);
  });
});

describe("JPO-09: the Hire sheet", () => {
  it("Review F1: it opens on the first day a full 24 hours off, else the nearest one that can be booked", () => {
    const at = (start_time: string | null, over = {}) => windowBookedDay({ ...WINDOW, start_time, ...over }, NOW);
    expect(at("12:00")).toBe("2037-12-28"); // noon to noon
    expect(at("11:59")).toBe("2037-12-29");
    expect(at("12:03", { date_needed: "2037-12-27" })).toBe("2037-12-28"); // not in 3 minutes
    expect(at(null)).toBe("2037-12-29"); // any time: the day's midnight counts, so tomorrow is under 24 h
    expect(at(null, { date_window_end: "2037-12-28" })).toBe("2037-12-28");
    expect(at(null, { date_window_end: "2037-12-27" })).toBe("2037-12-27");
    expect(at("09:00", { date_window_end: "2037-12-27" })).toBeNull(); // every day has gone
    expect(at("09:00", { date_needed: "2037-12-30", date_window_end: null })).toBeNull(); // a one-day job
  });

  it("opens on that day, not on the one that has gone, and sends it", async () => {
    const onConfirm = vi.fn(async () => {});
    render(<ResponseDeadlineDialog open helperName="Eli H." onConfirm={onConfirm} onClose={() => {}} job={WINDOW} />);
    expect(screen.getByText("Which day should they come?")).toBeTruthy();
    expect(screen.getByLabelText("Which day should they come?").textContent).toMatch(/Dec 29/);
    expect(document.body.textContent).not.toMatch(/starts too soon|Jan 1/); // the line above the picker says the picked day too
    expect(document.body.textContent).not.toMatch(/Dec 26/);
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(expect.any(Number), undefined, "2037-12-29"));
  });

  it("a one-day job asks nothing about the day", async () => {
    const onConfirm = vi.fn(async () => {});
    render(<ResponseDeadlineDialog open helperName="Eli H." onConfirm={onConfirm} onClose={() => {}} job={{ ...WINDOW, date_needed: "2037-12-30", date_window_end: null }} />);
    expect(screen.queryByText("Which day should they come?")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(expect.any(Number), undefined));
  });
});

describe("JPO-28: a refusal is said once", () => {
  it.each(["Couldn’t send the offer. Try again.", "Couldn't send the offer. Try again."])("%s", async (words) => {
    render(<ResponseDeadlineDialog open helperName="Eli H." onConfirm={async () => { throw new Error(words); }} onClose={() => {}} job={{ ...WINDOW, date_window_end: null, date_needed: "2037-12-30" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    const alert = await screen.findByRole("alert");
    expect((alert.textContent ?? "").match(/Couldn['’]t send/g)).toHaveLength(1);
  });
});

describe("JPO-18: what Edit job promises", () => {
  it("a new day, time or place is always told; a wording fix at most once an hour", () => {
    expect(applicantsToldLine(3)).toBe("3 people applied. We'll tell them what changed.");
    expect(applicantsToldLine(3, true)).toBe("3 people applied. We tell them about small fixes at most once an hour.");
    expect(applicantsToldLine(1, true)).toBe("1 person applied. We tell them about small fixes at most once an hour.");
  });
});
