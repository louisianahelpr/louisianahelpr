/**
 * GUARD (Declutter deep audit 12-03, DEC-430; owner pick Q25b, 12-15: a free listing can answer a Wanted post).
 * A seller giving one away free tells the poster ("Sam G. is giving away "Crib" near you. Ask for it on the listing."),
 * with no offer and no price; the poster's card lists it under "For sale now" as Free with a link to ask for it.
 * Server: declutter_wanted_point_free and declutter_my_wanted (20261215211502); behaviour on a real database in
 * src/test/pglite/dec430WantedPointFree.pglite.mjs (NEW_MIGRATION=skip turned 8 checks red on 2026-12-15). The sheet's button:
 * src/components/declutter/declutterWantedReplies.test.tsx.
 *
 * @mutate supabase/migrations/20261215211502_dec430_wanted_point_free.sql |   IF i.current_price_cents <> 0 THEN | IF false THEN
 * @mutate supabase/migrations/20261215211502_dec430_wanted_point_free.sql |                                 WHERE fm.wanted_id = w.id AND fm.seller_pointed_at IS NOT NULL | WHERE false
 * @mutate src/components/declutter/useSellFlowState.ts |             await pointFreeToWanted(answer.wantedId, id); |             void id;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";

const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const body = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");

describe("DEC-430: a free listing answers a Wanted post", () => {
  it("declutter_wanted_point_free: only the caller's own live FREE listing, the reply's gates, no offer row", () => {
    const fn = body("declutter_wanted_point_free");
    expect(fn).toContain("FROM public.declutter_items it WHERE it.id = p_item_id AND it.seller_id = v_uid FOR UPDATE");
    expect(fn).toMatch(/IF i\.current_price_cents <> 0 THEN\s+RAISE EXCEPTION 'item_not_free'/);
    for (const gate of ["public.are_users_blocked(v_uid, w.user_id)", "public.member_under_18(w.user_id)", "public.declutter_seller_out(v_uid)", "'listing_too_far'", "'reply_rate_limited'", "'wanted_busy'", "'already_replied'"]) {
      expect(fn, gate).toContain(gate);
    }
    expect(fn).not.toMatch(/INSERT INTO public\.declutter_offers/);
    expect(fn).toContain("'/declutter/item/' || i.id::text");
  });

  it("it runs for members only, and every code it raises has words", () => {
    const sql = blankSqlComments(readFileSync(resolve(__dirname, "../../supabase/migrations/20261215211502_dec430_wanted_point_free.sql"), "utf8"));
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.declutter_wanted_point_free(uuid, uuid) FROM PUBLIC, anon;");
    const raised = [...body("declutter_wanted_point_free").matchAll(/RAISE EXCEPTION '([a-z_0-9]+)'/g)].map((m) => m[1]);
    expect(raised.length).toBeGreaterThan(6);
    const own = (RPC_ERROR_COPY as Record<string, Record<string, string>>).declutter_wanted_point_free;
    expect(raised.filter((c) => !(c in own))).toEqual([]);
  });

  it("the poster's card lists a free listing a seller told it about, while it is still free and nobody is blocked", () => {
    const mine = body("declutter_my_wanted");
    expect(mine).toMatch(/UNION\s+SELECT fm\.item_id FROM public\.declutter_wanted_matches fm\s+JOIN public\.declutter_items fi ON fi\.id = fm\.item_id\s+WHERE fm\.wanted_id = w\.id AND fm\.seller_pointed_at IS NOT NULL/);
    expect(mine).toMatch(/fi\.status = 'live' AND fi\.current_price_cents = 0\s+AND NOT public\.are_users_blocked\(v_uid, fi\.seller_id\)/);
  });

  it("a free listing made from a Wanted post tells the poster once it is live", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../components/declutter/useSellFlowState.ts"), "utf8"));
    expect(src).toMatch(/if \(status === "live"\) \{\s+try \{\s+await pointFreeToWanted\(answer\.wantedId, id\);/);
  });
});
