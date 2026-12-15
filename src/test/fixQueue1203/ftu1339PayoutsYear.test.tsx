/**
 * FTU-1339 (first-time-user audit 12-03, High): the payouts CSV's "Total Net Payouts" and the 1099-K year-to-date sum
 * were built from stripe-payouts' first page (the last 20 payouts), and the CSV only ever exported this year. The CSV
 * and the banner now read the whole year (`{ payouts_year }`) whenever the first page does not reach back past Jan 1,
 * a year that could not be read in full is refused (never exported short), and the menu offers this year and last.
 *
 * @mutate src/components/profile/earningsTab/usePayoutsCsvExport.ts |     if (!pageCoversYear(payouts, hasMore, year)) { |     if (false) {
 * @mutate src/components/profile/earningsTab/use1099kBanner.ts |   const yearPayouts = needYear && yearRead.data?.complete ? yearRead.data.payouts : payouts; |   const yearPayouts = payouts;
 * @mutate src/components/profile/earningsTab/usePayoutsCsvExport.ts |     const years = new Set<number>([now, now - 1]); |     const years = new Set<number>([now]);
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const invoke = vi.fn();
const saved: { filename: string; text: string }[] = [];
const toastError = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }) }));
vi.mock("@/lib/fileExport", () => ({
  saveOrShareFile: async ({ blob, filename }: { blob: Blob; filename: string }) => { saved.push({ filename, text: await blob.text() }); },
}));

import { usePayoutsCsvExport } from "@/components/profile/earningsTab/usePayoutsCsvExport";
import { use1099kBanner } from "@/components/profile/earningsTab/use1099kBanner";

const year = new Date().getFullYear();
const day = (y: number, m: number, d: number) => Math.floor(new Date(y, m, d, 12).getTime() / 1000);
const po = (i: number, arrival: number, amount = 1000) => ({ id: `po_${i}`, amount, currency: "usd", status: "paid", arrival_date: arrival, method: "standard", created: arrival, description: null });
/** The first page: the 20 newest payouts, all this year, and Stripe has more. */
const page = Array.from({ length: 20 }, (_, i) => po(i, day(year, 0, 25 - i)));
/** The whole year: 300 payouts of $10 = $3,000. */
const wholeYear = Array.from({ length: 300 }, (_, i) => po(i, day(year, 0, 1) + i * 3600));

describe("FTU-1339: the payouts CSV is the whole year", () => {
  beforeEach(() => { invoke.mockReset(); saved.length = 0; toastError.mockReset(); });

  it("reads the year when the first page is not all of it, and totals every payout", async () => {
    invoke.mockResolvedValue({ data: { year, payouts: wholeYear, complete: true }, error: null });
    const { result } = renderHook(() => usePayoutsCsvExport(page as never, true));
    await act(async () => { await result.current.handleExportCSV(year); });
    expect(invoke).toHaveBeenCalledWith("stripe-payouts", { body: { payouts_year: year } });
    expect(saved).toHaveLength(1);
    expect(saved[0].text.split("\n").length).toBeGreaterThan(300);
    expect(saved[0].text).toContain("3000");
  });

  it("a year Stripe could not answer in full is refused, never exported short", async () => {
    invoke.mockResolvedValue({ data: { year, payouts: wholeYear.slice(0, 50), complete: false }, error: null });
    const { result } = renderHook(() => usePayoutsCsvExport(page as never, true));
    await act(async () => { await result.current.handleExportCSV(year); });
    expect(saved).toHaveLength(0);
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("a first page that already reaches back past Jan 1 needs no second read", async () => {
    const short = [po(1, day(year, 0, 5)), po(2, day(year - 1, 11, 20))];
    const { result } = renderHook(() => usePayoutsCsvExport(short as never, true));
    await act(async () => { await result.current.handleExportCSV(year); });
    expect(invoke).not.toHaveBeenCalled();
    expect(saved).toHaveLength(1);
  });

  it("the menu offers this year and last year", () => {
    const { result } = renderHook(() => usePayoutsCsvExport([] as never, false));
    expect(result.current.payoutYears.slice(0, 2)).toEqual([year, year - 1]);
  });
});

describe("FTU-1339: the 1099-K banner sums the whole year", () => {
  it("a year past the threshold shows the banner though the first page alone is under it", async () => {
    // 300 payouts of $100 = $30,000 this year; the first page's 20 are $2,000.
    const big = wholeYear.map((p) => ({ ...p, amount: 10_000 }));
    invoke.mockReset();
    invoke.mockResolvedValue({ data: { year, payouts: big, complete: true }, error: null });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const pageBig = page.map((p) => ({ ...p, amount: 10_000 }));
    const { result } = renderHook(() => use1099kBanner("h-ftu1339", pageBig, true), { wrapper });
    expect(result.current.show1099Banner).toBe(false);
    await waitFor(() => expect(result.current.show1099Banner).toBe(true));
    expect(invoke).toHaveBeenCalledWith("stripe-payouts", { body: { payouts_year: year } });
  });
});
