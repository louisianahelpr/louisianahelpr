/**
 * Fix queue 12-03, packet Q1-04 (Shops: messages, the Shops inbox, Helpr delivery pay, the admin Shops queue).
 * One test per finding, each named by its id. Behaviour on a real database (each applied 3x, NEW_MIGRATION=skip RED):
 *   SHO-002, SHO-384  src/test/pglite/shopsTalkTestAccountsAndReadNotices.pglite.mjs
 *   SHO-251           src/test/pglite/shopsHelprDeliveryPaysTheHelpr.pglite.mjs
 *   SHO-443           src/test/pglite/shopsHeldItemRingsAdminBell.pglite.mjs
 *   SHO-441           src/test/pglite/shopsGaveUpPayoutsSettleByHand.pglite.mjs
 *   SHO-442           src/test/pglite/shopsAdminQueueHelprPhotos.pglite.mjs (the Helpr's photos in shops_admin_queue)
 *   SHO-020           src/test/pglite/shopsBrowsePhotoRefs.pglite.mjs (signed refs, the ?r= lookup's refusals)
 * Here: the EFFECTIVE (newest) definitions say the same, and the two screens are mounted. SHO-004's shop side (the
 * dashboard) is mounted in q1-04-shop-dashboard.test.tsx.
 *
 * @mutate supabase/migrations/20261207103734_shops_close_keeps_reviews.sql |             OR (p_viewer IS NOT NULL AND NOT public.seed_hidden_for(p_viewer))) |             OR false)
 * @mutate supabase/migrations/20261203154420_shops_talk_test_accounts_and_read_aware_notices.sql |   IF v_owner IS NULL OR NOT public.shop_state_ok_for(p_shop_id, v_uid) THEN |   IF v_owner IS NULL OR NOT public.shop_state_ok(p_shop_id) THEN
 * @mutate supabase/migrations/20261221210820_sho390_sho391_sho400_shop_chat_about_remove_pages.sql |                            OR COALESCE(t.shop_read_at, '-infinity'::timestamptz) >= t.shop_notified_at) THEN |                            ) THEN
 * @mutate supabase/migrations/20261203154420_shops_talk_test_accounts_and_read_aware_notices.sql |   IF NEW.type IS NOT DISTINCT FROM 'message' OR NEW.type IS NOT DISTINCT FROM 'shops_messages' THEN |   IF NEW.type IS NOT DISTINCT FROM 'message' THEN
 * @mutate supabase/migrations/20261203155644_shops_helpr_delivery_pays_the_helpr.sql |     RETURN public.helpr_task_customer_confirm(v_task); |     RETURN public.shop_complete_handover(o.id, 'buyer');
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |       PERFORM public.helpr_task_confirm(v_task.id, |       PERFORM public.helpr_task_log(v_task.id,
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |        AND NOT (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL)\n |
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |       IF p_how = 'auto' AND v_task.status = 'picked_up' THEN |       IF false THEN
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |       IF p_how = 'auto' AND (v_task.delivered_at IS NULL OR v_task.delivered_at + interval '24 hours' > now()) THEN |       IF false THEN
 * @mutate supabase/migrations/20261203155011_shops_held_item_rings_admin_bell.sql |   AFTER INSERT OR UPDATE OF status ON public.shop_items |   AFTER INSERT ON public.shop_items
 * @mutate src/components/admin/AdminShopsOrders.tsx |            <ShopHandoverPhoto path={p.ready_photo_path} alt="The shop's photo of the order" | <ShopHandoverPhoto path={p.problem_at} alt="The shop's photo of the order"
 * @mutate src/components/admin/AdminShopsOrders.tsx |       <ShopItemsReviewCard />\n |
 * @mutate src/components/shops/shopsUi.tsx |   if (settled && allowOpenOrders && uid && openOrder.data === true) { |   if (false) {
 * @mutate src/pages/shops/ShopOrdersPage.tsx |  backTo="/shops" allowOpenOrders> |  backTo="/shops">
 * @mutate supabase/migrations/20261221210907_shops_refund_gift_share.sql |      AND NOT (p_kind IN ('helpr_task', 'delivery_refund', 'shop', 'shop_refund') AND v_status = 'failed' AND v_attempts >= 12) |      AND NOT (p_kind IN ('helpr_task', 'delivery_refund') AND v_status = 'failed' AND v_attempts >= 12)
 * @mutate supabase/migrations/20261221210907_shops_refund_gift_share.sql |        WHERE p.status = 'failed' AND p.attempts >= 12\n      UNION ALL\n      -- SHO-441: a Shops refund | WHERE false\n      UNION ALL\n      -- SHO-441: a Shops refund
 * @mutate supabase/migrations/20261221210907_shops_refund_gift_share.sql |   IF r.status IS DISTINCT FROM 'held_for_review' AND NOT (r.status = 'failed' AND r.attempts >= 12) THEN |   IF r.status IS DISTINCT FROM 'held_for_review' THEN
 * @mutate src/lib/shops/handover.ts |     case "failed": if (Number(p.attempts ?? 0) >= SHOP_PAYOUT_MAX_TRIES) return | case "failed": if (false) return
 * @mutate src/components/admin/AdminShopsOrders.tsx |                 {p.status === "failed" && p.attempts >= SHOP_PAYOUT_MAX_TRIES && ( |                 {false && (
 * @mutate src/lib/shops/rpcErrorCopy.ts |     delivery_on_the_way: SHOPS_PICKUP_DELIVERY_COPY.delivery_on_the_way,\n |
 * @mutate src/lib/shops/handover.ts |   return code ? t(`shb.pickupErr.${code}`) : words; |   return words;
 * @mutate src/components/admin/adminRpcErrorCopy.ts |     delivery_not_done: "The Helpr hasn't picked this order up yet, so it can't be paid this way. Refresh the list.",\n |
 * @mutate supabase/migrations/20261217022307_shops_admin_queue_test_subjects.sql |             CASE WHEN o.fulfillment = 'helpr_delivers' THEN ht.dropoff_photo_path END AS helpr_dropoff_photo_path | NULL::text AS helpr_dropoff_photo_path
 * @mutate src/components/admin/AdminShopsOrders.tsx |   const helprDropoff = helprDelivery ? p.helpr_dropoff_photo_path ?? null : null; |   const helprDropoff = null as string \| null;
 * @mutate src/components/admin/AdminShopsOrders.tsx |   const helprPickup = helprDelivery ? p.helpr_pickup_photo_path ?? null : null; |   const helprPickup = p.helpr_pickup_photo_path ?? null;
 * @mutate src/components/admin/AdminShopsOrders.tsx |             <ShopHandoverPhoto helpr path={helprDropoff} alt="Helpr dropped it off" failText="The Helpr's photo couldn't load." onOpen={single.show} /> |             <ShopHandoverPhoto helpr path={helprDropoff} alt="Helpr dropped it off" failText="The Helpr's photo couldn't load." onOpen={() => undefined} />
 * @mutate supabase/migrations/20261217013059_shops_browse_hidden_left_out_for_owner.sql |          public.shops_browse_photo_ref((SELECT ph.id FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'logo' LIMIT 1)), |          (SELECT ph.storage_path FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'logo' LIMIT 1),
 * @mutate supabase/migrations/20261221210850_sho047_shop_owner_id_stays_private.sql | \n     AND s.hidden_at IS NULL\n | \n
 * @mutate supabase/migrations/20261221210850_sho047_shop_owner_id_stays_private.sql |   IF public.rentals_photo_sig('shop.' \|\| v_parts[1] | IF public.rentals_photo_sig(v_parts[1]
 * @mutate src/components/shops/ShopBrowseCard.tsx |       src={shopBrowsePhotoUrl(photoRef, width, shape)} |       src={photoRef}
 * @mutate supabase/functions/shop-photo/index.ts |         ? await admin.rpc("shops_browse_photo_path", { p_ref: ref }) |         ? await admin.rpc("shops_public_photo_path", { p_photo_id: id, p_kind: "shop" })
 * @mutate src/pages/search/SearchPage.tsx | thumb={<Thumb src={shopThumbSrc(s.logo_ref ?? s.cover_ref)} | thumb={<Thumb photo={s.logo_ref ?? s.cover_ref}
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
// Shops switched off for this member, and that answer has settled.
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "buyer1" }, isReady: true }) }));
vi.mock("@/lib/featureSwitchQuery", async (orig) => ({ ...(await orig<Record<string, unknown>>()), featureSwitchSettled: () => true }));

import AdminShopsOrders from "@/components/admin/AdminShopsOrders";
import { confirmPickup, payoutText } from "@/lib/shops/handover";
import { SHOPS_PICKUP_DELIVERY_COPY, SHOPS_RPC_ERROR_COPY } from "@/lib/shops/rpcErrorCopy";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { ADMIN_RPC_ERROR_COPY } from "@/components/admin/adminRpcErrorCopy";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { ShopsGate, ShopsPausedNotice } from "@/components/shops/shopsUi";
import { ShopBrowseCard } from "@/components/shops/ShopBrowseCard";
import type { ShopCard } from "@/lib/shops/api";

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
  __resetLangForTests();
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
    expect(done).toContain("IF v_task.status IN ('picked_up', 'delivered') THEN IF p_how = 'auto' AND v_task.status = 'picked_up' THEN RAISE EXCEPTION 'delivery_not_done'");
    expect(done).toContain("IF p_how = 'auto' AND (v_task.delivered_at IS NULL OR v_task.delivered_at + interval '24 hours' > now()) THEN RAISE EXCEPTION 'too_soon'");
    expect(done).toContain("END IF; PERFORM public.helpr_task_confirm(v_task.id, CASE p_how WHEN 'buyer' THEN 'customer' WHEN 'admin' THEN 'admin' ELSE 'auto' END, NULL);");
    expect(done).toContain("OR (v_task.status = 'failed' AND v_task.stuck_stage = 'collecting') THEN NULL;");
    expect(done).toContain("PERFORM public.shop_delivery_refund(o.id, 'delivery_not_done');");
    expect(done).toContain("RAISE EXCEPTION 'delivery_not_done'");
    // The block runs before the order is marked handed over.
    expect(done.indexOf("helpr_task_confirm(")).toBeLessThan(done.indexOf("SET status = 'handed_over'"));
    // Review: the shop's own sweep never finishes a Helpr delivery off its ready photo; helpr_task_sweep alone does,
    // 24 hours after the drop-off (proof: shopsHelprDeliveryPaysTheHelpr.pglite.mjs case 10).
    const sweep = flat("shop_handover_sweep");
    const loopA = sweep.slice(0, sweep.indexOf("shop_complete_handover(r.id, 'auto')"));
    expect(loopA.length).toBeGreaterThan(400);
    expect(loopA).toContain("AND NOT (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL)");
    const pickup = flat("shops_confirm_pickup");
    expect(pickup).toContain("RETURN public.helpr_task_customer_confirm(v_task);");
    expect(pickup.indexOf("helpr_task_customer_confirm")).toBeLessThan(pickup.lastIndexOf("RETURN public.shop_complete_handover(o.id, 'buyer');"));
  });

  it("SHO-251 every refusal the Helpr-delivery 'I got it' and admin 'Pay the shop' can now give has words; on the road says so, in Spanish too", async () => {
    const pickup = SHOPS_RPC_ERROR_COPY.shops_confirm_pickup as Record<string, string>;
    expect(pickup.delivery_on_the_way).toBe("The Helpr is still bringing it. Tap I got it once it's dropped off.");
    expect(pickup.delivery_not_done).toBe("The Helpr hasn't picked up your order yet.");
    expect(pickup.item_going_back).toBeTruthy();
    expect(pickup.task_not_found).toBe(pickup.order_not_found);
    const pay = ADMIN_RPC_ERROR_COPY.shops_admin_pay_shop as Record<string, string>;
    for (const code of ["delivery_not_done", "invalid_status", "delivery_made", "no_delivery_fee"]) expect(pay[code], code).toBeTruthy();
    // The screen words: each English key is the table's line, and each has Spanish of its own.
    const codes = Object.keys(SHOPS_PICKUP_DELIVERY_COPY) as (keyof typeof SHOPS_PICKUP_DELIVERY_COPY)[];
    expect(codes.length).toBeGreaterThan(3);
    for (const code of codes) {
      const key = `shb.pickupErr.${code}` as const;
      expect(enShopsBrowse[key], key).toBe(SHOPS_PICKUP_DELIVERY_COPY[code]);
      expect(pickup[code], code).toBe(SHOPS_PICKUP_DELIVERY_COPY[code]);
      expect(esShopsBrowse[key], key).toBeTruthy();
      expect(esShopsBrowse[key], key).not.toBe(enShopsBrowse[key]);
    }
    // The buyer taps "I got it" while the Helpr is on the road: the words say so, never the generic line.
    rpc.mockResolvedValue({ data: null, error: { message: "delivery_on_the_way", code: "55000" } });
    const english = await confirmPickup("o1").then(() => null, (e: unknown) => e);
    expect(shopsErrorMessage(english)).toBe("The Helpr is still bringing it. Tap I got it once it's dropped off.");
    expect(rpc).toHaveBeenCalledWith("shops_confirm_pickup", { p_order_id: "o1" });
    setLang("es");
    await ensureLangLoaded();
    const spanish = await confirmPickup("o1").then(() => null, (e: unknown) => e);
    expect(shopsErrorMessage(spanish)).toBe(esShopsBrowse["shb.pickupErr.delivery_on_the_way"]);
    // Any other code keeps its table words.
    rpc.mockResolvedValue({ data: null, error: { message: "not_ready_yet", code: "55000" } });
    const other = await confirmPickup("o1").then(() => null, (e: unknown) => e);
    expect(shopsErrorMessage(other)).toBe(pickup.not_ready_yet);
  });

  it("SHO-442 a Helpr delivery's problem shows the Helpr's pickup and drop-off photos, and each opens in the viewer", async () => {
    const pickupPath = "h1/task/t1/pickup.jpg";
    const dropPath = "h1/task/t1/dropoff.jpg";
    rpc.mockImplementation(async (name: string) => (name === "shops_admin_queue" ? { data: {
      problems: [
        { order_id: "o1", seller_id: "s1", shop_name: "Bayou Bakes", ready_date: "2026-12-05", total_cents: 2370, card_fee_cents: 99,
          handover_mode: "in_person", problem_at: "2026-12-05T22:10:00Z", problem_note: "It never came", ready_at: "2026-12-05T20:10:00Z",
          ready_photo_path: null, problem_photo_path: null, is_seed: false, fulfillment: "helpr_delivers",
          helpr_pickup_photo_path: pickupPath, helpr_dropoff_photo_path: dropPath },
        // A pickup order: never a Helpr line, even if a path came back.
        { order_id: "o2", seller_id: "s2", shop_name: "Teche Crafts", ready_date: "2026-12-05", total_cents: 1000, card_fee_cents: 50,
          handover_mode: "in_person", problem_at: "2026-12-05T22:10:00Z", problem_note: "Nobody there", ready_at: null,
          ready_photo_path: null, problem_photo_path: null, is_seed: false, fulfillment: "pickup",
          helpr_pickup_photo_path: "h1/task/t2/stray.jpg", helpr_dropoff_photo_path: null },
      ], refunds: [], payouts: [], strikes: [] }, error: null } : { data: null, error: null }));
    // The newest shops_admin_queue returns them, for a Helpr delivery only, from the order's own shop task.
    const queue = flat("shops_admin_queue");
    expect(queue).toContain("CASE WHEN o.fulfillment = 'helpr_delivers' THEN ht.pickup_photo_path END AS helpr_pickup_photo_path");
    expect(queue).toContain("CASE WHEN o.fulfillment = 'helpr_delivers' THEN ht.dropoff_photo_path END AS helpr_dropoff_photo_path");
    expect(queue).toContain("LEFT JOIN public.helpr_tasks ht ON ht.source_kind = 'shop_delivery' AND ht.source_id = o.id");
    expect(queue).toContain("IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN RAISE EXCEPTION 'admin_only'");
    wrap(<AdminShopsOrders />);
    const drop = await screen.findByAltText("Helpr dropped it off");
    expect(drop.getAttribute("src")).toBe(`https://signed.example/${dropPath}`);
    expect((await screen.findByAltText("Helpr picked it up")).getAttribute("src")).toBe(`https://signed.example/${pickupPath}`);
    expect(storageFrom).toHaveBeenCalledWith("helpr-tasks");
    expect(screen.getAllByTestId("admin-shops-helpr-pickup-photo")).toHaveLength(1);
    expect(screen.getAllByTestId("admin-shops-helpr-dropoff-photo")).toHaveLength(1);
    expect(screen.getByText("Helpr picked it up")).toBeTruthy();
    expect(screen.getByText("Helpr dropped it off")).toBeTruthy();
    expect(createSignedUrl).not.toHaveBeenCalledWith("h1/task/t2/stray.jpg", expect.anything());
    // A tap opens the photo in the app's viewer.
    fireEvent.click(screen.getByRole("button", { name: "Open helpr dropped it off" }));
    expect((await screen.findAllByAltText("Helpr dropped it off")).length).toBeGreaterThan(1);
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

  it("SHO-441 a shop payout or Shops refund past its 12 tries is listed in Payouts held for review and can be settled by hand", async () => {
    const held = flat("admin_payouts_held_for_review");
    expect(held).toContain("SELECT 'shop', p.id, o.seller_id, p.amount_cents, 'gave_up: ' || COALESCE(p.last_error, 'no error recorded'), p.created_at, 'shop_order_' || p.order_id::text, true FROM public.shop_payouts p JOIN public.shop_orders o ON o.id = p.order_id WHERE p.status = 'failed' AND p.attempts >= 12");
    expect(held).toContain("SELECT 'shop_refund', r.id, o.buyer_id, r.refund_cents - r.gift_refund_cents, 'gave_up: ' || COALESCE(r.last_error, 'no error recorded'), r.created_at, r.stripe_payment_intent_id, true FROM public.shop_refunds r JOIN public.shop_orders o ON o.id = r.order_id WHERE r.status = 'failed' AND r.attempts >= 12");
    const settle = flat("admin_payout_settle_by_hand");
    expect(settle).toContain("SELECT status, attempts INTO v_status, v_attempts FROM public.shop_payouts WHERE id = p_id FOR UPDATE;");
    expect(settle).toContain("SELECT status, refund_cents - gift_refund_cents, attempts INTO v_status, v_refund_cents, v_attempts FROM public.shop_refunds WHERE id = p_id FOR UPDATE;");
    expect(settle).toContain("AND NOT (p_kind IN ('helpr_task', 'delivery_refund', 'shop', 'shop_refund') AND v_status = 'failed' AND v_attempts >= 12)");
    expect(flat("shops_admin_settle_held_refund")).toContain("IF r.status IS DISTINCT FROM 'held_for_review' AND NOT (r.status = 'failed' AND r.attempts >= 12) THEN");
    // The column grant: found in whichever migration states it (Q4-31's file restated admin_payout_settle_by_hand, so the
    // grant's own file is no longer that function's newest; the grant is not restated and still stands).
    const GRANT = "GRANT SELECT (attempts) ON TABLE public.shop_payouts TO authenticated;";
    const migDir = resolve(ROOT, "supabase/migrations");
    const grantFiles = readdirSync(migDir).filter((f) => f.endsWith(".sql") && blankSqlComments(readFileSync(resolve(migDir, f), "utf8")).includes(GRANT));
    expect(grantFiles.length).toBeGreaterThan(0);
    // The shop's line: still retrying says so; past 12 tries, Louisiana Helpr sends it by hand; settled by hand says sent.
    expect(payoutText({ status: "failed", amount_cents: 1800, debt_cents: 0, attempts: 11 })).toMatch(/we keep trying/);
    expect(payoutText({ status: "failed", amount_cents: 1800, debt_cents: 0, attempts: 12 })).toBe("$18.00 is owed to you. Louisiana Helpr is sending this by hand.");
    expect(payoutText({ status: "settled_by_hand", amount_cents: 1800, debt_cents: 0 })).toBe("$18.00 was sent to you by Louisiana Helpr.");
    expect(src("src/lib/shops/handover.ts")).toContain("amount_cents, status, attempts, created_at, executed_at");
    // Admin > Shops: a payout past its tries points at Payouts held for review; one still retrying does not.
    rpc.mockImplementation(async (name: string) => (name === "shops_admin_queue" ? { data: {
      problems: [], refunds: [], strikes: [],
      payouts: [
        { payout_id: "p1", order_id: "o1", seller_id: "s1", shop_name: "Bayou Bakes", amount_cents: 1800, status: "failed", attempts: 12,
          last_error: "account_closed", review_reason: null, created_at: "2026-12-01T00:00:00Z", on_hold: false, hold_reason: null, is_seed: false },
        { payout_id: "p2", order_id: "o2", seller_id: "s2", shop_name: "Teche Crafts", amount_cents: 900, status: "failed", attempts: 4,
          last_error: "rate_limited", review_reason: null, created_at: "2026-12-01T00:00:00Z", on_hold: false, hold_reason: null, is_seed: false },
      ] }, error: null } : { data: null, error: null }));
    wrap(<AdminShopsOrders />);
    const note = await screen.findByTestId("admin-shops-payout-gave-up");
    expect(note.textContent).toBe("Stopped after 12 tries. Pay it in Stripe, then mark it settled in Payout batches > Held for review.");
    expect(screen.getByRole("link", { name: "Payout batches > Held for review" }).getAttribute("href")).toBe("/admin?view=payouts#held-for-review");
    expect(screen.getAllByTestId("admin-shops-payout-gave-up")).toHaveLength(1);
    expect(screen.getByText(/We try again every 10 minutes.*After 12 tries, settle it in Payout batches > Held for review\./)).toBeTruthy();
  });
});

describe("fix queue 12-03 Q1-04: SHO-020 (Browse photos by signed ref, never the owner's storage path)", () => {
  const OWNER = "0f0f0f0f-1111-4222-8333-444444444444";
  const LOGO_REF = `aaaaaaaa-0000-4000-8000-000000000001.1765303200.${"a".repeat(32)}`;
  const COVER_REF = `aaaaaaaa-0000-4000-8000-000000000002.1765303200.${"b".repeat(32)}`;

  it("SHO-020: the newest shops_browse answers logo_ref and cover_ref, signed refs, and no storage path", () => {
    const b = flat("shops_browse");
    expect(b).toContain("badges jsonb, logo_ref text, cover_ref text, hours jsonb,");
    expect(b).toContain("public.shops_browse_photo_ref((SELECT ph.id FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'logo' LIMIT 1)),");
    expect(b).toContain("public.shops_browse_photo_ref((SELECT ph.id FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'cover' LIMIT 1)),");
    expect(b).not.toMatch(/storage_path|logo_path|cover_path/);
    // Same switch, sign-in and visibility as before.
    expect(b).toContain("BEGIN PERFORM public.require_feature('shops'); IF v_uid IS NULL THEN");
    expect(b).toContain("WHERE public.shop_visible_to(s.id, v_uid)");
  });

  it("SHO-020: the ?r= lookup checks the 'shop.' signature, the expiry and, on every fetch, the shop and the switch", () => {
    const p = flat("shops_browse_photo_path");
    expect(p).toContain("IF v_exp <= extract(epoch FROM now()) OR v_exp > extract(epoch FROM now()) + 7260 THEN RETURN NULL;");
    expect(p).toContain("IF public.rentals_photo_sig('shop.' || v_parts[1] || '.' || v_parts[2]) IS DISTINCT FROM v_parts[3] THEN IF public.rentals_photo_sig('shopitem.' || v_parts[1] || '.' || v_parts[2]) IS DISTINCT FROM v_parts[3] THEN RETURN NULL;");
    expect(p).toContain("WHERE fs.key = 'shops' AND fs.audience <> 'off') THEN RETURN NULL;");
    expect(p).toContain("AND s.hidden_at IS NULL AND s.closed_at IS NULL AND public.shop_owner_in_good_standing(s.owner_id);");
    expect(flat("shops_browse_photo_ref")).toContain("public.rentals_photo_sig('shop.' || m.body)");
    const mig = blankSqlComments(readFileSync(resolve(ROOT, "supabase/migrations", DEFS.get("shops_browse_photo_ref")!.file), "utf8")).replace(/\s+/g, " ");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.shops_browse_photo_ref(uuid) FROM PUBLIC, anon, authenticated, service_role;");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.shops_browse_photo_path(text) FROM PUBLIC, anon, authenticated;");
    expect(mig).toContain("GRANT EXECUTE ON FUNCTION public.shops_browse_photo_path(text) TO service_role;");
  });

  it("SHO-020: shop-photo answers ?r= through shops_browse_photo_path, never a link card", () => {
    const edge = src("supabase/functions/shop-photo/index.ts");
    expect(edge).toContain("const og = !byRef && url.searchParams.get(\"og\") === \"1\";");
    expect(edge).toContain("if (byRef ? !REF_RE.test(ref) : !UUID_RE.test(id)) return notFound();");
    expect(edge).toContain("? await admin.rpc(\"shops_browse_photo_path\", { p_ref: ref })");
  });

  it("SHO-020: a Browse card loads its logo and cover by ref through shop-photo and never names the owner", () => {
    const shop: ShopCard = {
      id: "s1", name: "TEST Boudin shop", category: "bakery", area_label: "Broussard", pin_lat: 30, pin_lng: -92, paused: false,
      miles: 4, rating: null, review_count: 0, badges: { id_checked: false, licensed: false, insured: false, registered: false, permit: false },
      logo_ref: LOGO_REF, cover_ref: COVER_REF, hours: [],
    };
    const { container } = render(<MemoryRouter><ShopBrowseCard shop={shop} category="Bakery" group={null} /></MemoryRouter>);
    const imgs = [...container.querySelectorAll("img")];
    expect(imgs).toHaveLength(3);
    for (const i of imgs) expect(i.getAttribute("src")).toMatch(/\/functions\/v1\/shop-photo\?r=/);
    expect(imgs.map((i) => new URL(i.src).searchParams.get("r"))).toEqual([LOGO_REF, COVER_REF, LOGO_REF]);
    expect(container.innerHTML).not.toContain(OWNER);
    expect(container.innerHTML).not.toContain("/storage/v1/");
  });

  it("SHO-020: Search's shop rows draw the thumb by ref too, and no Shops screen reads a browse row's path", () => {
    expect(src("src/pages/search/SearchPage.tsx")).toContain("thumb={<Thumb src={shopThumbSrc(s.logo_ref ?? s.cover_ref)}");
    for (const f of ["src/pages/search/SearchPage.tsx", "src/components/shops/ShopBrowseCard.tsx", "src/lib/shops/api.ts"]) {
      expect(src(f), f).not.toMatch(/\b(logo_path|cover_path)\b/);
    }
  });
});
