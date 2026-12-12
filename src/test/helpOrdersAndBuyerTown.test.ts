/**
 * Vinted vs Declutter part 2 (owner 12-12, "Build all 17"):
 *   #6: Help leads with a signed-in member's last 3 Declutter orders, each opening the order's Report a problem.
 *   #17: the seller sees the buyer's town (never the address) at the top of the order chat.
 *
 * @mutate src/pages/info/helpCenter/HelpRecentOrders.tsx |       .order("paid_at", { ascending: false }).limit(3), |       .order("paid_at", { ascending: false }),
 * @mutate src/pages/info/helpCenter/HelpRecentOrders.tsx | &report=1`; | `;
 * @mutate src/pages/info/HelpCenter.tsx |           {!searching && user && <Suspense | {false && <Suspense
 * @mutate src/components/declutter/useLinkedOrder.ts |     const reportId = sp.get("report") === "1" ? sp.get("order") : null; |     const reportId = null as string \| null;
 * @mutate supabase/migrations/20261212054844_declutter_seller_checks_and_buyer_town.sql | r.status IS DISTINCT FROM 'failed') | r.status IS NULL)
 * @mutate supabase/migrations/20261212054844_declutter_seller_checks_and_buyer_town.sql | h.failed_at IS NULL) THEN | h.failed_at IS NOT NULL) THEN
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx |             {t.side === "seller" && <OrderTalkBuyerTown | {t.side !== "seller" && <OrderTalkBuyerTown
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { helpOrderPath } from "@/pages/info/helpCenter/HelpRecentOrders";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));

describe("#6 Help starts from your orders", () => {
  it("each order opens its card on Buying, going on to Report a problem", () => {
    expect(helpOrderPath("o-1")).toBe("/declutter?tab=buying&order=o-1&report=1");
  });
  it("reads only the member's own last 3 paid orders, newest first", () => {
    const src = code("src/pages/info/helpCenter/HelpRecentOrders.tsx");
    expect(src).toMatch(/\.eq\("buyer_id", userId\)/);
    expect(src).toMatch(/\.order\("paid_at", \{ ascending: false \}\)\.limit\(3\)/);
  });
  it("Help draws the section for a signed-in member only, at the top, as its own chunk", () => {
    const src = code("src/pages/info/HelpCenter.tsx");
    expect(src).toMatch(/lazy\(\(\) => import\("\.\/helpCenter\/HelpRecentOrders"\)\)/);
    const at = src.indexOf("{!searching && user && <Suspense");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(src.indexOf("data-help-intro"));
  });
  it("the linked order card asks for its Report a problem when the link says report=1", () => {
    const src = code("src/components/declutter/useLinkedOrder.ts");
    expect(src).toMatch(/sp\.get\("report"\) === "1" \? sp\.get\("order"\)/);
    expect(src).toMatch(/askForRefund\(reportId\)/);
  });
});

describe("#17 the buyer's town at the top of the order chat", () => {
  it("only the seller's side draws it, before the order's next step", () => {
    const src = code("src/components/declutter/DeclutterOrderTalk.tsx");
    const at = src.indexOf('{t.side === "seller" && <OrderTalkBuyerTown');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(src.indexOf("<OrderTalkStep"));
  });
  it("the newest server read gives the town only to the order's seller, never a place with a digit", () => {
    const dir = "supabase/migrations";
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const defs = files.map((f) => blankSqlComments(readFileSync(`${dir}/${f}`, "utf8")))
      .filter((s) => /FUNCTION public\.declutter_order_buyer_town\(/.test(s));
    expect(defs.length).toBeGreaterThan(0);
    const body = defs[defs.length - 1].match(/FUNCTION public\.declutter_order_buyer_town\([\s\S]*?\n\$(\w*)\$;/)?.[0] ?? "";
    expect(body).toMatch(/v_seller IS DISTINCT FROM v_uid/);
    expect(body).toMatch(/v_paid IS NULL/);
    // Lead 12-12 (review note 8): paid AND not refunded. A refund after handover leaves the order handed_over.
    expect(body).toMatch(/v_status NOT IN \('paid', 'handed_over'\)/);
    expect(body).toMatch(/declutter_refunds r WHERE r\.order_id = p_order_id AND r\.status IS DISTINCT FROM 'failed'\)\s+OR EXISTS \(SELECT 1 FROM public\.declutter_hand_refunds h WHERE h\.order_id = p_order_id AND h\.failed_at IS NULL\) THEN\s+RETURN NULL/);
    expect(body).toMatch(/v_town ~ '\[0-9\]'/);
    expect(body).toMatch(/declutter_names_hidden\(v_uid, v_buyer\)/);
  });
});
