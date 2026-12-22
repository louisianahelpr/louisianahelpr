/**
 * SHO-521: nothing watched for a shop nearing the federal INFORM Consumers Act line (200 sales and $5,000 in 12 months),
 * after which the law gives us ten days to check the seller. A daily sweep tells admins at 150 sales or $4,000, and again at the line.
 * The database proof is src/test/pglite/shopsInformNearLine.pglite.mjs (18 PASS; RED with NEW_MIGRATION=skip).
 *
 * @mutate supabase/migrations/20261221210908_shops_inform_near_line_alert.sql | HAVING count(*) >= 150 OR sum(o.items_cents) >= 400000 | HAVING count(*) >= 200 AND sum(o.items_cents) >= 500000
 * @mutate supabase/migrations/20261221210908_shops_inform_near_line_alert.sql | AND NOT public.is_test_subject(s.owner_id) | AND true
 * @mutate supabase/migrations/20261221210908_shops_inform_near_line_alert.sql | PERFORM cron.schedule('shops-inform-near-line', '20 14 * * *', | PERFORM set_config('x.y',
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const DIR = join(process.cwd(), "supabase/migrations");
const def = effectiveDefs(DIR).get("shops_inform_near_line_sweep");
const sweep = blankSqlComments(def?.stmt ?? "");

describe("SHO-521: admins hear about a shop before the INFORM Act clock starts", () => {
  it("reads a real body", () => {
    expect(sweep.length).toBeGreaterThan(1200);
  });

  it("counts captured sales in the last 12 months and leaves test data out", () => {
    expect(sweep).toMatch(/o\.captured_at > now\(\) - interval '12 months'/);
    expect(sweep).toMatch(/NOT o\.is_seed/);
    expect(sweep).toMatch(/NOT public\.is_test_subject\(s\.owner_id\)/);
  });

  it("rings at 150 sales or $4,000, early enough to act before 200 and $5,000", () => {
    expect(sweep).toMatch(/HAVING count\(\*\) >= 150 OR sum\(o\.items_cents\) >= 400000/);
    expect(sweep).toMatch(/r\.sales >= 200 AND r\.gross_cents >= 500000 THEN 'over'/);
    expect(sweep).toMatch(/public\.admin_activity_notice\(/);
  });

  it("runs every day and is on the cron watch list", () => {
    const mig = blankSqlComments(readFileSync(join(DIR, def!.file), "utf8"));
    expect(mig).toMatch(/cron\.schedule\('shops-inform-near-line', '20 14 \* \* \*'/);
    expect(mig).toMatch(/INSERT INTO public\.cron_work_expectations[\s\S]{0,200}'shops-inform-near-line'/);
  });
});
