/**
 * Deep audit Shops 12-03 (lane ml-sho-10), the server side. Reads the EFFECTIVE (newest) definitions; behaviour on a
 * real database is src/test/pglite/shopsTalkReadClearsNoticesFirstCap.pglite.mjs (3x; NEW_MIGRATION=skip goes red).
 * - SHO-387: reading a shop chat marks the caller's own notices for that chat read.
 * - SHO-397: the buyer's notice says '<Shop> sent you a message.', never 'answered you'.
 * - SHO-402: first messages to shops that have not answered are capped at 20 a day.
 *
 * @mutate supabase/migrations/20261216041113_shops_talk_read_clears_notices_and_first_message_cap.sql |      AND n.link ~ ('[?&]talk=' \|\| p_talk_id::text \|\| '($\|&)'); |      AND false;
 * @mutate supabase/migrations/20261216041113_shops_talk_read_clears_notices_and_first_message_cap.sql |       format('%s sent you a message.', s.name), |       format('%s answered you.', s.name),
 * @mutate supabase/migrations/20261216041113_shops_talk_read_clears_notices_and_first_message_cap.sql | bm.created_at) FROM public.shop_talk_messages bm\n                   WHERE bm.talk_id = ot.id AND bm.sender_side = 'buyer') > now() - interval '24 hours') >= 20 THEN | bm.created_at) FROM public.shop_talk_messages bm\n                   WHERE bm.talk_id = ot.id AND bm.sender_side = 'buyer') > now() - interval '24 hours') >= 2000 THEN
 */
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const DEFS = effectiveDefs(resolve(ROOT, "supabase/migrations"));
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");

describe("ml-sho-10 shop chat server fixes", () => {
  it("reads the newest definitions (floor)", () => {
    for (const fn of ["shops_mark_talk_read", "shops_send_talk_message"]) expect(flat(fn).length, fn).toBeGreaterThan(300);
  });

  it("SHO-387 reading a chat marks only the caller's notices for that chat read", () => {
    const fn = flat("shops_mark_talk_read");
    expect(fn).toContain("UPDATE public.notifications n SET read = true WHERE n.user_id = v_uid AND n.read = false AND n.link ~ ('[?&]talk=' || p_talk_id::text || '($|&)')");
    // The membership check still comes first.
    expect(fn.indexOf("IF v_side IS NULL THEN RAISE EXCEPTION 'talk_not_found'")).toBeLessThan(fn.indexOf("UPDATE public.notifications"));
  });

  it("SHO-397 the buyer's notice never says 'answered you'", () => {
    const fn = flat("shops_send_talk_message");
    expect(fn).toContain("format('%s sent you a message.', s.name)");
    expect(fn).not.toContain("answered you");
  });

  it("SHO-402 a member's first messages to unanswered shops are capped at 20 a day", () => {
    const fn = flat("shops_send_talk_message");
    expect(fn).toContain("IF v_side = 'buyer' AND NOT EXISTS (SELECT 1 FROM public.shop_talk_messages m WHERE m.talk_id = t.id)");
    expect(fn).toMatch(/> now\(\) - interval '24 hours'\) >= 20 THEN RAISE EXCEPTION 'message_rate_limited'/);
  });
});
