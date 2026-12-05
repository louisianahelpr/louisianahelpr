/**
 * Fix queue 12-03, Q4-126 (Shops: Home and account integration). Moved here from q4-30.test.tsx (review 12-05: the two
 * packets were one lane by mistake). Each test is named with its finding id.
 *   SHO-483: Coming up follows the Shops order's fulfillment. PGlite proof of the badge read it reads:
 *            src/test/pglite/myBadgeReads.pglite.mjs (migration 20261204000512).
 *   SHO-486: the delete dialog names the shop. OPEN: the packet's text also says "permit papers and download files";
 *            purgeBuckets.ts has no permit or download folder, so that part waits until the purge is checked.
 *
 * @mutate src/components/profile/DeleteAccountDialog.tsx |     t("deleteAccount.erasedShop"),\n |
 * @mutate src/pages/home/homeDashboard/comingUp.ts |     if (o.is_digital) return null;\n |
 * @mutate src/pages/home/homeDashboard/comingUp.ts |     if (side === "ordered") return o.fulfillment === "shop_delivers" \|\| helprDelivers ? "home.cu.delivery" : "home.cu.pickUp"; |     if (side === "ordered") return "home.cu.pickUp";
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
const { en } = await import("@/lib/i18n/en");
const { es } = await import("@/lib/i18n/es");
const { deriveComingUp } = await import("@/pages/home/homeDashboard/comingUp");

const ROOT = resolve(__dirname, "../../..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");
/** A table's CREATE TABLE statement, from the NEWEST migration that creates it (never a file pinned by name). */
function tableDef(table: string): string {
  const head = new RegExp(`CREATE TABLE (?:IF NOT EXISTS )?public\\.${table} \\(`);
  const files = readdirSync(resolve(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.reverse()) {
    const sql = blankSqlComments(read(`supabase/migrations/${f}`));
    const m = head.exec(sql);
    if (m) return sql.slice(m.index, sql.indexOf(");", m.index));
  }
  return "";
}

afterEach(() => {
  __resetLangForTests();
});

describe("Q4-126 SHO-486: the delete dialog says what happens to the member's shop", () => {
  it("SHO-486 the erased list names the shop, and the kept lines name Shops orders and shop reviews, in both languages", () => {
    expect(en["deleteAccount.erasedShop"]).toBe("Your shop: its page, items, photos and followers");
    expect(es["deleteAccount.erasedShop"]).toBe("Su tienda: su página, artículos, fotos y seguidores");
    expect(en["deleteAccount.keptPaidJobs"]).toMatch(/paid Shops orders/);
    expect(es["deleteAccount.keptPaidJobs"]).toMatch(/pedidos pagados de Tiendas/);
    expect(en["deleteAccount.keptReviewsWritten"]).toMatch(/that shop's page/);
    expect(es["deleteAccount.keptReviewsWritten"]).toMatch(/página de esa tienda/);
    expect(blankComments(read("src/components/profile/DeleteAccountDialog.tsx"))).toContain('t("deleteAccount.erasedShop")');
    // The copy says only what the server does: the shop and its followers cascade with the account, and the shop's
    // photo folders are in the purge list.
    expect(tableDef("shops")).toMatch(/owner_id uuid NOT NULL UNIQUE REFERENCES auth\.users\(id\) ON DELETE CASCADE/);
    expect(tableDef("shop_follows")).toMatch(/shop_id uuid NOT NULL REFERENCES public\.shops\(id\) ON DELETE CASCADE/);
    const buckets = blankComments(read("supabase/functions/_shared/purgeBuckets.ts"));
    expect(buckets).toContain('{ bucket: "job-photos", folder: "shops" }');
    expect(buckets).toContain('{ bucket: "job-photos", folder: "shop-items" }');
    // No em dash in the changed English lines (owner 12-3: nothing reads like AI).
    for (const k of ["deleteAccount.erasedShop", "deleteAccount.keptPaidJobs", "deleteAccount.keptReviewsWritten"] as const) expect(en[k]).not.toContain("—");
  });
});

describe("Q4-126 SHO-483: Coming up says Pick up only for a pickup", () => {
  const TODAY = new Date("2026-12-10T08:00:00").getTime();
  const order = (over: Record<string, unknown>) => ({
    id: String(over.id), buyer_id: "b", seller_id: "s", shop_id: "sh", status: "accepted", ready_date: "2026-12-10",
    fulfillment: "pickup", helpr_unfilled_at: null, is_digital: false,
    shop_order_lines: [{ id: "l", item_id: "i", title: "Pecan pie", kind: "made", unit_cents: 1000, quantity: 1, line_cents: 1000, at_buyer: false }],
    ...over,
  });
  const titles = (side: "myOrders" | "shopOrders", orders: Record<string, unknown>[]) =>
    deriveComingUp({ postedJobs: [], appliedApps: [], cart: [], bookings: [], myOrders: [], shopOrders: [], [side]: orders } as unknown as Parameters<typeof deriveComingUp>[0], TODAY)
      .map((r) => `${r.id}:${r.title}`);

  it("SHO-483 the buyer's row follows the order's fulfillment; a download has no row", () => {
    expect(titles("myOrders", [
      order({ id: "pick" }),
      order({ id: "shopdel", fulfillment: "shop_delivers" }),
      order({ id: "helprdel", fulfillment: "helpr_delivers" }),
      order({ id: "helprgone", fulfillment: "helpr_delivers", helpr_unfilled_at: "2026-12-09T00:00:00Z" }),
      order({ id: "svc", shop_order_lines: [{ id: "l", item_id: "i", title: "Lawn care", kind: "service", unit_cents: 100, quantity: 1, line_cents: 100 }] }),
      order({ id: "athome", shop_order_lines: [{ id: "l", item_id: "i", title: "Carpet cleaning", kind: "service", unit_cents: 100, quantity: 1, line_cents: 100, at_buyer: true }] }),
      order({ id: "dl", is_digital: true }),
    ]).sort()).toEqual([
      "o-athome:Appointment: Carpet cleaning",
      "o-helprdel:Delivery: Pecan pie",
      "o-helprgone:Pick up Pecan pie",
      "o-pick:Pick up Pecan pie",
      "o-shopdel:Delivery: Pecan pie",
      "o-svc:Appointment: Lawn care",
    ]);
  });

  it("SHO-483 the shop's row says deliver, appointment or ready for the Helpr; a download has no row", () => {
    expect(titles("shopOrders", [
      order({ id: "pick" }),
      order({ id: "shopdel", fulfillment: "shop_delivers" }),
      order({ id: "helprdel", fulfillment: "helpr_delivers" }),
      order({ id: "svc", shop_order_lines: [{ id: "l", item_id: "i", title: "Lawn care", kind: "service", unit_cents: 100, quantity: 1, line_cents: 100 }] }),
      order({ id: "dl", is_digital: true }),
    ]).sort()).toEqual([
      "s-helprdel:Have Pecan pie ready for the Helpr",
      "s-pick:Get Pecan pie ready",
      "s-shopdel:Deliver Pecan pie",
      "s-svc:Appointment: Lawn care",
    ]);
  });

  it("SHO-483 the new words are in Spanish too", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(titles("myOrders", [order({ id: "shopdel", fulfillment: "shop_delivers" })])).toEqual(["o-shopdel:Entrega: Pecan pie"]);
    for (const k of ["home.cu.delivery", "home.cu.appointment", "home.cu.deliver", "home.cu.readyForHelpr"] as const) {
      expect(es[k], k).toBeTruthy();
      expect(es[k]).not.toBe(en[k]);
    }
  });

  // The shop's own orders reach Coming up through the nav badge's one read (my_badge_reads seeds
  // ["shops", "shop-orders", uid]). Its row carries only the keys the NEWEST my_badge_reads builds, so this test
  // trims each order to exactly those keys before Coming up reads it.
  it("SHO-483 a shop order shaped like the badge read still says Deliver, ready for the Helpr, Appointment, and no download row", () => {
    const def = blankSqlComments(effectiveDefs(resolve(ROOT, "supabase/migrations")).get("my_badge_reads")?.stmt ?? "");
    const block = def.slice(def.indexOf("IF 'shop_orders' = ANY"), def.indexOf("v_out := v_out || jsonb_build_object('shop_orders'"));
    expect(block.length).toBeGreaterThan(800);
    const orderKeys = new Set([...block.matchAll(/'(\w+)',\s*so\.\w+/g)].map((m) => m[1]));
    const lineKeys = new Set([...block.matchAll(/'(\w+)',\s*l\.\w+/g)].map((m) => m[1]));
    expect(orderKeys.size).toBeGreaterThan(20);
    expect(lineKeys.size).toBeGreaterThan(6);
    const asBadgeRow = (o: Record<string, unknown>) => {
      const row: Record<string, unknown> = { shop_order_lines: [] };
      for (const [k, v] of Object.entries(o)) if (orderKeys.has(k)) row[k] = v;
      row.shop_order_lines = (o.shop_order_lines as Record<string, unknown>[]).map((l) =>
        Object.fromEntries(Object.entries(l).filter(([k]) => lineKeys.has(k))));
      return row;
    };
    expect(titles("shopOrders", [
      order({ id: "pick" }),
      order({ id: "shopdel", fulfillment: "shop_delivers" }),
      order({ id: "helprdel", fulfillment: "helpr_delivers" }),
      order({ id: "athome", shop_order_lines: [{ id: "l", item_id: "i", title: "Carpet cleaning", kind: "service", unit_cents: 100, quantity: 1, line_cents: 100, at_buyer: true }] }),
      order({ id: "dl", is_digital: true }),
    ].map(asBadgeRow)).sort()).toEqual([
      "s-athome:Appointment: Carpet cleaning",
      "s-helprdel:Have Pecan pie ready for the Helpr",
      "s-pick:Get Pecan pie ready",
      "s-shopdel:Deliver Pecan pie",
    ]);
  });
});
