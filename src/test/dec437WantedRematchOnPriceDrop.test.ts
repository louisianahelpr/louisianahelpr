/**
 * DEC-437 (Declutter deep audit 12-03): a price drop or an edit did not re-match open Wanted posts, so a poster whose
 * "$40 or less" post matched a $50 listing was never told when it dropped to $35.
 * The database proof is src/test/pglite/dec437WantedRematchOnPriceDrop.pglite.mjs (10 PASS; 4 FAIL with
 * NEW_MIGRATION=skip). This guard reads the NEWEST definitions the database runs.
 *
 * @mutate supabase/migrations/20261212193712_dec437_wanted_rematch_on_price_drop.sql |                       AND m.poster_skip_reason = 'over_max' AND m.poster_notified_at IS NULL) THEN | AND false) THEN
 * @mutate supabase/migrations/20261212193712_dec437_wanted_rematch_on_price_drop.sql |   VALUES (w.id, i.id, CASE WHEN i.current_price_cents > w.max_price_cents THEN 'over_max' END) |   VALUES (w.id, i.id, NULL)
 * @mutate supabase/functions/_shared/noticeEs.ts |   ['"{q}" dropped to {amount} near you.', '"{q}" bajó a {amount} cerca de usted.'], |
 * @mutate supabase/migrations/20261212193712_dec437_wanted_rematch_on_price_drop.sql |   WHEN (NEW.status = 'live' AND OLD.status = 'live' AND NEW.current_price_cents < OLD.current_price_cents) |   WHEN (false)
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { newestTriggerText } from "@/test/helpers/migrationTriggers";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

const DIR = join(process.cwd(), "supabase/migrations");
const defs = effectiveDefs(DIR);
const body = blankSqlComments(defs.get("declutter_wanted_record_match")?.stmt ?? "");

describe("DEC-437: a price drop or an edit re-matches open Wanted posts", () => {
  it("reads a real record_match body", () => {
    expect(defs.size).toBeGreaterThan(100);
    expect(body.length).toBeGreaterThan(2000);
  });

  it("a pair recorded over the poster's price remembers why", () => {
    expect(body).toMatch(/VALUES \(w\.id, i\.id, CASE WHEN i\.current_price_cents > w\.max_price_cents THEN 'over_max' END\)/);
  });

  it("an existing pair replays only an over_max miss, once, and only when the price is now at or under", () => {
    const replay = body.slice(body.indexOf("IF NOT FOUND THEN"), body.indexOf("SELECT p.floor_price_cents"));
    expect(replay).toMatch(/p_tell_poster IS TRUE AND i\.current_price_cents <= w\.max_price_cents/);
    expect(replay).toMatch(/m\.poster_skip_reason = 'over_max' AND m\.poster_notified_at IS NULL\) THEN/);
    expect(replay).toMatch(/SET poster_skip_reason = NULL/);
    expect(replay).toMatch(/declutter_wanted_alert_block\(w\.user_id\) IS NULL/);
    expect(replay).not.toMatch(/declutter_wanted_notify\(i\.seller_id/);
  });

  it("a live listing is queued again when its price drops or its words change", () => {
    const repriced = newestTriggerText(DIR, "declutter_wanted_on_item_repriced");
    expect(repriced).toMatch(/AFTER UPDATE OF current_price_cents ON public\.declutter_items/);
    expect(repriced).toMatch(/NEW\.status = 'live' AND OLD\.status = 'live' AND NEW\.current_price_cents < OLD\.current_price_cents/);
    expect(repriced).toMatch(/EXECUTE FUNCTION public\.declutter_wanted_on_item_live\(\)/);
    const edited = newestTriggerText(DIR, "declutter_wanted_on_item_edited");
    expect(edited).toMatch(/AFTER UPDATE OF title, description, category ON public\.declutter_items/);
    expect(edited).toMatch(/EXECUTE FUNCTION public\.declutter_wanted_on_item_live\(\)/);
  });

  it("the poster's alert reads in Spanish for a Spanish member", () => {
    expect(noticeInSpanish("A match for what you want")).toBe("Algo que coincide con lo que busca");
    expect(noticeInSpanish('"Kids bike" dropped to $35 near you.')).toBe('"Kids bike" bajó a $35 cerca de usted.');
    expect(noticeInSpanish('"Kids bike" is free near you now.')).toBe('"Kids bike" ahora está gratis cerca de usted.');
  });
});
