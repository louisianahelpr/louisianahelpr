/**
 * Audit 2026-12-27, admin: things one tap did to a member with no question, and what the audit log then said.
 *
 * ADM-16 Lift Ban ran at once and stayed on while it worked, so a second tap told the member twice.
 * ADM-17 "Investigating" was logged as "report dismissed", and an assignment that failed was logged as done.
 * ADM-18 "Resolve: Action Taken" told the reporter on one tap; the words were only in a hover title, which a phone never
 *        shows; a closed report or ticket could not be opened again.
 * ADM-22 a dismissed support ticket was counted under Resolved too.
 *
 * @mutate src/components/admin/userDetail/ActionsTab.tsx | disabled={lifting} onClick={() => setAskLift(true)} | onClick={() => void liftBan()}
 * @mutate src/components/admin/userDetail/ActionsTab.tsx | disabled={lifting} | disabled={false}
 * @mutate src/components/admin/AdminReports.tsx | onClick={() => setClosing({ report, status: "resolved" })} | onClick={() => updateStatus(report.id, "resolved")}
 * @mutate src/components/admin/AdminReports.tsx | investigating: "report_investigating", | investigating: "report_dismissed",
 * @mutate src/components/admin/AdminReports.tsx | onClick={() => updateStatus(report.id, "pending")} | onClick={() => updateStatus(report.id, "resolved")}
 * @mutate src/components/admin/AdminSupport.tsx | (filter !== "resolved" && !dismissedOnly) \|\| row.status === filter | true
 * @mutate src/components/admin/AdminSupport.tsx | void updateStatus(ticket.id, "pending") | void updateStatus(ticket.id, "resolved")
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Tabs } from "@/components/ui/tabs";
import type { ComponentProps, ReactElement } from "react";

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  rpc: {} as Record<string, unknown>,
  updates: [] as { table: string; patch: Record<string, unknown> }[],
  updateError: null as { message: string; code?: string } | null,
}));
vi.mock("@/integrations/supabase/client", () => {
  const CHAIN = ["select", "neq", "in", "is", "not", "or", "order", "gte", "lte", "gt", "lt", "filter", "range", "limit"];
  const builder = (t: string) => {
    const eqs: [string, unknown][] = [];
    let writing = false;
    const b: Record<string, unknown> = {};
    for (const m of CHAIN) b[m] = () => b;
    b.eq = (k: string, v: unknown) => { eqs.push([k, v]); return b; };
    b.insert = () => b;
    b.update = (patch: Record<string, unknown>) => { writing = true; if (!db.updateError) db.updates.push({ table: t, patch }); return b; };
    const out = () => (writing ? (db.updateError ? { data: null, error: db.updateError } : { data: [{ id: "x" }], error: null })
      : { data: (db.tables[t] ?? []).filter((r) => eqs.every(([k, v]) => !(k in r) || r[k] === v)), error: null });
    b.maybeSingle = async () => ({ data: (out().data ?? [])[0] ?? null, error: null });
    b.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(out()).then(ok, no);
    return b;
  };
  return {
    supabase: {
      from: builder,
      rpc: async (name: string) => ({ data: db.rpc[name] ?? [], error: null }),
      functions: { invoke: async () => ({ data: {}, error: null }) },
      auth: { getUser: async () => ({ data: { user: { id: "admin-1" } }, error: null }), getSession: async () => ({ data: { session: null }, error: null }) },
      channel: () => { const ch = { on: () => ch, subscribe: () => ch }; return ch; },
      removeChannel: () => undefined,
    },
  };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), message: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const logged = vi.hoisted(() => vi.fn());
vi.mock("@/lib/adminAudit", () => ({ logAdminAction: (...a: unknown[]) => logged(...a) }));
for (const [path, name] of [["UserAuditLog", "UserAuditLog"], ["DeclutterAmountsOwed", "DeclutterAmountsOwed"], ["DeclutterManagers", "DeclutterManagers"], ["DeclutterMemberStrikes", "DeclutterMemberStrikes"], ["ActiveRestriction", "ActiveRestriction"]] as const) {
  vi.doMock(`@/components/admin/userDetail/${path}`, () => ({ [name]: () => null }));
}
vi.doMock("@/components/admin/AdminUserNotes", () => ({ default: () => null }));
vi.doMock("@/components/admin/UserVerificationHistory", () => ({ default: () => null }));

const { default: AdminReports } = await import("@/components/admin/AdminReports");
const { default: AdminSupport, fetchSupportTickets } = await import("@/components/admin/AdminSupport");
const { ActionsTab } = await import("@/components/admin/userDetail/ActionsTab");

const show = (ui: ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const statuses = () => db.updates.filter((u) => u.table === "reports").map((u) => u.patch.status);

const reportRow = (over: Record<string, unknown> = {}) => ({
  id: "r-1", reporter_id: "u-2", reported_id: "u-1", reported_type: "user", reason: "spam", description: "Asks people to pay off the app.",
  status: "pending", created_at: "2026-12-20T12:00:00Z", updated_at: "2026-12-20T12:00:00Z", assigned_to: null, resolution_notes: null, ...over,
});
beforeEach(() => {
  db.updates.length = 0;
  db.updateError = null;
  db.rpc = {};
  logged.mockReset();
  db.tables = {
    reports: [reportRow()],
    profiles: [{ user_id: "u-1", full_name: "Clementine Arceneaux" }, { user_id: "u-2", full_name: "Hank Broussard" }],
  };
});

describe("ADM-18: closing a report asks first, and can be undone", () => {
  it("Resolve shows what the reporter will read, and saves only after a yes", async () => {
    show(<AdminReports />);
    fireEvent.click(await screen.findByRole("button", { name: /Resolve: Action Taken/ }));
    await settle();
    expect(statuses()).toEqual([]);
    expect(screen.getByText(/We looked into it and took action\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close Report" }));
    await waitFor(() => expect(statuses()).toEqual(["resolved"]));
  });

  it("a closed report has Reopen, which puts it back in New and is logged as that", async () => {
    db.tables.reports = [reportRow({ status: "resolved" })];
    show(<AdminReports />);
    fireEvent.click(await screen.findByRole("button", { name: /^Resolved/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Reopen" }));
    await waitFor(() => expect(statuses()).toEqual(["pending"]));
    await waitFor(() => expect(logged.mock.calls[0]?.[0]).toBe("report_reopened"));
  });
});

describe("ADM-17: the audit log says what was done", () => {
  it("Investigating is logged as investigating", async () => {
    show(<AdminReports />);
    await screen.findByRole("button", { name: /Assign to Me/ });
    const all = screen.getAllByRole("button", { name: /^Investigating/ });
    fireEvent.click(all[all.length - 1]);
    await waitFor(() => expect(logged.mock.calls[0]?.[0]).toBe("report_investigating"));
  });

  it("an assignment that failed is not logged as done", async () => {
    db.updateError = { message: "down", code: "XX000" };
    show(<AdminReports />);
    fireEvent.click(await screen.findByRole("button", { name: /Assign to Me/ }));
    await settle();
    await settle();
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("ADM-22 / ADM-18: support tickets", () => {
  const ticket = (id: string, status: string) => ({ id, reporter_id: null, reason: "[Other] Hi", description: "Hello", status, created_at: "2026-12-20T12:00:00Z", reporter_name: "Ann", reporter_email: "a@example.com", support_tier: "free" });

  it("each closed ticket is in one tab", async () => {
    db.rpc.admin_support_queue = [ticket("a", "resolved"), ticket("b", "dismissed")];
    expect((await fetchSupportTickets("resolved")).map((t) => t.id)).toEqual(["a"]);
    expect((await fetchSupportTickets("dismissed")).map((t) => t.id)).toEqual(["b"]);
    expect((await fetchSupportTickets("all")).map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("a closed ticket can be reopened", async () => {
    db.rpc.admin_support_queue = [ticket("a", "resolved")];
    show(<AdminSupport />);
    fireEvent.click(await screen.findByRole("button", { name: /^All/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Reopen" }));
    await waitFor(() => expect(statuses()).toEqual(["pending"]));
  });
});

describe("ADM-16: Lift Ban", () => {
  it("asks first, and is off while it works", async () => {
    let done: () => void = () => {};
    const unban = vi.fn(() => new Promise<void>((r) => { done = r; }));
    const profile = { id: "p", user_id: "u-1", full_name: "Clementine Arceneaux", email: "c@example.com", idv_status: null, stripe_account_id: null } as unknown as ComponentProps<typeof ActionsTab>["viewProfile"];
    const nothing = vi.fn();
    show(
      <Tabs defaultValue="actions">
        <ActionsTab viewProfile={profile} viewBanStatus="permanently_banned" lastLoginSummary={null} unbanUser={unban} viewHistoryFor={nothing} setBanProfile={nothing}
          setDeleteProfile={nothing} setManualVerifyProfile={nothing} setWarningProfile={nothing} setResetPwProfile={nothing} />
      </Tabs>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Lift Ban" }));
    expect(unban).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Let this member back in?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lift Ban" }));
    await waitFor(() => expect(unban).toHaveBeenCalledTimes(1));
    expect((screen.getByRole("button", { name: "Lifting…" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { done(); });
    expect((await screen.findByRole("button", { name: "Lift Ban" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
