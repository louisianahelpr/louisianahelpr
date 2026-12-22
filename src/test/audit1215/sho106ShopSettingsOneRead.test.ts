/**
 * SHO-106: the Shop tab's five settings pickers are seeded from ONE select of public.shops, started as soon as the
 * shop's id is known, with the same reading each picker's own fetch makes.
 *
 * @mutate src/components/shops/ShopDashboardView.tsx |     if (myId.data && !paused) void prefetchShopSettings(qc, myId.data); |     void 0;
 * @mutate src/lib/shops/shopSettings.ts |   if (!delivery.helpr_delivery) seed("delivery-offer", delivery); |   seed("delivery-offer", delivery);
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const calls: string[] = [];
const row = { cancel_policy: "until_accept", ready_tap_cancel: "never_shortens", custom_orders: "full_hold", handover_mode: "porch",
  delivers: true, delivery_fee_cents: 500, delivery_radius_miles: 8, helpr_delivery: true };
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: (cols: string) => {
        calls.push(`${table}:${cols}`);
        return { eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) };
      },
    }),
  },
}));

import { prefetchShopSettings, SHOP_SETTINGS_COLUMNS } from "@/lib/shops/shopSettings";

describe("SHO-106: one settings read seeds every picker", () => {
  it("one select, and each picker's key holds what its own fetch would read", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["shops", "cancel-policy", "s1"], "until_24h_before_ready"); // a value a picker already holds stays
    await prefetchShopSettings(qc, "s1");
    expect(calls).toEqual([`shops:${SHOP_SETTINGS_COLUMNS}`]);
    expect(qc.getQueryData(["shops", "cancel-policy", "s1"])).toBe("until_24h_before_ready");
    expect(qc.getQueryData(["shops", "ready-tap-cancel", "s1"])).toBe("never_shortens");
    expect(qc.getQueryData(["shops", "custom-orders", "s1"])).toBe("full_hold");
    expect(qc.getQueryData(["shops", "handover-mode", "s1"])).toBe("porch");
    // SHO-093 (fix/audit-ml-1216-sho-02): with Helpr delivery on, the delivery picker reads its own offer (it adds
    // whether the shop's pickup point is on the map), so this row is not seeded for it.
    expect(qc.getQueryData(["shops", "delivery-offer", "s1"])).toBeUndefined();
  });
  it("the dashboard starts it once the shop id is known, before the orders gate", () => {
    const src = blankComments(readFileSync("src/components/shops/ShopDashboardView.tsx", "utf8"));
    const at = src.indexOf("void prefetchShopSettings(qc, myId.data)");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(src.indexOf("const firstLoad = myId.isLoading || (!!myId.data && (orders.isLoading"));
    for (const [file, fn] of [["src/lib/shops/orders.ts", "cancelPolicyOf"], ["src/lib/shops/orders.ts", "readyTapCancelOf"], ["src/lib/shops/orders.ts", "customOrdersOf"], ["src/lib/shops/handover.ts", "handoverModeOf"]]) {
      expect(blankComments(readFileSync(file, "utf8")), fn).toMatch(new RegExp(`return ${fn}\\(unwrap\\(`));
    }
    // SHO-093: the delivery fetch reads the same row reading, then adds helpr_ready when Helpr delivery is on.
    expect(blankComments(readFileSync("src/lib/shops/delivery.ts", "utf8"))).toMatch(/const offer = deliveryOfferOf\(unwrap\(/);
  });
});
