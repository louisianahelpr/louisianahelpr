/**
 * A landlord's property and what waits for them (homes audit 12-27). HOM-28: a mistyped address could never be fixed or
 * removed; now it can, and the form says when the ownership proof has to be sent again. HOM-25: every step that waits
 * for the member is one row under "Needs you", for landlord and tenant alike.
 * Server half (an approved address never changes; a place someone joined is never removed): homesAudit1227.pglite.mjs.
 *
 * @mutate src/components/rentals/PropertyForm.tsx |   const locked = property?.ownership_status === "approved"; |   const locked = false;
 * @mutate src/components/rentals/PropertyForm.tsx |       {proofGoes && < |       {false && <
 * @mutate src/components/rentals/homesNeeds.tsx |       if (pay.status === "reported") landlord.push( |       if (false) landlord.push(
 * @mutate src/components/rentals/homesNeeds.tsx |     if (isOpenLease(open) && open.status === "sent") { |     if (false) {
 * @mutate src/components/rentals/homesNeeds.tsx |     if (p.side === "landlord" && p.status === "joining") landlord.push( |     if (false) landlord.push(
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const api = vi.hoisted(() => ({ createProperty: vi.fn(async () => "p1"), updateProperty: vi.fn(async (..._a: unknown[]) => false), fetchRequestJobState: vi.fn() }));
vi.mock("@/lib/rentals/api", () => api);
const reads = vi.hoisted(() => ({ rent: {} as Record<string, unknown>, lease: {} as Record<string, unknown>, deposit: {} as Record<string, unknown> }));
vi.mock("@/lib/rentals/rent", async (orig) => ({
  ...(await orig<typeof import("@/lib/rentals/rent")>()),
  fetchRentLedger: async (id: string) => reads.rent[id] ?? { payments: [] },
  fetchDeposit: async (id: string) => reads.deposit[id] ?? { deposit: null },
}));
vi.mock("@/lib/rentals/lease", async (orig) => ({ ...(await orig<typeof import("@/lib/rentals/lease")>()), fetchLease: async (id: string) => reads.lease[id] ?? { open: null, signed: [] } }));

import { PropertyForm } from "@/components/rentals/PropertyForm";
import { useHomesNeeds } from "@/components/rentals/homesNeeds";
import type { HomePerson, MaintenanceRequest, MyHome, RentalProperty, UnitTenancy } from "@/lib/rentals/api";

const wrapper = ({ children }: { children: React.ReactNode }) =>
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
const PROP = (status: string) => ({ id: "p1", label: "Oak", street_address: "1 Okra St", city: "Lafayette", zip_code: "70501", ownership_status: status }) as RentalProperty;

beforeEach(() => {
  vi.clearAllMocks();
  reads.rent = {};
  reads.lease = {};
  reads.deposit = {};
});

describe("fixing a property (HOM-28)", () => {
  it("a mistyped street is fixed, and the form says the proof for the old one goes", async () => {
    render(<PropertyForm property={PROP("pending_review")} onDone={() => {}} />, { wrapper });
    expect(screen.queryByText(/proof was for the old address/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "1 Oak St" } });
    expect(screen.getByText(/proof was for the old address/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateProperty).toHaveBeenCalledWith("p1", "Oak", "1 Oak St", "Lafayette", "70501"));
  });
  it("an approved address is not offered for change, only the name", async () => {
    render(<PropertyForm property={PROP("approved")} onDone={() => {}} />, { wrapper });
    expect(screen.queryByLabelText("Street address")).toBeNull();
    fireEvent.change(screen.getByLabelText("Property name"), { target: { value: "Oak duplex" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateProperty).toHaveBeenCalledWith("p1", "Oak duplex", "1 Okra St", "Lafayette", "70501"));
  });
});

describe("Needs you lists what waits (HOM-25)", () => {
  const REQ = (o: object) => ({ id: "r1", landlord_id: "me", tenant_id: "x", status: "submitted", urgency: "soon", category: "plumbing", property_label: "Oak", unit_label: "B",
    tenant_says_fixed: null, tenant_answered_at: null, details_pending: false, job_id: null, closed_at: null, visit_proposed_for: null, visit_confirmed_at: null, visit_job_id: null, ...o }) as MaintenanceRequest;
  const person = (id: string, status: "joining" | "active") => ({ tenancy_id: id, side: "landlord", status, name: "Terry T.", label: "Oak", unit_label: "B", city: "Lafayette", since: null }) as HomePerson;
  const live = (id: string, status = "active") => ({ id, status }) as UnitTenancy;
  const needs = (d: Partial<Parameters<typeof useHomesNeeds>[0] & object>) =>
    renderHook(() => useHomesNeeds({ requests: [], homes: [], tenancies: [], people: [], endedDeposits: [], ...d }, "me"), { wrapper });

  it("landlord: an emergency first, who asks to join, a payment to confirm, lease changes, a deposit to settle", async () => {
    reads.rent = { t1: { payments: [{ id: "pay1", status: "reported", amount_cents: 50000 }] } };
    reads.lease = { t1: { open: { status: "draft", change_request: "Allow my cat" }, signed: [] } };
    reads.deposit = { t0: { deposit: { settled_at: null, return_by: "2027-01-20" } } };
    const { result } = needs({
      requests: [REQ({}), REQ({ id: "r2", urgency: "emergency" })],
      tenancies: [live("t1")],
      people: [person("t1", "active"), person("t2", "joining")],
      endedDeposits: [{ tenancy_id: "t0", side: "landlord", settled: false, label: "Oak", unit_label: "B" }] as never,
    });
    await waitFor(() => expect(result.current?.landlord).toHaveLength(6));
    const rows = result.current?.landlord ?? [];
    expect(rows[0]).toMatchObject({ urgent: true, to: "/rentals/requests/r2" });
    expect(rows.map((r) => r.text)).toEqual(expect.arrayContaining([
      "Terry T. wants to join. Is this your tenant?", "Terry T. says they paid $500.00. Did you get it?", "Your tenant asked for changes to the lease", "Settle the deposit by Jan 20, 2027",
    ]));
    expect(result.current?.tenant).toEqual([]);
  });
  // @mutate src/components/rentals/homesNeeds.tsx | urgent && (r.details_pending \|\| r.category === "other") ? | false ?
  it("landlord: an emergency sent before its details never reads 'Something else'", () => {
    const text = (o: object) => needs({ requests: [REQ({ urgency: "emergency", ...o })] }).result.current?.landlord[0].text;
    expect(text({ category: "other", details_pending: true })).toBe("Emergency at this home. Answer now");
    expect(text({ category: "plumbing", details_pending: false })).toMatch(/^Emergency: Plumbing/);
  });
  it("tenant: a lease to sign and a repair that says done", async () => {
    reads.lease = { h1: { open: { id: "L", status: "sent", template_version: "v", fields: {} }, signed: [] } };
    const { result } = needs({
      homes: [{ tenancy_id: "h1", label: "Oak", unit_label: "B" } as MyHome],
      requests: [REQ({ landlord_id: "x", tenant_id: "me", status: "done", closed_at: new Date().toISOString() })],
    });
    await waitFor(() => expect(result.current?.tenant).toHaveLength(2));
    expect(result.current?.tenant.map((r) => r.text)).toEqual(expect.arrayContaining(["Your lease is ready to read and sign", expect.stringMatching(/^Was it fixed\?/)]));
    expect(result.current?.landlord).toEqual([]);
  });
});
