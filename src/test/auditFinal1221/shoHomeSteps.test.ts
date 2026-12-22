/**
 * SHO-331, SHO-482: a price to order, the rest of an order to pay and a ready photo to post are Home to-dos.
 * SHO-483: Coming up names what happens on a Shops order's day.
 * @mutate src/pages/home/homeDashboard/needsYouTodos.ts | for (const s of i.shopSteps ?? []) { | for (const s of [] as ShopStepAwaiting[]) {
 * @mutate src/pages/home/homeDashboard/comingUp.ts | if (o.is_digital) return null; | if (false) return null;
 * @mutate src/pages/home/homeDashboard/comingUp.ts | title: t(shopVerb(o, side), { what }), | title: t(side === "ordered" ? "home.cu.pickUp" : "home.cu.getReady", { what }),
 */
import { describe, expect, it } from "vitest";
import { deriveNeedsYouTodos, type ShopStepAwaiting } from "@/pages/home/homeDashboard/needsYouTodos";
import { deriveComingUp, notInNeedsYou } from "@/pages/home/homeDashboard/comingUp";
import { badgeSectionKey } from "@/lib/badgeReads";
import type { ShopOrder } from "@/lib/shops/orders";

const NOW = Date.parse("2026-12-10T18:00:00Z");
const inDays = (n: number) => new Date(NOW + n * 86_400_000).toISOString();
const todos = (shopSteps: ShopStepAwaiting[]) =>
  deriveNeedsYouTodos({ postedJobs: [], pendingApplicantCounts: {}, appliedApps: [], shopOrders: [], backout: new Map(), shopSteps }, NOW);

const order = (o: Partial<ShopOrder>): ShopOrder =>
  ({ id: "o1", status: "accepted", ready_date: "2026-12-12", fulfillment: "pickup", shop_order_lines: [{ id: "l", title: "Cake", kind: "home_food", quantity: 1 }], ...o }) as unknown as ShopOrder;
const titles = (o: Partial<ShopOrder>) =>
  (["myOrders", "shopOrders"] as const).map((side) =>
    deriveComingUp({ postedJobs: [], appliedApps: [], cart: [], bookings: [], myOrders: [], shopOrders: [], [side]: [order(o)] }, NOW)[0]?.title ?? null);

describe("SHO-331 + SHO-482: Shops steps with a deadline are to-dos", () => {
  it("names each step, whose side it is on, when it runs out and where it opens", () => {
    const list = todos([
      { kind: "price", id: "r1", title: "A bakery", due: inDays(5) },
      { kind: "balance", id: "o1", title: "Cake", due: inDays(3) },
      { kind: "ready_photo", id: "o2", title: "Bread", due: inDays(2) },
    ]);
    expect(list.map((t) => [t.title, t.to, t.section])).toEqual([
      ["Post the ready photo for Bread", "/shops/dashboard", "shops"],
      ["Order or decline A bakery's price", "/shops/orders", "shops"],
      ["Pay the rest of your order for Cake", "/shops/orders", "shops"],
    ]);
    expect(list[0].meta).toMatch(/^Your shop · by /);
    expect(list[2].meta).toMatch(/^You ordered · by /);
  });
  it("puts the rest of an order first when it runs out within a day, and drops a step already past", () => {
    expect(todos([{ kind: "price", id: "r1", title: "A", due: inDays(5) }, { kind: "balance", id: "o1", title: null, due: inDays(0.5) }])[0].title).toBe("Pay the rest of your order");
    expect(todos([{ kind: "price", id: "r1", title: "A", due: inDays(-1) }])).toEqual([]);
  });
  it("is listed once: the same order's Coming up row is left out", () => {
    const rows = deriveComingUp({ postedJobs: [], appliedApps: [], cart: [], bookings: [], myOrders: [order({})], shopOrders: [] }, NOW);
    expect(rows).toHaveLength(1);
    const ids = todos([{ kind: "balance", id: "o1", title: "Cake", due: inDays(3) }]).map((t) => t.id);
    expect(notInNeedsYou(rows, ids, null).rows).toEqual([]);
  });
  it("seeds its own key", () => expect(badgeSectionKey("shop_steps", "u1")).toEqual(["shops", "steps-awaiting", "u1"]));
});

describe("SHO-483: Coming up names what happens that day", () => {
  it.each([
    ["pickup", {}, "Pick up Cake", "Get Cake ready"],
    ["shop delivers", { fulfillment: "shop_delivers" }, "Delivery: Cake", "Deliver Cake"],
    ["a Helpr delivers", { fulfillment: "helpr_delivers" }, "Delivery: Cake", "Have Cake ready for the Helpr"],
    ["no Helpr took it", { fulfillment: "helpr_delivers", helpr_unfilled_at: "2026-12-11T00:00:00Z" }, "Pick up Cake", "Get Cake ready"],
    ["a service", { shop_order_lines: [{ id: "l", title: "Cake", kind: "service", quantity: 1 }] }, "Appointment: Cake", "Appointment: Cake"],
    ["a download", { is_digital: true }, null, null],
  ])("%s", (_n, o, buyer, shop) => expect(titles(o as unknown as Partial<ShopOrder>)).toEqual([buyer, shop]));
});
