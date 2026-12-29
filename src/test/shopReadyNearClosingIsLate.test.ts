/**
 * A Shops order marked ready just before closing time (20261229035727): the buyer had a minute to come, and from midnight the
 * shop could report a no-show. Ready in time now means two hours before closing, or before the shop opened.
 * Behaviour, on fixed dates: src/test/pglite/shopsAudit1227.pglite.mjs (SMA-01).
 *
 * @mutate supabase/migrations/20261229035727_shop_ready_near_closing_is_late.sql | t.closes_at - interval '2 hours', t.opens_at) THEN | t.closes_at, t.opens_at) THEN
 * @mutate supabase/migrations/20261229035727_shop_ready_near_closing_is_late.sql |                     AND h.no_show_from > ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago'))$q$ |                     AND h.no_show_from > now())$q$
 */
import { expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs("supabase/migrations");
const body = (name: string) => blankSqlComments(defs.get(name)!.stmt).replace(/\s+/g, " ");

it("in time is two hours before closing or the whole open day, and the notice reads the same kept moment", () => {
  expect(body("shop_no_show_from")).toContain("WHEN t.told_at <= greatest(t.closes_at - interval '2 hours', t.opens_at) THEN t.day_over ELSE");
  const ready = body("shops_mark_ready");
  expect(ready).toContain("AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.no_show_from > ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago')) AND o.fulfillment <> 'shop_delivers'");
  expect(ready).not.toContain("shop_day_closes_at(");
  // The kept moment is there before the notice is written: the row goes in (its trigger sets it) first.
  expect(ready.indexOf("INSERT INTO public.shop_handovers")).toBeLessThan(ready.indexOf("h.no_show_from >"));
  expect(ready.indexOf("INSERT INTO public.shop_handovers")).toBeGreaterThan(-1);
});
