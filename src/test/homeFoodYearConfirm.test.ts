/**
 * SHO-070 (owner 2026-12-22): "New home-food orders pause each January until the baker confirms." Every road to a new
 * home-food order checks this year's confirmation, and the baker is told once a year. Behaviour is proven in
 * src/test/pglite/shopsMoneyRules.pglite.mjs (section SHO-070); this guards that no road loses the check.
 *
 * @mutate supabase/migrations/20261222200306_sho070_home_food_waits_for_the_year.sql |   IF v_home_food AND NOT public.shop_cottage_confirmed(s.owner_id) THEN |   IF false THEN
 * @mutate supabase/migrations/20261222200306_sho070_home_food_waits_for_the_year.sql |   IF i.kind = 'home_food' AND NOT public.shop_cottage_confirmed(s.owner_id) THEN |   IF false THEN
 * @mutate supabase/migrations/20261222200306_sho070_home_food_waits_for_the_year.sql |   IF v_kind = 'home_food' AND NOT public.shop_cottage_confirmed(s.owner_id) THEN |   IF false THEN
 * @mutate supabase/migrations/20261222200306_sho070_home_food_waits_for_the_year.sql |              NOT public.shop_cottage_confirmed(o.seller_id) |              false
 * @mutate supabase/migrations/20261222200306_sho070_home_food_waits_for_the_year.sql |     UPDATE public.shops SET cottage_year_asked = v_year WHERE id = r.id; |     PERFORM 1;
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DIR = "supabase/migrations";
const newest = (fn: string): string => {
  let body = "";
  const files = readdirSync(DIR).filter((n) => n.endsWith(".sql")).sort();
  expect(files.length).toBeGreaterThan(2443);
  for (const f of files) {
    const sql = readFileSync(`${DIR}/${f}`, "utf8");
    const at = sql.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
    if (at < 0) continue;
    const tag = /AS (\$\w*\$)/.exec(sql.slice(at))?.[1] ?? "$$";
    const open = sql.indexOf(tag, at) + tag.length;
    body = sql.slice(open, sql.indexOf(tag, open));
  }
  return body;
};

describe("SHO-070: home-food orders wait for the year's confirmation", () => {
  it.each([
    ["shops_request_order", "IF v_home_food AND NOT public.shop_cottage_confirmed(s.owner_id) THEN"],
    ["shops_request_preorder", "IF i.kind = 'home_food' AND NOT public.shop_cottage_confirmed(s.owner_id) THEN"],
    ["shops_order_custom_quote", "IF v_kind = 'home_food' AND NOT public.shop_cottage_confirmed(s.owner_id) THEN"],
  ])("%s refuses it", (fn, check) => {
    const body = newest(fn);
    expect(body).toContain(check);
    expect(body.slice(body.indexOf(check))).toMatch(/^[^;]*RAISE EXCEPTION 'cottage_year_unconfirmed'/);
  });

  it("a preorder hold, which is the shop's yes, checks it too", () => {
    expect(newest("shop_mark_order_held")).toContain("NOT public.shop_cottage_confirmed(o.seller_id)");
  });

  it("the baker is asked once a year, and it is written down before the notice goes out", () => {
    const sweep = newest("shops_cottage_year_notice_sweep");
    const mark = sweep.indexOf("SET cottage_year_asked = v_year");
    expect(mark).toBeGreaterThan(-1);
    expect(sweep.indexOf("declutter_notify")).toBeGreaterThan(mark);
    expect(sweep).toContain("cottage_year_asked IS DISTINCT FROM v_year");
  });
});
