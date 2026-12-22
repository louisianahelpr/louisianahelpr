/**
 * FTU-1356 / FTU-0674: the statement lists every kind of money paid to the member (sales, deliveries, tips, referral
 * cash-outs), adds it up once, still downloads for someone with no jobs, and stays jobs-only before the read is live.
 *
 * @mutate src/components/EarningsExport.tsx | if (!rows.length && !other?.length) { | if (!rows.length) {
 * @mutate src/components/EarningsExport.tsx | sumDollars([totNet, ...groups.map((g) => g.total)]) | sumDollars([totNet])
 * @mutate src/lib/otherEarnings.ts | if (isMissingRpcNamed(result.error, "get_other_earnings_export")) return null; |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ jobs: [] as unknown[], other: { data: [] as unknown[] | null, error: null as unknown }, files: [] as Blob[], toast: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(h.toast, { error: vi.fn(), success: vi.fn() }) }));
const noTips = vi.hoisted(() => {
  const q = { select: () => q, eq: () => q, order: () => q, range: () => q, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) };
  return q;
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => noTips, rpc: vi.fn(async (fn: string) => (fn === "get_other_earnings_export" ? h.other : { data: h.jobs, error: null })) },
}));
vi.mock("@/lib/fileExport", () => ({ saveOrShareFile: vi.fn(async (f: { blob: Blob }) => { h.files.push(f.blob); }) }));

import { EarningsExport } from "@/components/EarningsExport";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";

const job = { job_id: "j1", date_completed: "2026-03-04", job_title: "Mow the yard", category: "yard_work", parish: "Lafayette", tax_status: "exempt", gross_budget: 50, platform_fee: 0, parish_tax_collected: 0, net_payout: 45 };
const other = [
  { kind: "sale", date_paid: "2026-02-10", title: "Sofa, blue", amount: 40.1 },
  { kind: "tip", date_paid: "2026-03-05", title: "Mow the yard", amount: 5.2 },
  { kind: "referral", date_paid: "2026-04-01", title: null, amount: 10 },
];
const csv = async () => {
  render(<EarningsExport helperId="h1" helperName="Pat" open onOpenChange={() => {}} hideTrigger />);
  fireEvent.click(screen.getByRole("button", { name: /Download CSV/ }));
  await waitFor(() => expect(h.files).toHaveLength(1));
  return h.files[0].text();
};
beforeEach(() => { h.files.length = 0; h.jobs = [job]; h.other = { data: other, error: null }; h.toast.mockClear(); });
afterEach(cleanup);

describe("FTU-1356 / FTU-0674: the earnings statement", () => {
  it("lists sales, tips and referral cash-outs with a subtotal each and one total", async () => {
    const text = await csv();
    expect(text).toContain('Sale,2026-02-10,"Sofa, blue",40.10');
    expect(text).toMatch(/2026-04-01,,10\.00/);
    expect(text).toContain(`${enMoneyPages["mny.x.subtotal.job"]},,,45.00`);
    expect(text).toContain(`${enMoneyPages["mny.x.allPaid"]},,,100.30`);
    expect(text).toContain(enMoneyPages["mny.x.tipsListed"]);
  });

  it("still downloads for a member whose only money was sales, with no empty jobs table", async () => {
    h.jobs = [];
    const text = await csv();
    expect(text).toContain(`${enMoneyPages["mny.x.allPaid"]},,,55.30`);
    expect(text).not.toContain("Job Title");
  });

  it("is jobs only, and says tips are not in it, before the database has the read", async () => {
    h.other = { data: null, error: { code: "PGRST202", message: "Could not find the function public.get_other_earnings_export(_end_date, _member_id, _start_date) in the schema cache" } };
    const text = await csv();
    expect(text).toContain("Mow the yard");
    expect(text).toContain(enMoneyPages["mny.x.csvNoTips"]);
    expect(text).not.toContain(enMoneyPages["mny.x.allPaid"]);
  });
});
