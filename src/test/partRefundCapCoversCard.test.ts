/**
 * Owner 2026-12-30, question 25 (MOQ-06): a part refund stops where our fee still pays the card cost, only on jobs posted
 * since. Read from each function's newest definition; run proof: src/test/pglite/partRefundCap1230.pglite.mjs.
 *
 * @mutate supabase/migrations/20261230150342_part_refund_cap_covers_the_card.sql | round(v_charged * 0.029)::bigint + 30 - v_fee; | 0;
 * @mutate supabase/migrations/20261230150342_part_refund_cap_covers_the_card.sql | AND v_job.created_at >= v_from AND | AND
 * @mutate supabase/migrations/20261230150342_part_refund_cap_covers_the_card.sql | SET part_refund_cap_from = now() WHERE part_refund_cap_from IS NULL; | SET part_refund_cap_from = now();
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STRIPE_FLAT_CENTS, STRIPE_PCT } from "../../supabase/functions/_shared/stripeFees";
import { blankSqlComments } from "./helpers/blankNonCode";
import { newestFunction } from "./helpers/parityReaders";

const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
const file = (name: string) => flat(readFileSync(`supabase/migrations/${name}`, "utf8"));

describe("question 25: a part refund never costs more than our fee brings in", () => {
  const body = flat(newestFunction("refund_request_part_limit").body);
  it("counts the card cost at the rate the refund code uses", () => {
    expect([STRIPE_PCT, STRIPE_FLAT_CENTS]).toEqual([0.029, 30]);
    expect(body).toContain("v_need := round(v_charged * 0.029)::bigint + 30 - v_fee;");
  });
  it("only on a job posted since the rule, and the moment is written once", () => {
    expect(body).toContain("IF v_from IS NOT NULL AND v_job.created_at >= v_from AND v_job.helper_fee_flat_cents IS NOT NULL THEN");
    expect(file("20261230150342_part_refund_cap_covers_the_card.sql")).toContain("SET part_refund_cap_from = now() WHERE part_refund_cap_from IS NULL;");
  });
  it("the ask still refuses anything over the limit, and All of it never reaches it", () => {
    const open = flat(newestFunction("rpc_open_refund_request").body);
    expect(open).toContain("IF p_amount_cents > (v_limit->>'most_cents')::integer THEN RAISE EXCEPTION 'refund_request_part_too_much';");
    expect(open.indexOf("v_amount := v_budget;")).toBeGreaterThan(0);
    expect(open.indexOf("v_amount := v_budget;")).toBeLessThan(open.indexOf("refund_request_part_limit"));
  });
});
