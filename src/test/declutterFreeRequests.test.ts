/**
 * The Free change (owner 2026-10-29; lead-approved design, Builder 85): a free item is ASKED for, stays up, and the
 * giver picks who gets it. The newest definitions keep that shape; the behaviour runs in
 * src/test/pglite/declutterFreeRequests.pglite.mjs (migration applied 3x; red with NEW_MIGRATION=skip).
 *
 * @mutate supabase/migrations/20261030064021_declutter_free_requests.sql |   RETURN public.declutter_request_free(p_item_id); |   RETURN public.declutter_take_item(p_item_id, auth.uid(), 0, 'buy', NULL);
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql |   SELECT (SELECT count(*) FROM public.declutter_free_requests r WHERE r.requester_id = v_uid AND r.status = 'open')\n       + (SELECT | SELECT (SELECT 0)\n       + (SELECT
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql |  WHERE p.user_id = v_uid AND p.free_blocked_until > now(); |  WHERE false;
 * @mutate supabase/migrations/20261209210000_q4_53_declutter_offers_bundles_recheck.sql |   IF (NEW.status <> 'live' OR NEW.current_price_cents <> 0)\n |   IF (NEW.status <> 'live')\n
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx | data-free-request-count="">{t("decl.sl.requests", { n: asks })} | data-free-request-count="">View
 * @mutate src/components/declutter/DeclutterBuyingViews.tsx |       <MyFreeAsks />\n | \n
 * @mutate src/components/declutter/DeclutterBuyingViews.tsx |       <FreePauseLine />\n | \n
 * @mutate src/pages/info/legal/TermsSection.tsx | if you don’t set it up in time, the item goes back up and you get no strike. | the usual strike rules apply if you don’t confirm.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newestFunction } from "./helpers/parityReaders";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const body = (fn: string) => blankSqlComments(newestFunction(fn).body);

describe("free items are asked for, not grabbed", () => {
  it("the old claim (installed builds) asks, and never reserves the item itself", () => {
    const b = body("declutter_claim_free");
    expect(b).toContain("public.declutter_request_free(p_item_id)");
    expect(b).not.toContain("declutter_take_item");
  });

  it("an ask records a request and leaves the item up; only a pick reserves it", () => {
    const ask = body("declutter_request_free");
    expect(ask).toContain("INSERT INTO public.declutter_free_requests");
    expect(ask).not.toContain("declutter_take_item");
    const pick = body("declutter_pick_free_request");
    expect(pick).toContain("public.declutter_take_item(v_item.id, v_req.requester_id, 0, 'buy', NULL)");
    expect(pick.indexOf("status = 'not_picked'")).toBeLessThan(pick.indexOf("declutter_take_item"));
  });

  it("the 3-at-a-time cap counts asks too, and the 30-day pause refuses with a date", () => {
    const ask = body("declutter_request_free");
    const rules = ["(SELECT count(*) FROM public.declutter_free_requests r WHERE r.requester_id = v_uid AND r.status = 'open')", "c.price_cents = 0 AND c.swap_id IS NULL AND c.status = 'in_cart'", "o.paid_with = 'free'"];
    expect(rules.length).toBeGreaterThan(2);
    for (const r of rules) expect(ask).toContain(r);
    expect(ask).toContain("p.user_id = v_uid AND p.free_blocked_until > now()");
    expect(ask).toContain("You can ask for free items again on %s.");
  });

  it("open asks close when the item stops being live or free", () => {
    // 20261209210000 (Q4-53 DEC-351): except an edit's re-check (live -> pending_review), which keeps them open.
    expect(body("declutter_free_requests_close_on_item_change").replace(/\s+/g, " ")).toContain("IF (NEW.status <> 'live' OR NEW.current_price_cents <> 0) AND NOT (NEW.status = 'pending_review'");
    // DEC-381 (fix queue 12-03 Q1-06, 20261203175522): the pause trigger watched a close_reason nothing writes and was
    // dropped; the close of a missed free pickup writes the pause itself (src/test/fixQueue1203/q1-06.test.tsx).
    expect(body("declutter_close_paid_order")).toContain("INSERT INTO public.declutter_free_pauses (user_id, free_blocked_until, order_id)");
  });

  it("the screens: Requests (n) on a free Selling row, the member's asks and pause in Buying, and the Terms say how it works", () => {
    const src = (f: string) => blankComments(readFileSync(f, "utf8"));
    const selling = src("src/components/declutter/DeclutterMyListingsView.tsx"); // the Selling list moved out of DeclutterHomeView (fork D split)
    // Audit 12-1 #54: the count is read once per row (asks) and the pill sits on its own line under the title.
    expect(selling).toContain('const asks = item.status === "live" && item.current_price_cents === 0 ? (freeAsks.data?.get(item.id) ?? 0) : 0;');
    expect(selling).toContain("const requestsPill = asks > 0 ?");
    // F260q: the words read enDeclutter (decl.sl.requests = "Who asked ({n})", FTU-1309).
    expect(selling).toContain('{t("decl.sl.requests", { n: asks })}');
    const buying = src("src/components/declutter/DeclutterBuyingViews.tsx");
    const dash = buying.slice(buying.indexOf("export function BuyingDash"));
    expect(dash.length).toBeGreaterThan(200);
    for (const tag of ["<FreePauseLine />", "<MyFreeAsks />"]) expect(dash).toContain(tag);
    const terms = readFileSync("src/pages/info/legal/TermsSection.tsx", "utf8");
    const free = terms.slice(terms.indexOf("Free items.</strong>"), terms.indexOf("</p>", terms.indexOf("Free items.</strong>")));
    expect(free.length).toBeGreaterThan(300);
    for (const words of ["&ldquo;Ask for it&rdquo;", "The seller picks who gets it", "you have 48 hours",
      "the item goes back up and you get no strike", "pauses asking for free items for 30 days"]) expect(free).toContain(words);
    expect(free).not.toContain("Get it free");
  });
});
