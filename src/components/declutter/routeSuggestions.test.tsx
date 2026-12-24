/**
 * "On your way" (owner request 2026-10-27, multi-stop Declutter delivery part 3): up to 3 open
 * deliveries with "+$X pay, about N extra minutes", each added with one tap through the existing
 * accept path at the suggested pickup time. Eligibility, the detour score, the cap and the
 * no-address rule are proven in SQL (src/test/pglite/helprRouteSuggestions.pglite.mjs).
 *
 * @mutate src/components/declutter/RouteSuggestions.tsx |     mutationFn: () => acceptTask(s.task_id, s.pickup_slot_start), |     mutationFn: () => acceptTask(s.task_id, new Date().toISOString()),
 * @mutate src/components/declutter/RouteSuggestions.tsx |         <span className="font-normal">{s.extra_minutes === 1 ? t(feeKnown ? "ddw.sug.extra1" : "ddw.sug.extra1Alone") : t(feeKnown ? "ddw.sug.extraN" : "ddw.sug.extraNAlone", { n: s.extra_minutes })}</span> |         <span className="font-normal" />
 * @mutate src/components/declutter/RouteSuggestions.tsx |   const pay = firstDeliveryPay(s.take_home_cents, feeCents); |   const pay = firstDeliveryPay(s.take_home_cents, 0);
 * @mutate src/components/declutter/RouteSuggestions.tsx |         {feeKnown && <span className="tabular-nums | {true && <span className="tabular-nums
 * @mutate src/components/declutter/RouteSuggestions.tsx |   if (data.reason === "too_many_taken" && !withTaskId) { |   if (false) {
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
// The words membersSeeNoFeeWords bans, in short (importing a .test file would run its suite here).
const FEE_WORDS = /fee|commission|%\s*\+/i;

const state = {
  answer: null as unknown,
  fail: false,
  calls: [] as unknown[][],
  offered: [] as string[],
  // DEC-200 (Q1-18): the one-time setup fee the viewer's first payout still owes, and whether that is known yet.
  feeCents: 0,
  feeKnown: true,
};

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({
  useFirstPayoutFeeCents: () => state.feeCents,
  useFirstPayoutFeeKnown: () => state.feeKnown,
}));
vi.mock("@/components/payouts/useHiredPayoutPrompt", () => ({
  useHiredPayoutPrompt: () => ({ open: false, offer: async (id: string) => { state.offered.push(id); return true; }, close: () => {} }),
}));
vi.mock("@/lib/helprTasks/api", () => ({
  // FTU-1262 (fix queue 12-03 Q1-07): the Helpr's own delivery strike count (helpr_my_delivery_strikes).
  fetchMyDeliveryStrikes: async () => 0,
  fetchRouteSuggestions: async (...a: unknown[]) => { state.calls.push(["suggest", ...a]); if (state.fail) throw new Error("boom"); return state.answer; },
  acceptTask: async (...a: unknown[]) => { state.calls.push(["accept", ...a]); },
}));

import { RouteSuggestions } from "./RouteSuggestions";

const ONE = {
  task_id: "t7", title: "Blue lamp", size: "small", pickup_area: "Mid City", dropoff_area: "Shenandoah", trip_miles: 6,
  take_home_cents: 2700, extra_minutes: 10, extra_miles: 0.4, pickup_slot_start: "2026-10-28T19:15:00Z", latest_pickup_at: "2026-11-01T19:00:00Z",
};

function show(props: { withTaskId?: string } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><RouteSuggestions {...props} /></QueryClientProvider>);
}

beforeEach(() => {
  state.answer = { suggestions: [ONE, { ...ONE, task_id: "t8", title: "Oak chair", extra_minutes: 1 }], reason: null };
  state.fail = false;
  state.calls = [];
  state.offered = [];
  state.feeCents = 0;
  state.feeKnown = true;
});

describe("On your way", () => {
  it("shows each suggestion's pay and extra minutes, area words only, and no fee", async () => {
    const { container } = show();
    expect(await screen.findByRole("region", { name: "On your way" })).toBeInTheDocument();
    expect(screen.getAllByText("+$27 pay")).toHaveLength(2);
    expect(screen.getByText(/about 10 extra minutes/)).toBeInTheDocument();
    expect(screen.getByText(/about 1 extra minute$/)).toBeInTheDocument();
    expect(screen.getAllByText("Pick up in Mid City, drop off near Shenandoah")).toHaveLength(2);
    expect(container.textContent ?? "").not.toMatch(FEE_WORDS);
  });

  it("DEC-200 (Q1-18): a first delivery shows the pay less the one-time setup fee and says why", async () => {
    state.feeCents = 200;
    show();
    await screen.findByRole("region", { name: "On your way" });
    expect(screen.getAllByText("+$25 pay")).toHaveLength(2);
    expect(screen.queryByText("+$27 pay")).toBeNull();
    const notes = document.querySelectorAll("[data-suggestion-setup-fee]");
    expect(notes).toHaveLength(2);
    expect(notes[0].textContent).toBe("After the one-time $2 account setup fee, taken from your first payout only.");
  });

  it("DEC-200 (Q1-18): no pay figure until the fee is known (never a flash $2 too high)", async () => {
    state.feeCents = 0;
    state.feeKnown = false;
    show();
    await screen.findByRole("region", { name: "On your way" });
    expect(document.querySelector("[data-suggestion-pay]")).toBeNull();
    expect(screen.queryByText(/\$27/)).toBeNull();
    expect(screen.getByText(/About 10 extra minutes/)).toBeInTheDocument();
    expect(document.querySelector("[data-suggestion-setup-fee]")).toBeNull();
  });

  it("Add to my route takes it through the existing accept path at the suggested pickup time", async () => {
    show();
    const add = await screen.findAllByRole("button", { name: "Add to my route" });
    fireEvent.click(add[0]);
    await waitFor(() => expect(state.calls).toContainEqual(["accept", "t7", "2026-10-28T19:15:00Z"]));
    await waitFor(() => expect(state.offered).toEqual(["u1"]));
  });

  it("viewing an open delivery asks for suggestions with it in the route", async () => {
    show({ withTaskId: "t1" });
    await screen.findByRole("region", { name: "On your way" });
    expect(state.calls[0]).toEqual(["suggest", "t1"]);
  });

  it("two deliveries not yet picked up: says to pick one up first", async () => {
    state.answer = { suggestions: [], reason: "too_many_taken" };
    show();
    expect(await screen.findByText("Pick up one of your deliveries to see more on your way.")).toBeInTheDocument();
  });

  it("paused for back-outs: says so, the same rule the accept applies", async () => {
    state.answer = { suggestions: [], reason: "too_many_releases" };
    show({ withTaskId: "t1" });
    expect(await screen.findByText(/You backed out of or missed 3 deliveries this week/)).toBeInTheDocument();
  });

  it("nothing near, or a failure: shows nothing (the route and the list still work)", async () => {
    state.answer = { suggestions: [], reason: "none_near" };
    const a = show();
    await waitFor(() => expect(state.calls.length).toBe(1));
    expect(a.container).toBeEmptyDOMElement();
    a.unmount();
    state.fail = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const b = show();
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(b.container).toBeEmptyDOMElement();
    warn.mockRestore();
  });
});
