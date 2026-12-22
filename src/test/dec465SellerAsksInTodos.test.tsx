/**
 * DEC-465 (Declutter deep audit 12-03): Selling's "To answer" counts offers + questions + buyer reports + bundle asks +
 * trade offers + free asks, but the Selling dot, the dock badge and Home's To-do (all the Home To-do rows,
 * declutterTodos via NeedsYouBridge) knew only offers, refunds, checkouts, handovers and free asks. A seller whose only
 * waiting item was a question or a trade offer saw no dot, no badge and no to-do.
 *
 * Now the one badge read (my_badge_reads, migration 20261213073237) returns 'seller_asks', useNeedsYouTodos feeds it
 * to declutterTodos, and each ask is a Selling row.
 */
// @mutate src/lib/declutter/declutterTodos.ts |   for (const a of sellerAsks) { |   for (const a of [] as SellerAsk[]) {
// @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts |   if (declutterOn) sections.push("cart", "offers", "free_asks", "seller_asks"); |   if (declutterOn) sections.push("cart", "offers", "free_asks");
// @mutate src/pages/home/homeDashboard/needsYouTodos.ts | i.declutterProblems ?? [], i.declutterSellerAsks ?? [])) { | i.declutterProblems ?? [])) {
// @mutate supabase/migrations/20261221210810_sho331_sho482_sho483_badge_reads_shop_steps.sql |            WHERE s.seller_id = v_uid AND s.status = 'open' AND s.respond_by > now() |            WHERE s.seller_id = v_uid AND s.status = 'accepted' AND s.respond_by > now()
// @mutate supabase/migrations/20261221210810_sho331_sho482_sho483_badge_reads_shop_steps.sql |              AND public.declutter_problem_awaits_seller(p.id) |              AND p.other_side_note IS NULL
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { declutterTodos, type SellerAsk } from "@/lib/declutter/declutterTodos";
import { isDeclutterBuyingTodo } from "@/lib/declutter/buyingTodo";
import { badgeSectionKey, sellerAsksKey } from "@/lib/badgeReads";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import type { MyRefundTodo } from "@/lib/declutter/refundRequests";

const ROOT = resolve(__dirname, "../..");
const read = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8")).replace(/\s+/g, " ");
const NOW = Date.parse("2026-12-13T12:00:00Z");
const later = new Date(NOW + 20 * 3_600_000).toISOString();
const ago = new Date(NOW - 3_600_000).toISOString();
const ask = (over: Partial<SellerAsk> & Pick<SellerAsk, "kind" | "id">): SellerAsk =>
  ({ item_id: null, order_id: null, title: null, n: 1, due: null, ...over });

const ASKS: SellerAsk[] = [
  ask({ kind: "question", id: "q1", item_id: "i1", title: "Oak chair" }),
  ask({ kind: "trade", id: "s1", item_id: "i2", title: "Lamp", due: later }),
  ask({ kind: "trade", id: "s2", item_id: "i3", title: "Rug", due: ago }), // past its answer time: no buttons, not counted
  ask({ kind: "bundle", id: "b1", n: 3, due: later }),
  ask({ kind: "report", id: "p1", order_id: "o1", title: "Desk" }),
  ask({ kind: "report", id: "p2", order_id: "o2", title: "Mirror" }), // o2 already has its refund row
];
const REFUND = { request_id: "r2", order_id: "o2", my_side: "seller", status: "open", due_at: later, title: "Mirror", item_count: 1 } as unknown as MyRefundTodo;

describe("DEC-465: the seller's questions, trades, bundle asks and buyer reports are Selling to-dos", () => {
  const rows = declutterTodos([], [], NOW, [REFUND], [], [], ASKS).map((r) => r.item);

  it("each live ask is one Selling row (never a Buying one), with its own link", () => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(rows.length).toBe(5); // refund r2 + question + live trade + bundle + report o1
    expect(byId.get("dq-q1")?.to).toBe("/declutter/item/i1#declutter-questions");
    expect(byId.get("dq-q1")?.title).toBe("Answer a question about Oak chair");
    expect(byId.get("dt-s1")?.to).toBe("/declutter?tab=selling&status=offers");
    expect(byId.has("dt-s2")).toBe(false);
    expect(byId.get("db-b1")?.title).toBe("Answer a bundle request (3 items)");
    expect(byId.get("dp-o1")?.to).toBe("/declutter?tab=selling&order=o1");
    expect(byId.has("dp-o2")).toBe(false); // one row per order: the refund row
    for (const r of rows) expect(isDeclutterBuyingTodo(r), r.id).toBe(false);
  });

  it("the Selling count NeedsYouBridge publishes equals Selling's 'To answer' for the same waiting work", () => {
    // To answer = offers 0 + questions 1 + reports 2 (o1's problem, o2's refund) + bundle asks 1 + trade asks 1 + free asks 0.
    const toAnswer = 0 + 1 + 2 + 1 + 1 + 0;
    const declutterSelling = rows.filter((r) => r.section === "declutter" && !isDeclutterBuyingTodo(r)).length;
    expect(declutterSelling).toBe(toAnswer);
  });

  it("Home and the badges are fed the asks: the one badge read asks for them and seeds the key the hook reads", () => {
    const hook = read("src/pages/home/homeDashboard/useNeedsYouTodos.ts");
    expect(hook).toContain('if (declutterOn) sections.push("cart", "offers", "free_asks", "seller_asks");');
    expect(hook).toContain('useQuery({ queryKey: ["declutter", "seller-asks", uid], queryFn: () => EMPTY_SELLER_ASKS, enabled: false');
    expect(hook).toContain("declutterSellerAsks: sellerAskRows");
    expect(badgeSectionKey("seller_asks", "u1")).toEqual(["declutter", "seller-asks", "u1"]);
    expect(sellerAsksKey("u1")).toEqual(["declutter", "seller-asks", "u1"]);
    expect(read("src/pages/home/homeDashboard/needsYouTodos.ts")).toContain("i.declutterProblems ?? [], i.declutterSellerAsks ?? [])) {");
  });

  it("the newest my_badge_reads returns seller_asks on the To-answer rules, under the caller's RLS", () => {
    const def = effectiveDefs(resolve(ROOT, "supabase/migrations")).get("my_badge_reads");
    // 20261213073237, restated by SHO-241/230 (20261216120300), JOB-206 (20261221202006) and SHO-331 (20261221210810) with the seller_asks part unchanged.
    expect(def?.file).toBe("20261221210810_sho331_sho482_sho483_badge_reads_shop_steps.sql");
    const sql = blankSqlComments(def?.stmt ?? "").replace(/\s+/g, " ");
    expect(sql.length).toBeGreaterThan(3000);
    expect(sql).toContain("STABLE SECURITY INVOKER");
    const part = sql.slice(sql.indexOf("IF 'seller_asks' = ANY (p_keys) THEN"), sql.indexOf("jsonb_build_object('seller_asks', v_part)"));
    expect(part.length).toBeGreaterThan(500);
    for (const rule of [
      "WHERE i.seller_id = v_uid AND i.status IN ('live', 'paused', 'reserved') AND q.answer IS NULL AND q.removed_at IS NULL",
      "WHERE s.seller_id = v_uid AND s.status = 'open' AND s.respond_by > now()",
      "WHERE b.seller_id = v_uid AND b.status = 'open' AND b.respond_by > now()",
      "WHERE o.seller_id = v_uid AND p.status = 'open' AND p.reporter_side <> 'seller' AND public.declutter_problem_awaits_seller(p.id)",
      "EXCEPTION WHEN OTHERS THEN v_part := NULL;",
    ]) expect(part, rule).toContain(rule);
    // authenticated cannot execute it (proacl, prod 12-13): calling it would null the whole section.
    expect(part).not.toContain("declutter_order_items_named");
  });

  it("the INVOKER section reads no column members are not granted (one would null the section for everyone)", () => {
    // Ungranted to authenticated on prod (has_column_privilege, 12-13; 20261103235037): reading any of these under
    // INVOKER raised 42501, which the section's EXCEPTION turned into NULL, so seller_asks was always empty (review).
    const sql = blankSqlComments(effectiveDefs(resolve(ROOT, "supabase/migrations")).get("my_badge_reads")?.stmt ?? "").replace(/\s+/g, " ");
    const part = sql.slice(sql.indexOf("IF 'seller_asks' = ANY (p_keys) THEN"), sql.indexOf("jsonb_build_object('seller_asks', v_part)"));
    const UNGRANTED = ["other_side_note", "other_side_photo_paths", "other_side_at", "withdrawn_at", "decided_by"];
    expect(UNGRANTED.length).toBeGreaterThan(4);
    for (const c of UNGRANTED) expect(part, c).not.toContain(c);
    expect(part).toContain("AND public.declutter_problem_awaits_seller(p.id)");
    const helper = effectiveDefs(resolve(ROOT, "supabase/migrations")).get("declutter_problem_awaits_seller");
    const h = blankSqlComments(helper?.stmt ?? "").replace(/\s+/g, " ");
    expect(h).toContain("STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'");
    expect(h).toContain("AND o.seller_id = (SELECT auth.uid())");
    expect(h).toContain("AND p.other_side_note IS NULL");
    const helperFile = helper?.file ?? "";
    expect(helperFile).toMatch(/_dec465_badge_reads_seller_asks\.sql$/);
    const file = readFileSync(resolve(ROOT, "supabase/migrations", helperFile), "utf8");
    expect(file).toContain("REVOKE ALL ON FUNCTION public.declutter_problem_awaits_seller(uuid) FROM PUBLIC, anon;");
  });
});
