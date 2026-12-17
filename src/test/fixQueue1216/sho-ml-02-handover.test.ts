/**
 * Audit 12-03 Shops, lane sho-02 (12-16): the handover words and toasts.
 * SHO-268: the shop's own card read the buyer's line ("Pick up in person.", "The shop delivers.").
 * SHO-267: a late "Handed over" after the buyer's "I got it" toasted "The buyer has 48 hours"; the server answers
 * already_handed_over with no error, so the lib now returns the answer. The cards also follow new Shops notices.
 *
 * @mutate src/lib/shops/handoverWords.ts |   if (side === "shop") { |   if (side === "nobody") {
 * @mutate src/lib/shops/handover.ts |   if (!error) return rpcResult(data); |   if (!error) return null;
 * @mutate src/components/shops/useShopsFollowNotices.ts |   return typeof link === "string" && link.startsWith("/shops"); |   return typeof link === "string";
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { ShopOrder } from "@/lib/shops/orders";

const rpc = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpc.fn } }));

import { handoverIntro } from "@/lib/shops/handoverWords";
import { markHandedOver, markReady } from "@/lib/shops/handover";
import { isShopsNotice } from "@/components/shops/useShopsFollowNotices";
import type { UserRealtimePayload } from "@/lib/userRealtimeBus";

const order = (over: Record<string, unknown> = {}, kind = "made") => ({
  handover_mode: "in_person", fulfillment: "pickup", helpr_unfilled_at: null,
  shop_order_lines: [{ id: "l1", title: "x", quantity: 1, kind }], ...over,
}) as unknown as ShopOrder;

describe("SHO-268: the how-it-gets-there line speaks to its reader", () => {
  it("the shop reads what it does; the buyer reads what happens for them", () => {
    expect(handoverIntro(order(), "shop")).toBe("The buyer picks it up from you.");
    expect(handoverIntro(order(), "buyer")).toBe("You pick it up from the shop.");
    expect(handoverIntro(order({ handover_mode: "porch" }), "shop")).toBe("You leave it out for the buyer and take a photo.");
    expect(handoverIntro(order({ handover_mode: "porch" }), "buyer")).toBe("The shop leaves it out for you to pick up.");
    expect(handoverIntro(order({ fulfillment: "shop_delivers" }), "shop")).toBe("You deliver this order to the buyer.");
    expect(handoverIntro(order({ fulfillment: "shop_delivers" }), "buyer")).toBe("The shop delivers it to you.");
    expect(handoverIntro(order({ fulfillment: "helpr_delivers" }), "shop")).toBe("A Helpr picks it up from you and delivers it.");
    expect(handoverIntro(order({ fulfillment: "helpr_delivers" }), "buyer")).toBe("A Helpr brings it to you.");
    expect(handoverIntro(order({}, "service"), "shop")).toBe("You mark it done when the work is finished.");
    expect(handoverIntro(order({}, "service"), "buyer")).toBe("The shop marks it done when the work is finished.");
  });

  it("the card passes its side", () => {
    expect(readFileSync("src/components/shops/ShopHandoverActions.tsx", "utf8")).toContain("{handoverIntro(order, side)}");
  });
});

describe("SHO-267: the handover taps report what the server did", () => {
  beforeEach(() => rpc.fn.mockReset());

  it("markHandedOver returns already_handed_over / already_marked / marked", async () => {
    for (const result of ["already_handed_over", "already_marked", "marked"]) {
      rpc.fn.mockResolvedValueOnce({ data: { result, order_id: "o1" }, error: null });
      expect(await markHandedOver("o1")).toBe(result);
    }
  });

  it("markReady returns the server's answer", async () => {
    rpc.fn.mockResolvedValueOnce({ data: { result: "already_handed_over", order_id: "o1" }, error: null });
    expect(await markReady("o1", null)).toBe("already_handed_over");
  });

  it("the card words each answer (finished, already marked, a retake) instead of the 48-hour / buyer-told toasts", () => {
    const src = readFileSync("src/components/shops/ShopHandoverActions.tsx", "utf8");
    expect(src).toContain('result === "already_handed_over" ? tr("sho.ho.alreadyFinished") : retake ? tr("sho.ho.photoUpdated") : tr("sho.ho.readyToast")');
    expect(src).toContain('result === "already_marked" ? (service ? tr("sho.ho.alreadyMarkedDone") : tr("sho.ho.alreadyMarkedHandedOver"))');
  });

  it("a Shops notice refreshes the cards; other notices don't", () => {
    const p = (link: unknown) => ({ new: { link } }) as unknown as UserRealtimePayload;
    expect(isShopsNotice(p("/shops/orders"))).toBe(true);
    expect(isShopsNotice(p("/shops/dashboard"))).toBe(true);
    expect(isShopsNotice(p("/declutter/selling"))).toBe(false);
    expect(isShopsNotice(p(null))).toBe(false);
    for (const f of ["src/components/shops/ShopDashboardView.tsx", "src/components/shops/ShopMyOrdersView.tsx"]) {
      expect(readFileSync(f, "utf8")).toContain("useShopsFollowNotices(user?.id);");
    }
  });
});
