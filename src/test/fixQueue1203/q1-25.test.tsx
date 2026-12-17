/**
 * Fix queue 1203 Q1-25: Shops handover card and shop chats (SHO-253, SHO-254, SHO-383, SHO-386). SHO-385 (the shop chat
 * sheet on the Messages page) is q1-25-messages.test.tsx.
 *
 *   SHO-253  a left-out (porch) shop's delivery and Helpr orders hand over in person: the server freezes them in person
 *            (20261206172127; behaviour: src/test/pglite/shopsDeliveryOrdersInPerson.pglite.mjs), and the card never
 *            shows "Take photo and mark ready" for a delivery order, even an older row still marked porch.
 *   SHO-254  once Louisiana Helpr paid the shop on a problem report (confirmed_how 'admin'), the shop's card shows its
 *            payout line under "looked at the buyer's report and paid you", the buyer hears how it ended, and the pill
 *            reads "Closed by Louisiana Helpr (shop paid)".
 *   SHO-383  shop chats get the unread reminders (20261206172129; behaviour: shopsTalkUnreadReminders.pglite.mjs).
 *   SHO-386  either side of a shop chat can block the other from the chat's menu or after a Report
 *            (shops_block_talk_other, 20261206172128; behaviour: shopsBlockFromTalk.pglite.mjs).
 *   SHO-255  while a problem is open, the shop tells its side ("Tell us your side": a note and an optional photo, only
 *            Louisiana Helpr reads it; shops_add_problem_side) and the buyer can take their own report back ("I got
 *            it after all": shops_withdraw_problem runs their own "I got it"). The admin card shows the shop's side.
 *            20261209061500; behaviour: src/test/pglite/shopsProblemSideWithdraw.pglite.mjs. Support stays linked.
 *            Review: a download's card (ShopOrderCard -> DigitalOrderCard -> ShopDigitalOrder) shows the same two pieces,
 *            drawn through the card the app renders; a handed-over shop card with no button carries no invitation; and
 *            Download My Data never hands the buyer the shop's side (20261209061600; behaviour:
 *            src/test/pglite/exportShopProblemSide.pglite.mjs).
 *
 * @mutate src/components/shops/ShopHandoverActions.tsx |   const porch = order.handover_mode === "porch" && order.fulfillment === "pickup"; |   const porch = order.handover_mode === "porch";
 * @mutate src/components/shops/ShopHandoverActions.tsx |     if (h?.problem_at && !h.confirmed_at) return | if (h?.problem_at) return
 * @mutate src/components/shops/ShopHandoverActions.tsx |     if (side === "shop") return <ShopProblemSide order={order} h={h} userId={userId} canAnswer onChanged={refresh} />; |
 * @mutate src/components/shops/ShopProblemSides.tsx | <Link to="/support" | <Link to="/help"
 * @mutate src/components/shops/ShopProblemSides.tsx |       {canAnswer && ( |       {false && (
 * @mutate src/components/shops/ShopProblemSides.tsx |       {theirs && ( |       {false && (
 * @mutate src/components/shops/ShopProblemSides.tsx | : canAnswer ? tr("sho.side.body") : tr("sho.side.bodyWait")} | : tr("sho.side.body")}
 * @mutate src/components/shops/ShopDigitalOrder.tsx |       {reported && order.seller_id && <ShopProblemSide | {false && order.seller_id && <ShopProblemSide
 * @mutate src/components/shops/ShopDigitalOrder.tsx |           <BuyerProblemNotice order={order} h={handover.data ?? null} onChanged={refresh} /> |
 * @mutate src/lib/shops/handover.ts |   return !NOT_THE_BUYERS_PROBLEM.some((start) => note.startsWith(start)); |   return true;
 * @mutate src/lib/shops/handover.ts |   "The Helpr can't finish the delivery:", |
 * @mutate src/lib/shops/handover.ts |   "The Helpr says the shop wasn't there for the pickup", |
 * @mutate supabase/migrations/20261209061500_shops_problem_side_and_withdraw.sql |      OR h.problem_note LIKE 'The Helpr can''t finish the delivery:%'\n     OR h.problem_note LIKE 'The Helpr says | OR h.problem_note LIKE 'The Helpr says
 * @mutate src/lib/shops/errors.ts |   problem_not_yours: "shb.err.problemNotYours", |
 * @mutate src/components/shops/ShopDigitalOrder.tsx | && !reportedAt && !withdrawn && !handover.isLoading && ( | && !reportedAt && !handover.isLoading && (
 * @mutate supabase/migrations/20261209091011_shops_no_report_after_withdraw.sql | AND h.problem_withdrawn_at IS NOT NULL) THEN | AND false) THEN
 * @mutate supabase/migrations/20261209091011_shops_no_report_after_withdraw.sql |   IF h.problem_withdrawn_at IS NOT NULL THEN |   IF false THEN
 * @mutate src/lib/i18n/enShopOrders.ts | "The shop gets paid when the 72 hours are up." | "The shop gets paid and the sale is final."
 * @mutate supabase/migrations/20261209061500_shops_problem_side_and_withdraw.sql |   PERFORM public.shops_confirm_pickup(o.id); |   NULL;
 * @mutate src/components/shops/ShopHandoverActions.tsx |   if (side === "buyer" && order.status === "handed_over" && h?.confirmed_how === "admin") { |   if (false) {
 * @mutate src/lib/shops/orders.ts |     case "handed_over": return confirmedHow === "admin" ? tr("sho.closedByHelprShopPaid") : "Picked up"; |     case "handed_over": return "Picked up";
 * @mutate src/components/shops/ShopTalk.tsx |               {open && <ShopTalkMenu name={blockName(t)} onBlock={() => setBlocking(true)} />} |
 * @mutate supabase/migrations/20261206172127_shops_delivery_orders_hand_over_in_person.sql |     NEW.handover_mode := 'in_person';\n  ELSIF NEW.handover_mode | NULL;\n  ELSIF NEW.handover_mode
 * @mutate supabase/migrations/20261206172128_shops_block_from_talk.sql |   SELECT CASE WHEN v_side = 'buyer' THEN s.owner_id ELSE t.buyer_id END INTO v_other | SELECT t.buyer_id INTO v_other
 * @mutate supabase/migrations/20261206172129_shops_talk_unread_reminders.sql |     v_shops := public.sweep_shop_talk_reminders(p_now); |     v_shops := 0;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import type { ShopOrder } from "@/lib/shops/orders";
import { problemIsBuyers, type ShopPayout } from "@/lib/shops/handover";
import { SHOPS_ERROR_COPY } from "@/lib/shops/errors";
import { supabase } from "@/integrations/supabase/client";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/ui/BrandConfirmDialog", () => ({
  BrandConfirmDialog: ({ open, title, description, primaryLabel, onPrimary, children }: {
    open: boolean; title: string; description?: ReactNode; primaryLabel: string; onPrimary: (e: { preventDefault: () => void }) => void;
    children?: ReactNode;
  }) => (open ? (
    <div role="dialog" aria-label={title}>
      <p>{description}</p>
      {children}
      <button type="button" onClick={() => onPrimary({ preventDefault: () => undefined })}>{`confirm ${primaryLabel}`}</button>
    </div>
  ) : null),
}));
const handover = vi.hoisted(() => ({
  fetchHandovers: vi.fn(async (): Promise<Map<string, unknown>> => new Map()),
  fetchMyShopPayouts: vi.fn(async (): Promise<unknown[]> => []),
  markReady: vi.fn(),
  markHandedOver: vi.fn(async () => undefined),
  confirmPickup: vi.fn(async () => undefined),
  reportNotReceived: vi.fn(),
  addProblemSide: vi.fn(async () => undefined),
  withdrawProblem: vi.fn(async () => undefined),
}));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));
const dl = vi.hoisted(() => ({ fetchOrderDigitalFiles: vi.fn(async () => [{ file_id: "f1", file_name: "pattern.pdf", byte_size: 2048 }]) }));
vi.mock("@/lib/shops/digitalFiles", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/digitalFiles")>()), ...dl }));
const TALK = "11111111-1111-4111-8111-111111111111";
const talkView = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
const talk = vi.hoisted(() => ({ block: vi.fn(async () => undefined) }));
vi.mock("@/lib/shops/talk", () => ({
  MY_SHOP_TALKS_KEY: ["shops", "my-talks"],
  fetchMyShopTalks: async () => [],
  openShopTalk: vi.fn(), openShopOrderTalk: vi.fn(), openShopRequestTalk: vi.fn(),
  sendShopTalkMessage: vi.fn(),
  fetchShopTalk: async () => talkView.current,
  markShopTalkRead: async () => undefined,
  blockShopTalkOther: talk.block,
}));

import { ShopHandoverActions } from "@/components/shops/ShopHandoverActions";
import { ShopOrderCard } from "@/components/shops/ShopOrderCard";
import { orderStatusLabel } from "@/lib/shops/orders";
import { ShopTalkFromLink } from "@/components/shops/ShopTalk";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { esMessages } from "@/lib/i18n/esMessages";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";

const ROOT = resolve(__dirname, "../../..");
const DEFS = effectiveDefs(resolve(ROOT, "supabase/migrations"));
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const migration = (f: string) => blankSqlComments(readFileSync(resolve(ROOT, "supabase/migrations", f), "utf8")).replace(/\s+/g, " ");

const order = (over: Partial<ShopOrder> = {}): ShopOrder => ({
  id: "o1", buyer_id: "u1", seller_id: "u2", shop_id: "s1", status: "accepted", close_reason: null, ready_date: "2026-01-01",
  cancel_policy: "until_accept", note: "", decline_reason: null, items_cents: 2400, premium_cents: 0, tax_cents: 0,
  total_cents: 2400, captured_at: "2025-12-30T10:00:00Z", handover_mode: "porch", fulfillment: "pickup", handed_over_at: null,
  helpr_unfilled_at: null,
  shop_order_lines: [{ id: "l1", item_id: "i1", title: "Pecan pie", kind: "home_food", unit_cents: 2400, quantity: 1, line_cents: 2400 }],
  ...over,
} as unknown as ShopOrder);

function show(o: ShopOrder, side: "buyer" | "shop", payout?: ShopPayout | null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // SHO-255: the shop's problem card links to /support, so the card renders inside a router (a stand-in support page).
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/shops/dashboard"]}>
        <Routes>
          <Route path="/support" element={<p data-testid="support-page">Support</p>} />
          <Route path="*" element={<ShopHandoverActions order={o} side={side} userId="u2" payout={payout} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** SHO-255 review: the card the app renders (a download goes ShopOrderCard -> DigitalOrderCard -> ShopDigitalOrder). */
function showCard(o: ShopOrder, side: "buyer" | "shop") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/shops/dashboard"]}>
        <Routes>
          <Route path="*" element={<ul><ShopOrderCard order={o} side={side} heading="Quilt pattern"><ShopHandoverActions order={o} side={side} userId="u2" /></ShopOrderCard></ul>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  handover.fetchHandovers.mockImplementation(async () => new Map());
  handover.fetchMyShopPayouts.mockImplementation(async () => []);
});

describe("SHO-253: a porch shop's delivery orders never run the left-out photo rules", () => {
  it("SHO-253 a shop-delivery order still marked porch shows Mark ready and Delivered-style taps, never 'Take photo and mark ready'", async () => {
    show(order({ fulfillment: "shop_delivers" }), "shop");
    expect(await screen.findByTestId("shop-mark-ready")).toBeTruthy();
    expect(screen.getByTestId("shop-handed-over")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take photo and mark ready" })).toBeNull();
    expect(screen.getByTestId("shop-handover-wait").textContent).not.toContain("you're paid 48 hours after the photo");
  });

  it("SHO-253 a Helpr-delivery order still marked porch gets no porch photo button (and no Handed over: the Helpr finishes it)", async () => {
    show(order({ fulfillment: "helpr_delivers" }), "shop");
    expect(await screen.findByTestId("shop-mark-ready")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take photo and mark ready" })).toBeNull();
    expect(screen.queryByTestId("shop-handed-over")).toBeNull();
  });

  it("SHO-253 a porch pickup order keeps its photo rule", async () => {
    show(order(), "shop");
    expect(await screen.findByRole("button", { name: "Take photo and mark ready" })).toBeTruthy();
  });

  it("SHO-253 the newest freeze puts every non-pickup order in person and fires on a fulfillment change", () => {
    const fn = flat("shop_orders_handover_mode_frozen");
    expect(DEFS.get("shop_orders_handover_mode_frozen")?.file).toBe("20261206172127_shops_delivery_orders_hand_over_in_person.sql");
    expect(fn).toContain("IF NEW.fulfillment IS DISTINCT FROM 'pickup' THEN NEW.handover_mode := 'in_person'; END IF;");
    expect(fn).toContain("ELSIF OLD.handover_mode = 'porch' AND OLD.status = 'awaiting_hold' AND NEW.fulfillment IS DISTINCT FROM OLD.fulfillment AND NEW.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN NEW.handover_mode := 'in_person';");
    expect(fn).toContain("RAISE EXCEPTION 'handover_mode_frozen'");
    const mig = migration("20261206172127_shops_delivery_orders_hand_over_in_person.sql");
    expect(mig).toContain("CREATE TRIGGER trg_shop_orders_handover_mode BEFORE INSERT OR UPDATE OF handover_mode, fulfillment ON public.shop_orders");
    expect(mig).toContain("ALTER TABLE public.shop_orders ENABLE TRIGGER trg_shop_orders_handover_mode;");
  });
});

describe("SHO-254: after Louisiana Helpr pays the shop, both cards say so", () => {
  const paidByAdmin = { ready_at: null, ready_photo_path: null, confirmed_at: "2026-01-05T10:00:00Z", confirmed_how: "admin", problem_at: "2026-01-03T10:00:00Z", shop_confirmed_at: null };
  const payout: ShopPayout = { id: "p1", order_id: "o1", items_cents: 2400, debt_cents: 0, setup_fee_cents: 0, amount_cents: 2400, status: "succeeded", attempts: 1, created_at: "2026-01-05T10:00:00Z", executed_at: "2026-01-05T10:05:00Z" };

  it("SHO-254 the shop's Done card shows its payout line, not the problem line, once an admin paid", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", paidByAdmin]]));
    // Q2-05 review (SHO-258): the dashboard reads payouts once and hands each card its row.
    show(order({ status: "handed_over" }), "shop", payout);
    // The handover row loads on its own; the payout line comes with the card (the dashboard's one read).
    expect((await screen.findByTestId("shop-handover-admin-paid")).textContent).toBe("Louisiana Helpr looked at the buyer's report and paid you.");
    expect(screen.getByTestId("shop-payout-line").textContent).toBe("$24.00 sent to your payout account on Mon, Jan 5. Most banks show it in 2 to 5 business days."); // SHO-266: the day it went out
    expect(screen.queryByTestId("shop-handover-problem")).toBeNull();
  });

  it("SHO-254 an open problem (not yet decided) still holds the shop's card", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", { ...paidByAdmin, confirmed_at: null, confirmed_how: null }]]));
    show(order({ status: "handed_over" }), "shop");
    expect(await screen.findByTestId("shop-handover-problem")).toBeTruthy();
  });

  it("SHO-254 the buyer who reported it hears how it ended; the pill says Louisiana Helpr closed it", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", paidByAdmin]]));
    show(order({ status: "handed_over" }), "buyer");
    expect((await screen.findByTestId("shop-handover-admin-paid")).textContent)
      .toBe("Louisiana Helpr looked at your report and paid the shop. Questions? Contact support from the Help page.");
    expect(orderStatusLabel(order({ status: "handed_over" }), "buyer", "admin")).toBe("Closed by Louisiana Helpr (shop paid)");
    expect(orderStatusLabel(order({ status: "handed_over" }), "buyer", "buyer")).toBe("Picked up");
    expect(orderStatusLabel(order({ status: "handed_over" }), "buyer")).toBe("Picked up");
  });
});

describe("SHO-383: shop chats get the unread reminders", () => {
  it("SHO-383 the shared chat sweep runs a shop_chats block, and the shop sweep keeps the rules", () => {
    expect(DEFS.get("sweep_chat_unread_reminders")?.file).toBe("20261206172129_shops_talk_unread_reminders.sql");
    const all = flat("sweep_chat_unread_reminders");
    expect(all).toContain("v_shops := public.sweep_shop_talk_reminders(p_now); EXCEPTION WHEN OTHERS THEN v_failed := array_append(v_failed, 'shop_chats');");
    expect(all).toContain("'shop_chats', v_shops");
    expect(all).toContain("v_jobs := public.sweep_unread_message_reminders(p_now);");
    expect(all).toContain("v_declutter := public.sweep_declutter_talk_reminders(p_now);");
    const fn = flat("sweep_shop_talk_reminders");
    expect(fn.length).toBeGreaterThan(1500);
    for (const rule of [
      "IF public.unread_reminder_quiet(p_now) THEN RETURN 0;",
      "y.sender_side = x.to_side AND y.created_at > x.created_at",
      "x.sender_id IS NOT NULL",
      "NOT COALESCE(public.are_users_blocked(x.buyer_id, x.owner_id), false)",
      "AND public.shop_state_ok(x.shop_id)",
      "IF v_today >= 2 THEN CONTINUE;",
      "public.declutter_notify(r.to_id, 'shops_messages', 'Unread message',",
    ]) expect(fn, rule).toContain(rule);
    expect(migration("20261206172129_shops_talk_unread_reminders.sql")).toContain("REVOKE ALL ON FUNCTION public.sweep_shop_talk_reminders(timestamptz) FROM PUBLIC, anon, authenticated;");
  });
});

describe("SHO-386: block from a shop chat", () => {
  function openChat(view: Record<string, unknown>) {
    talkView.current = view;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/shops/s1?talk=${TALK}`]}>
          <Routes><Route path="*" element={<ShopTalkFromLink />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  const BUYER_VIEW = { talk_id: TALK, shop_id: "s1", side: "buyer", other_label: "Mae's Bakery", open: true, messages: [] };
  const SHOP_VIEW = { talk_id: TALK, shop_id: "s1", side: "shop", other_label: "A shopper", open: true, messages: [] };

  it("SHO-386 the buyer blocks the shop from the chat's menu, after a plain confirm", async () => {
    openChat(BUYER_VIEW);
    const menu = await screen.findByRole("button", { name: "Chat options" });
    fireEvent.keyDown(menu, { key: "Enter" });
    fireEvent.click(await screen.findByText("Block Mae's Bakery"));
    const dialog = await screen.findByRole("dialog", { name: "Block Mae's Bakery?" });
    expect(dialog.textContent).toContain("You won't be able to message each other. They aren't told.");
    fireEvent.click(screen.getByRole("button", { name: "confirm Block" }));
    await vi.waitFor(() => expect(talk.block).toHaveBeenCalledWith(TALK));
    // A bare toast, which renders (toast.success renders nothing under toastPolicy).
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("Blocked. This chat is closed now."));
  });

  it("SHO-386 the shop side blocks the shopper (named 'this shopper' when the name is hidden)", async () => {
    openChat(SHOP_VIEW);
    fireEvent.keyDown(await screen.findByRole("button", { name: "Chat options" }), { key: "Enter" });
    expect(await screen.findByText("Block this shopper")).toBeTruthy();
  });

  it("SHO-386 a shared job refuses the block, and a Spanish member reads the refusal in Spanish", async () => {
    const es = "Tiene un trabajo con esta persona, así que nada cambió. Para bloquearla, abra ese trabajo. Verá cualquier cargo primero.";
    expect(esMessages["msg.shop.blockSharedJob"]).toBe(es);
    talk.block.mockImplementationOnce(async () => { throw new Error("talk_block_shared_job"); });
    try {
      setLang("es");
      await ensureLangLoaded();
      openChat(BUYER_VIEW);
      fireEvent.keyDown(await screen.findByRole("button", { name: "Opciones del chat" }), { key: "Enter" });
      fireEvent.click(await screen.findByText("Bloquear a Mae's Bakery"));
      fireEvent.click(await screen.findByRole("button", { name: "confirm Bloquear" }));
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(es));
      expect(toast).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
    } finally {
      __resetLangForTests();
    }
  });

  it("SHO-386 a closed chat has no Block menu (already blocked or the shop is off)", async () => {
    openChat({ ...BUYER_VIEW, open: false });
    await screen.findByText("This chat is closed. You can still read it.");
    expect(screen.queryByRole("button", { name: "Chat options" })).toBeNull();
  });

  it("SHO-386 the server: either side of its own chat only, the other party resolved on the server, the one block rule", () => {
    const fn = flat("shops_block_talk_other");
    expect(fn).toContain("PERFORM public.require_feature('shops');");
    expect(fn).toContain("v_side := public.shop_talk_side(p_talk_id, v_uid); IF v_side IS NULL THEN RAISE EXCEPTION 'talk_not_found'");
    expect(fn).toContain("SELECT CASE WHEN v_side = 'buyer' THEN s.owner_id ELSE t.buyer_id END INTO v_other");
    expect(fn).toContain("v_result := public.block_user_and_settle(v_other, 'Blocked from a shop chat');");
    expect(fn).toContain("RETURN 'blocked';");
    const mig = migration("20261206172128_shops_block_from_talk.sql");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.shops_block_talk_other(uuid) FROM PUBLIC, anon;");
  });
});

describe("SHO-255: a problem report gives the shop its say and lets the buyer take it back", () => {
  const SUPPORT = "To tell our team your side, contact Louisiana Helpr support.";
  const problem = { ready_at: null, ready_photo_path: null, confirmed_at: null, confirmed_how: null, problem_at: "2026-01-03T10:00:00Z", shop_confirmed_at: null, problem_note: "Never got it", shop_side_at: null };
  const held = { ...problem, problem_note: "Nobody has said anything about this handover for 60 days, so the money is still held." };
  const helprAnswer = { ...problem, problem_note: "The Helpr answers the shop's \"didn't come\" report: I was there" };
  // Review: the Helpr's own problems on a Helpr delivery (helpr_task_cant_finish; shop_delivery_on_task_event).
  const helprCantFinish = { ...problem, problem_note: "The Helpr can't finish the delivery: it got damaged. The box got crushed." };
  const helprNoShow = { ...problem, problem_note: "The Helpr says the shop wasn't there for the pickup at 12 Oak St (40 m from the pickup address)." };

  it("SHO-255 the shop's card: the money waits, and 'Tell us your side' sends a note to Louisiana Helpr", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", problem]]));
    show(order({ handover_mode: "in_person" }), "shop");
    const card = await screen.findByTestId("shop-handover-problem");
    expect(card.textContent).toContain("The buyer reported a problem");
    expect(card.textContent).toContain("Your money waits until Louisiana Helpr decides. Tell us your side so we can decide fairly.");
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tell us your side" }));
    const dialog = screen.getByRole("dialog", { name: "Tell us your side" });
    expect(dialog.textContent).toContain("Only Louisiana Helpr sees this, not the buyer.");
    expect(dialog.textContent).toContain("Add a photo (optional)");
    fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "I left it on the porch at 3." } });
    fireEvent.click(screen.getByRole("button", { name: "confirm Send" }));
    await waitFor(() => expect(handover.addProblemSide).toHaveBeenCalledWith("o1", "I left it on the porch at 3.", null));
    // A bare toast, which renders (toast.success renders nothing under toastPolicy).
    expect(toast).toHaveBeenCalledWith("Sent. Louisiana Helpr reads both sides before it decides.");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("SHO-255 once the shop answered, its card says so and offers to change its side; Support stays linked", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", { ...problem, shop_side_at: "2026-01-03T12:00:00Z" }]]));
    show(order({ handover_mode: "in_person" }), "shop");
    expect((await screen.findByTestId("shop-handover-problem")).textContent).toContain("We have your side. Louisiana Helpr decides and tells you both.");
    expect(screen.getByRole("button", { name: "Change your side" })).toBeTruthy();
    const link = screen.getByRole("link", { name: SUPPORT });
    expect(link.getAttribute("href")).toBe("/support");
    fireEvent.click(link);
    expect(await screen.findByTestId("support-page")).toBeTruthy();
  });

  it("SHO-255 the 60-day hold and a Helpr's answer read as Louisiana Helpr's, and the buyer cannot take them back", async () => {
    for (const h of [held, helprAnswer]) {
      handover.fetchHandovers.mockImplementation(async () => new Map([["o1", h]]));
      const shop = show(order({ handover_mode: "in_person" }), "shop");
      expect((await screen.findByTestId("shop-handover-problem")).textContent).toContain("Louisiana Helpr is looking at this order");
      expect(screen.getByRole("button", { name: "Tell us your side" })).toBeTruthy();
      shop.unmount();
      const buyer = show(order({ handover_mode: "in_person" }), "buyer");
      expect((await screen.findByTestId("shop-handover-problem")).textContent).toContain("Louisiana Helpr is looking at this order");
      expect(screen.queryByTestId("shop-problem-withdraw")).toBeNull();
      buyer.unmount();
    }
  });

  it("SHO-255 a Helpr's 'can't finish' and 'the shop wasn't there' are Louisiana Helpr's to decide, never the buyer's to take back", async () => {
    for (const h of [helprCantFinish, helprNoShow]) {
      handover.fetchHandovers.mockImplementation(async () => new Map([["o1", h]]));
      const buyer = show(order({ handover_mode: "in_person", fulfillment: "helpr_delivers" } as Partial<ShopOrder>), "buyer");
      const card = await screen.findByTestId("shop-handover-problem");
      expect(card.textContent).toContain("Louisiana Helpr is looking at this order");
      expect(card.textContent).not.toContain("You reported a problem");
      expect(screen.queryByTestId("shop-problem-withdraw")).toBeNull();
      expect(screen.queryByRole("button", { name: "I got it after all" })).toBeNull();
      buyer.unmount();
      const shop = show(order({ handover_mode: "in_person", fulfillment: "helpr_delivers" } as Partial<ShopOrder>), "shop");
      const shopCard = await screen.findByTestId("shop-handover-problem");
      expect(shopCard.textContent).toContain("Louisiana Helpr is looking at this order");
      expect(shopCard.textContent).not.toContain("The buyer reported a problem");
      shop.unmount();
    }
  });

  it("SHO-255 a Spanish buyer whose take-back is refused reads the refusal in Spanish", async () => {
    const real = await vi.importActual<typeof import("@/lib/shops/handover")>("@/lib/shops/handover");
    const es = "Louisiana Helpr abrió este caso, así que nuestro equipo lo decide.";
    expect(esShopsBrowse["shb.err.problemNotYours"]).toBe(es);
    const rpc = vi.fn(async () => ({ data: null, error: { message: "problem_not_yours", code: "55000", details: null, hint: "Louisiana Helpr opened this one, so our team decides it." } }));
    Object.assign(supabase, { rpc });
    handover.withdrawProblem.mockImplementationOnce(() => real.withdrawProblem("o1").then(() => undefined));
    try {
      setLang("es");
      await ensureLangLoaded();
      handover.fetchHandovers.mockImplementation(async () => new Map([["o1", problem]]));
      show(order({ handover_mode: "in_person" }), "buyer");
      fireEvent.click(await screen.findByRole("button", { name: "Al final sí lo recibí" }));
      fireEvent.click(screen.getByRole("button", { name: "confirm Retirarlo" }));
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(es));
      expect(rpc).toHaveBeenCalledWith("shops_withdraw_problem", { p_order_id: "o1" });
      expect(toast).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
    } finally {
      __resetLangForTests();
    }
  });

  it("SHO-255 every new refusal of the two sides has Spanish, and a build ahead of the server says so in Spanish", async () => {
    const real = await vi.importActual<typeof import("@/lib/shops/handover")>("@/lib/shops/handover");
    const { shopsErrorMessage } = await import("@/lib/shops/errors");
    const { rpcErrorMessage } = await import("@/lib/shops/rpcErrorCopy");
    try {
      setLang("es");
      await ensureLangLoaded();
      const said = (fn: "shops_add_problem_side" | "shops_withdraw_problem", code: string) =>
        shopsErrorMessage({ message: code, userMessage: rpcErrorMessage(fn, { message: code, code: "55000" }) });
      expect(said("shops_add_problem_side", "note_required")).toBe(esShopsBrowse["shb.err.sideNoteRequired"]);
      expect(said("shops_add_problem_side", "problem_not_open")).toBe(esShopsBrowse["shb.err.problemNotOpen"]);
      expect(said("shops_withdraw_problem", "problem_not_open")).toBe(esShopsBrowse["shb.err.problemNotOpen"]);
      expect(said("shops_withdraw_problem", "invalid_payout")).toBe(esShopsBrowse["shb.err.finishFailed"]);
      Object.assign(supabase, { rpc: vi.fn(async () => ({ data: null, error: { message: "Could not find the function public.shops_withdraw_problem(p_order_id) in the schema cache", code: "PGRST202", details: null, hint: null } })) });
      const err = await real.withdrawProblem("o1").then(() => null, (e: unknown) => e);
      expect((err as { userMessage?: string }).userMessage).toBe(esShopsBrowse["shb.err.notLiveYet"]);
      expect(shopsErrorMessage(err)).toBe(esShopsBrowse["shb.err.notLiveYet"]);
    } finally {
      __resetLangForTests();
    }
    expect(SHOPS_ERROR_COPY.not_live_yet).toBe("This isn't ready yet. Try again in a few minutes.");
  });

  it("SHO-255 a handed-over order still waiting on the report holds the shop's card, with no side to send", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", problem]]));
    show(order({ status: "handed_over" }), "shop");
    const card = await screen.findByTestId("shop-handover-problem");
    expect(card.textContent).toContain("The buyer reported a problem");
    expect(screen.queryByTestId("shop-problem-side-open")).toBeNull();
    // Review: no "Tell us your side" invitation without the button to do it.
    expect(card.textContent).toContain("Your money waits until Louisiana Helpr decides.");
    expect(card.textContent).not.toContain("Tell us your side");
    expect(screen.getByRole("link", { name: SUPPORT }).getAttribute("href")).toBe("/support");
  });

  it("SHO-255 the buyer takes their own report back with 'I got it after all', after a plain confirm", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", problem]]));
    show(order({ handover_mode: "in_person" }), "buyer");
    const card = await screen.findByTestId("shop-handover-problem");
    expect(card.textContent).toContain("You reported a problem");
    expect(card.textContent).toContain("Louisiana Helpr decides and tells you both.");
    fireEvent.click(screen.getByRole("button", { name: "I got it after all" }));
    const dialog = screen.getByRole("dialog", { name: "Take back your report?" });
    expect(dialog.textContent).toContain("The shop is paid now and the order is final.");
    expect(handover.withdrawProblem).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "confirm Take it back" }));
    await waitFor(() => expect(handover.withdrawProblem).toHaveBeenCalledWith("o1"));
    // A bare toast, which renders (toast.success renders nothing under toastPolicy).
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Done. Your report is taken back."));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("SHO-255 a service reads 'It's done after all'", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", problem]]));
    show(order({ handover_mode: "in_person", shop_order_lines: [{ id: "l1", item_id: "i1", title: "Lawn", kind: "service", unit_cents: 2400, quantity: 1, line_cents: 2400 }] } as Partial<ShopOrder>), "buyer");
    expect(await screen.findByRole("button", { name: "It's done after all" })).toBeTruthy();
  });

  // Review: a download's card is DigitalOrderCard, which drops ShopHandoverActions, so the pieces live in
  // ShopDigitalOrder. Drawn through ShopOrderCard, as My orders and the shop dashboard do.
  const download = () => order({ handover_mode: "in_person", is_digital: true, captured_at: new Date(Date.now() - 2 * 3_600_000).toISOString() } as Partial<ShopOrder>);

  it("SHO-255 a download the buyer reported: one notice and 'Take back my report' on the card the app renders", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", problem]]));
    showCard(download(), "buyer");
    const notices = await screen.findAllByTestId("shop-handover-problem");
    expect(notices).toHaveLength(1);
    expect(notices[0].textContent).toContain("You reported a problem");
    expect(screen.queryByRole("button", { name: "Report a problem with the file" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Take back my report" }));
    // Review: a download's take-back only clears the report; the 72-hour sweep pays the shop, so nothing says "final".
    const confirm = screen.getByRole("dialog", { name: "Take back your report?" }).textContent ?? "";
    expect(confirm).toContain("The shop gets paid when the 72 hours are up.");
    expect(confirm).not.toMatch(/final/);
    fireEvent.click(screen.getByRole("button", { name: "confirm Take it back" }));
    await waitFor(() => expect(handover.withdrawProblem).toHaveBeenCalledWith("o1"));
  });

  it("SHO-255 a download the buyer reported: the shop can tell its side on the card the app renders", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", problem]]));
    showCard(download(), "shop");
    const notices = await screen.findAllByTestId("shop-handover-problem");
    expect(notices).toHaveLength(1);
    expect(notices[0].textContent).toContain("The buyer reported a problem");
    expect(screen.getByTestId("shop-digital-order-shop").textContent).not.toMatch(/You're paid|72 hours after the sale/);
    fireEvent.click(screen.getByRole("button", { name: "Tell us your side" }));
    fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "The file opens fine in Acrobat." } });
    fireEvent.click(screen.getByRole("button", { name: "confirm Send" }));
    await waitFor(() => expect(handover.addProblemSide).toHaveBeenCalledWith("o1", "The file opens fine in Acrobat.", null));
  });

  it("SHO-255 a download with no report shows neither piece", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", { ...problem, problem_at: null }]]));
    showCard(download(), "buyer");
    expect(await screen.findByRole("button", { name: "Report a problem with the file" })).toBeTruthy();
    expect(screen.queryByTestId("shop-handover-problem")).toBeNull();
  });

  // Review (SHO-354 regression): the take-back clears problem_at and leaves a download open, so the report link must
  // not come back. The server refuses it too (withdrawn_report; behaviour: shopsProblemSideWithdraw.pglite.mjs).
  it("SHO-255 a download whose report the buyer took back never offers 'Report a problem with the file' again", async () => {
    handover.fetchHandovers.mockImplementation(async () => new Map([["o1", { ...problem, problem_at: null, problem_note: null, problem_withdrawn_at: "2026-01-03T11:00:00Z" }]]));
    showCard(download(), "buyer");
    expect(await screen.findByText("pattern.pdf", { exact: false })).toBeTruthy();
    await waitFor(() => expect(handover.fetchHandovers).toHaveBeenCalled());
    // Let the handover query settle before reading what is (not) there.
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("button", { name: "Report a problem with the file" })).toBeNull();
    expect(screen.queryByTestId("shop-handover-problem")).toBeNull();
  });

  it("SHO-255 the server: a report the buyer took back is refused on both report calls, with words in both languages", () => {
    const withdrawnCheck = "h.problem_withdrawn_at IS NOT NULL) THEN RAISE EXCEPTION 'withdrawn_report'";
    expect(flat("shops_report_digital_problem")).toContain(withdrawnCheck);
    expect(flat("shops_report_not_received")).toContain("IF h.problem_withdrawn_at IS NOT NULL THEN RAISE EXCEPTION 'withdrawn_report'");
    expect(SHOPS_ERROR_COPY.withdrawn_report).toBe(enShopsBrowse["shb.err.withdrawnReport"]);
    expect(esShopsBrowse["shb.err.withdrawnReport"]).toMatch(/retiró este reporte/);
    // The shop's side photo a refused or replaced side left behind may be removed by its uploader.
    expect(flat("shop_problem_photo_unattached")).toContain("split_part(p_name, '/', 3) IN ('problem', 'side')");
    expect(flat("shop_problem_photo_unattached")).toContain("OR h.shop_side_photo_path = p_name");
  });

  it("SHO-255 a Spanish shop and buyer read both in Spanish", async () => {
    try {
      setLang("es");
      await ensureLangLoaded();
      handover.fetchHandovers.mockImplementation(async () => new Map([["o1", problem]]));
      const shop = show(order({ handover_mode: "in_person" }), "shop");
      expect(await screen.findByRole("button", { name: "Cuéntenos su versión" })).toBeTruthy();
      expect(screen.getByRole("link", { name: "Para contarle a nuestro equipo su versión, comuníquese con el soporte de Louisiana Helpr." })).toBeTruthy();
      shop.unmount();
      show(order({ handover_mode: "in_person" }), "buyer");
      expect(await screen.findByRole("button", { name: "Al final sí lo recibí" })).toBeTruthy();
    } finally {
      __resetLangForTests();
    }
  });

  it("SHO-255 problemIsBuyers tells the buyer's own report from the hold and a Helpr's answer", () => {
    expect(problemIsBuyers(problem)).toBe(true);
    expect(problemIsBuyers(held)).toBe(false);
    expect(problemIsBuyers(helprAnswer)).toBe(false);
    expect(problemIsBuyers(helprCantFinish)).toBe(false);
    expect(problemIsBuyers(helprNoShow)).toBe(false);
    expect(problemIsBuyers({ ...problem, problem_at: null })).toBe(false);
  });

  it("SHO-255 the server: the shop's side for the seller only, the take-back for the buyer's own report only, the admin queue shows the side", () => {
    const sideFn = flat("shops_add_problem_side");
    expect(sideFn).toContain("IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN RAISE EXCEPTION 'order_not_found'");
    expect(sideFn).toContain("v_leak := public.contact_leak_reason(v_note);");
    expect(sideFn).toContain("split_part(p_photo_path, '/', 3) = 'side'");
    const wd = flat("shops_withdraw_problem");
    expect(wd).toContain("IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN RAISE EXCEPTION 'order_not_found'");
    expect(wd).toContain("IF h.held_admin_at IS NOT NULL OR h.problem_note LIKE 'The Helpr answers the shop''s \"didn''t come\" report:%' OR h.problem_note LIKE 'The Helpr can''t finish the delivery:%' OR h.problem_note LIKE 'The Helpr says the shop wasn''t there for the pickup%' THEN RAISE EXCEPTION 'problem_not_yours'");
    // Review: the queue names the Helpr's own problems, never 'buyer'.
    expect(flat("shops_admin_queue")).toContain("WHEN h.problem_note LIKE 'The Helpr can''t finish the delivery:%' THEN 'helpr_cant_finish' WHEN h.problem_note LIKE 'The Helpr says the shop wasn''t there for the pickup%' THEN 'helpr_pickup_no_show'");
    expect(wd).toContain("PERFORM public.shops_confirm_pickup(o.id);");
    expect(flat("shops_admin_queue")).toContain("h.shop_side_note, h.shop_side_photo_path, h.shop_side_at,");
    expect(flat("shop_handover_photo_access")).toContain("IF v_folder = 'side' THEN");
    const mig = migration("20261209061500_shops_problem_side_and_withdraw.sql");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.shops_add_problem_side(uuid, text, text) FROM PUBLIC, anon;");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.shops_withdraw_problem(uuid) FROM PUBLIC, anon;");
    expect(mig).toContain("GRANT SELECT (shop_side_at, problem_withdrawn_at) ON TABLE public.shop_handovers TO authenticated;");
  });
});
