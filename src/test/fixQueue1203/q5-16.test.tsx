/**
 * Fix queue 12-03 (2026-12-11), Q5-16: Declutter admin and moderation. One test per finding, each named with its id.
 * DEC-600 (Reports queue) is in q5-16.reports.test.tsx. DEC-604 (one read for every problem's case, chat and photo
 * signing) is not built here: it needs declutter_admin_open_problems to return the case and talk rows and a batched
 * createSignedUrls in three photo components.
 * The SQL (DEC-587, DEC-398, DEC-148) is read from the effective function definitions the migrations leave behind, and
 * run on a real database in src/test/pglite/declutterQ516.pglite.mjs (3x; NEW_MIGRATION=skip red).
 *
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |     d.items_cents != null && `items ${formatPrice(d.items_cents)}${d.bundle_discount_cents ? ` (after a ${formatPrice(d.bundle_discount_cents)} bundle discount)` : ""}`, |     d.items_cents != null && `items ${formatPrice(d.items_cents)}`,
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | const when = problemWhen; | const when = (iso: string \| null) => (iso ? new Date(iso).toLocaleString() : null);
 * @mutate src/lib/declutter/adminProblemWords.ts |   return `HLP-${orderId.replace(/-/g, "").slice(0, 8).toUpperCase()}`; |   return orderId.slice(0, 8);
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql |         CASE WHEN v_strikes > 0 THEN 'Your strike was removed' ELSE 'Your payment is coming back' END, |         'Your strike was removed',
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { orderCode, problemWhen } from "@/lib/declutter/adminProblemWords";
import { NOTICE_SHAPES } from "../../../supabase/functions/_shared/noticeEs";

const state = { rows: [] as unknown[], talk: [] as unknown[], kase: null as unknown };

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
// FTUD (20261212024256): the card also reads declutter_admin_order_extras; none here (no shipment, no manager share).
vi.mock("@/components/admin/settings/DeclutterShipmentFacts", async (orig) => ({ ...(await orig<object>()), useOrderExtras: () => ({ data: {} }) }));
vi.mock("@/lib/helprTasks/photoUrl", () => ({ taskPhotoUrl: async (p: string) => `https://signed.test/${p}` }));
vi.mock("@/lib/declutter/handover", () => ({
  fetchOpenProblemsWithDetail: async () => state.rows,
  handoverPhotoUrl: async (p: string) => `https://signed.test/${p}`,
  adminDecideProblem: async () => ({}),
  adminDecideDeliveryDamage: async () => ({}),
  adminDecideStuckDelivery: async () => ({}),
  withDecideBy: async (rows: { id: string }[]) => rows.map((r) => ({ ...r, decide_by: "2099-01-02T03:00:00Z" })),
}));
vi.mock("@/lib/declutter/adminProblemCase", () => ({
  fetchProblemTalk: async () => state.talk,
  fetchProblemCase: async () => state.kase,
}));

import { DeclutterProblemsCard } from "@/components/admin/settings/DeclutterProblemsCard";

const ORDER = "3f2a9c1d-0000-4000-8000-000000000001";
const detail = (over: Record<string, unknown> = {}) => ({
  handover: "porch", items_cents: 3200, bundle_discount_cents: 0, delivery_cents: 0, premium_cents: 480, tax_cents: 0, total_cents: 3680,
  paid_at: "2026-10-15T12:00:00Z", item_titles: ["Oak side table"], item_photo_paths: [],
  buyer_name: "Hallie B", seller_name: "Sam S",
  set_out_photo_path: null, set_out_at: null, picked_up_photo_path: null, picked_up_at: null, picked_up_distance_m: null,
  confirmed_at: "2026-12-03T22:05:12Z", confirmed_by: "buyer", helpr_delivery: false, ...over,
});
const row = (d: Record<string, unknown>) => ({
  id: "p1", order_id: ORDER, reporter_side: "buyer", reason: "damaged", note: "The leg is broken.", photo_paths: [],
  created_at: "2026-12-03T22:05:12Z", detail: d,
});
function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DeclutterProblemsCard /></QueryClientProvider>);
}
beforeEach(() => { state.rows = []; state.talk = []; state.kase = null; });

describe("Q5-16 Declutter problems card", () => {
  it("DEC-589: a bundle discount is a note on the items, never a second subtraction from the total", async () => {
    state.rows = [row(detail({ items_cents: 3200, bundle_discount_cents: 500, premium_cents: 480, total_cents: 3680 }))];
    show();
    const line = (await screen.findByText(/^Paid \$36\.80/)).textContent ?? "";
    expect(line).toContain("items $32 (after a $5 bundle discount)");
    expect(line).not.toContain("-$5");
    expect(line).toContain("buyer fee $4.80");
  });

  it("DEC-589: with no discount the line is as before", async () => {
    state.rows = [row(detail())];
    show();
    const line = (await screen.findByText(/^Paid \$36\.80/)).textContent ?? "";
    expect(line).toContain("items $32,");
    expect(line).not.toContain("bundle discount");
  });

  it("DEC-596: problem times are Louisiana time without seconds, and the order reads as its case number", async () => {
    state.rows = [row(detail())];
    show();
    const link = await screen.findByRole("link", { name: "Order HLP-3F2A9C1D" });
    const p = link.closest("p") as HTMLElement;
    // 2026-12-03T22:05:12Z is 4:05 PM in Louisiana.
    expect(p.textContent).toContain("Thu 12/3, 4:05 PM");
    expect(p.textContent).not.toMatch(/:12\b/);
    expect(link.getAttribute("href")).toContain(encodeURIComponent(ORDER));
    expect(screen.getByText(/Handover confirmed Thu 12\/3, 4:05 PM/)).toBeInTheDocument();
  });

  it("DEC-596: the helpers", () => {
    expect(problemWhen("2026-12-03T22:05:12Z")).toBe("Thu 12/3, 4:05 PM CT"); // FTUD-294: with the zone
    expect(problemWhen(null)).toBeNull();
    expect(orderCode(ORDER)).toBe("HLP-3F2A9C1D");
    expect(within(document.body).queryByText("x")).toBeNull();
  });
});

const DEFS = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
/** The migration of declutter_mark_order_paid's NEWEST definition (DEC-148 is cited there). */
const MIG = readFileSync(resolve(__dirname, "../../../supabase/migrations", (DEFS.get("declutter_mark_order_paid")?.file ?? "missing.sql").split("/").pop()!), "utf8");

describe("Q5-16 SQL", () => {
  const ADMIN_ALERT_FUNCTIONS = [
    "declutter_report_problem", "declutter_answer_no_show", "declutter_helpr_answer_no_show", "declutter_problem_add_side",
    "declutter_refund_request_to_admin", "declutter_ship_problem_scan", "declutter_withdraw_problem", "declutter_handover_sweep",
    "helpr_task_sweep", "helpr_task_seller_return_answer", "helpr_task_cant_finish",
  ];
  it("DEC-587: every Declutter admin alert opens the Declutter queue", () => {
    expect(ADMIN_ALERT_FUNCTIONS.length).toBeGreaterThan(10);
    for (const fn of ADMIN_ALERT_FUNCTIONS) {
      const body = flat(fn);
      expect(body.length, fn).toBeGreaterThan(200);
      expect(body, fn).toContain("'/admin?view=declutter'");
    }
    // The Shops alert in helpr_task_cant_finish keeps its own link (SHO-449 is not this finding).
    expect(flat("helpr_task_cant_finish")).toContain("Shops delivery problem reported");
    // Still matches '/admin%', so the seed-boundary gate keeps dropping test accounts' alerts.
    expect("/admin?view=declutter").toMatch(/^\/admin/);
  });

  it("DEC-398: trades are left out of both free-item counts", () => {
    for (const fn of ["declutter_request_free", "declutter_free_asks_reopen_on_back_up"]) {
      const body = flat(fn);
      expect(body, fn).toContain("c.price_cents = 0 AND c.swap_id IS NULL AND c.status = 'in_cart'");
      expect(body, fn).toContain("c.status = 'paid' AND c.swap_id IS NULL AND o.status = 'paid' AND o.paid_with = 'free'");
    }
  });

  it("DEC-148: the strike notice only goes out when a strike was removed", () => {
    const body = flat("declutter_mark_order_paid");
    expect(body).toContain("GET DIAGNOSTICS v_strikes = ROW_COUNT;");
    expect(body).toContain("CASE WHEN v_strikes > 0 THEN 'Your strike was removed' ELSE 'Your payment is coming back' END");
    expect(body).toContain("You paid just as the hold ended, so every cent is coming back to your card.");
    // The count is read straight after the strike UPDATE, before another statement resets it.
    expect(body).toMatch(/s\.removed_at IS NULL; GET DIAGNOSTICS v_strikes = ROW_COUNT;/);
    expect(MIG).toContain("DEC-148");
    const es = new Map(NOTICE_SHAPES.map(([e, s]) => [e, s]));
    expect(es.get("Your payment is coming back")).toBeTruthy();
    expect(es.get("You paid just as the hold ended, so every cent is coming back to your card.")).toBeTruthy();
  });
});
