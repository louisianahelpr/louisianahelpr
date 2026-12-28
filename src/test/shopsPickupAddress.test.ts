/**
 * Shops M1b part 2 (20261018210400_shops_pickup_address; lead decision
 * 2026-10-18; tax memo Q3). The fast half of the proof, read from the NEWEST
 * definitions the migrations leave (effectiveDefs), so a later restatement
 * that widens who sees the address fails here:
 *
 *   1. No member or anon reads shop_pickup_addresses directly (REVOKE from
 *      PUBLIC, anon, authenticated; no GRANT to a member role).
 *   2. The order's buyer sees the address only once the maker accepted
 *      (status accepted or handed_over); the seller always.
 *   3. Saving it needs the 'shops' switch and refuses a banned caller.
 *   4. No function anon can run, and none of the public shop reads
 *      (shops_get_shop, shops_browse), touches the table.
 *   5. A new order needs the address (the trigger on shop_orders; since 20261209051000 a deferred constraint trigger
 *      that lets an order through only when every line is work at the buyer's place).
 *
 * Behaviour (red/green, 3x replay): src/test/pglite/shopsPickupAddress.pglite.mjs
 * (45 PASS; the review-fixed buyer branch and updated_at rule put back to the
 * old code: 5 FAIL; measured 2026-10-18).
 */
// @mutate supabase/migrations/20261018210400_shops_pickup_address.sql | REVOKE ALL ON TABLE public.shop_pickup_addresses FROM PUBLIC, anon, authenticated; | GRANT SELECT ON TABLE public.shop_pickup_addresses TO authenticated;
// @mutate supabase/migrations/20261228134634_shops_order_clocks_say_what_happens.sql |              AND o.status = 'accepted'\n | \n
// @mutate supabase/migrations/20261228134634_shops_order_clocks_say_what_happens.sql | AND (h.shop_confirmed_at IS NOT NULL OR h.problem_at IS NOT NULL OR h.held_admin_at IS NOT NULL)) | AND h.confirmed_at IS NOT NULL)
// @mutate supabase/migrations/20261228134634_shops_order_clocks_say_what_happens.sql |     AND a.owner_id = o.seller_id\n | \n
// @mutate supabase/migrations/20261228134634_shops_order_clocks_say_what_happens.sql |              AND NOT public.is_caller_banned())); | ));
// @mutate supabase/migrations/20261228134634_shops_order_clocks_say_what_happens.sql |              AND (o.fulfillment = 'pickup' |              AND (true OR o.fulfillment = 'pickup'
// @mutate supabase/migrations/20261216191800_shops_settings_open_at_strike_limit.sql |   -- an eligible shop owner (shops_assert_owner_eligible raises its own codes).\n  PERFORM public.require_feature('shops');\n  IF public.is_caller_banned() THEN |   -- an eligible shop owner (shops_assert_owner_eligible raises its own codes).\n  IF public.is_caller_banned() THEN
// @mutate supabase/migrations/20261209051000_shops_service_only_no_pickup_address.sql |   AFTER INSERT ON public.shop_orders\n | AFTER INSERT ON public.shop_order_lines\n
// @mutate supabase/migrations/20261216191800_shops_settings_open_at_strike_limit.sql |   IF p_postal_code IS NULL OR btrim(p_postal_code) !~ '^(70[013-8]\|71[0-4])[0-9]{2}$' THEN |   IF p_postal_code IS NULL OR btrim(p_postal_code) !~ '^7[01][0-9]{3}$' THEN
// @mutate supabase/migrations/20261106180540_shops_pickup_zip_louisiana_only.sql | CHECK (postal_code ~ '^(70[013-8]\|71[0-4])[0-9]{2}$'); | CHECK (postal_code ~ '^7[01][0-9]{3}$');
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const MIG_DIR = join(process.cwd(), "supabase/migrations");
const FILE = "20261018210400_shops_pickup_address.sql";
const MIG = blankSqlComments(readFileSync(join(MIG_DIR, FILE), "utf8"));
const DEFS = effectiveDefs(MIG_DIR);
const body = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "");

describe("Shops pickup address stays private (20261018210400)", () => {
  it("reads a real inventory (floors)", () => {
    for (const fn of ["shops_save_my_pickup_address", "shops_my_pickup_address", "shops_order_pickup_address", "shop_orders_need_pickup_address", "shops_get_shop", "shops_browse"]) {
      expect(DEFS.has(fn), fn).toBe(true);
    }
    expect(DEFS.size).toBeGreaterThan(500);
  });

  it("1. members and anon never read the table directly", () => {
    expect(MIG).toMatch(/REVOKE\s+ALL\s+ON\s+TABLE\s+public\.shop_pickup_addresses\s+FROM\s+PUBLIC,\s*anon,\s*authenticated\s*;/i);
    expect(MIG).not.toMatch(/GRANT\s+[^;]*ON\s+TABLE\s+public\.shop_pickup_addresses\s+TO\s+[^;]*\b(anon|authenticated|PUBLIC)\b/i);
  });

  // Authz review 2026-10-18: accepted ONLY (never after handover, never "forever"),
  // while the order is open (SSH-13), never a banned buyer.
  it("2. the buyer sees it only while accepted (for as long as the order is open: SSH-13, never banned); the seller always", () => {
    const b = body("shops_order_pickup_address");
    expect(b).toMatch(/o\.seller_id\s*=\s*auth\.uid\(\)/i);
    expect(b).toMatch(/o\.buyer_id\s*=\s*auth\.uid\(\)\s+AND\s+o\.status\s*=\s*'accepted'\s+AND\s+[^;]*?AND\s+NOT\s+public\.is_caller_banned\(\)\)\)/i);
    // Gone once the shop marked the order handed over, or it is with our team (a problem, or day 60).
    expect(b).toMatch(/AND NOT EXISTS \(SELECT 1 FROM public\.shop_handovers h WHERE h\.order_id = o\.id\s+AND \(h\.shop_confirmed_at IS NOT NULL OR h\.problem_at IS NOT NULL OR h\.held_admin_at IS NOT NULL\)\)/);
    // Shops audit 11-08 #2 (20261108195900): only a buyer who picks up at the shop, never for work at the buyer's place.
    expect(b).toMatch(/AND\s+\(o\.fulfillment\s*=\s*'pickup'\s+OR\s+\(o\.fulfillment\s*=\s*'helpr_delivers'\s+AND\s+o\.helpr_unfilled_at\s+IS\s+NOT\s+NULL\)\)\s+AND\s+NOT\s+EXISTS\s+\(SELECT\s+1\s+FROM\s+public\.shop_order_lines\s+l\s+WHERE\s+l\.order_id\s*=\s*o\.id\s+AND\s+l\.at_buyer\)/i);
    expect(b).not.toMatch(/handed_over/i);
    // SHO-068 (20261203154334): a download's buyer never reads it (a download is 'accepted' at payment).
    expect(b).toMatch(/AND\s+o\.status\s*=\s*'accepted'[^;]*?AND\s+NOT\s+o\.is_digital\s/i);
    // The address must be the order's seller's own (authz review 2026-10-18, note 4).
    expect(b).toMatch(/a\.owner_id\s*=\s*o\.seller_id/i);
    // Every buyer test in the body carries the status test (no second, bare buyer branch).
    expect((b.match(/o\.buyer_id\s*=\s*auth\.uid\(\)/gi) ?? []).length).toBe(1);
  });

  it("3. saving needs the switch and refuses a banned caller", () => {
    const b = body("shops_save_my_pickup_address");
    expect(b).toMatch(/\bBEGIN\b[\s\S]*?PERFORM\s+public\.require_feature\('shops'\);\s*IF\s+public\.is_caller_banned\(\)\s+THEN/i);
  });

  it("4. no public read touches the table", () => {
    for (const fn of ["shops_get_shop", "shops_browse"]) expect(body(fn), fn).not.toMatch(/shop_pickup_addresses/i);
    for (const [name, def] of DEFS) {
      if (!/shop_pickup_addresses/i.test(blankSqlComments(def.stmt))) continue;
      expect(["shops_save_my_pickup_address", "shops_my_pickup_address", "shops_order_pickup_address",
        "shop_orders_need_pickup_address", "shop_pickup_addresses_owner_is_shop_owner",
        // Download My Data: the owner's own row only (proven in the PGlite file, section 4b).
        "export_my_data",
        // Shops Helpr delivery (20261106194913): a BEFORE UPDATE trigger that drops a stale pickup point when the
        // address changes (no read, no grant), and the service-only point writer the edge function calls.
        "shop_pickup_addresses_clear_point", "shop_set_pickup_point",
        // The owner's own "is my pickup point saved" test before Helpr delivery turns on (answers only a refusal), and
        // the service-only order/task/quote writers that copy the shop's own point onto its own order's task.
        "shops_set_helpr_delivery", "shop_set_order_helpr_delivery", "shop_delivery_open_task", "shop_helpr_delivery_quote",
        // Q2146 (20261110205854): the service-only stamp when Stripe refuses the address for tax, and the owner's own
        // "was it refused" read (a timestamp only, never the address or Stripe's words).
        "shops_mark_pickup_address_refused", "shops_clear_pickup_address_refused", "shops_my_pickup_address_problem",
        // SHO-322 (20261203154755): service-only yes/no "does this shop have a pickup address and an open day" for
        // custom orders; it returns a boolean, never the address.
        "shop_takes_custom",
        // SHO-038 (20261203182427, moved into a helper by 20261204072422): service-only yes/no "does this shop have a
        // pickup address" (the order trigger's own rule) that shops_get_shop calls for takes_orders; a boolean, never the address.
        "shop_takes_orders",
        // SHO-093 (20261216191530): yes/no "is this shop's Helpr delivery ready" (on, and its pickup point is on the map)
        // for the order sheet; a boolean, never the address or the point.
        "shops_helpr_delivery_ready"], name).toContain(name);
    }
  });

  it("5. a new order needs the pickup address", () => {
    // The NEWEST CREATE of the trigger (SHO-353, 20261209051000: a deferred constraint trigger, checked once the order's
    // lines are in, so an order whose every line is at the buyer's place needs none). Still on every shop_orders insert.
    const trig = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort()
      .flatMap((f) => blankSqlComments(readFileSync(join(MIG_DIR, f), "utf8"))
        .match(/CREATE\s+(?:CONSTRAINT\s+)?TRIGGER\s+trg_shop_orders_need_pickup_address\b[^;]*;/gi) ?? []);
    expect(trig.length).toBeGreaterThan(1);
    expect(trig[trig.length - 1]).toMatch(/AFTER\s+INSERT\s+ON\s+public\.shop_orders\s+DEFERRABLE\s+INITIALLY\s+DEFERRED\s+FOR\s+EACH\s+ROW\s+EXECUTE\s+FUNCTION\s+public\.shop_orders_need_pickup_address\(\)/i);
    expect(MIG).toMatch(/CREATE\s+TRIGGER\s+trg_shop_orders_need_pickup_address\s+BEFORE\s+INSERT\s+ON\s+public\.shop_orders\s+FOR\s+EACH\s+ROW\s+EXECUTE\s+FUNCTION\s+public\.shop_orders_need_pickup_address\(\)/i);
    expect(body("shop_orders_need_pickup_address")).toMatch(/RAISE\s+EXCEPTION\s+'pickup_address_missing'/i);
  });

  // Money (11-06): '^7[01][0-9]{3}$' let in Arkansas (715-719) and the unassigned 702xx/709xx, and a
  // pickup sale is taxed where it is picked up. The newest save body and the newest CHECK on the
  // column both use the shared Louisiana rule (src/lib/shipping/policy.ts isLouisianaZip).
  it("6. the pickup ZIP is a Louisiana ZIP by the shared rule, at the save and in the CHECK", () => {
    const LA = "'^(70[013-8]|71[0-4])[0-9]{2}$'";
    expect(body("shops_save_my_pickup_address")).toContain(`btrim(p_postal_code) !~ ${LA}`);
    expect(body("shops_save_my_pickup_address")).not.toContain("7[01][0-9]{3}");
    // The newest migration that adds a postal_code CHECK on the table.
    const files = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
    let newest = "";
    for (const f of files) {
      const sql = blankSqlComments(readFileSync(join(MIG_DIR, f), "utf8"));
      const m = sql.match(/ALTER\s+TABLE\s+public\.shop_pickup_addresses\s+ADD\s+CONSTRAINT\s+\w+\s+CHECK\s*\(\s*postal_code\s*~\s*('[^']*')\s*\)/gi);
      if (m) newest = m[m.length - 1];
      if (/ALTER\s+TABLE\s+public\.shop_pickup_addresses\s+DROP\s+CONSTRAINT\s+IF\s+EXISTS\s+shop_pickup_addresses_postal_code_check/i.test(sql)) expect(m, f).toBeTruthy();
    }
    expect(newest).toContain(LA);
    expect(files.length).toBeGreaterThan(1000);
  });
});
