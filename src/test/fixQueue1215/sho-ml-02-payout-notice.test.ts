/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15). SHO-071: a finished shop order told the shop "$X is on its way to your
 * payout account" whenever a Stripe account id existed, so a started-but-unfinished account was told the money was
 * coming while declutter-money deferred it; the set-up words linked to the Shop tab, which has no payout setting.
 * Behaviour on a database: src/test/pglite/shopsPayoutNoticeNeedsPayoutsOn.pglite.mjs (ALL PASS; NEW_MIGRATION=skip 3
 * failed; planted stripe_account_id check 1 failed). This pins the newest shop_complete_handover.
 *
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |       WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.stripe_payouts_enabled IS TRUE) THEN |       WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.stripe_account_id IS NOT NULL) THEN
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |          THEN '/profile?tab=payment' ELSE '/shops/dashboard?order=' \|\| o.id::text END, o.buyer_id); |          THEN '/shops/dashboard' ELSE '/shops/dashboard?order=' \|\| o.id::text END, o.buyer_id);
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const MIG = "supabase/migrations/";
function newestBody(fn: string): string {
  const file = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort().reverse()
    .find((f) => readFileSync(MIG + f, "utf8").includes(`CREATE OR REPLACE FUNCTION public.${fn}(`))!;
  const t = readFileSync(MIG + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)![1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(open, t.indexOf(`\n${tag}`, open)).replace(/--[^\n]*/g, "");
}

describe("SHO-071: the shop's 'on its way' notice needs payouts turned on", () => {
  const body = newestBody("shop_complete_handover");
  it("'on its way' only when stripe_payouts_enabled; an id alone is not enough", () => {
    expect(body).toContain("pr.stripe_payouts_enabled IS TRUE) THEN");
    expect(body).not.toContain("pr.stripe_account_id IS NOT NULL");
    expect(body).toContain("'Set up payouts in You › Money to get your $%s. We send it as soon as you do.'");
  });
  it("the set-up words open the payout screen, not the Shop tab", () => {
    expect(body).toMatch(/THEN '\/profile\?tab=payment' ELSE '\/shops\/dashboard\?order=' \|\| o\.id::text END, o\.buyer_id\);/);
  });
  it("the Spanish notice dictionary carries the new sentence", () => {
    const es = readFileSync("supabase/functions/_shared/noticeEs.ts", "utf8");
    expect(es).toContain('"Set up payouts in You › Money to get your {amount}. We send it as soon as you do."');
  });
});
