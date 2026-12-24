/**
 * SHO-367 / SHO-368 (Shops deep audit 12-03, lane sho-05): a download's shop reads the day it is paid (not "Paid out"
 * before anything is), and a sold download is not counted under "To make".
 * @mutate src/components/shops/ShopDashboardView.tsx | return o.status === "accepted" && !o.is_digital ? "make" : "earlier"; | return o.status === "accepted" ? "make" : "earlier";
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { digitalPayoutDay, orderStatusLabel } from "@/lib/shops/orders";

describe("SHO-368", () => {
  it("the shop's pill names the payout day, 72 hours after the capture, in Louisiana time", () => {
    const o = { status: "accepted" as const, close_reason: null, captured_at: "2026-12-03T21:10:00Z", is_digital: true };
    expect(digitalPayoutDay(o.captured_at)).toBe("Dec 6");
    expect(orderStatusLabel(o, "shop")).toBe("Sold · paid to you Dec 6");
    expect(orderStatusLabel(o, "buyer")).toBe("Paid. Ready to download");
    expect(orderStatusLabel({ ...o, captured_at: null }, "shop")).toBe("Sold (the payment is going through)");
  });

  it("a sold download sits with the done orders, never under To make", () => {
    const src = readFileSync("src/components/shops/ShopDashboardView.tsx", "utf8");
    expect(src).toContain('return o.status === "accepted" && !o.is_digital ? "make" : "earlier";');
    expect(src).toContain('const toMake = (o: (typeof all)[number]) => shopGroup(o) === "make";');
    expect(src).toContain("const accepted = all.filter(toMake).sort(byReadyDate);"); // (train) the to-make list keeps its ready-date order
    expect(src).toContain('const earlier = all.filter((o) => o.status !== "held" && !toMake(o));');
  });
});
