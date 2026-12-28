/**
 * Fix queue 12-03, packet Q4-95: Declutter after payment, order status and handover.
 *
 * SQL (DEC-169, DEC-170, DEC-173, FTU-0810): src/test/pglite/q495NoShowAndHandover.pglite.mjs runs the new migration's
 * bodies verbatim: ALL PASS; 13 FAIL with NEW_MIGRATION=skip (the old bodies). The tests below pin that the newest
 * definitions are those bodies, and the screens.
 *
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx | photos.length ? await uploadProblemPhotos(orderId, photos) : [] | []
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |   if (handover.isError) { |   if (false) {
 * @mutate src/components/declutter/DeclutterProblemSides.tsx |   if (problem.isError) return | if (false) return
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | sellerOut={!!handoverRow.data?.seller_out} | sellerOut={false}
 * @mutate supabase/migrations/20261211171158_declutter_rough_pickup_spot.sql |   v_open := v_side = 'seller' OR o.status = 'paid';\n |   v_open := v_side = 'seller' OR o.status IN ('paid', 'handed_over');\n
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const fx = vi.hoisted(() => ({
  handover: {} as Record<string, unknown> | Error,
  problem: null as unknown,
  photoUrls: null as string[] | Error | null,
  rpcCalls: [] as Array<{ name: string; args: unknown }>,
  uploads: 0,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string, args: unknown) => {
      fx.rpcCalls.push({ name, args });
      return { data: name === "declutter_seller_missed_it" ? { result: "refunded" } : null, error: null };
    },
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyHandover: async () => {
    if (fx.handover instanceof Error) throw fx.handover;
    return fx.handover;
  },
  fetchOrderProblem: async () => {
    if (fx.problem instanceof Error) throw fx.problem;
    return fx.problem;
  },
  handoverPhotoUrl: async (p: string) => {
    if (fx.photoUrls instanceof Error) throw fx.photoUrls;
    return `https://x.test/${p}`;
  },
}));
vi.mock("@/components/declutter/DeclutterProblemPhotos", async (orig) => ({
  ...(await orig<typeof import("@/components/declutter/DeclutterProblemPhotos")>()),
  uploadProblemPhotos: async (orderId: string, files: File[]) => {
    fx.uploads += files.length;
    return files.map((_, i) => `u1/declutter/problem/${orderId}/${i}.jpg`);
  },
}));

import { NoShowAnswer } from "@/components/declutter/DeclutterNoShowAnswer";
import { DeclutterProblemDecided, DeclutterProblemSides, ProblemPhotos } from "@/components/declutter/DeclutterProblemSides";
import { OrderCardHead } from "@/components/declutter/OrderCardHead";
import type { PaidOrder } from "@/components/declutter/paidOrders";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { orderWhen } from "@/lib/declutter/timeLeft";

const root = process.cwd();
const MIG = "20261210231722_q4_95_no_show_and_handover.sql";
const defs = () => effectiveDefs(join(root, "supabase/migrations"));
const newest = (name: string) => {
  const d = defs().get(name);
  return { file: d?.file, body: blankSqlComments(d?.stmt ?? "") };
};

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{node}</QueryClientProvider></MemoryRouter>);
}
const BY = "2030-06-02T21:00:00.000Z";

beforeEach(() => {
  fx.handover = { no_show_reported_at: "2030-06-01T21:00:00.000Z", no_show_answer_by: BY };
  fx.problem = null;
  fx.photoUrls = null;
  fx.rpcCalls = [];
  fx.uploads = 0;
});
afterEach(cleanup);

describe("Q4-95 Declutter: after payment, order status and handover", () => {
  it("DEC-185: the seller told the buyer says they didn't show learns that saying nothing is the honest choice (paid and free)", async () => {
    const paid = wrap(<NoShowAnswer orderId="o1" side="seller" delivery={false} free={false} />);
    const line = await screen.findByText(enDeclBuy["dns.missedPaid"].replace("{when}", orderWhen(BY)));
    expect(line).toHaveAttribute("data-no-show-missed", "");
    expect(line.textContent).toMatch(/^Missed it\? You don't have to answer\. On .+ the buyer gets everything back and you get a strike\. To keep the sale, message the buyer first\.$/);
    paid.unmount();
    wrap(<NoShowAnswer orderId="o1" side="seller" delivery={false} free />);
    expect(await screen.findByText(enDeclBuy["dns.missedFree"].replace("{when}", orderWhen(BY)))).toBeInTheDocument();
    // The buyer's side is unchanged: no such line.
    cleanup();
    wrap(<NoShowAnswer orderId="o1" side="buyer" delivery={false} free={false} />);
    await screen.findByRole("status");
    expect(document.querySelector("[data-no-show-missed]")).toBeNull();
    for (const k of ["dns.missedPaid", "dns.missedFree"] as const) {
      expect(esDeclPanels[k]).toContain("{when}");
      expect(esDeclPanels[k]).not.toBe(enDeclBuy[k]);
    }
  });

  it("DEC-241: the seller's answer takes up to 3 photos and sends their paths with the note", async () => {
    wrap(<NoShowAnswer orderId="o1" side="seller" delivery={false} free={false} />);
    await screen.findByText(enDeclBuy["dns.wasThere"]);
    const picker = document.querySelector("[data-no-show-answer] [data-problem-photos]");
    expect(picker).not.toBeNull();
    const input = picker!.querySelector("input[type=file]") as HTMLInputElement;
    const file = new File(["x"], "door.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText(enDeclBuy["dns.whatHappened"]), { target: { value: "I was on the porch at 3." } });
    fireEvent.click(screen.getByRole("button", { name: enDeclBuy["dns.wasThere"] }));
    await waitFor(() => expect(fx.rpcCalls.some((c) => c.name === "declutter_answer_no_show")).toBe(true));
    expect(fx.uploads).toBe(1);
    expect(fx.rpcCalls.find((c) => c.name === "declutter_answer_no_show")?.args).toEqual({
      p_order_id: "o1", p_note: "I was on the porch at 3.", p_photo_paths: ["u1/declutter/problem/o1/0.jpg"],
    });
  });

  it("DEC-247: failed reads say so with Try again: the no-show answer, the problem box, the decision and the photos", async () => {
    fx.handover = new Error("network down");
    const a = wrap(<NoShowAnswer orderId="o1" side="seller" delivery={false} free={false} />);
    expect(await screen.findByText(enDeclBuy["dns.loadErr"])).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
    a.unmount();

    fx.problem = new Error("network down");
    const b = wrap(<DeclutterProblemSides orderId="o1" side="seller" />);
    expect(await screen.findByText(enDeclSell["dpr.loadErr"])).toBeInTheDocument();
    b.unmount();
    // The decision line says it when the card's body (which holds the box above) is folded, and stays quiet when open.
    const c = wrap(<DeclutterProblemDecided orderId="o1" side="buyer" />);
    expect(await screen.findByText(enDeclSell["dpr.loadErr"])).toBeInTheDocument();
    c.unmount();
    wrap(<DeclutterProblemDecided orderId="o1" side="buyer" errorShownBelow />);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(enDeclSell["dpr.loadErr"])).toBeNull();
    cleanup();

    fx.photoUrls = new Error("sign failed");
    wrap(<ProblemPhotos paths={["u1/declutter/problem/o1/0.jpg"]} />);
    expect(await screen.findByText(enDeclSell["dpr.photosErr"])).toBeInTheDocument();
    const views = readFileSync(join(root, "src/components/declutter/DeclutterHandoverViews.tsx"), "utf8");
    expect(views.length).toBeGreaterThan(30000);
    expect(views).toContain("<DeclutterProblemDecided orderId={order.orderId} side={order.side} errorShownBelow={body} />");
    for (const k of ["dpr.loadErr", "dpr.photosErr"] as const) expect(esDeclSell[k]).not.toBe(enDeclSell[k]);
    expect(esDeclPanels["dns.loadErr"]).not.toBe(enDeclBuy["dns.loadErr"]);
  });

  it("FTU-0810: a seller who missed it can refund the buyer now, after a confirm that names the strike", async () => {
    wrap(<NoShowAnswer orderId="o1" side="seller" delivery={false} free={false} />);
    const btn = await screen.findByRole("button", { name: enDeclBuy["dns.missedBtnPaid"] });
    // "I was there" and its note box stay as they were.
    expect(screen.getByRole("button", { name: enDeclBuy["dns.wasThere"] })).toBeDisabled();
    fireEvent.click(btn);
    expect(await screen.findByText(enDeclBuy["dns.missedBodyPaid"])).toBeInTheDocument();
    expect(fx.rpcCalls.some((c) => c.name === "declutter_seller_missed_it")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: enDeclBuy["dns.missedConfirmPaid"] }));
    await waitFor(() => expect(fx.rpcCalls.find((c) => c.name === "declutter_seller_missed_it")?.args).toEqual({ p_order_id: "o1" }));
    // The server closes it exactly as the sweep's unanswered step does (run in the PGlite proof).
    const fn = newest("declutter_seller_missed_it");
    expect(fn.file).toBe(MIG);
    expect(fn.body).toMatch(/IF v_side <> 'seller' THEN\s+RAISE EXCEPTION 'wrong_side'/);
    expect(fn.body).toMatch(/IF h\.no_show_reported_at IS NULL THEN\s+RAISE EXCEPTION 'no_show_not_reported'/);
    expect(fn.body).toMatch(/p\.status = 'open'\) THEN\s+RAISE EXCEPTION 'problem_open'/);
    expect(fn.body).toContain("public.declutter_close_paid_order(o.id, 'seller_no_show', 'seller', 'seller_no_show',");
    expect(readFileSync(join(root, "supabase/migrations", MIG), "utf8")).toContain("REVOKE ALL ON FUNCTION public.declutter_seller_missed_it(uuid) FROM PUBLIC, anon;");
    for (const k of ["dns.missedBtnPaid", "dns.missedBtnFree", "dns.missedTitlePaid", "dns.missedBodyPaid", "dns.missedConfirmPaid", "dns.missedKeep"] as const) {
      expect(esDeclPanels[k], k).toBeTruthy();
    }
  });

  it("DEC-169: the buyer's exact porch address ends at the handover", () => {
    const fn = newest("declutter_order_place");
    expect(fn.file).toBe("20261211171158_declutter_rough_pickup_spot.sql"); // restated by FTU-0850, this rule unchanged
    expect(fn.body).toContain("v_open := v_side = 'seller' OR o.status = 'paid';");
    expect(fn.body).not.toContain("'handed_over'");
  });

  it("DEC-170: out until can't end inside the booked window, and the seller's no-show waits for its end", () => {
    const set = newest("declutter_set_porch_time");
    expect(set.file).toBe(MIG);
    expect(set.body).toContain("v_window_end := CASE WHEN o.pickup_slot_start = b.slot_start THEN GREATEST(b.slot_end, o.pickup_slot_end) ELSE b.slot_end END;");
    expect(set.body).toContain("p_until < v_window_end");
    const report = newest("declutter_report_no_show");
    expect(report.file).toBe("20261228061307_dbu_porch_pickup_one_table_of_states.sql"); // DEC-175 restated it; the porch window rule is unchanged
    expect(report.body).toMatch(/v_from := GREATEST\(COALESCE\(b\.porch_until,[\s\S]*?CASE WHEN o\.pickup_slot_start = b\.slot_start THEN o\.pickup_slot_end END\);/);
  });

  it("DEC-173: no buyer strike when the seller can't sell, and the buyer's card says so", async () => {
    const close = newest("declutter_close_paid_order");
    expect(close.file).toBe("20261211212901_declutter_shipping_live_labels.sql"); // OWN-10 live labels restated it (ship_lost); the DEC-173 line is kept
    expect(close.body).toContain("IF p_strike_side IS NOT NULL AND NOT v_struck AND NOT (p_strike_side = 'buyer' AND v_fee_reason = 'seller_out') THEN");
    const mine = newest("declutter_my_handover");
    expect(mine.file).toBe("20261215210440_dec175_buyer_answers_seller_no_show.sql"); // DEC-175 restated it (the buyer's no-show answer times); seller_out unchanged
    expect(mine.body).toContain("'seller_out', v_side = 'buyer' AND o.status = 'paid' AND public.declutter_seller_out(o.seller_id)");

    const order = { orderId: "o1", side: "buyer", handover: "pickup_home", status: "paid", deliveryTaskId: null,
      lines: [{ item_id: "i1", item_title: "Oak chair", price_cents: 2500 }] } as unknown as PaidOrder;
    const shown = wrap(<OrderCardHead order={order} userId="u1" sellerOut />);
    expect(screen.getByText(enDeclBuy["dns.sellerOut"])).toHaveAttribute("data-seller-out", "");
    shown.unmount();
    const quiet = wrap(<OrderCardHead order={order} userId="u1" />);
    expect(screen.queryByText(enDeclBuy["dns.sellerOut"])).toBeNull();
    quiet.unmount();
    // Only the buyer, only a paid pickup.
    const seller = wrap(<OrderCardHead order={{ ...order, side: "seller" } as PaidOrder} userId="u1" sellerOut />);
    expect(screen.queryByText(enDeclBuy["dns.sellerOut"])).toBeNull();
    seller.unmount();
    wrap(<OrderCardHead order={{ ...order, handover: "ship" } as PaidOrder} userId="u1" sellerOut />);
    expect(screen.queryByText(enDeclBuy["dns.sellerOut"])).toBeNull();
    // The card passes its own handover read (declutter_my_handover.seller_out).
    expect(readFileSync(join(root, "src/components/declutter/DeclutterHandoverViews.tsx"), "utf8"))
      .toContain("<OrderCardHead order={order} userId={userId} paidCents={view?.paidCents} sellerOut={!!handoverRow.data?.seller_out} />");
    expect(esDeclPanels["dns.sellerOut"]).toMatch(/no recibe ninguna falta\.$/);
  });
});
