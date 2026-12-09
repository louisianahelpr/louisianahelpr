/**
 * Job visits on the job page (owner 2026-12-09): what each side sees and what each button sends. The calls themselves
 * are the client lib's (src/lib/jobVisits.ts), stubbed here; the server's own rules are proved on real Postgres by
 * src/test/jobVisits1209/jobVisits.pglite.mjs.
 *
 * @mutate src/components/jobs/jobVisits/JobVisitPanel.tsx |             {visit.address && ( |             {true && (
 * @mutate src/components/jobs/jobVisits/JobVisitPanel.tsx | onClick={() => pick && void run("accept", () => answerJobVisit(visit.id, "accept", pick), | onClick={() => pick && void run("accept", () => answerJobVisit(visit.id, "accept"),
 * @mutate src/components/jobs/jobVisits/VisitTimesSheet.tsx |   const canAdd = max > 1 && !!current && !picked.includes(current) && picked.length < max - 1; |   const canAdd = max > 1 && !!current && !picked.includes(current);
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { JobVisit } from "@/lib/jobVisits";

const ME = "00000000-0000-4000-8000-0000000000a1";
const POSTER = "00000000-0000-4000-8000-0000000000b1";
const JOB = "00000000-0000-4000-8000-0000000000c1";

const lib = vi.hoisted(() => ({
  visits: [] as unknown[],
  calls: [] as { fn: string; args: unknown[] }[],
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/jobVisits", async (orig) => {
  const real = await orig<typeof import("@/lib/jobVisits")>();
  return {
    ...real,
    fetchJobVisits: async () => lib.visits,
    requestJobVisit: async (...args: unknown[]) => { lib.calls.push({ fn: "request", args }); },
    answerJobVisit: async (...args: unknown[]) => { lib.calls.push({ fn: "answer", args }); },
    cancelJobVisit: async (...args: unknown[]) => { lib.calls.push({ fn: "cancel", args }); },
  };
});

import JobVisitPanel from "@/components/jobs/jobVisits/JobVisitPanel";
import { VisitTimesSheet, pickedLabel } from "@/components/jobs/jobVisits/VisitTimesSheet";
import { ASK_TO_SEE_LABEL } from "@/lib/jobVisits";

const slot = (local: string, label: string) => ({ at: `${local.replace(" ", "T")}:00-06:00`, local, label });
const visit = (over: Partial<JobVisit>): JobVisit => ({
  id: "v1", job_id: JOB, helper_id: ME, helper_first: "Eli", poster_id: POSTER, poster_first: "Dana",
  slots: [slot("2026-12-11 15:00", "Fri 12/11 at 3 PM"), slot("2026-12-12 10:00", "Sat 12/12 at 10 AM")],
  note: "I want to measure first", status: "requested", suggested_at: null, suggested_label: null, visit_at: null,
  visit_label: null, cancelled_by: null, created_at: "2026-12-09T20:00:00Z", address: null, ...over,
});

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}
function renderPanel(side: "poster" | "helpr", userId = ME) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { qc, ...render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/jobs/${JOB}`]}>
        <Routes>
          <Route path="*" element={<><JobVisitPanel jobId={JOB} userId={userId} side={side} posterFirst="Dana" /><Where /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ) };
}

beforeEach(() => {
  lib.visits = [];
  lib.calls = [];
  // jsdom has no scrolling; the time wheel scrolls to its value on mount.
  Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;
});
afterEach(cleanup);

describe("job visits: the Helpr's side", () => {
  it("no visit yet: one 'Ask to see the job first' button", async () => {
    renderPanel("helpr");
    expect(await screen.findByRole("button", { name: ASK_TO_SEE_LABEL })).toBeTruthy();
    expect(ASK_TO_SEE_LABEL).toBe("Ask to see the job first");
  });

  it("asked: the times and who it waits on, never the address", async () => {
    lib.visits = [visit({})];
    renderPanel("helpr");
    expect(await screen.findByText("You asked to see the job")).toBeTruthy();
    expect(screen.getByText("Waiting on Dana to pick a time.")).toBeTruthy();
    expect(screen.getByText("Fri 12/11 at 3 PM")).toBeTruthy();
    expect(document.querySelector("[data-visit-address]")).toBeNull();
    expect(screen.queryByRole("button", { name: ASK_TO_SEE_LABEL })).toBeNull();
  });

  it("accepted: the day, the street address (a Maps link) and Message Dana", async () => {
    lib.visits = [visit({ status: "accepted", visit_at: "2026-12-11T21:00:00Z", visit_label: "Fri 12/11 at 3 PM", address: "123 Magnolia St, Lafayette" })];
    renderPanel("helpr");
    expect(await screen.findByText("Visit set: Fri 12/11 at 3 PM")).toBeTruthy();
    const link = screen.getByRole("link", { name: "123 Magnolia St, Lafayette" });
    expect(link.getAttribute("href")).toContain("Magnolia");
    fireEvent.click(screen.getByRole("button", { name: "Message Dana" }));
    expect(screen.getByTestId("where").textContent).toBe(`/messages?jobId=${JOB}&userId=${POSTER}`);
  });

  it("accepted but no address came back (job no longer open): no address line", async () => {
    lib.visits = [visit({ status: "accepted", visit_label: "Fri 12/11 at 3 PM", address: null })];
    renderPanel("helpr");
    await screen.findByText("Visit set: Fri 12/11 at 3 PM");
    expect(document.querySelector("[data-visit-address]")).toBeNull();
  });

  it("a suggested time: Accept time answers it (the primary on the right)", async () => {
    lib.visits = [visit({ status: "suggested", suggested_label: "Sun 12/13 at 9 AM" })];
    renderPanel("helpr");
    expect(await screen.findByText("Dana suggested a time")).toBeTruthy();
    const accept = screen.getByRole("button", { name: "Accept time" });
    const row = accept.parentElement!;
    expect(within(row).getAllByRole("button").map((b) => b.textContent)).toEqual(["Can't make it", "Accept time"]);
    fireEvent.click(accept);
    await waitFor(() => expect(lib.calls).toEqual([{ fn: "answer", args: ["v1", "accept"] }]));
  });

  it("declined: says so and offers to ask again", async () => {
    lib.visits = [visit({ status: "declined" })];
    renderPanel("helpr");
    expect(await screen.findByText("Dana can't do a visit. You can still apply or ask again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: ASK_TO_SEE_LABEL })).toBeTruthy();
  });
});

describe("job visits: the poster's side", () => {
  it("nothing live: no panel at all", async () => {
    lib.visits = [visit({ status: "cancelled" })];
    const { container, qc } = renderPanel("poster", POSTER);
    // Wait for the DATA (the first paint is already empty: waitForEmptyIsVacuous), then assert the absence.
    await waitFor(() => {
      const reads = qc.getQueryCache().getAll();
      expect(reads.length).toBe(1);
      expect(reads[0].state.status).toBe("success");
      expect(reads[0].state.data).toEqual(lib.visits);
    });
    expect(container.querySelector("[data-job-visits]")).toBeNull();
  });

  it("a request: the Helpr's note and times; Accept sends the picked time", async () => {
    lib.visits = [visit({})];
    renderPanel("poster", POSTER);
    expect(await screen.findByText("Eli wants to see the job")).toBeTruthy();
    expect(screen.getByText('"I want to measure first"')).toBeTruthy();
    const accept = screen.getByRole("button", { name: "Accept" });
    expect((accept as HTMLButtonElement).disabled).toBe(true); // two times: pick one first
    fireEvent.click(screen.getByText("Sat 12/12 at 10 AM"));
    expect((accept as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(accept);
    await waitFor(() => expect(lib.calls).toEqual([{ fn: "answer", args: ["v1", "accept", "2026-12-12 10:00"] }]));
  });

  it("a request: Say no to a visit declines it", async () => {
    lib.visits = [visit({})];
    renderPanel("poster", POSTER);
    fireEvent.click(await screen.findByRole("button", { name: "Say no to a visit" }));
    await waitFor(() => expect(lib.calls).toEqual([{ fn: "answer", args: ["v1", "decline"] }]));
  });

  it("accepted: the day and Message Eli opens the chat with Eli about this job", async () => {
    lib.visits = [visit({ status: "accepted", visit_label: "Fri 12/11 at 3 PM" })];
    renderPanel("poster", POSTER);
    expect(await screen.findByText("Eli comes to see the job")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Message Eli" }));
    expect(screen.getByTestId("where").textContent).toBe(`/messages?jobId=${JOB}&userId=${ME}`);
  });

  it("accepted: Cancel visit asks first, then cancels", async () => {
    lib.visits = [visit({ status: "accepted", visit_label: "Fri 12/11 at 3 PM" })];
    renderPanel("poster", POSTER);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel visit" }));
    expect(lib.calls).toEqual([]);
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel visit" }));
    await waitFor(() => expect(lib.calls).toEqual([{ fn: "cancel", args: ["v1"] }]));
  });
});

describe("the times sheet", () => {
  const TODAY = new Date(2026, 11, 9, 9, 0); // Wed Dec 9, 9 AM

  it("up to 3 times, then no 'Add another time'; Send sends them all", async () => {
    const sent: string[][] = [];
    render(
      <VisitTimesSheet open onOpenChange={() => {}} title="Ask to see the job" intro="x" max={3} withNote sendLabel="Send to Dana"
        today={TODAY} onSend={async (slots) => { sent.push(slots); }} />,
    );
    const send = screen.getByRole("button", { name: "Send to Dana" });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    const days = within(screen.getByRole("radiogroup", { name: "Day for the visit" })).getAllByRole("radio");
    fireEvent.click(days[1]);
    fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
    fireEvent.click(days[2]);
    fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
    fireEvent.click(days[3]);
    expect(screen.getByText("Times you can come (3 of 3)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add another time" })).toBeNull();
    fireEvent.click(send);
    await waitFor(() => expect(sent).toEqual([["2026-12-10 10:00", "2026-12-11 10:00", "2026-12-12 10:00"]]));
  });

  it("a refusal stays in the sheet, in plain words", async () => {
    render(
      <VisitTimesSheet open onOpenChange={() => {}} title="Suggest a time" intro="x" max={1} withNote={false} sendLabel="Send"
        today={TODAY} onSend={async () => { throw new Error("Pick a time at least an hour from now."); }} />,
    );
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Day for the visit" })).getAllByRole("radio")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Pick a time at least an hour from now.");
  });

  it("labels a picked time the way the app writes job times", () => {
    expect(pickedLabel("2026-12-10 15:30")).toMatch(/ at 3:30 PM$/);
    expect(pickedLabel("2026-12-10 00:05")).toMatch(/ at 12:05 AM$/);
  });
});
