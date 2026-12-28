/**
 * The job page and cards follow docs/JOB-STAGES.md (jobs audit 2026-12-27). One test per rule that had no guard.
 *
 * @mutate src/pages/jobs/jobPage/JobPageActionRow.tsx |     : others === 1 ? (menuOnly \|\| extras[0]?.inMenu ? null : extras[0] ?? null) |     : others === 1 ? (menuOnly ? null : extras[0] ?? null)
 * @mutate src/components/job-card/activityFilters.ts |   const dayOnly = !hasStartTime(j) && !confirmed && j.is_group_job !== true; |   const dayOnly = false;
 * @mutate src/lib/continueDayWords.ts |   return Number.isFinite(start) && now.getTime() >= start - CHECK_IN_OPENS_MS && louisianaToday(now) <= row.new_date; |   return false;
 * @mutate src/components/job-card/NoShowDialog.tsx |   const visit = !!job?.parent_job_id; |   const visit = false;
 * @mutate src/pages/jobs/jobPage/useHelprPageExits.tsx |   if (!job \|\| (!booked && !started)) return { actions: [], dialogs: null }; |   if (!job \|\| !booked) return { actions: [], dialogs: null };
 * @mutate src/components/job-card/RunningLateSheet.tsx | const MINUTES = [10, 20, 30, 45, 60, 90, 120, 180] as const; | const MINUTES = [10, 20, 30] as const;
 */
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: async (fn: string, args: unknown) => { h.rpc(fn, args); return { data: null, error: null }; }, from: () => ({}) },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/posterCancelQuote", () => ({ fetchPosterCancelQuote: async () => ({ can_cancel: true, back_to_you_cents: 12096 }) }));
vi.mock("@/lib/scheduleChange", async (orig) => ({ ...(await orig<Record<string, unknown>>()), fetchPendingScheduleChange: async () => null }));

const { JobPageActionRow } = await import("@/pages/jobs/jobPage/JobPageActionRow");
const { agreedJobStage } = await import("@/components/job-card/activityFilters");
const { continueDayUnderway } = await import("@/lib/continueDay");
const { NoShowDialog } = await import("@/components/job-card/NoShowDialog");
const { useHelprPageExits } = await import("@/pages/jobs/jobPage/useHelprPageExits");
const { RunningLateSheet } = await import("@/components/job-card/RunningLateSheet");
type PageJob = NonNullable<Parameters<typeof useHelprPageExits>[0]["job"]>;

afterEach(() => { cleanup(); h.rpc.mockClear(); });
const wrapper = ({ children }: { children: ReactNode }) => (
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider></MemoryRouter>
);

describe("the bar and its menu", () => {
  it("JWO-01: a lone action that belongs in the menu is never the bar's one button", () => {
    render(<JobPageActionRow tag="poster" lead={null} leadIsStep={false} extras={[{ key: "cancel", label: "Cancel job", go: vi.fn(), danger: true, inMenu: true }]} />, { wrapper });
    expect(screen.queryByRole("button", { name: "Cancel job" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getByRole("button", { name: "Cancel job" })).toBeTruthy();
  });
});

describe("an any-time job on its own day (JWO-13)", () => {
  // 9 AM Central on the job's day.
  const now = new Date("2032-10-14T14:00:00Z");
  const job = { status: "accepted", date_needed: "2032-10-14", start_time: null };
  it("still asks each side for the confirm, and starts once it is given", () => {
    expect(agreedJobStage(job, "helper", now)).toBe("confirm_owed");
    expect(agreedJobStage(job, "poster", now)).toBe("confirm_owed");
    expect(agreedJobStage({ ...job, helper_dayof_confirmed_at: "t" }, "helper", now)).toBe("started");
  });
  it("a crew owes no confirm", () => {
    expect(agreedJobStage({ ...job, is_group_job: true }, "helper", now)).toBe("started");
  });
});

describe("an agreed extra day (JWO-17)", () => {
  const row = { id: "c", job_id: "j", proposed_by: null, new_date: "2032-10-14", new_start_time: "13:00:00", note: null, status: "set" as const, helper_confirmed_at: "t" };
  it("the tracker speaks from check-in until that day is over", () => {
    expect(continueDayUnderway(row, new Date("2032-10-14T15:00:00Z"))).toBe(false); // 10 AM: the plan
    expect(continueDayUnderway(row, new Date("2032-10-14T16:30:00Z"))).toBe(true); // 11:30 AM: check-in is open
    expect(continueDayUnderway(row, new Date("2032-10-15T03:00:00Z"))).toBe(true); // 10 PM that day
    expect(continueDayUnderway(row, new Date("2032-10-15T14:00:00Z"))).toBe(false); // the day has gone
    expect(continueDayUnderway({ ...row, status: "proposed" }, new Date("2032-10-14T16:30:00Z"))).toBe(false);
  });
});

describe("a no-show on one visit of a repeating job (JWO-22)", () => {
  it("never asks for a new date, and says the other visits stay", async () => {
    render(<NoShowDialog jobId="v" job={{ id: "v", date_needed: "2020-10-14", start_time: "09:00:00", parent_job_id: "p" }} helperName="Eli R." onClose={vi.fn()} onConfirm={vi.fn()} reporting={false} />);
    await waitFor(() => expect(screen.getByTestId("no-show-outcome").textContent).toContain("full refund of $120.96 for it"));
    expect(screen.getByTestId("no-show-next").textContent).toBe("Reporting takes Eli off this visit. Your other visits stay as they are.");
    expect(document.body.textContent).not.toMatch(/new date/);
  });
});

describe("the Helpr's way out after the start (JWO-27)", () => {
  const started = { id: "j", title: "Mow", status: "in_progress", helper_id: "me", customer_id: "p", helper_confirmed_at: "t", date_needed: "2020-10-14", start_time: "09:00" } as unknown as PageJob;
  const keys = (job: PageJob) => renderHook(() => useHelprPageExits({ job, userId: "me", hired: true, onCancelled: vi.fn() }), { wrapper }).result.current.actions.map((a) => a.key);
  it("Cancel job is there until they set off", () => {
    expect(keys(started)).toEqual(["helpr-cancel"]);
    expect(keys({ ...started, helper_on_the_way_at: "t" })).toEqual([]);
    expect(keys({ ...started, has_active_dispute: true })).toEqual([]);
  });
});

describe("running late by more than half an hour (JWO-30)", () => {
  it("says and sends an hour", async () => {
    render(<RunningLateSheet open onOpenChange={vi.fn()} jobId="j" posterId="p" posterName="Lexi L." userId="me" />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: "1 hour" }));
    expect(screen.getByText("Lexi gets an alert right away saying you're about 1 hour late.")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Tell Lexi" })); });
    expect(h.rpc).toHaveBeenCalledWith("helper_running_late", { p_job_id: "j", p_minutes: 60 });
  });
});
