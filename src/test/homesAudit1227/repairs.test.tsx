/**
 * How a repair ends (homes audit 12-27). HOM-14: an approved repair with no job could only be posted; the landlord can now
 * take another way. HOM-15: "Was it fixed?" is asked with or without a job. HOM-35: the tenant can say a visit time does
 * not work. HOM-45: each side reads the state in its own words. HOM-34: the tenant's words become a public job, so the
 * tenant is told, the emergency comes along, and the photos never do.
 * Server half: homesAudit1227.pglite.mjs.
 *
 * @mutate src/components/rentals/MaintenanceRequestView.tsx |   const free = r.status === "approved" && job.booking === "none"; |   const free = false;
 * @mutate src/components/rentals/MaintenanceRequestView.tsx | \|\| r.status === "landlord_handling" \|\| r.status === "done"); | );
 * @mutate src/components/rentals/MaintenanceRequestView.tsx | mutationFn: (at: string) => declineVisit(id, at, visitNote) | mutationFn: (at: string) => declineVisit(id, at, "")
 * @mutate src/components/rentals/EmergencyReport.tsx |  hint={t("hm.req.whoReads")} |
 * @mutate src/pages/post-job/maintenancePrefill.ts |   const emergency = row.urgency === "emergency"; |   const emergency = false;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const state = vi.hoisted(() => ({ r: null as unknown, job: { jobId: null as string | null, booking: "none", jobStatus: null as string | null } }));
const api = vi.hoisted(() => {
  const ok = () => vi.fn(async (..._a: unknown[]) => undefined);
  return { answerFixed: ok(), approveRequest: ok(), cancelRequestJob: ok(), closeRequest: ok(), confirmVisit: ok(), declineRequest: ok(), declineVisit: ok(), withdrawRequest: ok(), addRequestDetails: ok(), fileRequest: ok(), reportEmergency: ok() };
});
vi.mock("@/lib/rentals/api", () => ({
  ...api, readTold: (v: unknown) => v, signedFileUrl: async () => "x", fetchRequest: async () => state.r, fetchRequestPhotos: async () => [],
  fetchRequestJobState: async () => state.job, fetchRequestJobPhotos: async () => [],
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" } }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, gate: (_k: string, go: () => void) => go, gatedProps: () => ({}) }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

import MaintenanceRequestView from "@/components/rentals/MaintenanceRequestView";
import { MaintenanceRequestForm } from "@/components/rentals/MaintenanceRequestForm";
import { requestStatusLabel } from "@/lib/rentals/copy";
import { buildMaintenancePrefill } from "@/pages/post-job/maintenancePrefill";
import { enHomes } from "@/lib/i18n/enHomes";
import { esHomes } from "@/lib/i18n/esHomes";

const RID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const REQ = { id: RID, status: "approved", landlord_id: "me", tenant_id: "x", tenancy_id: "t1", category: "plumbing", description: "Sink drips all night.", urgency: "soon", access_windows: "", pets_on_site: false,
  ok_to_enter_alone: false, property_label: "Oak", unit_label: "B", created_at: "2026-12-20T06:00:00Z", decided_at: "2026-12-20T07:00:00Z", decline_reason_code: null, decline_reason_text: null, job_id: null,
  tenant_answered_at: null, tenant_says_fixed: null, tenant_fixed_note: null, auto_approved: false, details_pending: false, emergency_told: null, visit_job_id: null, visit_proposed_for: null, visit_confirmed_at: null, visit_declined_at: null };
const open = (r: object, job = { jobId: null as string | null, booking: "none", jobStatus: null as string | null }) => {
  cleanup();
  state.r = { ...REQ, ...r };
  state.job = job;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/rentals/requests/${RID}`]}>
        <Routes><Route path="/rentals/requests/:id" element={<MaintenanceRequestView />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};
beforeEach(() => vi.clearAllMocks());

describe("a repair ends the way it really ended", () => {
  it("HOM-14: approved with no job, the landlord can mark it done or change the answer", async () => {
    open({});
    expect(await screen.findByRole("button", { name: "Post the repair job" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark it done" }));
    await waitFor(() => expect(api.closeRequest).toHaveBeenCalledWith(RID));
    open({});
    fireEvent.click(await screen.findByRole("button", { name: "Change my answer" }));
    fireEvent.click(screen.getByLabelText("I'll handle it myself"));
    fireEvent.click(screen.getByRole("button", { name: "Send my answer" }));
    await waitFor(() => expect(api.declineRequest).toHaveBeenCalledWith(RID, "handle_myself", ""));
  });
  it("HOM-14: a booked repair offers none of that", async () => {
    open({ job_id: "j1" }, { jobId: "j1", booking: "booked", jobStatus: "accepted" });
    expect(await screen.findByText(/A Helpr is booked/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark it done" })).toBeNull();
  });
  it("HOM-15: the tenant is asked if it was fixed when the landlord did it himself", async () => {
    open({ landlord_id: "x", tenant_id: "me", status: "done", closed_at: "2026-12-26T00:00:00Z" });
    fireEvent.click(await screen.findByRole("button", { name: "No, not fixed" }));
    await waitFor(() => expect(api.answerFixed).toHaveBeenCalledWith(RID, false, ""));
  });
  it("HOM-35: a visit time that doesn't work goes back with when they could come", async () => {
    const at = "2099-01-02T15:00:00+00:00";
    open({ landlord_id: "x", tenant_id: "me", job_id: "j1", visit_job_id: "j1", visit_proposed_for: at }, { jobId: "j1", booking: "booked", jobStatus: "accepted" });
    fireEvent.click(await screen.findByRole("button", { name: "I can't then" }));
    fireEvent.change(screen.getByLabelText("When could they come?"), { target: { value: "After 5 PM" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask for another time" }));
    await waitFor(() => expect(api.declineVisit).toHaveBeenCalledWith(RID, at, "After 5 PM"));
  });
  it("HOM-45: each side reads its own words, and the tenant's answer is the last word", () => {
    const r = { status: "submitted", tenant_says_fixed: null };
    expect([requestStatusLabel(r, "landlord"), requestStatusLabel(r, "tenant")]).toEqual(["Waiting for you", "Waiting for your landlord"]);
    expect(requestStatusLabel({ status: "done", tenant_says_fixed: false }, "landlord")).toBe("Your tenant says it isn't fixed");
  });
});

describe("HOM-34: the tenant's words and photos", () => {
  it("the tenant is told who may read the words before typing them", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MaintenanceRequestForm tenancyId="t1" uid="me" onFiled={() => {}} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Request a repair" }));
    const box = screen.getByLabelText("Describe the problem");
    expect(document.getElementById(box.getAttribute("aria-describedby") ?? "")?.textContent).toMatch(/Helprs can read these words.*photos aren't shown to the public/);
  });
  it("the job keeps the word emergency and never carries the photos", () => {
    const row = { ...REQ, urgency: "emergency", property_address: "1 Oak St", access_notes: "", approved_budget_cents: null, jobs: null };
    const p = buildMaintenancePrefill(row as never);
    expect(p.title).toBe("Emergency: Plumbing");
    expect(p.description).toContain("Emergency rental repair.");
    expect(Object.keys(p).filter((k) => /photo/i.test(k))).toEqual([]);
    expect(buildMaintenancePrefill({ ...row, urgency: "soon" } as never).title).toBe("Plumbing repair");
  });
});

// @mutate src/lib/i18n/enHomes.ts | Your amount is a reminder you see when you price the job, not a limit. | A job for it can cost up to that much.
// @mutate src/lib/i18n/esHomes.ts | El monto es un recordatorio que ve al poner el precio del trabajo, no un límite. | Un trabajo puede costar hasta ese monto.
describe("HOM-14: the approve-for-me words promise no cap, because nothing enforces one", () => {
  it("says every repair but an emergency is approved, and the amount is only a reminder, in both languages", () => {
    // The landlord's line on an approved request says it too (hm.rq.autoLandlord).
    const said = ([k]: [string, unknown]) => k.startsWith("hm.auto.") || k === "hm.rq.autoLandlord";
    const en = Object.entries(enHomes).filter(said);
    const es = Object.entries(esHomes).filter(said);
    expect(en.length).toBeGreaterThan(6);
    expect(en.map(([, v]) => v).join(" ")).not.toMatch(/up to that much|Up to \(|Small repairs|under your amount/);
    expect(es.map(([, v]) => v).join(" ")).not.toMatch(/hasta ese monto|Hasta \(|pequeñas|dentro de su monto/);
    expect(enHomes["hm.auto.what"]).toMatch(/whatever it ends up costing[\s\S]*a reminder you see when you price the job, not a limit/);
    expect(esHomes["hm.auto.what"]).toMatch(/cuesten lo que cuesten[\s\S]*un recordatorio[\s\S]*no un límite/);
  });
});
