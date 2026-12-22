/**
 * DEC-104 (Declutter deep audit 12-03, P51): the race proof for accept / Buy now (scripts/declutter/race-accept.mjs)
 * runs on the Oct 14 slice-3 harness, so the take paths added since (auto-accept in make_offer, answer_bundle,
 * respond_swap, a seller's offer to savers) were safe only by reading. This turns that reading into a check on the
 * definitions the database runs (effectiveDefs, comments blanked), so a restatement that drops a guard goes red:
 *
 *   I  make_offer auto-accept vs buy_now      both lock the item (declutter_lock_buyable_item: FOR UPDATE) and reserve
 *   J  answer_bundle vs respond_offer accept  it through declutter_take_item's guarded UPDATE ... WHERE status = 'live';
 *   K  respond_swap accept vs buy_now         the loser's UPDATE matches no row and raises item_not_available
 *                                             ("Someone else got this item first."), so one in_cart line per item.
 *   L  send_saver_offer vs make_offer         both lock the item row first, so the later one re-reads after the
 *                                             first commits: the saver loop skips a buyer with an open offer, and
 *                                             declutter_offers_one_open_per_buyer stops a second open thread.
 *
 * And no other path reserves an item except take_item and the free pick (declutter_pick_free_request, the same
 * guarded UPDATE), so a new take path must come through here.
 *
 * What this is not: a two-connection run. Under READ COMMITTED a guarded UPDATE that waits on the winner's row lock
 * re-checks its WHERE after the commit (PostgreSQL's EvalPlanQual), which is what the four races rely on. The run
 * itself is scripts/ci/declutter-race-runner.mjs, nightly in race-runner.yml; the last test here keeps it wired.
 *
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |    WHERE id = p_item_id AND status = 'live'\n  RETURNING seller_id, title INTO v_seller, v_title; |    WHERE id = p_item_id\n  RETURNING seller_id, title INTO v_seller, v_title;
 * @mutate supabase/migrations/20261208001000_declutter_test_accounts_off_real_items.sql |    FOR UPDATE; |    ;
 */
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { readdirSync, readFileSync } from "node:fs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const DIR = resolve(__dirname, "../../supabase/migrations");
const defs = effectiveDefs(DIR);
const flat = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
const RESERVES = /UPDATE public\.declutter_items SET status = 'reserved', updated_at = now\(\) WHERE id = (\w+(?:\.\w+)?) AND status = 'live'/;

describe("DEC-104 every take path leaves one winner per item", () => {
  it("declutter_take_item reserves only a live item and refuses the loser by name", () => {
    const take = flat("declutter_take_item");
    expect(take.length).toBeGreaterThan(2000);
    expect(take).toMatch(RESERVES);
    expect(take).toMatch(/RETURNING seller_id, title INTO v_seller, v_title; IF NOT FOUND THEN RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'Someone else got this item first.'/);
  });

  it("the item lock holds the item row (FOR UPDATE)", () => {
    const lock = flat("declutter_lock_buyable_item");
    expect(lock.length).toBeGreaterThan(400);
    expect(lock).toMatch(/FROM public\.declutter_items i [^;]* FOR UPDATE;/);
  });

  it("races I-K: Buy now, auto-accept, an accepted offer, a bundle and a trade all reserve through declutter_take_item", () => {
    for (const fn of ["declutter_buy_now", "declutter_make_offer", "declutter_respond_offer", "declutter_answer_bundle", "declutter_respond_swap"]) {
      const body = flat(fn);
      expect(body.length, fn).toBeGreaterThan(400);
      expect(body, fn).toContain("public.declutter_take_item(");
      expect(body, `${fn} reserves on its own`).not.toMatch(/UPDATE public\.declutter_items SET status = 'reserved'/);
    }
    // The ones a buyer starts lock the item first; respond_offer locks it itself.
    for (const fn of ["declutter_buy_now", "declutter_make_offer", "declutter_answer_bundle"]) expect(flat(fn), fn).toContain("public.declutter_lock_buyable_item(");
    expect(flat("declutter_respond_offer")).toMatch(/FROM public\.declutter_items i WHERE i\.id = v_item_id FOR UPDATE;/);
  });

  it("race L: a send to savers locks the item, skips a saver with an open offer, and one open thread per buyer stays unique", () => {
    const send = flat("declutter_send_saver_offer");
    expect(send).toMatch(/FROM public\.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;/);
    expect(send).toContain("AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.item_id = p_item_id AND o.buyer_id = w.user_id AND o.status = 'open')");
    const all = readdirSync(DIR).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(resolve(DIR, f), "utf8")).join("\n");
    expect(all).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS declutter_offers_one_open_per_buyer\s+ON public\.declutter_offers \(item_id, buyer_id\) WHERE status = 'open'/);
    expect(all).not.toMatch(/DROP INDEX[^;]*declutter_offers_one_open_per_buyer/i);
  });

  it("no other function reserves an item (a new take path must go through take_item or be added here)", () => {
    const reservers = [...defs.entries()]
      .filter(([, d]) => /UPDATE\s+public\.declutter_items\s+SET\s+status\s*=\s*'reserved'/i.test(blankSqlComments(d.stmt)))
      .map(([n]) => n)
      .sort();
    expect(reservers).toEqual(["declutter_pick_free_request", "declutter_take_item"]);
    expect(flat("declutter_pick_free_request")).toMatch(RESERVES);
  });

  it("the nightly race runner runs every one of these races with two connections", () => {
    const root = resolve(__dirname, "../..");
    const workflow = readFileSync(resolve(root, ".github/workflows/race-runner.yml"), "utf8");
    expect(workflow).toMatch(/^\s+node declutter-race-runner\.mjs$/m);
    expect(workflow).toContain('- "scripts/ci/declutter-race-runner.mjs"');
    const runner = readFileSync(resolve(root, "scripts/ci/declutter-race-runner.mjs"), "utf8");
    for (const race of ["A", "B", "C", "I", "J", "K", "L"]) expect(runner, `race ${race}`).toMatch(new RegExp(`^  ${race}: \\{\\n    name:`, "m"));
  });
});
