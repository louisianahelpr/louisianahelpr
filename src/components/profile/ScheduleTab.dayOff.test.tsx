import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { todayLocalISO } from "@/lib/dateUtils";

/**
 * JOB-251 (final audit 2026-12-21): Schedule can mark one day "I'm not available this day", take it back, and shows
 * the day as blocked. The write is `set_day_off` (proved in src/test/pglite/setDayOff.pglite.mjs).
 *
 * @mutate src/components/profile/ScheduleTab.tsx | {daysOff && selectedDate >= today && ( | {false && (
 * @mutate src/components/profile/ScheduleTab.tsx | : daysOff?.includes(dateStr) | : false
 * @mutate src/components/profile/schedule/DayOffToggle.tsx | p_off: !isOff | p_off: true
 */
const db = vi.hoisted(() => ({ rows: [] as { specific_date: string }[], rpc: vi.fn(), filters: [] as unknown[][] }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "gte", "order"]) chain[m] = (...a: unknown[]) => { db.filters.push([m, ...a]); return chain; };
  chain.limit = async () => ({ data: db.rows, error: null });
  return { supabase: { from: () => chain, rpc: db.rpc } };
});
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null }) }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: toastError }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const { ScheduleTab } = await import("./ScheduleTab");

const today = todayLocalISO();
const dayNumber = String(Number(today.slice(8, 10)));
const cell = () => within(screen.getByTestId("schedule-calendar")).getByText(dayNumber, { selector: "button" });

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter><ScheduleTab postedJobs={[]} assignedJobs={[]} loading={false} userId="helper-1" onBack={() => {}} /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("JOB-251: a day off on Schedule", () => {
  beforeEach(() => {
    db.rows = []; db.filters = []; toastError.mockReset();
    db.rpc.mockReset().mockResolvedValue({ data: true, error: null });
  });

  it("marks the picked day off, shows it blocked, and takes it back", async () => {
    open();
    fireEvent.click(cell());
    fireEvent.click(await screen.findByRole("button", { name: "I'm not available this day" }));
    expect(db.rpc).toHaveBeenLastCalledWith("set_day_off", { p_date: today, p_off: true });
    const undo = await screen.findByRole("button", { name: "I'm available this day" });
    expect(cell().title).toBe("Marked not available");
    expect(screen.getByText("Blocked")).toBeInTheDocument();
    await waitFor(() => expect(undo).toBeEnabled());
    fireEvent.click(undo);
    expect(db.rpc).toHaveBeenLastCalledWith("set_day_off", { p_date: today, p_off: false });
    await screen.findByRole("button", { name: "I'm not available this day" });
    expect(cell().title).toBe("");
  });

  it("reads the member's own saved days off", async () => {
    db.rows = [{ specific_date: today }];
    open();
    await waitFor(() => expect(cell().title).toBe("Marked not available"));
    expect(db.filters).toContainEqual(["eq", "helper_id", "helper-1"]);
    expect(db.filters).toContainEqual(["eq", "is_available", false]);
  });

  it("a refused save says so and changes nothing", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "boom", code: "XX000" } });
    open();
    fireEvent.click(cell());
    fireEvent.click(await screen.findByRole("button", { name: "I'm not available this day" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("We couldn't save that day. Please try again."));
    expect(cell().title).toBe("");
  });
});
