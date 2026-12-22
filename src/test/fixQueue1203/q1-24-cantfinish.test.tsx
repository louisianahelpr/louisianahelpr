/**
 * Fix queue 12-03, packet Q1-24, SHO-252: a Helpr's "I can't deliver this" on a Shops delivery ran Declutter-only SQL
 * (declutter_orders read for a shop order id: 'damaged'/'other' failed on declutter_problems.order_id NOT NULL; every
 * other reason started a Declutter clock and sent its notices to nobody). The newest helpr_task_cant_finish
 * (20261207114242) now opens the problem on the order's shop_handovers row for every reason, tells the buyer, the shop
 * and every admin with Shops links, and sets no stuck_stage and no strike. The Helpr's sheet says so for a shop task.
 * Run in PGlite: src/test/pglite/shopsHelprCantFinish.pglite.mjs (applied 3x: ALL PASS; NEW_MIGRATION=skip: 60 FAIL).
 *
 * @mutate supabase/migrations/20261221209004_shops_notices_name_and_open_the_order.sql | -- decides in Admin > Shops orders, with the shop's payout held (shop_complete_handover refuses all but an admin).\n  IF t.source_kind = 'shop_delivery' THEN | -- decides in Admin > Shops orders, with the shop's payout held (shop_complete_handover refuses all but an admin).\n  IF t.source_kind = 'shop_delivery_off' THEN
 * @mutate src/components/declutter/DeliveryCantFinish.tsx |   const shop = v.source_kind === "shop_delivery"; |   const shop = false;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { latestFunctionDefs } from "@/test/helpers/rpcErrorInventory";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/postjob/AddressAutocomplete", () => ({ AddressAutocomplete: () => <input aria-label="The right address" /> }));

import { supabase } from "@/integrations/supabase/client";
import { HelprCantFinish } from "@/components/declutter/DeliveryCantFinish";
import { __resetLangForTests } from "@/lib/i18n/language";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";

const ROOT = resolve(import.meta.dirname, "../../..");
const defs = latestFunctionDefs(resolve(ROOT, "supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.body ?? "").replace(/\s+/g, " ");

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}
function serveTask(sourceKind: string) {
  // A test double for the whole client call (not a call site): typed as the client's rpc once, here.
  const fakeRpc = ((name: string) =>
    Promise.resolve(name === "helpr_task_view"
      ? { data: { task_id: "t1", source_kind: sourceKind, status: "picked_up", problem_open: false, stuck_stage: null }, error: null }
      : name === "helpr_my_delivery_strikes" ? { data: 0, error: null } : { data: null, error: null })) as unknown as typeof supabase.rpc;
  (supabase.rpc as unknown as ReturnType<typeof vi.fn>).mockImplementation(fakeRpc);
}
async function pick(label: string) {
  fireEvent.click(await screen.findByRole("button", { name: enDeclDeliver["ddv.cf.cantDeliver"] }));
  fireEvent.click(await screen.findByRole("radio", { name: label }));
  return document.querySelector("[data-cant-finish-then]");
}

afterEach(() => {
  __resetLangForTests();
  vi.mocked(supabase.rpc).mockReset();
});

describe("SHO-252: a Helpr's can't-finish on a Shops delivery goes to Louisiana Helpr, never Declutter SQL", () => {
  it("SHO-252: the newest helpr_task_cant_finish opens a shop_handovers problem before it ever reads declutter_orders", () => {
    const fn = body("helpr_task_cant_finish");
    const shop = fn.indexOf("IF t.source_kind = 'shop_delivery' THEN");
    expect(shop).toBeGreaterThan(-1);
    const declutterRead = fn.indexOf("SELECT * INTO o FROM public.declutter_orders");
    expect(declutterRead).toBeGreaterThan(shop);
    const branch = fn.slice(shop, declutterRead);
    expect(branch).toContain("INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, is_seed)");
    expect(branch).toContain("RETURN jsonb_build_object('result', 'with_admin')");
    // Shops links for both sides and the admins; nothing Declutter in the branch.
    expect(branch).toContain("'/shops/orders?order=' ||");
    expect(branch).toContain("'/shops/dashboard?order=' ||");
    expect(branch).toContain("'/admin'");
    for (const declutterOnly of ["declutter_problems", "stuck_stage", "helpr_task_give_job_strike", "/declutter?tab="]) {
      expect(branch, declutterOnly).not.toContain(declutterOnly);
    }
    // Test parties never reach an admin.
    expect(branch).toMatch(/IF NOT \(t\.is_seed OR so\.is_seed OR public\.is_test_subject\(so\.buyer_id\)/);
  });

  it("SHO-252: on a Shops delivery the sheet says Louisiana Helpr decides, with no buyer fix and no strike", async () => {
    serveTask("shop_delivery");
    wrap(<HelprCantFinish taskId="t1" userId="u1" />);
    const then = await pick(enDeclDeliver["ddv.cf.l.cant_finish"]);
    await waitFor(() => expect(then?.textContent).toBe(enDeclDeliver["ddv.cf.then.admin"]));
    fireEvent.click(screen.getByRole("radio", { name: enDeclDeliver["ddv.cf.l.wrong_address"] }));
    expect(document.querySelector("[data-cant-finish-then]")?.textContent).toBe(enDeclDeliver["ddv.cf.then.admin"]);
  });

  it("SHO-252: a Declutter delivery still reads the strike for 'I can't finish it myself'", async () => {
    serveTask("declutter_delivery");
    wrap(<HelprCantFinish taskId="t1" userId="u1" />);
    const then = await pick(enDeclDeliver["ddv.cf.l.cant_finish"]);
    await waitFor(() => expect(then?.textContent).toContain(enDeclDeliver["ddv.cf.then.cant_finish"]));
    expect(then?.textContent).toContain(enDeclSell["ddv.strikeLadder"]);
  });
});
