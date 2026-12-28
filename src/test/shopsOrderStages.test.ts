/**
 * docs/specs/shops-order-stages.md is the one table of a Shops order's states (audit 2026-12-27). It is held to the code:
 *   - every notice in its table exists in a live Shops function, and its Email column is what the email trigger does;
 *   - every email the trigger sends is in the table;
 *   - every button it names in bold is a real button's words.
 *
 * @mutate docs/specs/shops-order-stages.md | \| Order due tomorrow \| Shop \| 3 \| yes \| | \| Order due tomorrow \| Shop \| 3 \| no \|
 * @mutate docs/specs/shops-order-stages.md | \| Last day for the ready photo \| Shop \| 5, left out \| yes \|\n |
 * @mutate docs/specs/shops-order-stages.md | **Pick another day** | **Choose another day**
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { enShopOrders } from "@/lib/i18n/enShopOrders";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";

const DOC = readFileSync("docs/specs/shops-order-stages.md", "utf8");
const MIGRATIONS = resolve("supabase/migrations");
const rows = [...DOC.matchAll(/^\| ([^|]+) \| (Buyer|Shop|Both) \| ([^|]+) \| (yes|no) \|$/gm)].map((m) => ({ title: m[1], to: m[2], email: m[4] === "yes" }));

/** The newest email trigger's title lists, by the side its link belongs to. */
function emailed(): { buyer: Set<string>; shop: Set<string> } {
  const file = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()
    .filter((f) => readFileSync(resolve(MIGRATIONS, f), "utf8").includes("CREATE TRIGGER trg_email_shop_order_notice")).slice(-1)[0];
  const sql = blankSqlComments(readFileSync(resolve(MIGRATIONS, file), "utf8"));
  const body = sql.slice(sql.indexOf("CREATE TRIGGER trg_email_shop_order_notice"));
  const out = { buyer: new Set<string>(), shop: new Set<string>() };
  for (const m of body.matchAll(/NEW\.title IN \(([^)]*)\)\s*AND NEW\.link LIKE '\/shops\/(orders|dashboard)%'/g)) {
    for (const t of m[1].matchAll(/'((?:[^']|'')+)'/g)) (m[2] === "orders" ? out.buyer : out.shop).add(t[1].replace(/''/g, "'"));
  }
  return out;
}

describe("the Shops order stages table agrees with the code", () => {
  it("names each notice once per side, and there are enough to mean something", () => {
    expect(rows.length).toBeGreaterThan(35);
    expect(new Set(rows.map((r) => `${r.title}|${r.to}`)).size).toBe(rows.length);
  });

  it("the Email column is the email trigger, both ways", () => {
    const mail = emailed();
    expect(mail.buyer.size).toBeGreaterThan(10);
    expect(mail.shop.size).toBeGreaterThan(10);
    const tableBuyer = rows.filter((r) => r.email && r.to !== "Shop").map((r) => r.title).sort();
    const tableShop = rows.filter((r) => r.email && r.to !== "Buyer").map((r) => r.title).sort();
    expect(tableBuyer).toEqual([...mail.buyer].sort());
    expect(tableShop).toEqual([...mail.shop].sort());
    for (const r of rows.filter((x) => !x.email)) {
      if (r.to !== "Shop") expect(mail.buyer.has(r.title), r.title).toBe(false);
      if (r.to !== "Buyer") expect(mail.shop.has(r.title), r.title).toBe(false);
    }
  });

  it("every notice it names is written by a live function", () => {
    const live = [...effectiveDefs(MIGRATIONS).values()].map((d) => d.stmt).filter((s) => /shop/i.test(s)).join("\n").replace(/''/g, "'");
    // The reminders build their title from the day ('Order due ' || v_when).
    const written = (t: string) => live.includes(`'${t}'`) || (/ (tomorrow|today)$/.test(t) && live.includes(`'${t.replace(/(tomorrow|today)$/, "")}' || v_when`));
    expect(rows.filter((r) => !written(r.title)).map((r) => r.title)).toEqual([]);
  }, 120_000);

  it("every button it names is a button's real words", () => {
    const words = new Set<string>([...Object.values(enShopOrders), ...Object.values(enShopsBrowse)]);
    const states = DOC.slice(DOC.indexOf("## Every order with a day"), DOC.indexOf("## The notices"));
    const bold = [...new Set([...states.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]))];
    expect(bold.length).toBeGreaterThan(12);
    expect(bold.filter((b) => !words.has(b))).toEqual([]);
  });
});
