/**
 * Admin audit 2026-12-27: Declutter in the money (ADM-09), who a campaign reaches (ADM-13), whole export files (ADM-14) and
 * one source for each Analytics number (ADM-21). The server half is src/test/pglite/adminAudit1227.pglite.mjs and
 * src/test/edge/marketingBlastConsentReach.test.ts.
 *
 * @mutate src/components/admin/adminAnalytics/adminAnalyticsHelpers.ts | const totalRevenue = jobRevenue + declutter.collected - declutter.refunded; | const totalRevenue = jobRevenue;
 * @mutate src/components/admin/adminAnalytics/adminAnalyticsHelpers.ts | Number(j.platform_fee_amount \|\| 0), 0) + declutter.fees; | Number(j.platform_fee_amount \|\| 0), 0);
 * @mutate src/components/admin/adminAnalytics/adminAnalyticsHelpers.ts |   const signedUp = profiles.length; |   const signedUp = customers.length;
 * @mutate src/components/admin/adminAnalytics/adminAnalyticsHelpers.ts | new Set<string>(declutterMoney.active); | new Set<string>();
 * @mutate src/components/admin/adminAnalytics/adminAnalyticsHelpers.ts | capturedJobs.length > 0 ? jobRevenue / | capturedJobs.length > 0 ? totalRevenue /
 * @mutate src/components/admin/adminAnalytics/adminAnalyticsHelpers.ts | new Date(now.getFullYear(), now.getMonth() - i, 1) | new Date(now.getFullYear(), now.getMonth() - i, now.getDate())
 * @mutate src/components/admin/declutterMoney.ts | Date.parse(l.at) < Date.parse(to) | true
 * @mutate src/components/admin/readEveryRow.ts |     if (got.length < PAGE) return rows; |     return rows;
 * @mutate src/components/admin/readEveryRow.ts | unwrap(await page(from, from + PAGE - 1)) | (await page(from, from + PAGE - 1)).data
 * @mutate src/components/admin/AdminMarketing.tsx | disabled={sending \|\| (!needsParish && !reach)} | disabled={sending}
 * @mutate src/components/admin/AdminMarketing.tsx | body: { count_only: true, subject: "", | body: { count_only: true, subject: "Count",
 * @mutate src/pages/admin/Admin.tsx | sumFees(revInRange) + declutter(dStart).fees | sumFees(revInRange)
 * @mutate src/components/admin/dashboard/DashboardHome.tsx | "Fees Collected (before card costs)" | "Platform Profit"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
  rpc: vi.fn(),
  saved: [] as { blob: Blob; filename: string }[],
  toastError: vi.fn(),
  tables: {} as Record<string, unknown[]>,
  failAt: null as number | null,
  seen: [] as string[],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: h.invoke },
    rpc: h.rpc,
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const k of ["select", "order"]) q[k] = () => q;
      q.eq = (col: string, v: unknown) => { h.seen.push(`${table}.${col}=${String(v)}`); return q; };
      q.range = async (from: number, to: number) =>
        h.failAt !== null && from >= h.failAt
          ? { data: null, error: { message: "timed out", code: "57014" } }
          : { data: (h.tables[table] ?? []).slice(from, to + 1), error: null };
      return q;
    },
  },
}));
vi.mock("@/lib/fileExport", () => ({ saveOrShareFile: async (f: { blob: Blob; filename: string }) => { h.saved.push(f); } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: h.toastError, success: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import AdminExport from "@/components/admin/AdminExport";
import AdminMarketing from "@/components/admin/AdminMarketing";
import { computeMetrics } from "@/components/admin/adminAnalytics/adminAnalyticsHelpers";
import { declutterTotals, type DeclutterMoneyLine } from "@/components/admin/declutterMoney";
import type { Job, Profile } from "@/components/admin/adminAnalytics/types";

const ROOT = join(__dirname, "..", "..", "..");
const sale = (over: Partial<DeclutterMoneyLine> = {}): DeclutterMoneyLine => ({
  kind: "sale", id: "s1", at: new Date().toISOString(), seller_id: "seller", buyer_id: "buyer", status: "handed_over",
  items_cents: 2000, delivery_cents: 0, tax_cents: 0, charged_cents: 2170, refunded_cents: 0, fees_cents: 170, ...over,
});
const profile = (id: string, over: Partial<Profile> = {}): Profile =>
  ({ user_id: id, created_at: new Date().toISOString(), email_verified: true, stripe_account_id: null, subscription_tier: null, ...over });
const job = (over: Record<string, unknown> = {}) =>
  ({ id: "j1", status: "completed", payment_status: "released", stripe_payment_intent_id: "pi_1", customer_id: "poster", helper_id: null, budget: 100,
    customer_fee_amount: 5, platform_fee_amount: 10, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), category: "moving", ...over }) as unknown as Job;

beforeEach(() => {
  h.invoke.mockReset();
  h.rpc.mockReset();
  h.toastError.mockReset();
  h.saved.length = 0;
  h.seen.length = 0;
  h.tables = {};
  h.failAt = null;
});

describe("ADM-09 / ADM-21: the Analytics numbers", () => {
  const people = [profile("poster"), profile("seller"), profile("lurker", { email_verified: false })];
  const m = computeMetrics(people, [job()], [], [], [{ amount_cents: 6399 }], { lines: [sale(), sale({ id: "s2", refunded_cents: 2170, fees_cents: 0 })], active: ["seller"] });

  it("a Declutter sale is in the payments and the fees, less what went back", () => {
    expect(m.totalRevenue).toBeCloseTo(105 + 21.7);
    expect(m.totalFees).toBeCloseTo(15 + 1.7);
    expect(m.monthlyData.reduce((n, r) => n + r.revenue, 0)).toBeCloseTo(m.totalRevenue);
    expect(m.monthlyData.reduce((n, r) => n + r.fees, 0)).toBeCloseTo(m.totalFees);
    expect(m.avgJobValue).toBe(105); // an average JOB: a sale is not in it
  });

  it("on the 31st the last six months are six different months, each counted once", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 31, 12) });
    try {
      const at = new Date().toISOString();
      const on31 = computeMetrics(people, [job({ created_at: at, updated_at: at })], [], [], [], { lines: [], active: [] });
      expect(new Set(on31.monthlyData.map((r) => r.month)).size).toBe(6);
      expect(on31.monthlyData.map((r) => r.revenue)).toEqual([0, 0, 0, 0, 0, 105]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Refunded is the refund records, not whole jobs", () => {
    expect(m.totalRefunded).toBeCloseTo(63.99 + 21.7);
    expect(m.refundCount).toBe(2);
  });

  it("both funnels start from everyone who signed up", () => {
    expect(m.customerFunnel[0]).toMatchObject({ label: "Signed up", count: 3 });
    expect(m.helperFunnel[0]).toMatchObject({ label: "Signed up", count: 3 });
    expect(m.customerFunnel[1]).toMatchObject({ count: 1, of: 3 });
    expect(m.helperFunnel[1]).toMatchObject({ label: "Email verified", count: 2, of: 3 });
  });

  it("someone who only used Declutter is still active", () => {
    expect(m.cohortRetention.reduce((n, c) => n + c.active, 0)).toBe(2); // the poster and the seller
  });

  it("a total covers the days asked for: from the first moment, up to but not at the last", () => {
    const lines = [sale({ id: "a", at: "2026-12-01T00:00:00Z" }), sale({ id: "b", at: "2026-12-15T00:00:00Z", kind: "bump", charged_cents: 300, fees_cents: 300 })];
    expect(declutterTotals(lines, "2026-12-01T00:00:00Z", "2026-12-15T00:00:00Z")).toEqual({ collected: 21.7, fees: 1.7, refunded: 0, sales: 1, bumps: 0 });
    expect(declutterTotals(lines)).toMatchObject({ sales: 1, bumps: 1, fees: 4.7 });
  });

  it("the home adds the same lines to every money tile, and calls fees fees", () => {
    const admin = readFileSync(join(ROOT, "src/pages/admin/Admin.tsx"), "utf8");
    for (const part of ["+ declutter().collected - declutter().refunded", "sumFees(paymentRows) + declutter().fees", "sumFees(revInRange) + declutter(dStart).fees", "declutter(dPrevStart, dStart).fees", "declutter(quarterStart).fees"]) {
      expect(admin).toContain(part);
    }
    const home = readFileSync(join(ROOT, "src/components/admin/dashboard/DashboardHome.tsx"), "utf8");
    expect(home).toContain('"Fees Collected (before card costs)"');
    expect(home).not.toMatch(/label=.*Profit/);
  });
});

describe("ADM-14: an export is every real row, or no file", () => {
  const rowsOf = async (i = 0) => (await h.saved[i]!.blob.text()).split("\n");

  it("2,300 jobs make a file of 2,300 rows, with test jobs left out by the server and no Test column", async () => {
    h.tables.jobs = Array.from({ length: 2300 }, (_, i) => ({ id: `job-${i}`, title: "Haul a couch", budget: 40 }));
    render(<AdminExport />);
    fireEvent.click(screen.getByRole("button", { name: "Export Jobs" }));
    await waitFor(() => expect(h.saved).toHaveLength(1));
    const rows = await rowsOf();
    expect(rows).toHaveLength(2301);
    expect(rows[2300]).toContain("job-2299");
    expect(rows[0]).not.toMatch(/Test/);
    expect(h.seen).toContain("jobs.is_seed=false");
  });

  it("a page that fails makes no file, and says so", async () => {
    h.tables.jobs = Array.from({ length: 2300 }, (_, i) => ({ id: `job-${i}`, status: "completed" }));
    h.failAt = 1000;
    render(<AdminExport />);
    fireEvent.click(screen.getByRole("button", { name: "Export Job Fees" }));
    await waitFor(() => expect(h.toastError).toHaveBeenCalled());
    expect(h.saved).toHaveLength(0);
  });

  it("Declutter has its own file, in dollars", async () => {
    h.rpc.mockResolvedValue({ data: { lines: [sale({ refunded_cents: 500 })], active: [] }, error: null });
    render(<AdminExport />);
    fireEvent.click(screen.getByRole("button", { name: "Export Declutter Sales" }));
    await waitFor(() => expect(h.saved).toHaveLength(1));
    expect(h.saved[0]!.filename).toMatch(/^declutter-sales-/);
    expect((await rowsOf())[1]).toContain('"20.00","0.00","0.00","21.70","5.00","1.70"');
  });
});

describe("ADM-13: the campaign says how many people it reaches", () => {
  const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminMarketing /></QueryClientProvider>);

  it("counts first, with nothing that an older copy of the function could send", async () => {
    h.invoke.mockResolvedValue({ data: { count: 133, by_parish: { Caddo: 4 } }, error: null });
    show();
    expect(await screen.findByText("This goes to 133 people.")).toBeInTheDocument();
    expect(h.invoke).toHaveBeenCalledWith("send-marketing-blast", { body: { count_only: true, subject: "", html: "", segment: "all" } });
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Send Campaign" }));
    expect(await screen.findByText("Send to 133 people?")).toBeInTheDocument();
    expect(h.invoke).toHaveBeenCalledTimes(1); // the count only: nothing went out
  });

  it("no count, no send", async () => {
    h.invoke.mockResolvedValue({ data: null, error: new Error("down") });
    show();
    expect(await screen.findByText(/Couldn’t count who gets this/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send Campaign" })).toBeDisabled();
  });
});
