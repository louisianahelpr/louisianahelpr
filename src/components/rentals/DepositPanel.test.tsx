/**
 * Homes security deposit, track only (D6, R.S. 9:3251). The server side (who may act, the address rule,
 * returned + kept = the deposit, final, reminders) is proven by src/test/pglite/homesDepositTracker.pglite.mjs;
 * this pins the screen: what each side sees and that each control sends the right call.
 *
 * @mutate src/components/rentals/DepositPanel.tsx |     mutationFn: () => setDeposit(tenancyId, cents ?? 0, on), |     mutationFn: () => setDeposit(tenancyId, 0, on),
 * @mutate src/components/rentals/DepositPanel.tsx |         returned, |         amountCents,
 * @mutate src/components/rentals/DepositPanel.tsx |   const valid = returned >= 0 && used.every((r) => problem(r) === null) && on !== ""; |   const valid = true;
 * @mutate src/components/rentals/DepositPanel.tsx |           {r.can_record ? ( |           {true ? (
 * @mutate src/components/rentals/DepositPanel.tsx |           ) : status === "ended" ? ( |           ) : true ? (
 * @mutate src/components/rentals/DepositPanel.tsx |   if (r.forwarding_address) return <p | if (r.has_forwarding_address) return <p
 * @mutate src/components/rentals/DepositPanel.tsx |               {status === "ended" && d.return_by && ( |               {false && (
 * @mutate src/components/rentals/DepositPanel.tsx |               {!r.kept_until && <AddressBlock r={r} tenancyId={tenancyId} onDone={done} />} |               {<AddressBlock r={r} tenancyId={tenancyId} onDone={done} />}
 * @mutate src/components/rentals/DepositPanel.tsx |   const endedLine = r.lease_ended_on ? |   const endedLine = false ?
 * @mutate src/components/rentals/DepositPanel.tsx |           {side === "tenant" && !r.kept_until && <AddressBlock r={r} tenancyId={tenancyId} onDone={done} />} |           {null}
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { DepositRecord } from "@/lib/rentals/rent";

const state: { rec: DepositRecord | Error } = { rec: undefined as unknown as DepositRecord };
const setDeposit = vi.fn(async (..._a: unknown[]) => undefined);
const setForwardingAddress = vi.fn(async (..._a: unknown[]) => undefined);
const settleDeposit = vi.fn(async (..._a: unknown[]) => undefined);

vi.mock("@/lib/rentals/rent", async (orig) => ({
  ...(await orig<typeof import("@/lib/rentals/rent")>()),
  fetchDeposit: async () => {
    if (state.rec instanceof Error) throw state.rec;
    return state.rec;
  },
  setDeposit: (...a: unknown[]) => setDeposit(...a),
  setForwardingAddress: (...a: unknown[]) => setForwardingAddress(...a),
  settleDeposit: (...a: unknown[]) => settleDeposit(...a),
}));

import { DepositPanel } from "./DepositPanel";

const D = (o: Partial<NonNullable<DepositRecord["deposit"]>> = {}): NonNullable<DepositRecord["deposit"]> => ({
  amount_cents: 120000,
  received_on: "2026-10-01",
  return_by: null,
  returned_cents: null,
  deductions: [],
  returned_on: null,
  settled_at: null,
  ...o,
});
const R = (o: Partial<DepositRecord> = {}): DepositRecord => ({
  side: "tenant",
  tenancy_status: "active",
  ended_by: null,
  lease_ends_on: null,
  can_record: false,
  forwarding_address: null,
  has_forwarding_address: false,
  address_visible_to_landlord: false,
  deposit: null,
  ...o,
});

const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DepositPanel tenancyId="t1" />
    </QueryClientProvider>,
  );

describe("DepositPanel (D6 track only)", () => {
  beforeEach(() => {
    state.rec = R();
    for (const f of [setDeposit, setForwardingAddress, settleDeposit]) f.mockClear();
  });

  it("HOM-13: once the lease ended, both sides read the day it ended and the day the deposit is due back", async () => {
    state.rec = R({ tenancy_status: "ended", ended_by: "landlord", lease_ended_on: "2026-11-30", deposit: D({ return_by: "2026-12-30" }) });
    const { unmount } = renderPanel();
    expect((await screen.findByTestId("deposit-due")).textContent).toBe("Lease ended Nov 30, 2026. Your landlord has until Dec 30, 2026 to return it.");
    unmount();
    state.rec = R({ side: "landlord", tenancy_status: "ended", ended_by: "landlord", lease_ended_on: "2026-11-30", deposit: D({ return_by: "2026-12-30" }) });
    renderPanel();
    expect((await screen.findByTestId("deposit-due")).textContent).toBe("Lease ended Nov 30, 2026. Return by Dec 30, 2026");
  });

  it("HOM-32: the tenant's kept copy asks for no address: there is no landlord to send it to", async () => {
    state.rec = R({ tenancy_status: "ended", lease_ended_on: "2026-11-30", kept_until: "2029-12-30", deposit: D({ return_by: "2026-12-30" }) });
    renderPanel();
    expect((await screen.findByTestId("deposit-due")).textContent).toBe("Lease ended Nov 30, 2026. It was due back by Dec 30, 2026.");
    expect(screen.queryByRole("form", { name: "Where to send your deposit" })).toBeNull();
    expect(screen.queryByTestId("address-share-line")).toBeNull();
  });

  it("tenant, none recorded: says so, and can already give the forwarding address (lead review #10), told who sees it", async () => {
    renderPanel();
    expect(await screen.findByText("Your landlord hasn't recorded a deposit yet.")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Record the deposit" })).toBeNull();
    const form = screen.getByRole("form", { name: "Where to send your deposit" });
    expect(screen.getByTestId("address-share-line").textContent).toBe("Your landlord sees it once you end the tenancy here.");
    fireEvent.change(within(form).getByLabelText("Forwarding address"), { target: { value: "500 New Home Rd, Baton Rouge LA 70801" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save address" }));
    await waitFor(() => expect(setForwardingAddress).toHaveBeenCalledWith("t1", "500 New Home Rd, Baton Rouge LA 70801"));
  });

  it("landlord of a live tenancy records the amount and the day received", async () => {
    state.rec = R({ side: "landlord", can_record: true });
    renderPanel();
    const form = await screen.findByRole("form", { name: "Record the deposit" });
    fireEvent.change(within(form).getByLabelText("Deposit ($)"), { target: { value: "1200" } });
    fireEvent.change(within(form).getByLabelText("Day you received it"), { target: { value: "2026-10-01" } });
    fireEvent.click(within(form).getByRole("button", { name: "Record deposit" }));
    await waitFor(() => expect(setDeposit).toHaveBeenCalledWith("t1", 120000, "2026-10-01"));
  });

  it("an ended tenancy with no deposit: the landlord can still record it (30 days) (lead review #10)", async () => {
    state.rec = R({ side: "landlord", tenancy_status: "ended", ended_by: "tenant", can_record: true });
    renderPanel();
    expect(await screen.findByText("Not recorded yet. You can still record it for 30 days after the tenancy ended.")).toBeTruthy();
    expect(screen.getByRole("form", { name: "Record the deposit" })).toBeTruthy();
  });

  it("tenant gives a forwarding address; the landlord of a live tenancy sees only that one was given", async () => {
    state.rec = R({ deposit: D(), lease_ends_on: "2027-06-30" });
    renderPanel();
    expect(await screen.findByText(/\$1,200\.00, received Oct 1, 2026\. Louisiana law: returned within one month/)).toBeTruthy();
    const form = screen.getByRole("form", { name: "Where to send your deposit" });
    fireEvent.change(within(form).getByLabelText("Forwarding address"), { target: { value: "500 New Home Rd, Baton Rouge LA 70801" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save address" }));
    await waitFor(() => expect(setForwardingAddress).toHaveBeenCalledWith("t1", "500 New Home Rd, Baton Rouge LA 70801"));
    expect(screen.getByTestId("address-share-line").textContent).toBe("Your landlord sees it once you end the tenancy here, or after the lease ends Jun 30, 2027.");
  });

  it("landlord, live tenancy: no settle form yet, the address is not shown", async () => {
    state.rec = R({ side: "landlord", deposit: D(), has_forwarding_address: true });
    renderPanel();
    expect(await screen.findByText("Your tenant gave a forwarding address. You'll see it once they end the tenancy, or after the lease end date.")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Settle the deposit" })).toBeNull();
  });

  it("lead review #4: after a landlord-only early end the landlord does not see the address until the lease end date", async () => {
    state.rec = R({ side: "landlord", tenancy_status: "ended", ended_by: "landlord", lease_ends_on: "2027-03-31", has_forwarding_address: true, deposit: D({ return_by: "2026-11-19" }) });
    renderPanel();
    expect(await screen.findByText("Your tenant gave a forwarding address. You'll see it on Mar 31, 2027, when the lease ends.")).toBeTruthy();
    expect(screen.queryByText(/Send it to/)).toBeNull();
  });

  it("landlord after the end: the return-by date, the address, and an itemized settle (returned + kept = the deposit)", async () => {
    state.rec = R({ side: "landlord", tenancy_status: "ended", ended_by: "tenant", forwarding_address: "500 New Home Rd, Baton Rouge LA 70801", has_forwarding_address: true,
      address_visible_to_landlord: true, deposit: D({ return_by: "2026-11-19" }) });
    renderPanel();
    expect(await screen.findByText("Return by Nov 19, 2026")).toBeTruthy();
    expect(screen.getByText("Send it to: 500 New Home Rd, Baton Rouge LA 70801")).toBeTruthy();
    const form = screen.getByRole("form", { name: "Settle the deposit" });
    fireEvent.click(within(form).getByRole("button", { name: "Keep part of it" }));
    const send = within(form).getByRole("button", { name: "Send the statement" }) as HTMLButtonElement;
    // HOM-40: a row nobody typed in blocks nothing; half a row does, and says what is missing.
    expect(send.disabled).toBe(false);
    fireEvent.change(within(form).getByLabelText("Reason kept 1"), { target: { value: "Carpet" } });
    expect(send.disabled).toBe(true);
    expect(within(form).getByText("Enter the amount you're keeping for this.")).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Reason kept 1"), { target: { value: "Carpet cleaning" } });
    fireEvent.change(within(form).getByLabelText("Amount kept 1"), { target: { value: "250" } });
    expect(within(form).getByText("$950.00")).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Day you returned it"), { target: { value: "2026-10-18" } });
    fireEvent.click(send);
    // HOM-06: final, so it asks first, naming both amounts.
    expect(settleDeposit).not.toHaveBeenCalled();
    const ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toContain("returned $950.00 on Oct 18, 2026 and kept $250.00");
    fireEvent.click(within(ask).getByRole("button", { name: "Send the statement" }));
    await waitFor(() => expect(settleDeposit).toHaveBeenCalledWith("t1", 95000, [{ reason: "Carpet cleaning", amount_cents: 25000 }], "2026-10-18"));
  });

  it("keeping more than the deposit is stopped before it is sent", async () => {
    state.rec = R({ side: "landlord", tenancy_status: "ended", deposit: D({ return_by: "2026-11-19" }) });
    renderPanel();
    const form = await screen.findByRole("form", { name: "Settle the deposit" });
    fireEvent.click(within(form).getByRole("button", { name: "Keep part of it" }));
    fireEvent.change(within(form).getByLabelText("Reason kept 1"), { target: { value: "Everything" } });
    fireEvent.change(within(form).getByLabelText("Amount kept 1"), { target: { value: "1500" } });
    expect(within(form).getByRole("alert").textContent).toBe("You can't keep more than the deposit.");
    expect((within(form).getByRole("button", { name: "Send the statement" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("settled: both sides see the statement, no more forms", async () => {
    state.rec = R({
      tenancy_status: "ended",
      deposit: D({ returned_cents: 95000, deductions: [{ reason: "Carpet cleaning", amount_cents: 25000 }], returned_on: "2026-11-01", settled_at: "2026-11-01T15:00:00Z" }),
    });
    renderPanel();
    const st = await screen.findByTestId("deposit-statement");
    expect(st.textContent).toContain("Returned $950.00 of $1,200.00 on Nov 1, 2026.");
    expect(st.textContent).toContain("Carpet cleaning: $250.00");
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("a failed load says so", async () => {
    state.rec = new Error("boom");
    renderPanel();
    expect(await screen.findByText("Couldn't load the deposit record.")).toBeTruthy();
  });
});
