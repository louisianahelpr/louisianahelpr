/**
 * Fix queue 12-03, packet Q1-04 (Shops: messages, the Shops inbox, Helpr delivery pay, the admin Shops queue).
 * One test per finding, each named by its id. Behaviour on a real database (each applied 3x, NEW_MIGRATION=skip RED):
 *   SHO-002, SHO-384  src/test/pglite/shopsTalkTestAccountsAndReadNotices.pglite.mjs
 *   SHO-251           src/test/pglite/shopsHelprDeliveryPaysTheHelpr.pglite.mjs
 *   SHO-443           src/test/pglite/shopsHeldItemRingsAdminBell.pglite.mjs
 * Here: the EFFECTIVE (newest) definitions say the same, and the two screens are mounted.
 *
 * @mutate supabase/migrations/20261203154420_shops_talk_test_accounts_and_read_aware_notices.sql |             OR (p_viewer IS NOT NULL AND NOT public.seed_hidden_for(p_viewer))) |             OR false)
 * @mutate supabase/migrations/20261203154420_shops_talk_test_accounts_and_read_aware_notices.sql |   IF v_owner IS NULL OR NOT public.shop_state_ok_for(p_shop_id, v_uid) THEN |   IF v_owner IS NULL OR NOT public.shop_state_ok(p_shop_id) THEN
 * @mutate supabase/migrations/20261203154420_shops_talk_test_accounts_and_read_aware_notices.sql |                            OR COALESCE(t.shop_read_at, '-infinity'::timestamptz) >= t.shop_notified_at) THEN |                            ) THEN
 * @mutate supabase/migrations/20261203154420_shops_talk_test_accounts_and_read_aware_notices.sql |   IF NEW.type IS NOT DISTINCT FROM 'message' OR NEW.type IS NOT DISTINCT FROM 'shops_messages' THEN |   IF NEW.type IS NOT DISTINCT FROM 'message' THEN
 * @mutate supabase/migrations/20261203155644_shops_helpr_delivery_pays_the_helpr.sql |     RETURN public.helpr_task_customer_confirm(v_task); |     RETURN public.shop_complete_handover(o.id, 'buyer');
 * @mutate supabase/migrations/20261203155644_shops_helpr_delivery_pays_the_helpr.sql |       PERFORM public.helpr_task_confirm(v_task.id, |       PERFORM public.helpr_task_log(v_task.id,
 * @mutate supabase/migrations/20261203155011_shops_held_item_rings_admin_bell.sql |   AFTER INSERT OR UPDATE OF status ON public.shop_items |   AFTER INSERT ON public.shop_items
 * @mutate src/components/admin/AdminShopsOrders.tsx |            <ShopHandoverPhoto path={p.ready_photo_path} alt="The shop's photo of the order" | <ShopHandoverPhoto path={p.problem_at} alt="The shop's photo of the order"
 * @mutate src/components/admin/AdminShopsOrders.tsx |       <ShopItemsReviewCard />\n |
 * @mutate src/components/shops/shopsUi.tsx |   if (settled && allowOpenOrders && uid && openOrder.data === true) { |   if (false) {
 * @mutate src/pages/shops/ShopOrdersPage.tsx |  backTo="/shops" allowOpenOrders> |  backTo="/shops">
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

const rpc = vi.hoisted(() => vi.fn());
const openOrders = vi.hoisted(() => ({ rows: [] as { id: string }[] }));
const fromCalls = vi.hoisted(() => [] as string[]);
const from = vi.hoisted(() => vi.fn((table: string) => {
  fromCalls.push(table);
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "or", "in", "eq", "not", "order"]) chain[m] = () => chain;
  chain.limit = async () => ({ data: openOrders.rows, error: null });
  chain.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
  return chain;
}));
const createSignedUrl = vi.hoisted(() => vi.fn(async (path: string) => ({ data: { signedUrl: `https://signed.example/${path}` }, error: null })));
const storageFrom = vi.hoisted(() => vi.fn(() => ({ createSignedUrl })));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from, functions: { invoke: vi.fn() }, storage: { from: storageFrom } } }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "admin1" }, profile: {}, isLoading: false }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Shops switched off for this member, and that answer has settled.
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "buyer1" }, isReady: true }) }));
vi.mock("@/lib/featureSwitchQuery", async (orig) => ({ ...(await orig<Record<string, unknown>>()), featureSwitchSettled: () => true }));

import AdminShopsOrders from "@/components/admin/AdminShopsOrders";
import { ShopsGate, ShopsPausedNotice } from "@/components/shops/shopsUi";

const ROOT = resolve(__dirname, "../../..");
const DEFS = effectiveDefs(resolve(ROOT, "supabase/migrations"));
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const TALK_RPCS = ["shops_open_talk", "shops_send_talk_message", "shops_talk_view", "shops_open_order_talk", "shops_open_request_talk"];

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  openOrders.rows = [];
  fromCalls.length = 0;
});

describe("fix queue 12-03 Q1-04", () => {
  it("SHO-002 every shop chat RPC lets an enrolled test account use a test shop, and never relaxes hidden or standing", () => {
    for (const fn of TALK_RPCS) {
      const body = flat(fn);
      expect(body.length, fn).toBeGreaterThan(600);
      expect(body, fn).toContain("public.shop_state_ok_for(");
      expect(body, fn).toMatch(/shop_state_ok_for\([^)]*, v_uid\)/);
      expect(body, fn).not.toMatch(/public\.shop_state_ok\(/);
    }
    const helper = flat("shop_state_ok_for");
    expect(helper).toContain("s.hidden_at IS NULL");
    expect(helper).toContain("public.shop_owner_in_good_standing(s.owner_id)");
    expect(helper).toContain("OR (p_viewer IS NOT NULL AND NOT public.seed_hidden_for(p_viewer))");
    // Never the owner branch of shop_visible_to (it would ignore hidden_at and standing).
    expect(helper).not.toContain("owner_id = p_viewer");
    const file = blankSqlComments(readFileSync(resolve(ROOT, "supabase/migrations", DEFS.get("shop_state_ok_for")!.file), "utf8"));
    expect(file).toContain("REVOKE ALL ON FUNCTION public.shop_state_ok_for(uuid, uuid) FROM PUBLIC, anon, authenticated;");
  });

  it("SHO-384 a reply after the other side read the chat notifies at once, and a shop chat notice is never dropped as a duplicate", () => {
    const send = flat("shops_send_talk_message");
    expect(send).toContain("OR COALESCE(t.shop_read_at, '-infinity'::timestamptz) >= t.shop_notified_at");
    expect(send).toContain("OR COALESCE(t.buyer_read_at, '-infinity'::timestamptz) >= t.buyer_notified_at");
    // The 15-minute throttle stays for an unread chat.
    expect(send).toContain("t.shop_notified_at < now() - interval '15 minutes'");
    const dedupe = flat("suppress_exact_duplicate_notification");
    expect(dedupe).toContain("IF NEW.type IS NOT DISTINCT FROM 'message' OR NEW.type IS NOT DISTINCT FROM 'shops_messages' THEN RETURN NEW;");
    // The notice really is filed as shops_messages (a ?talk= link).
    expect(flat("declutter_notice_type")).toContain("WHEN p_link LIKE '%?talk=%' OR p_link LIKE '%&talk=%' THEN 'shops_messages'");
  });

  it("SHO-251 a Helpr delivery's finish confirms and pays the Helpr, and the buyer's 'I got it' goes through the task", () => {
    const done = flat("shop_complete_handover");
    expect(done).toContain("IF o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN");
    expect(done).toContain("IF v_task.status IN ('picked_up', 'delivered') THEN PERFORM public.helpr_task_confirm(v_task.id, CASE p_how WHEN 'buyer' THEN 'customer' WHEN 'admin' THEN 'admin' ELSE 'auto' END, NULL);");
    expect(done).toContain("OR (v_task.status = 'failed' AND v_task.stuck_stage = 'collecting') THEN NULL;");
    expect(done).toContain("PERFORM public.shop_delivery_refund(o.id, 'delivery_not_done');");
    expect(done).toContain("RAISE EXCEPTION 'delivery_not_done'");
    // The block runs before the order is marked handed over.
    expect(done.indexOf("helpr_task_confirm(")).toBeLessThan(done.indexOf("SET status = 'handed_over'"));
    const pickup = flat("shops_confirm_pickup");
    expect(pickup).toContain("RETURN public.helpr_task_customer_confirm(v_task);");
    expect(pickup.indexOf("helpr_task_customer_confirm")).toBeLessThan(pickup.lastIndexOf("RETURN public.shop_complete_handover(o.id, 'buyer');"));
  });

  it("SHO-442 a porch problem shows the shop's ready photo beside the buyer's side", async () => {
    const readyPath = "s1/shops/ready/o1/porch.jpg";
    rpc.mockImplementation(async (name: string) => (name === "shops_admin_queue" ? { data: {
      problems: [
        { order_id: "o1", seller_id: "s1", shop_name: "Bayou Bakes", ready_date: "2026-12-05", total_cents: 2370, card_fee_cents: 99,
          handover_mode: "porch", problem_at: "2026-12-05T22:10:00Z", problem_note: "It wasn't on my porch", ready_at: "2026-12-05T20:10:00Z",
          ready_photo_path: readyPath, problem_photo_path: null, is_seed: false },
        { order_id: "o2", seller_id: "s2", shop_name: "Teche Crafts", ready_date: "2026-12-05", total_cents: 1000, card_fee_cents: 50,
          handover_mode: "in_person", problem_at: "2026-12-05T22:10:00Z", problem_note: "Nobody there", ready_at: null,
          ready_photo_path: null, problem_photo_path: null, is_seed: false },
      ], refunds: [], payouts: [], strikes: [] }, error: null } : { data: null, error: null }));
    wrap(<AdminShopsOrders />);
    const img = await screen.findByAltText("The shop's photo of the order");
    expect(img.getAttribute("src")).toBe(`https://signed.example/${readyPath}`);
    expect(storageFrom).toHaveBeenCalledWith("shop-handover");
    expect(screen.getAllByTestId("admin-shops-problem-sides")).toHaveLength(2);
    expect(screen.getAllByText("Shop's side")).toHaveLength(2);
    expect(screen.getAllByText("Buyer's side")).toHaveLength(2);
    expect(screen.getByText(/^Marked ready /)).toBeTruthy();
    expect(screen.getByText("No photo from the shop.")).toBeTruthy();
    expect(screen.getByText("Never marked ready")).toBeTruthy();
  });

  it("SHO-443 held shop items sit in the Shops queue (not Settings) and ring the admin bell when they enter pending_review", () => {
    expect(src("src/components/admin/AdminShopsOrders.tsx")).toContain("<ShopItemsReviewCard />");
    expect(src("src/components/admin/settings/FeatureSwitchesCard.tsx")).not.toContain("ShopItemsReviewCard");
    expect(src("src/components/admin/settings/ShopItemsReviewCard.tsx")).toContain('title="Items waiting for a check"');
    const fn = flat("admin_activity_on_shop_item_held");
    expect(fn).toContain("IF NEW.status = 'pending_review' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'pending_review') AND NOT coalesce(NEW.is_seed, false) THEN");
    expect(fn).toContain("PERFORM public.admin_activity_notice(NEW.owner_id, NULL, 'shop_item_held', 'Shops item waiting for a check',");
    expect(fn).toContain("'/admin?view=shops'");
    const mig = blankSqlComments(readFileSync(resolve(ROOT, "supabase/migrations", DEFS.get("admin_activity_on_shop_item_held")!.file), "utf8")).replace(/\s+/g, " ");
    expect(mig).toContain("CREATE TRIGGER trg_admin_activity_shop_item_held AFTER INSERT OR UPDATE OF status ON public.shop_items FOR EACH ROW EXECUTE FUNCTION public.admin_activity_on_shop_item_held();");
  });

  it("SHO-004 with Shops switched off, an open order still opens My orders under 'Shops is paused for now'; none shows Coming soon", async () => {
    openOrders.rows = [{ id: "o1" }];
    const page = (
      <ShopsGate title="My orders" backTo="/shops" allowOpenOrders>
        <ShopsPausedNotice />
        <p>my orders list</p>
      </ShopsGate>
    );
    const first = wrap(page);
    expect(await screen.findByText("my orders list")).toBeTruthy();
    expect(screen.getByText("Shops is paused for now")).toBeTruthy();
    expect(screen.getByText("Your open orders still finish here. New orders are off until Shops opens again.")).toBeTruthy();
    expect(fromCalls).toContain("shop_orders");
    first.unmount();
    openOrders.rows = [];
    wrap(page);
    expect(await screen.findByText("Coming soon")).toBeTruthy();
    expect(screen.queryByText("my orders list")).toBeNull();
    // The orders page asks for the pass; Browse never does.
    expect(src("src/pages/shops/ShopOrdersPage.tsx")).toContain('backTo="/shops" allowOpenOrders>');
    expect(src("src/components/shops/ShopMyOrdersView.tsx")).toContain("<ShopsPausedNotice />");
    // Home's shop order reads no longer wait on the switch.
    const home = src("src/pages/home/homeDashboard/useHomeSummary.ts");
    expect(home).toContain("m.fetchMyOrders(uid) : untilReload())), enabled: !!uid });");
  });
});
