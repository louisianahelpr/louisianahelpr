/**
 * Fix queue 1203, Q4-99, DEC-472: the checkout reminders ask the buyer to act, so they are retired when the buyer has
 * acted. declutter_deadline_sweep stamps declutter_notice_ref(r.id) before each of its six reminders; the existing
 * trg_declutter_cart_items_retire_notices (20261102113853) then marks them read when the cart line is paid, missed or
 * removed. Read from the newest definition the migrations leave (any dollar-quote tag, comments ignored).
 *
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |       PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed\n      PERFORM public.declutter_notify_strict(r.buyer_id, 'declutter_sales', 'Choose a pickup within 24 hours', |       PERFORM public.declutter_notify_strict(r.buyer_id, 'declutter_sales', 'Choose a pickup within 24 hours',
 */
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";

const def = effectiveDefs(resolve(__dirname, "../../../supabase/migrations")).get("declutter_deadline_sweep");
const body = blankSqlComments(def?.stmt ?? "");
const REMINDERS = ["Choose a pickup within 24 hours", "Check out within 24 hours", "2 hours left to choose a pickup", "2 hours left to check out"];

describe("Q4-99 DEC-472: checkout reminders retire when the cart line is paid, missed or removed", () => {
  it("DEC-472 the newest declutter_deadline_sweep is the one that stamps the reminders", () => {
    expect(def?.file).toMatch(/20261221204002_ftu1062_seller_told_when_payment_page_opens\.sql$/); // FTU-1062 last; DEC-482 restated it after Q4-99; DEC-081 (one strike per checkout) after that
  });

  it("DEC-472 every reminder call is directly preceded by declutter_notice_ref(r.id)", () => {
    const calls = [...body.matchAll(/PERFORM public\.declutter_notify_strict\(r\.buyer_id, '[a-z_]+', '([^']+)'/g)].filter((m) => REMINDERS.includes(m[1]));
    expect(calls.length).toBeGreaterThanOrEqual(6);
    for (const m of calls) {
      const before = body.slice(Math.max(0, (m.index ?? 0) - 220), m.index ?? 0);
      expect(before, `reminder "${m[1]}"`).toMatch(/PERFORM public\.declutter_notice_ref\(r\.id\);\s*$/);
    }
  });
});
