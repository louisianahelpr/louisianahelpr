/**
 * SHO-284 (owner, 2026-12-22: "shop buyers get order emails"): a Shops notice that starts a clock on somebody's money
 * is emailed, not only shown in the app, and it names the day and time to answer by. Each title is checked against
 * the newest function that sends it, so a reworded title cannot silently drop its email.
 * Behaviour proof: src/test/pglite/shopsMoneyRules.pglite.mjs (section SHO-284).
 *
 * @mutate supabase/migrations/20261228134635_shops_ready_day_reminders.sql | 'The shop says you have your order', 'The shop says the work is done', 'Did you get your order?', | 'Did you get your order?',
 * @mutate supabase/migrations/20261228134634_shops_order_clocks_say_what_happens.sql |   v_by := public.shop_until_words(now() + interval '48 hours'); |   v_by := public.shop_until_words(now() + interval '24 hours');
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["The shop says you have your order", "La tienda dice que usted ya tiene su pedido"],\n | 
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

const DIR = join(process.cwd(), "supabase/migrations");
const DEFS = effectiveDefs(DIR);
const newest = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()
  .filter((f) => readFileSync(join(DIR, f), "utf8").includes("CREATE TRIGGER trg_email_shop_order_notice")).pop() ?? "";
const file = readFileSync(join(DIR, newest), "utf8");
const trigger = file.slice(file.indexOf("CREATE TRIGGER trg_email_shop_order_notice"));

/** [title, the function that writes it, whose link] */
const EMAILED: ReadonlyArray<[string, string, "orders" | "dashboard"]> = [
  ["The shop says you have your order", "shops_mark_handed_over", "orders"],
  ["The shop says the work is done", "shops_mark_handed_over", "orders"],
  ["Did you get your order?", "shop_handover_sweep", "orders"],
  ["The shop says you missed your pickup", "shops_report_no_show", "orders"],
  ["The shop says you missed your delivery", "shops_report_no_show", "orders"],
  ["The shop says you missed your appointment", "shops_report_no_show", "orders"],
  ["No-show reported", "shops_report_no_show", "dashboard"],
  ["Did the buyer get this order?", "shop_handover_sweep", "dashboard"],
  ["Pickup problem reported", "shops_report_not_received", "dashboard"],
  ["Delivery problem reported", "shops_report_not_received", "dashboard"],
  ["Problem reported", "shops_report_not_received", "dashboard"],
  ["Confirm your home-kitchen sales", "shops_cottage_year_notice_sweep", "dashboard"],
];

describe("Shops notices with a deadline are emailed (SHO-284)", () => {
  it.each(EMAILED)("%s", (title, sender, side) => {
    expect(DEFS.get(sender)?.stmt ?? "", `${sender} no longer writes this title`).toContain(`'${title}'`);
    const branch = trigger.split(/\n {5}OR \(/).find((b) => b.includes(`'${title}'`)) ?? "";
    expect(branch, "not in the email trigger").toContain(`NEW.link LIKE '/shops/${side}%'`);
    expect(noticeInSpanish(title), "no Spanish").not.toBe(title);
  });

  it("the three handed-over notices name the moment, in English and Spanish", () => {
    const sql = DEFS.get("shops_mark_handed_over")?.stmt ?? "";
    expect(sql).toContain("v_by := public.shop_until_words(now() + interval '48 hours');");
    const words = [...sql.matchAll(/format\('(The shop marked your order(?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));
    expect(words).toHaveLength(3);
    for (const w of words) {
      const said = w.replace("%s", "May 5").replace("%s", "Thursday, May 7 at 3:15 PM");
      expect(said).toContain("by Thursday, May 7 at 3:15 PM; after that the shop is paid.");
      const es = noticeInSpanish(said);
      expect(es, said).toContain("La tienda marcó su pedido");
      expect(es).not.toMatch(/Thursday|May/);
    }
  });

  it("the shop's problem notice reads in Spanish, whichever problem the buyer reports", () => {
    const sql = DEFS.get("shops_report_not_received")?.stmt ?? "";
    const words = [...sql.matchAll(/format\('(The buyer says(?:[^']|'')*before anyone is paid\.)'/g)].map((m) => m[1].replace(/''/g, "'"));
    expect(words).toHaveLength(3);
    for (const w of words) expect(noticeInSpanish(w.replace("%s", "May 5")), w).toContain("El comprador dice que");
  });
});
