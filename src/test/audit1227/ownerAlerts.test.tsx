/**
 * ADM-07 (audit 2026-12-27): the home said "27 Health alerts" and opened a list the owner could not read, act on or clear.
 * She is told only what touched members or money in the last 7 days, in a sentence, with a button that clears it.
 *
 * @mutate src/components/admin/adminHealth/ownerAlerts.ts | a.says === MONEY \|\| Date.parse(a.last_seen) >= since | Date.parse(a.last_seen) >= since
 * @mutate src/components/admin/adminHealth/ownerAlerts.ts | a.says === MONEY \|\| Date.parse(a.last_seen) >= since | true
 * @mutate src/components/admin/adminHealth/ownerAlerts.ts |       .eq("status", "open")\n |
 * @mutate src/components/admin/adminHealth/ownerAlerts.ts |     if (ONE_MISSED_RUN.test(r.source) \|\| CODE_CHECK.test(r.source)) return [];\n |
 * @mutate src/components/admin/adminHealth/ownerAlerts.ts |     return kind ? [{ ...r, says: kind.says(r), todo: kind.todo }] : []; |     return [{ ...r, says: kind?.says(r) ?? r.title, todo: "" }];
 * @mutate src/components/admin/adminHealth/OwnerAlertsCard.tsx | onClick={() => void handled(a)} | onClick={() => {}}
 * @mutate src/components/admin/adminHealth/AdminPhoneNote.tsx |   const real = ids.filter((id) => !test.has(id)); |   const real = ids;
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], ops: [] as unknown[][], rpc: [] as unknown[][], tokens: [] as string[], fail: false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.rpc.push([name, args]);
      if (name === "admin_test_user_ids") return { data: ["test-admin"], error: null };
      if (name === "admin_alert_handled") db.rows = db.rows.filter((r) => r.id !== args.p_id);
      return { data: true, error: null };
    },
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      let who: string[] = [];
      for (const op of ["select", "eq", "in", "gte", "order", "limit"]) b[op] = (...a: unknown[]) => { if (table === "ops_alert_ledger") db.ops.push([op, ...a]); if (op === "in") who = a[1] as string[]; return b; };
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve(
        db.fail ? { data: null, error: { message: "down", code: "500" }, count: null }
          : table === "user_roles" ? { data: [{ user_id: "owner" }, { user_id: "test-admin" }], error: null }
            : table === "push_tokens" ? { data: null, count: db.tokens.filter((t) => who.includes(t)).length, error: null }
              : { data: db.rows, error: null }).then(ok);
      return b;
    },
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), message: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { fetchOwnerAlerts, ownerAlerts } from "@/components/admin/adminHealth/ownerAlerts";
import { OwnerAlertsCard } from "@/components/admin/adminHealth/OwnerAlertsCard";
import { AdminPhoneNote } from "@/components/admin/adminHealth/AdminPhoneNote";

const row = (id: string, source: string, title: string, count = 1) => ({ id, source, title, count, last_seen: "2026-12-26T18:00:00Z" });
const show = (ui: ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
beforeEach(() => { db.rows = []; db.ops = []; db.rpc = []; db.tokens = []; db.fail = false; });

describe("what the owner is told", () => {
  it("a mistyped address, a weak password, one missed run and a red build are not hers", () => {
    expect(ownerAlerts([
      row("a", "sentry:assets/NotFound", "error: 404 — non-existent route: /you"),
      row("b", "sentry:assets/shared-late", "authweakpassworderror: password should contain at least one character of each"),
      row("c", "cron-http", "cron http failure: refund-request-sweep returned 503"),
      row("d", "nightly-red", "nightly-red: declutter-payout-proof"),
      row("e", "cron-startup-timeout", "pg_cron could not start # scheduled run(s) in the last #"),
    ])).toEqual([]);
  });

  it("members and money are, each in plain words", () => {
    expect(ownerAlerts([
      row("a", "ops-alert:money_at_risk", "money reconciliation found # discrepancy"),
      row("b", "user-error-screen", "/jobs · error screen shown: we couldn't load your account."),
      row("c", "uptime", "louisiana helpr is down"),
      row("d", "email-dlq-auth", "# message(s) in the auth_emails_dlq dead-letter queue"),
    ]).map((a) => a.says)).toEqual([
      "Something went wrong with money.", "Members saw an error on /jobs.", "The website was down.", "Some emails to members didn't go out.",
    ]);
  });

  it("asks only for what is open and serious; a member problem leaves after 7 days, money never does on its own", async () => {
    const at = (id: string, source: string, title: string, last_seen: string) => ({ ...row(id, source, title), last_seen });
    db.rows = [
      at("new", "user-error-screen", "/jobs · error screen shown", "2026-12-27T00:00:00Z"),
      at("old", "user-error-screen", "/you · error screen shown", "2026-12-20T00:00:00Z"),
      at("money", "ops-alert:money_at_risk", "money reconciliation found # discrepancy", "2026-10-01T00:00:00Z"),
    ];
    const got = await fetchOwnerAlerts(Date.parse("2026-12-28T00:00:00Z"));
    expect(got.map((a) => a.id)).toEqual(["new", "money"]);
    expect(db.ops).toContainEqual(["eq", "status", "open"]);
    expect(db.ops).toContainEqual(["in", "severity", ["fatal", "critical", "error"]]);
  });

  it("a failed read is an error, never 'nothing needs you'", async () => {
    db.fail = true;
    await expect(fetchOwnerAlerts()).rejects.toBeTruthy();
    show(<OwnerAlertsCard />);
    expect(await screen.findByText(/Couldn’t check/)).toBeTruthy();
    expect(screen.queryByTestId("owner-alerts-none")).toBeNull();
  });

  it("Mark Handled clears the row", async () => {
    db.rows = [row("a", "user-error-screen", "/jobs · error screen shown", 3)];
    show(<OwnerAlertsCard />);
    expect((await screen.findByTestId("owner-alert")).textContent).toContain("3 times, last on Dec 26, 2026.");
    fireEvent.click(screen.getByRole("button", { name: "Mark Handled" }));
    await waitFor(() => expect(db.rpc).toContainEqual(["admin_alert_handled", { p_id: "a" }]));
    expect(await screen.findByTestId("owner-alerts-none")).toBeTruthy();
  });
});

describe("the phone note", () => {
  it("shows the steps while no real admin has a phone, a test admin's phone not counting", async () => {
    db.tokens = ["test-admin"];
    show(<AdminPhoneNote />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Your phone gets no alerts from the app.*Settings, Notifications/s);
  });

  it("is gone once one does", async () => {
    db.tokens = ["owner"];
    const { container } = show(<AdminPhoneNote />);
    await waitFor(() => expect(db.rpc.length).toBe(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });
});
