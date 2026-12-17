/**
 * Shops admin queue and reports (Shops audit 12-03, lane ml-1216 sho-06), read from the newest migration bodies:
 *
 *   SHO-461  shops_admin_queue marks a row as test when either party is a test subject (test_accounts or a fixture
 *            email), not only profiles.is_seed, the same check as the paperwork and held-item cards.
 *   SHO-470  shops_admin_reported and shops_admin_reported_reviews do the same for shops, items, chat parties and
 *            both review parties.
 *   SHO-473  shops_admin_reported_reviews returns the shop the review is about.
 *   SHO-439/SHO-467  shops_admin_remove_review tells the reviewer, with the admin's reason, and a test review tells nobody.
 *
 * @mutate supabase/migrations/20261217022307_shops_admin_queue_test_subjects.sql |              (k.is_seed OR public.is_test_subject(k.user_id)) AS is_seed, |              k.is_seed,
 * @mutate supabase/migrations/20261217022409_shops_reports_test_subjects_shop_name_review_notice.sql |            OR public.is_test_subject(s.owner_id)), |            ),
 * @mutate supabase/migrations/20261217022409_shops_reports_test_subjects_shop_name_review_notice.sql |    PERFORM public.declutter_notify(r.reviewer_id, 'info', 'Your review was removed', |    PERFORM public.declutter_notify(r.reviewee_id, 'info', 'Your review was removed',
 */
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const defs = effectiveDefs(resolve(import.meta.dirname, "../../supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");

describe("SHO-461: the Shops orders queue drops every kind of test row", () => {
  it("problems, refunds and payouts check both parties; strikes check the member", () => {
    const b = body("shops_admin_queue");
    expect(b.split("(o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) AS is_seed").length - 1).toBe(3);
    expect(b).toContain("(k.is_seed OR public.is_test_subject(k.user_id)) AS is_seed");
    expect(b).not.toMatch(/\bo\.is_seed,/);
  });
});

describe("SHO-470: shop reports use the same test check", () => {
  it("shops, items and chat parties", () => {
    const b = body("shops_admin_reported");
    expect(b).toContain("OR public.is_test_subject(s.owner_id))");
    expect(b).toContain("OR public.is_test_subject(i.owner_id))");
    expect(b).toContain("OR public.is_test_subject(t.buyer_id) OR public.is_test_subject(s.owner_id))");
  });
  it("both parties of a reported review", () => {
    expect(body("shops_admin_reported_reviews")).toContain("OR public.is_test_subject(r.reviewer_id) OR public.is_test_subject(r.reviewee_id))");
  });
});

describe("SHO-473: a reported review names its shop", () => {
  it("returns shop_id and shop_name", () => {
    const b = body("shops_admin_reported_reviews");
    expect(b).toMatch(/is_seed boolean, shop_id uuid, shop_name text\)/);
    expect(b).toContain("r.shop_id, sh.name");
  });
});

describe("SHO-439/SHO-467: removing a Shops review tells the reviewer why", () => {
  it("notifies the reviewer with the reason, never for a test review", () => {
    const b = body("shops_admin_remove_review");
    expect(b).toContain("IF r.reviewer_id IS NOT NULL AND NOT COALESCE(r.is_seed, false) THEN PERFORM public.declutter_notify(r.reviewer_id, 'info', 'Your review was removed'");
    expect(b).toContain("format('Louisiana Helpr removed your review of \"%s\".'");
    expect(b).toContain("|| CASE WHEN v_note <> '' THEN ' Why: ' || v_note ELSE '' END");
  });
});
