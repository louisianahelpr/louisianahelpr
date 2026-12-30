/**
 * JWO-23 (audit 2026-12-27, high): the poster of a crew job was told to report a problem within 24 hours or a Helpr's
 * part is approved and paid on its own, and had no button for it until the last member finished. The server half (who
 * may report, that the report names them, and that it holds the pay) is src/test/pglite/reportOneCrewMember.pglite.mjs.
 *
 * @mutate src/components/GroupJobHelpers.tsx | {workConfirmable(h) && h.helper_id && <CrewProblem | {false && h.helper_id && <CrewProblem
 * @mutate src/components/GroupJobHelpers.tsx | {notHereReportable(h) && h.helper_id && | {false && h.helper_id &&
 * @mutate src/components/GroupJobHelpers.tsx |     arrivalConfirmable(h) && h.status === "accepted" && jobStatus === "in_progress" && noShowReportOpen(dateNeeded, startTime); |     arrivalConfirmable(h) && h.status === "accepted" && jobStatus === "in_progress";
 * @mutate src/components/DisputeDialog.tsx | useState(crewMember?.notHere ? "no_show" : "") | useState("")
 * @mutate src/components/DisputeDialog.tsx |     if (crewMember) {\n      const res |     if (false) {\n      const res
 * @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx |         crewReportable ? ( |         false ? (
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), auth: { getUser: vi.fn(async () => ({ data: { user: { id: "poster" } } })) } },
}));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn(), hapticLight: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn() }));

const { GroupJobHelpers } = await import("@/components/GroupJobHelpers");
const { crewConfirmByNote } = await import("@/lib/crewLifecycle");
const { supabase } = await import("@/integrations/supabase/client");
const { toast } = await import("sonner");
const rpc = supabase.rpc as unknown as ReturnType<typeof vi.fn>;
const NAME = "Something's not right with Hallie's work";

const member = (over: Record<string, unknown> = {}) => ({
  id: "s1", helper_id: "m1", status: "accepted", helperName: "Hallie",
  helper_confirmed_at: "2032-10-29T12:00:00Z", helper_on_the_way_at: "2032-10-30T13:00:00Z", helper_arrived_at: "2032-10-30T14:00:00Z",
  poster_confirmed_arrival_at: "2032-10-30T14:05:00Z", helper_completed_at: "2032-10-30T17:00:00Z", poster_confirmed_completion_at: null, ...over,
});
const working = member({ id: "s2", helper_id: "m2", helperName: "Eli", helper_completed_at: null });
const roster = (h: Record<string, unknown> = {}, props: { isOwner?: boolean; onMessage?: () => void; jobStatus?: string } = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <GroupJobHelpers jobId="j" helpersNeeded={2} isOwner={props.isOwner ?? true} jobStatus={props.jobStatus ?? "in_progress"} onMessage={props.onMessage}
        initialHelpers={[member(h), working]} dateNeeded="2032-10-30" startTime="09:00" />
    </QueryClientProvider>,
  );

beforeEach(() => { rpc.mockReset(); rpc.mockResolvedValue({ data: null, error: null }); });

const fileIt = async () => {
  fireEvent.click(screen.getByRole("button", { name: NAME }));
  fireEvent.click(await screen.findByRole("radio", { name: /poor quality work/i }));
  fireEvent.change(screen.getByLabelText(/tell us a little more/i), { target: { value: "The gutters are still full." } });
  fireEvent.click(screen.getByRole("button", { name: /open dispute/i }));
};
const calls = (name: string) => rpc.mock.calls.filter((c: unknown[]) => c[0] === name).map((c: unknown[]) => c[1]);

describe("a poster can report one crew member's finished part while the rest still work", () => {
  it.each([["the job page", () => undefined], ["the card in Posted", undefined]])("the button is under their row on %s, and only theirs", (_w, onMessage) => {
    roster({}, { onMessage });
    expect(screen.getByRole("button", { name: NAME })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Something's not right with Eli's work" })).toBeNull();
  });
  it.each([
    ["to anyone but the poster", {}, { isOwner: false }],
    ["once their part is confirmed", { poster_confirmed_completion_at: "2032-10-30T18:00:00Z" }, {}],
    ["on a job already on hold", {}, { jobStatus: "disputed" }],
  ])("it is not shown %s", (_w, h, props) => {
    roster(h, props);
    expect(screen.queryByRole("button", { name: NAME })).toBeNull();
  });

  it("it says the crew's pay stays on hold, and files the report about THAT Helpr", async () => {
    rpc.mockImplementation(async (name: string) => ({ data: name === "rpc_report_crew_member_problem" ? "d1" : null, error: null }));
    roster();
    await fileIt();
    expect(document.body.textContent).toContain("Only Hallie and our team read it. The others can finish their parts, and your whole crew's pay stays on hold");
    await waitFor(() => expect(calls("rpc_report_crew_member_problem")).toEqual([
      { _job_id: "j", _member_id: "m1", _reason: "Poor quality work: The gutters are still full.", _evidence_urls: [] },
    ]));
    expect(calls("rpc_open_dispute")).toEqual([]);
  });

  it("before the new call is deployed nothing is filed: the ordinary report is read by the whole crew, name and all", async () => {
    rpc.mockImplementation(async (name: string) => name === "rpc_report_crew_member_problem"
      ? { data: null, error: { code: "PGRST202", message: "Could not find the function public.rpc_report_crew_member_problem in the schema cache", hint: null } }
      : { data: "d1", error: null });
    roster();
    await fileIt();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Reporting one Helpr's part isn't ready yet. Try again in a few minutes."));
    expect(calls("rpc_open_dispute")).toEqual([]);
  });

  it("a refusal is not retried as a report on the whole job", async () => {
    rpc.mockImplementation(async (name: string) => name === "rpc_report_crew_member_problem"
      ? { data: null, error: { code: "P0001", message: "already_approved" } } : { data: null, error: null });
    roster();
    await fileIt();
    await waitFor(() => expect(calls("rpc_report_crew_member_problem")).toHaveLength(1));
    expect(calls("rpc_open_dispute")).toEqual([]);
  });

  it("the line with the deadline names the button that is there", () => {
    expect(crewConfirmByNote("Tue, Dec 29 at 2:00 PM")).toMatch(/tap Something's not right before then\.$/);
  });

  it("the menu has it for the whole crew too, from the first arrival until the last Done", () => {
    const step = blankComments(readFileSync("src/pages/posts/postedJobCard/steps/InProgressStep.tsx", "utf8"));
    expect(step).toMatch(/crewReportable = crew && job\.status === "in_progress" && !showApprove && !job\.poster_completed_at/);
    expect(step).toMatch(/crewReportable \? \([\s\S]{0,400}onClick=\{\(\) => onDispute\(job\)\}/);
  });
});

describe("JWO-05: a crew member who only says they arrived can be reported, and our team decides", () => {
  const NOT_HERE = "Report that Hallie isn't here";
  const claimed = { helper_completed_at: null, poster_confirmed_arrival_at: null, helper_arrival_verified_at: null };
  const page = (h: Record<string, unknown> = {}, over: { jobStatus?: string; isOwner?: boolean; date?: string } = {}) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <GroupJobHelpers jobId="j" helpersNeeded={2} isOwner={over.isOwner ?? true} jobStatus={over.jobStatus ?? "in_progress"} onMessage={() => undefined}
          initialHelpers={[member({ ...claimed, ...h }), working]} dateNeeded={over.date ?? "2020-10-30"} startTime="09:00" />
      </QueryClientProvider>,
    );

  it("the button is beside Confirm they've arrived, never in its place, and it is not the no-show with a strike", () => {
    page();
    expect(screen.getByRole("button", { name: NOT_HERE })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /they.ve arrived/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /was a no-show/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Report that Eli isn't here" })).toBeNull();
  });
  it.each([
    ["when their location proved the arrival", { helper_arrival_verified_at: "2020-10-30T14:00:00Z" }, {}],
    ["when the poster confirmed it", { poster_confirmed_arrival_at: "2020-10-30T14:00:00Z" }, {}],
    ["before they check in", { helper_arrived_at: null }, {}],
    ["until 30 minutes after the start", {}, { date: "2099-10-30" }],
    ["on a job already on hold", {}, { jobStatus: "disputed" }],
    ["to anyone but the poster", {}, { isOwner: false }],
  ])("it is not shown %s", (_w, h, over) => {
    page(h, over);
    expect(screen.queryByRole("button", { name: NOT_HERE })).toBeNull();
  });
  it("it files the crew report about THAT Helpr with the reason picked, and never the no-show", async () => {
    rpc.mockImplementation(async (name: string) => ({ data: name === "rpc_report_crew_member_problem" ? "d1" : null, error: null }));
    page();
    fireEvent.click(screen.getByRole("button", { name: NOT_HERE }));
    fireEvent.change(await screen.findByLabelText(/tell us a little more/i), { target: { value: "Nobody is at the house." } });
    expect(document.body.textContent).toContain("Hallie is told and can answer.");
    fireEvent.click(screen.getByRole("button", { name: /open dispute/i }));
    await waitFor(() => expect(calls("rpc_report_crew_member_problem")).toEqual([
      { _job_id: "j", _member_id: "m1", _reason: "Helpr didn't show up: Nobody is at the house.", _evidence_urls: [] },
    ]));
    expect(calls("rpc_poster_report_member_no_show")).toEqual([]);
  });
});
