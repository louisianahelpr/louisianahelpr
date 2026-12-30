/**
 * Q2068: ending a tenancy tells the OTHER party (in the app), never the caller and never an unused invite's invitee.
 * Reads the EFFECTIVE (newest) rentals_end_tenancy; behaviour on a real database is the "end tenancy tells the other
 * side" section of src/test/pglite/rentalsMaintenance.pglite.mjs (Q2068=skip red).
 *
 * @mutate supabase/migrations/20261230171101_rentals_deposit_counts_from_lease_end.sql | PERFORM public.rentals_notify(v_t.tenant_id, 'Tenancy ended', | PERFORM public.rentals_notify(v_uid, 'Tenancy ended',
 * @mutate supabase/migrations/20261230171101_rentals_deposit_counts_from_lease_end.sql |     ELSIF v_uid = v_t.tenant_id AND v_t.landlord_id IS NOT NULL THEN |     ELSIF false THEN
 * @mutate supabase/migrations/20261230171101_rentals_deposit_counts_from_lease_end.sql | ' (La. R.S. 9:3251).', | '.',
 * HOM-13 (20261230171101): a live tenancy ends with the day the LEASE ended; no day is refused, never read as today.
 * @mutate supabase/migrations/20261230171101_rentals_deposit_counts_from_lease_end.sql |     IF p_lease_ended_on IS NULL THEN |     IF false THEN
 * @mutate supabase/migrations/20261230171101_rentals_deposit_counts_from_lease_end.sql | lease_ended_on = CASE WHEN status = 'active' THEN p_lease_ended_on END | lease_ended_on = NULL
 */
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const DEFS = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const fn = blankSqlComments(DEFS.get("rentals_end_tenancy")?.stmt ?? "").replace(/\s+/g, " ");

describe("ending a tenancy tells the other side (Q2068)", () => {
  it("reads the newest definition (floor)", () => {
    expect(DEFS.get("rentals_end_tenancy")?.file ?? "").toBe("20261230171101_rentals_deposit_counts_from_lease_end.sql");
    expect(fn.length).toBeGreaterThan(800);
  });

  it("keeps the caller rule and the not-found code", () => {
    expect(fn).toContain("PERFORM public.require_feature('rentals')");
    expect(fn).toContain("AND (landlord_id = v_uid OR tenant_id = v_uid) RETURNING * INTO v_t;");
    expect(fn).toContain("RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404'");
  });

  it("HOM-13: the day the lease ended is asked, kept, and the deadline counted from it in one place", () => {
    expect(fn).toContain("IF v_t.status = 'active' THEN IF p_lease_ended_on IS NULL THEN RAISE EXCEPTION 'lease_end_day_required'");
    expect(fn).toContain("lease_ended_on = CASE WHEN status = 'active' THEN p_lease_ended_on END");
    for (const name of ["rentals_deposit_of", "rentals_deposit_sweep"]) {
      const sql = blankSqlComments(DEFS.get(name)?.stmt ?? "");
      expect(sql, name).toContain("rentals_deposit_due(");
      expect(sql, name).not.toContain("interval '1 month'");
    }
  });

  it("the landlord ending it tells the tenant; the tenant ending it tells the landlord with the deposit clock", () => {
    expect(fn).toContain("IF v_uid = v_t.landlord_id AND v_t.tenant_id IS NOT NULL THEN PERFORM public.rentals_notify(v_t.tenant_id, 'Tenancy ended',");
    expect(fn).toContain("ELSIF v_uid = v_t.tenant_id AND v_t.landlord_id IS NOT NULL THEN PERFORM public.rentals_notify(v_t.landlord_id, 'Tenancy ended',");
    expect(fn).toContain("by ' || v_due || ' (La. R.S. 9:3251).'");
    // In the app only (the item asks for in-app): p_email false on both.
    // HOM-16 (20261228141838): and each opens that home, on the reader's own side.
    expect(fn).toContain("'/rentals?tab=rent&home=' || v_t.id::text, false)");
    expect(fn).toContain("'/rentals?tab=own&home=' || v_t.id::text, false)");
    expect(fn.match(/rentals_notify\(/g)?.length).toBe(2);
  });
});
