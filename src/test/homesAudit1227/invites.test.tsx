/**
 * Who joins a home (homes audit 12-27). HOM-02: anyone with the link became the tenant and the landlord never saw who:
 * now the landlord reads the name and says yes or no, and everywhere a home says who is in it. HOM-17: the invite page
 * names the home and the landlord, or says at once that the link is dead.
 * Server half (nothing about the home opens before the yes): homesAudit1227.pglite.mjs, HOM-02.
 *
 * @mutate src/components/rentals/UnitTenants.tsx |         <Button type="button" size="sm" variant="outline" disabled={m.isPending} onClick={() => setRefusing(true)}> |         <Button type="button" size="sm" variant="outline" disabled={m.isPending} onClick={() => m.mutate(true)}>
 * @mutate src/components/rentals/UnitTenants.tsx |         return who ? <JoinRequest key={x.id} person={who} onDone={onChange} /> : null; |         return who ? null : null;
 * @mutate src/components/rentals/RentalsInviteView.tsx |       ) : i?.state === "dead" ? ( |       ) : false ? (
 * @mutate src/components/rentals/RentalsInviteView.tsx | navigate(`/rentals?tab=rent&home=${id}`, { replace: true }); | navigate("/rentals", { replace: true });
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const api = vi.hoisted(() => ({
  confirmTenant: vi.fn(async (..._a: unknown[]) => undefined), acceptInvite: vi.fn(async (..._a: unknown[]) => "ten1"), fetchInvite: vi.fn(),
  inviteTenant: vi.fn(async () => "a".repeat(64)), endTenancy: vi.fn(async () => undefined),
}));
vi.mock("@/lib/rentals/api", () => api);
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title: string; children: React.ReactNode }) => <main><h1>{title}</h1>{children}</main> }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/components/rentals/RentPanel", () => ({ RentPanel: () => <p>rent</p> }));
vi.mock("@/components/rentals/DepositPanel", () => ({ DepositPanel: () => null }));
vi.mock("@/components/rentals/LeasePanel", () => ({ LeasePanel: () => null }));

// Homes on for this member; the closed gate has its own tests (fixQueue1203/q4-29, homesGateFailedRead1223).
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ failed: false, tryAgain: () => {} }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "me" }, isReady: true }) }));

import RentalsInvitePage from "@/pages/rentals/RentalsInvitePage";
import { UnitTenants } from "@/components/rentals/UnitTenants";
import type { HomePerson, RentalProperty, RentalUnit, UnitTenancy } from "@/lib/rentals/api";

const Where = () => <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;
const wrap = (ui: React.ReactElement, at = "/rentals") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/rentals/invite/:token" element={ui} />
        <Route path="*" element={<>{at.includes("invite") ? null : ui}<Where /></>} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
const P = { id: "p1", label: "Oak", street_address: "1 Oak St", city: "Lafayette", zip_code: "70501" } as RentalProperty;
const U = { id: "u1", property_id: "p1", label: "B" } as RentalUnit;
const row = (id: string, status: string) => ({ id, unit_id: "u1", status, accepted_at: "2026-12-27T18:00:00Z", invite_expires_at: "2099-01-01T00:00:00Z", created_at: "2026-12-27T18:00:00Z" }) as UnitTenancy;
const who = (id: string, status: "joining" | "active", name: string): HomePerson => ({ tenancy_id: id, side: "landlord", status, name, label: "Oak", unit_label: "B", city: "Lafayette", since: "2026-12-27T18:00:00Z" });
const unit = (tenancies: UnitTenancy[], people: HomePerson[], onChange = () => {}) =>
  <UnitTenants p={P} unit={U} tenancies={tenancies} people={people} canInvite onChange={onChange} />;

beforeEach(() => vi.clearAllMocks());

describe("the landlord sees who joined and can refuse (HOM-02)", () => {
  it("names the person, and yes opens the home to them", async () => {
    const onChange = vi.fn();
    wrap(unit([row("j1", "joining")], [who("j1", "joining", "Terry T.")], onChange));
    expect(screen.getByText("Terry T. wants to join")).toBeTruthy();
    expect(screen.getByTestId("join-request").textContent).toContain("Oak, B");
    // Nothing of the home's records shows for someone the landlord has not said yes to.
    expect(screen.queryByText("rent")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Yes, my tenant" }));
    await waitFor(() => expect(api.confirmTenant).toHaveBeenCalledWith("j1", true));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
  });
  it("no asks first, then closes the link", async () => {
    wrap(unit([row("j1", "joining")], [who("j1", "joining", "Terry T.")]));
    fireEvent.click(screen.getByRole("button", { name: "No, not my tenant" }));
    expect(api.confirmTenant).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Turn away" }));
    await waitFor(() => expect(api.confirmTenant).toHaveBeenCalledWith("j1", false));
  });
  it("a home someone lives in says who, with their records", () => {
    wrap(unit([row("a1", "active")], [who("a1", "active", "Terry T.")]));
    expect(screen.getByText("Terry T.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Message Terry T." })).toBeTruthy();
    expect(screen.getByText("rent")).toBeTruthy();
  });
});

describe("the invite page (HOM-17)", () => {
  const INFO = { tenancy_id: null, label: "Oak", unit_label: "B", city: "Lafayette", landlord_name: "Dana L." };
  const openLink = () => wrap(<RentalsInvitePage />, `/rentals/invite/${"a".repeat(64)}`);
  it("names the home, the city and the landlord, then opens Renting at that home", async () => {
    api.fetchInvite.mockResolvedValue({ state: "open", ...INFO });
    openLink();
    expect(await screen.findByText("Dana L. invited you")).toBeTruthy();
    expect(screen.getByText("Oak, B, Lafayette")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect((await screen.findByTestId("where")).textContent).toBe("/rentals?tab=rent&home=ten1");
  });
  it("a dead link says so at once, with nothing to press that can only fail", async () => {
    api.fetchInvite.mockResolvedValue({ state: "dead" });
    openLink();
    expect(await screen.findByText("This link doesn't work any more")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  });
  it("someone waiting for the landlord's yes is told so", async () => {
    api.fetchInvite.mockResolvedValue({ state: "waiting", ...INFO, tenancy_id: "ten1" });
    openLink();
    expect(await screen.findByText("Waiting for Dana L. to confirm you're the tenant.")).toBeTruthy();
  });
});
