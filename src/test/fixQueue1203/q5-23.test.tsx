/**
 * Q5-23 (fix queue 12-5): Declutter seller payouts and fees.
 *
 * DEC-300 and DEC-333 were already fixed on the train (SellHowPaid sits on Set up selling; its times start at
 * FIRST_SALE_WINDOWS); their tests here pin that so it stays.
 *
 * SQL proofs (PGlite, ~/.lh-pglite):
 *   src/test/pglite/payoutSentRingsTheBell.pglite.mjs  (DEC-298: 7 PASS; 5 FAIL with NEW_MIGRATION=skip)
 *   src/test/pglite/myFeeDebtsNameTheSale.pglite.mjs   (DEC-299: 3 PASS; 3 FAIL with NEW_MIGRATION=skip)
 *
 * @mutate src/lib/declutter/salePayouts.ts | return byHand ? (r.settled_by_hand_cents as number) : r.amount_cents; | return r.amount_cents;
 * @mutate src/components/declutter/SellPorchPlaces.tsx | const FALLBACK_HOURS: PickupWindow[] = FIRST_SALE_WINDOWS; | const FALLBACK_HOURS: PickupWindow[] = [{ weekday: 6, starts: "09:00", ends: "12:00" }];
 * @mutate src/components/declutter/MeetupTimesCard.tsx | const START: PickupWindow[] = FIRST_SALE_WINDOWS; | const START: PickupWindow[] = [{ weekday: 6, starts: "09:00", ends: "12:00" }];
 * @mutate src/components/declutter/useSellFlowState.ts | useState<PickupWindow[]>(FIRST_SALE_WINDOWS) | useState<PickupWindow[]>([{ weekday: 6, starts: "09:00", ends: "12:00" }])
 * @mutate src/components/profile/earningsTab/DeclutterSalesEarned.tsx | {formatCents(salePayoutCents(r))} | {formatCents(r.amount_cents)}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
const owed = vi.hoisted(() => ({ rows: [] as { id: string; kind: "fault" | "seller"; cents: number; jobTitle?: string | null }[] }));
vi.mock("@/components/money/payoutProblems", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/money/payoutProblems")>();
  return { ...real, useFeesOwed: () => ({ data: owed.rows }) };
});

import { FeesOwedLine } from "@/components/money/FeesOwedLine";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { salePayoutCents, salesEarnedIn, type SalePayout } from "@/lib/declutter/salePayouts";
import { FIRST_SALE_WINDOWS } from "@/components/declutter/DeclutterPickupTimes";
import { en } from "@/lib/i18n/en";

const root = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(root, p), "utf8"));
const pglite = existsSync(`${process.env.HOME}/.lh-pglite/node_modules/@electric-sql/pglite`);
const runProof = (file: string, env: Record<string, string> = {}) =>
  spawnSync("node", [resolve(root, "src/test/pglite", file)], { env: { ...process.env, ...env }, encoding: "utf8" });
const withQuery = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

afterEach(() => { cleanup(); rpc.mockReset(); owed.rows = []; });

describe("Q5-23 DEC-298: the payout sent notice", () => {
  it.skipIf(!pglite)("DEC-298: a recorded transfer rings the seller and the manager once (PGlite, green after, red before)", () => {
    const after = runProof("payoutSentRingsTheBell.pglite.mjs");
    expect(after.stdout).toContain("all passed");
    expect(after.status).toBe(0);
    const before = runProof("payoutSentRingsTheBell.pglite.mjs", { NEW_MIGRATION: "skip" });
    expect(before.status).not.toBe(0);
    expect((before.stdout.match(/^FAIL/gm) ?? []).length).toBeGreaterThan(2);
  });
  it("DEC-298: the migration calls declutter_notify in both payout functions", () => {
    const sql = readFileSync(resolve(root, "supabase/migrations/20261211210000_q5_23_payout_sent_rings_the_bell.sql"), "utf8");
    expect((sql.match(/PERFORM public\.declutter_notify\(/g) ?? []).length).toBe(2);
    expect(sql).toContain("'Your payout is on its way'");
  });
});

describe("Q5-23 DEC-299 and FTU-0687: the You owe line names the debt and the company", () => {
  it.skipIf(!pglite)("DEC-299: declutter_my_fee_debts returns own open debts with the named items (PGlite, green after, red before)", () => {
    expect(runProof("myFeeDebtsNameTheSale.pglite.mjs").stdout).toContain("all passed");
    expect(runProof("myFeeDebtsNameTheSale.pglite.mjs", { NEW_MIGRATION: "skip" }).status).not.toBe(0);
  });
  it("DEC-299: a refund debt reads 'From the refund on <items>'", async () => {
    rpc.mockResolvedValue({ data: [{ id: "d1", remaining_cents: 150, source_kind: "refund_card_fee", items: '"Blue lamp"' }], error: null });
    owed.rows = [{ id: "d1", kind: "seller", cents: 150 }];
    withQuery(<FeesOwedLine />);
    await waitFor(() => expect(screen.getByText('From the refund on "Blue lamp"')).toBeInTheDocument());
    expect(screen.getByText("You owe Louisiana Helpr")).toBeInTheDocument();
    expect(screen.getByText("Nothing to do now.")).toBeInTheDocument();
  });
  it("DEC-299: a shipping debt says shipping label; a failed read falls back to the plain refund words", async () => {
    rpc.mockResolvedValue({ data: [{ id: "d2", remaining_cents: 400, source_kind: "ship_label", items: null }], error: null });
    owed.rows = [{ id: "d2", kind: "seller", cents: 400 }];
    withQuery(<FeesOwedLine />);
    await waitFor(() => expect(screen.getByText("Shipping label cost")).toBeInTheDocument());
    cleanup();
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    owed.rows = [{ id: "d3", kind: "seller", cents: 150 }];
    withQuery(<FeesOwedLine />);
    expect(screen.getByText("Amount owed from a refunded sale")).toBeInTheDocument();
  });
  it("DEC-299: the new words have Spanish twins with the same blanks", () => {
    for (const k of ["mny.x.owedRefundOn", "mny.x.owedShipLabel", "mny.x.owedTitle", "mny.x.owedNothing"] as const) {
      expect(esMoneyPages[k], k).toBeTruthy();
      expect(esMoneyPages[k]).not.toBe(enMoneyPages[k]);
    }
    expect(esMoneyPages["mny.x.owedRefundOn"]).toContain("{items}");
    expect(enMoneyPages["mny.x.owedRefundOn"]).toContain("{items}");
  });
  it("FTU-0687: the company is named in full, and the payout setup line says Stripe and Louisiana Helpr", () => {
    expect(enMoneyPages["mny.x.owedTitle"]).toBe("You owe Louisiana Helpr");
    expect(enMoneyPages["mny.ps.pt2"]).toBe("Handled by Stripe, our payments partner. Louisiana Helpr never sees your bank login");
    expect(esMoneyPages["mny.ps.pt2"]).toContain("Louisiana Helpr");
    // Same words as the Receipts screen for the same debt.
    expect(enMoneyPages["mny.x.owedSeller"]).toBe(enMoneyPages["mny.rc.owedSale"]);
  });
});

describe("Q5-23 DEC-297: the Earned row prints what the total counts", () => {
  const base = { order_id: "o1", title: "Lamp", status: "settled_by_hand", amount_cents: 4000, settled_by_hand_cents: 3800, executed_at: "2026-11-07T12:00:00Z" } as unknown as SalePayout;
  it("DEC-297: a hand-paid $38 sale on a $40 row prints $38 and the total adds the same $38", () => {
    expect(salePayoutCents(base)).toBe(3800);
    expect(salesEarnedIn([base], null).cents).toBe(salePayoutCents(base));
    const viaTransfer = { ...base, status: "succeeded" } as SalePayout;
    expect(salePayoutCents(viaTransfer)).toBe(3800);
    expect(salesEarnedIn([viaTransfer], null).cents).toBe(3800);
  });
  it("DEC-297: a normal payout still prints its own amount, and the row component uses the helper", () => {
    expect(salePayoutCents({ ...base, status: "succeeded", settled_by_hand_cents: null } as SalePayout)).toBe(4000);
    expect(src("src/components/profile/earningsTab/DeclutterSalesEarned.tsx")).toContain("formatCents(salePayoutCents(r))");
  });
});

describe("Q5-23 FTU-0865, DEC-333, DEC-300: one start for pickup times, and the payout line up front", () => {
  it("FTU-0865: every pickup-times start is FIRST_SALE_WINDOWS (every day 5-8 PM), none is a Saturday", () => {
    expect(FIRST_SALE_WINDOWS).toHaveLength(7);
    expect(FIRST_SALE_WINDOWS[0]).toMatchObject({ starts: "17:00", ends: "20:00" });
    expect(src("src/components/declutter/SellPorchPlaces.tsx")).toContain("FALLBACK_HOURS: PickupWindow[] = FIRST_SALE_WINDOWS");
    expect(src("src/components/declutter/MeetupTimesCard.tsx")).toContain("START: PickupWindow[] = FIRST_SALE_WINDOWS");
    expect(src("src/components/declutter/useSellFlowState.ts")).toContain("useState<PickupWindow[]>(FIRST_SALE_WINDOWS)");
    for (const f of ["SellPorchPlaces.tsx", "MeetupTimesCard.tsx", "useSellFlowState.ts"]) expect(src(`src/components/declutter/${f}`)).not.toContain('weekday: 6, starts: "09:00"');
  });
  it("DEC-333: Set up selling starts its times at FIRST_SALE_WINDOWS (already on the train)", () => {
    expect(src("src/components/declutter/SellerSetup.tsx")).toContain("useState<PickupWindow[]>(FIRST_SALE_WINDOWS)");
  });
  it("DEC-300: Set up selling carries the how-you-get-paid line (already on the train)", () => {
    expect(src("src/components/declutter/SellerSetup.tsx")).toContain("<SellHowPaid />");
    expect((en as Record<string, string>)["sf.howPaid"]).toContain("we ask for it after your first sale");
  });
});
