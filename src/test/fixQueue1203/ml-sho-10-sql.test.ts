/**
 * Deep audit Shops 12-03 (lane ml-sho-10), the server side. Reads the EFFECTIVE (newest) definitions; behaviour on a
 * real database is src/test/pglite/shopsTalkReadClearsNoticesFirstCap.pglite.mjs (3x; NEW_MIGRATION=skip goes red).
 * - SHO-387: reading a shop chat marks the caller's own notices for that chat read.
 * - SHO-397: the buyer's notice says '<Shop> sent you a message.', never 'answered you'.
 * - SHO-402: first messages to shops that have not answered are capped at 20 a day.
 * - SHO-419 / SHO-423 (20261216121500; proof src/test/pglite/shopsReviewNoticePermitBell.pglite.mjs): a review tells
 *   the reviewee; a sent permit or SoS number rings the admin bell.
 * - SHO-421 (20261216121600; proof src/test/pglite/shopsAdminOwnCase.pglite.mjs): no admin decides their own order or
 *   strike.
 *
 * @mutate supabase/migrations/20261217022619_shops_talk_open_order_while_off.sql |      AND n.link ~ ('[?&]talk=' \|\| p_talk_id::text \|\| '($\|&)'); |      AND false;
 * @mutate supabase/migrations/20261221208020_sho390_sho391_sho400_shop_chat_about_remove_pages.sql |       format('%s sent you a message%s.', s.name, v_about_words), |       format('%s answered you.', s.name),
 * @mutate supabase/migrations/20261221208020_sho390_sho391_sho400_shop_chat_about_remove_pages.sql | bm.created_at) FROM public.shop_talk_messages bm\n                   WHERE bm.talk_id = ot.id AND bm.sender_side = 'buyer') > now() - interval '24 hours') >= 20 THEN | bm.created_at) FROM public.shop_talk_messages bm\n                   WHERE bm.talk_id = ot.id AND bm.sender_side = 'buyer') > now() - interval '24 hours') >= 2000 THEN
 * @mutate supabase/migrations/20261216121500_shops_review_notice_and_permit_admin_bell.sql |     NEW.reviewee_id, 'info', 'You got a review', |     NULL, 'info', 'You got a review',
 * @mutate supabase/migrations/20261216121500_shops_review_notice_and_permit_admin_bell.sql |     PERFORM public.admin_activity_notice(NEW.owner_id, NULL, 'shop_permit', | PERFORM public.admin_activity_notice(NULL, NULL, 'shop_permit',
 * @mutate supabase/migrations/20261216121600_shops_admin_own_case.sql |   IF EXISTS (SELECT 1 FROM public.shop_strikes x WHERE x.id = p_strike_id AND x.user_id = v_uid) THEN | IF false THEN
 */
import { readFileSync } from "node:fs";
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
    expect(fn).toContain("format('%s sent you a message%s.', s.name, v_about_words)");
    expect(fn).not.toContain("answered you");
  });

  it("SHO-402 a member's first messages to unanswered shops are capped at 20 a day", () => {
    const fn = flat("shops_send_talk_message");
    expect(fn).toContain("IF v_side = 'buyer' AND NOT EXISTS (SELECT 1 FROM public.shop_talk_messages m WHERE m.talk_id = t.id)");
    expect(fn).toMatch(/> now\(\) - interval '24 hours'\) >= 20 THEN RAISE EXCEPTION 'message_rate_limited'/);
  });

  it("SHO-419 / SHO-423 the triggers are attached and notify the right people", () => {
    const tell = flat("shop_review_tell_reviewee");
    expect(tell).toContain("PERFORM public.declutter_notify( NEW.reviewee_id, 'info', 'You got a review',");
    expect(tell).toContain("IF NEW.is_seed OR NEW.reviewee_id IS NULL THEN RETURN NULL;");
    const ring = flat("shop_paperwork_ring_admins");
    expect(ring).toContain("PERFORM public.admin_activity_notice(NEW.owner_id, NULL, 'shop_permit', 'Permit to check',");
    expect(ring).toContain("PERFORM public.admin_activity_notice(NEW.owner_id, NULL, 'shop_sos', 'Registration to check',");
    const file = blankSqlComments(readFileSync(resolve(ROOT, "supabase/migrations/20261216121500_shops_review_notice_and_permit_admin_bell.sql"), "utf8")).replace(/\s+/g, " ");
    expect(file).toContain("CREATE TRIGGER shop_review_tell_reviewee AFTER INSERT ON public.shop_reviews");
    expect(file).toContain("CREATE TRIGGER shop_permit_ring_admins AFTER INSERT OR UPDATE OF status, document_path ON public.shop_permits");
    expect(file).toContain("CREATE TRIGGER shop_sos_ring_admins AFTER INSERT OR UPDATE OF sos_number ON public.shops");
  });

  it("SHO-421 the four Shops admin decisions refuse the admin's own case", () => {
    const order = "IF EXISTS (SELECT 1 FROM public.shop_orders x WHERE x.id = p_order_id AND v_uid IN (x.buyer_id, x.seller_id)) THEN RAISE EXCEPTION 'own_case'";
    for (const fn of ["shops_admin_give_strike", "shops_admin_pay_shop", "shops_admin_refund_order"]) expect(flat(fn), fn).toContain(order);
    expect(flat("shops_admin_remove_strike")).toContain("IF EXISTS (SELECT 1 FROM public.shop_strikes x WHERE x.id = p_strike_id AND x.user_id = v_uid) THEN RAISE EXCEPTION 'own_case'");
  });
});
