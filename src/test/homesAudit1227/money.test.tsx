/**
 * Money and records in Homes (homes audit 12-27): what is typed is what is saved, or nothing is.
 *   HOM-04 "5 days" of grace was saved as 0, and a filled box had no name.
 *   HOM-05 a changed schedule could charge the same rent twice: it starts on the next due date, and skipping one says so.
 *   HOM-06 forgiving rent was one tap; now it asks (RentPanel.test.tsx) and can be put back.
 *   HOM-39 an evening signature was dated the next day. HOM-42 the receipt named nobody. HOM-44 closing lost the lease.
 * Server half: homesAudit1227.pglite.mjs.
 *
 * @mutate src/lib/rentals/rent.ts | && Number(s) <= 30 ? Number(s) : null; | ? Number(s) : 0;
 * @mutate src/components/rentals/RentForms.tsx |     grace: days == null ? t("hm.rent.badGrace") : null, |     grace: null,
 * @mutate src/components/rentals/RentForms.tsx |   const earliest = nextRent && nextRent > centralToday() ? nextRent : centralToday(); |   const earliest = centralToday();
 * @mutate src/components/rentals/RentForms.tsx |   const nextRent = charged ? plan?.earliest_start_on ?? nextDue : null; |   const nextRent = nextDue;
 * @mutate src/components/rentals/RentForms.tsx |       {skips && < |       {false && <
 * @mutate src/components/rentals/RentPanel.tsx | l.open && c.waived && c.restorable && ( | false && (
 * @mutate src/lib/rentals/rent.ts | export const centralDay = (iso: string): string => centralToday(new Date(iso)); | export const centralDay = (iso: string): string => iso.slice(0, 10);
 * @mutate src/lib/rentals/rent.ts |     ["Paid to", l.landlord_name ?? "The landlord"],\n | \n
 * @mutate src/lib/rentals/rent.ts |     if (c.waived) continue; |     if (false) continue;
 * @mutate src/components/rentals/LeaseEditor.tsx |     if (now === saved) onClose(); |     if (true) onClose();
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRef } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RentLedger, RentPayment } from "@/lib/rentals/rent";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const setRentPlan = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => undefined));
const unwaive = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => undefined));
const ledger = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("@/lib/rentals/rent", async (orig) => ({
  ...(await orig<typeof import("@/lib/rentals/rent")>()),
  fetchRentLedger: async () => ledger.value,
  setRentPlan,
  unwaiveRentCharge: unwaive,
}));
const saveLeaseDraft = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => "L1"));
vi.mock("@/lib/rentals/lease", async (orig) => ({ ...(await orig<typeof import("@/lib/rentals/lease")>()), saveLeaseDraft }));

import { LeaseEditor, type LeaseEditorHandle } from "@/components/rentals/LeaseEditor";
import { dayOf } from "@/components/rentals/LeaseSigned";
import { PlanForm } from "@/components/rentals/RentForms";
import { RentPanel } from "@/components/rentals/RentPanel";
import { graceDays, rentCoveredBy, rentReceiptRows } from "@/lib/rentals/rent";

const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const PLAN = { amount_cents: 120000, frequency: "monthly" as const, first_due_on: "2098-01-01", grace_days: 3, late_fee_cents: 5000, pay_methods: ["zelle" as const], next_due_on: "2099-02-01" };

beforeEach(() => vi.clearAllMocks());

describe("the rent schedule reads what is typed (HOM-04, HOM-05)", () => {
  it("grace days: a whole number from 0 to 30, or nothing is saved", async () => {
    expect([graceDays("5"), graceDays(""), graceDays("0"), graceDays("5 days"), graceDays("2.5"), graceDays("31"), graceDays("-1")]).toEqual([5, 0, 0, null, null, null, null]);
    wrap(<PlanForm tenancyId="t1" plan={PLAN} charged={false} leaseEndsOn={null} onDone={() => {}} />);
    fireEvent.change(screen.getByLabelText("First due date"), { target: { value: "2099-01-05" } });
    fireEvent.change(screen.getByLabelText("Grace days"), { target: { value: "5 days" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rent schedule" }));
    expect(screen.getByText("Enter a whole number from 0 to 30.")).toBeTruthy();
    expect(screen.getByLabelText("Grace days").getAttribute("aria-invalid")).toBe("true");
    await act(async () => {});
    expect(setRentPlan).not.toHaveBeenCalled();
  });
  it("every box keeps its name once it is filled", () => {
    wrap(<PlanForm tenancyId="t1" plan={PLAN} charged={false} leaseEndsOn="2099-06-30" onDone={() => {}} />);
    for (const name of ["Rent ($)", "How often", "First due date", "Grace days", "Late fee ($)", "Lease ends (optional)"]) expect(screen.getByText(name), name).toBeTruthy();
  });
  it("once rent has come due, a new schedule starts on the next due date or later, and skipping one is said", async () => {
    wrap(<PlanForm tenancyId="t1" plan={PLAN} charged leaseEndsOn={null} onDone={() => {}} />);
    const start = screen.getByLabelText("New schedule starts on") as HTMLInputElement;
    expect(start.value).toBe("2099-02-01");
    expect(start.min).toBe("2099-02-01");
    fireEvent.change(start, { target: { value: "2099-01-15" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rent schedule" }));
    expect(screen.getByText("Pick Feb 1, 2099 or later.")).toBeTruthy();
    expect(setRentPlan).not.toHaveBeenCalled();
    fireEvent.change(start, { target: { value: "2099-03-01" } });
    expect(screen.getByRole("status").textContent).toContain("No rent will be added for Feb 1, 2099");
    fireEvent.click(screen.getByRole("button", { name: "Save rent schedule" }));
    await waitFor(() => expect(setRentPlan).toHaveBeenCalledTimes(1));
  });
  it("a start typed far out by mistake can be moved back to the next rent", async () => {
    wrap(<PlanForm tenancyId="t1" plan={{ ...PLAN, first_due_on: "2099-11-01", next_due_on: "2099-11-01", earliest_start_on: "2099-02-01" }} charged leaseEndsOn={null} onDone={() => {}} />);
    const start = screen.getByLabelText("New schedule starts on") as HTMLInputElement;
    expect(start.value).toBe("2099-11-01");
    expect(start.min).toBe("2099-02-01");
    expect(screen.getByRole("status").textContent).toContain("No rent will be added for Feb 1, 2099");
    fireEvent.change(start, { target: { value: "2099-02-01" } });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save rent schedule" }));
    await waitFor(() => expect(setRentPlan).toHaveBeenCalledWith("t1", expect.objectContaining({ first_due_on: "2099-02-01" })));
  });
});

const PAID = (id: string, cents: number): RentPayment => ({ id, amount_cents: cents, paid_on: "2027-02-03", method: "zelle", reported_by: "tenant", status: "confirmed", decline_reason: null,
  decided_at: "2027-02-04T03:30:00Z", corrections: [], correctable_until: null, disputes: [] });
const LEDGER: RentLedger = {
  side: "landlord", tenancy_status: "active", lease_ends_on: null, open: true, open_until: null, plan: PLAN, balance_cents: 0,
  home: { label: "Oak house", unit_label: "B", street_address: "1 Oak St", city: "Lafayette", zip_code: "70501" }, tenant_name: "Terry T.", landlord_name: "Dana L.",
  charges: [
    { id: "c1", kind: "rent", due_on: "2020-01-01", amount_cents: 120000, waived: false },
    { id: "c2", kind: "late_fee", due_on: "2020-01-05", amount_cents: 5000, waived: true, restorable: true },
    { id: "c3", kind: "rent", due_on: "2020-02-01", amount_cents: 120000, waived: false },
  ],
  payments: [PAID("aaaaaaaa-1", 120000), PAID("bbbbbbbb-2", 60000)],
};

describe("the record both sides keep (HOM-06, HOM-39, HOM-42)", () => {
  it("a forgiven charge can be put back while it still can", async () => {
    ledger.value = LEDGER;
    wrap(<RentPanel tenancyId="t1" />);
    fireEvent.click(await screen.findByRole("button", { name: "History and receipts" }));
    fireEvent.click(screen.getByRole("button", { name: "Put back Late fee due Jan 5, 2020" }));
    await waitFor(() => expect(unwaive).toHaveBeenCalledWith("c2"));
  });
  it("a receipt names both people, the street, and which rent it paid", () => {
    expect(rentCoveredBy(LEDGER, LEDGER.payments[1])).toEqual([{ due_on: "2020-02-01", kind: "rent", amount_cents: 60000 }]);
    const rows = Object.fromEntries(rentReceiptRows(LEDGER, LEDGER.payments[1]));
    expect(rows).toMatchObject({ "Paid by": "Terry T.", "Paid to": "Dana L.", Home: "1 Oak St, B, Lafayette, LA 70501", For: "Rent due Feb 1, 2020 ($600.00)", Amount: "$600.00" });
    // 9:30 PM on Feb 3 in Louisiana, though it is already Feb 4 in UTC.
    expect(rows["Received, says the landlord"]).toBe("Feb 3, 2027");
  });
  it("a lease signed in the evening is dated that evening", () => {
    expect(dayOf("2026-12-28T01:30:00Z")).toBe("Dec 27, 2026");
  });
});

describe("the lease form keeps what was typed (HOM-44)", () => {
  function open(onClose: () => void) {
    const handle = createRef<LeaseEditorHandle>();
    wrap(<LeaseEditor tenancyId="t1" draft={null} onClose={onClose} handle={handle} />);
    return handle;
  }
  it("closing after typing saves first", async () => {
    const onClose = vi.fn();
    const handle = open(onClose);
    fireEvent.change(screen.getByLabelText("Bedrooms"), { target: { value: "3" } });
    act(() => handle.current?.close());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((saveLeaseDraft.mock.calls[0][1] as Record<string, unknown>).bedrooms).toBe("3");
  });
  it("nothing typed: closes with no save; a save that fails asks before the words are lost", async () => {
    const onClose = vi.fn();
    const handle = open(onClose);
    act(() => handle.current?.close());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(saveLeaseDraft).not.toHaveBeenCalled();
    saveLeaseDraft.mockRejectedValueOnce(new Error("offline"));
    fireEvent.change(screen.getByLabelText("Bedrooms"), { target: { value: "2" } });
    act(() => handle.current?.close());
    const ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toContain("your last changes are lost");
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect((screen.getByLabelText("Bedrooms") as HTMLInputElement).value).toBe("2");
  });
});
