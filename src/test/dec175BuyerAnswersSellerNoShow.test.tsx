/**
 * DEC-175 (deep audit 12-03, Declutter; owner 2026-12-15 Q14 "A"): the seller's second "They didn't show" cancelled
 * the sale with a buyer strike on one tap, and the buyer could not say "I was there". Now the buyer gets the same 24
 * hours to answer that a seller gets: no answer closes it as before; an answer is a problem for Louisiana Helpr with
 * the money held. The behaviour is proven on a database in src/test/pglite/dec175BuyerAnswersSellerNoShow.pglite.mjs;
 * this guard reads the newest definitions and renders the cards.
 *
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |   RETURN jsonb_build_object('result', 'buyer_told', 'answer_by', h.buyer_no_show_answer_by);\nEND; |   RETURN public.declutter_close_paid_order(o.id, 'buyer_no_show', 'buyer', 'not_picked_up', 'x');\nEND;
 * @mutate supabase/migrations/20261228061203_dbu09_porch_reminders_say_a_step_that_works.sql |     WHERE o2.status = 'paid' AND h.buyer_no_show_reported_at IS NOT NULL AND h.buyer_no_show_answer_by <= now() |     WHERE o2.status = 'paid' AND h.buyer_no_show_reported_at IS NOT NULL
 * @mutate supabase/migrations/20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql |     VALUES (o.id, o.seller_id, 'seller', 'no_show', |     VALUES (o.id, o.buyer_id, 'buyer', 'no_show',
 * @mutate supabase/migrations/20261215210440_dec175_buyer_answers_seller_no_show.sql |     UPDATE public.declutter_handovers SET buyer_no_show_reported_at = NULL, buyer_no_show_answer_by = NULL WHERE order_id = o.id; |     NULL;
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |               <BuyerNoShowAnswer orderId={order.orderId} side={order.side} free={order.lines.every((l) => l.price_cents === 0)} /></> | </>
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |   if (row?.no_show_reported_at \|\| row?.buyer_no_show_reported_at \|\| row?.seller_confirmed_at) return false; |   if (row?.no_show_reported_at \|\| row?.seller_confirmed_at) return false;
 * @mutate src/components/declutter/DeclutterBuyerNoShowAnswer.tsx |   if (!by \|\| handover.data?.status !== "paid") return null; |   if (!by) return null;
 */
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { newestFunction } from "./helpers/parityReaders";
import { noShowButtonShows } from "@/components/declutter/DeclutterNoShowAnswer";

const state = vi.hoisted(() => ({ row: {} as Record<string, unknown>, answered: [] as unknown[] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<object>()),
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, status: "paid", confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null, ...state.row }),
  answerBuyerNoShow: async (...a: unknown[]) => { state.answered.push(a); },
}));

import { BuyerNoShowAnswer } from "@/components/declutter/DeclutterBuyerNoShowAnswer";

const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
const show = (side: "buyer" | "seller", free = false) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BuyerNoShowAnswer orderId="o1" side={side} free={free} /></QueryClientProvider>);
const later = new Date(Date.now() + 20 * 3_600_000).toISOString();

describe("DEC-175: the buyer answers the seller's second no-show report", () => {
  it("the seller's second report opens the buyer's 24 hours instead of closing the sale", () => {
    const f = newestFunction("declutter_report_no_show");
    expect(f.file).toContain("20261228061307"); // DBU-03 restated it: only the buyer's porch start moved
    const b = flat(f.body);
    expect(b).toContain("SET buyer_no_show_reported_at = now(), buyer_no_show_answer_by = now() + interval '24 hours'");
    expect(b).toContain("RETURN jsonb_build_object('result', 'buyer_told', 'answer_by', h.buyer_no_show_answer_by); END;");
    expect(b).not.toMatch(/RETURN public\.declutter_close_paid_order\(o\.id, 'buyer_no_show'/);
    expect(b).toContain("RAISE EXCEPTION 'buyer_no_show_reported'");
  });

  it("the answer opens a problem with the seller as reporter, and the sweep closes only an unanswered one after 24 hours", () => {
    const a = flat(newestFunction("declutter_answer_buyer_no_show").body);
    expect(a).toContain("IF v_side <> 'buyer' THEN RAISE EXCEPTION 'wrong_side'");
    expect(a).toContain("VALUES (o.id, o.seller_id, 'seller', 'no_show', 'The buyer didn''t come at the pickup time again.', '{}', btrim(p_note)");
    const s = flat(newestFunction("declutter_handover_sweep").body);
    expect(s).toContain("WHERE o2.status = 'paid' AND h.buyer_no_show_reported_at IS NOT NULL AND h.buyer_no_show_answer_by <= now() AND h.seller_confirmed_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')");
    expect(s).toContain("PERFORM public.declutter_close_paid_order(o.id, 'buyer_no_show', 'buyer', 'not_picked_up', 'You missed a booked Declutter pickup again. The item price was refunded.'); v_buyer_unanswered := v_buyer_unanswered + 1;");
    expect(s).toContain("AND h.buyer_no_show_reported_at IS NULL");
    expect(flat(newestFunction("declutter_withdraw_problem").body)).toContain("IF v_side = 'seller' THEN UPDATE public.declutter_handovers SET buyer_no_show_reported_at = NULL, buyer_no_show_answer_by = NULL WHERE order_id = o.id; END IF;");
    expect(flat(newestFunction("declutter_my_handover").body)).toContain("'buyer_no_show_answer_by', h.buyer_no_show_answer_by");
  });

  it("the buyer's card has the answer box and sends the answer", async () => {
    state.row = { side: "buyer", buyer_no_show_reported_at: new Date().toISOString(), buyer_no_show_answer_by: later };
    state.answered = [];
    show("buyer");
    expect(await screen.findByText("The seller says you missed your pickup again.")).toBeInTheDocument();
    expect(screen.getByText(/If you don't answer, the sale is cancelled with a strike/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "I was there at 3 and knocked." } });
    fireEvent.click(screen.getByRole("button", { name: "I was there" }));
    await waitFor(() => expect(state.answered).toEqual([["o1", "I was there at 3 and knocked.", []]]));
  });

  it("the seller's card says where it stands; nothing shows without the report or once it is no longer paid", async () => {
    state.row = { side: "seller", buyer_no_show_reported_at: new Date().toISOString(), buyer_no_show_answer_by: later };
    const { unmount } = show("seller");
    expect(await screen.findByText(/You said the buyer missed it again\. They have until/)).toBeInTheDocument();
    unmount();
    state.row = { side: "buyer", status: "handed_over", buyer_no_show_reported_at: new Date().toISOString(), buyer_no_show_answer_by: later };
    const { container } = show("buyer");
    await new Promise((r) => setTimeout(r, 30));
    expect(container.querySelector("[data-buyer-no-show-answer]")).toBeNull();
  });

  it("They didn't show is gone while the buyer's 24 hours run, and the card mounts the answer", () => {
    const slot = new Date(Date.now() - 3_600_000).toISOString();
    expect(noShowButtonShows({ side: "seller", handover: "pickup_home" }, slot, {}, Date.now())).toBe(true);
    expect(noShowButtonShows({ side: "seller", handover: "pickup_home" }, slot, { buyer_no_show_reported_at: slot }, Date.now())).toBe(false);
    const card = blankComments(readFileSync("src/components/declutter/DeclutterHandoverViews.tsx", "utf8"));
    expect(card).toContain("<BuyerNoShowAnswer orderId={order.orderId} side={order.side} free={order.lines.every((l) => l.price_cents === 0)} /></>");
    expect(readFileSync("src/pages/info/legal/TermsSection.tsx", "utf8")).toContain("If the seller says the buyer missed it again, the buyer has 24 hours to answer the same way");
  });
});
