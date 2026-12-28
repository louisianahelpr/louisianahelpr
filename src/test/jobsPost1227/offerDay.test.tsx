// @mutate src/lib/offerDay.ts |   return said.get(job.id)?.day ?? windowBookedDay(job); |   return windowBookedDay(job);
// @mutate src/lib/cardHoldCapture.ts |   if (opts.knownHeld) {\n    const capture = await captureHeldCard(jobId, opts.offerDay); |   if (opts.knownHeld) {\n    const capture = await captureHeldCard(jobId);
// @mutate src/components/job-card/activityActions/useOfferHandlers.ts | { knownHeld: accept && heldCard(app), offerDay: shownDay } | { knownHeld: accept && heldCard(app) }
// @mutate supabase/functions/create-payment/index.ts | ? asHelpr.rpc("accept_direct_offer_on_day", { p_job_id: jobId, p_day: offerDay }) | ? asHelpr.rpc("respond_to_direct_offer", { p_job_id: jobId, p_accept: true })
// @mutate src/lib/offerDay.ts | clash: answer.clash === true | clash: false
/**
 * Review N2: a yes to an "any day this week" offer is a yes to the day on the card. The card shows the server's day (it
 * knows the Helpr's other jobs), that day goes with the tap and with the card charge, and another day is refused.
 * The server side: src/test/pglite/windowHiresAndEditNotices.pglite.mjs.
 */
import { readFileSync } from "node:fs";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ day: null as string | null, clash: false, error: null as unknown, invoked: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (fn: string) => ({ data: fn === "my_direct_offer_day" && server.day ? { day: server.day, clash: server.clash } : null, error: server.error }),
    functions: { invoke: async (_f: string, { body }: { body: unknown }) => { server.invoked.push(body); return { data: { state: "accepted", result: null }, error: null }; } },
  },
}));

import { OfferCommitNote } from "@/pages/jobs/appliedJobCard/OfferTermsLines";
import { rereadOfferDay, shownOfferDay } from "@/lib/offerDay";
import { withCardHoldCapture } from "@/lib/cardHoldCapture";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { blankComments } from "@/test/helpers/blankNonCode";

const NOW = new Date("2037-12-27T18:00:00Z"); // noon in Louisiana, Sunday
const JOB = { date_needed: "2037-12-27", date_window_end: "2038-01-02", start_time: null, recurrence_days: null, recurrence_weeks: null };

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); Object.assign(server, { day: null, clash: false, error: null, invoked: [] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the day on the offer", () => {
  it("is the server's, and is the day the tap sends", async () => {
    server.day = "2037-12-31"; // busy on the 29th and 30th
    render(<OfferCommitNote job={{ ...JOB, id: "a" }} />);
    await waitFor(() => expect(document.body.textContent).toContain("If you accept, you're booked for Thu, Dec 31."));
    expect(document.body.textContent).not.toMatch(/Any day/);
    expect(shownOfferDay({ ...JOB, id: "a" })).toBe("2037-12-31");
  });

  it("the server can't answer: the app's own rule stands in", async () => {
    server.error = { message: "offline" };
    render(<OfferCommitNote job={{ ...JOB, id: "b" }} />);
    expect(await screen.findByText(/you're booked for Tue, Dec 29\./)).toBeTruthy();
  });

  it("read again after a refusal, the card shows the new day", async () => {
    server.day = "2037-12-29";
    render(<OfferCommitNote job={{ ...JOB, id: "c" }} />);
    await waitFor(() => expect(document.body.textContent).toContain("Tue, Dec 29"));
    server.day = "2037-12-30";
    await act(() => rereadOfferDay("c"));
    expect(document.body.textContent).toContain("Wed, Dec 30");
  });

  it("review N7: a day they already have a job at that time is said before the yes, and can still be taken", async () => {
    Object.assign(server, { day: "2037-12-28", clash: true });
    render(<OfferCommitNote job={{ ...JOB, id: "e", start_time: "13:00" }} />);
    expect(await screen.findByText("You already have a job at that time (Mon, Dec 28, 1:00 PM). Accept only if you can do both.")).toBeTruthy();
    expect(document.body.textContent).toContain("you're booked for Mon, Dec 28, 1:00 PM");
    server.clash = false;
    await act(() => rereadOfferDay("e"));
    expect(document.body.textContent).not.toContain("already have a job");
    expect(esJobsHelpr["jh.offer.clash"]).toBe("Usted ya tiene un trabajo a esa hora ({when}). Acepte solo si puede hacer los dos.");
  });

  it("a one-day job has none to send", () => {
    expect(shownOfferDay({ ...JOB, id: "d", date_window_end: null })).toBeNull();
  });

  it("goes with the charge of a held card, first try or second", async () => {
    await withCardHoldCapture("j", async () => ({ error: null }), { knownHeld: true, offerDay: "2037-12-29" });
    await withCardHoldCapture("j", async () => ({ error: { message: "payment_not_captured" } }), { offerDay: "2037-12-29" });
    await withCardHoldCapture("j", async () => ({ error: null }), { knownHeld: true });
    expect(server.invoked).toEqual([
      { action: "capture_hold", jobId: "j", offerDay: "2037-12-29" },
      { action: "capture_hold", jobId: "j", offerDay: "2037-12-29" },
      { action: "capture_hold", jobId: "j" },
    ]);
  });

  it("the tap and the charge both ask for that day; the refusal is plain in both languages", () => {
    const tap = blankComments(readFileSync("src/components/job-card/activityActions/useOfferHandlers.ts", "utf8"));
    expect(tap).toContain("const shownDay = accept ? shownOfferDay(");
    expect(tap).toContain('supabase.rpc("accept_direct_offer_on_day", { p_job_id: app.job_id, p_day: shownDay })');
    expect(tap).toContain("{ knownHeld: accept && heldCard(app), offerDay: shownDay }");
    const pay = blankComments(readFileSync("supabase/functions/create-payment/index.ts", "utf8"));
    expect(pay).toContain('asHelpr.rpc("accept_direct_offer_on_day", { p_job_id: jobId, p_day: offerDay })');
    expect(enJobsHelpr["jh.offer.dayChanged"]).toBe("The day changed, please look again.");
    expect(esJobsHelpr["jh.offer.dayChanged"]).toBe("El día cambió, mire la oferta otra vez.");
  });
});
