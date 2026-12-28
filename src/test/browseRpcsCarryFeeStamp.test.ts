// Q1839 (lh-money-escrow review of 032657f02, should-fix 1): the browse RPCs
// that return a job's pay inputs (budget, urgent_fee, is_group_job,
// helpers_needed) also return its fee-model stamp, jobs.helper_fee_flat_cents.
// Without it the map pin popup (useMapJobs -> mapJobToEnrichedJob -> JobCard
// -> JobPrice feeStamp={job}) priced a flat-model job at the viewer's tier,
// not 5% + 70c. Built from the migrations' own EFFECTIVE definitions (any
// dollar tag, the newest one, DROPs honoured: effectiveFunctionDefs).
//
// (A) every browse RPC whose RETURNS TABLE carries a pay input also returns
//     helper_fee_flat_cents, and its final SELECT projects it;
// (B) the map adapter carries the stamp onto the card's job;
// (C) the additive change kept the live contract: same arguments, SECURITY
//     DEFINER, STABLE, search_path + TimeZone, and EXECUTE restated for
//     exactly anon, authenticated and service_role (live 2026-10-17); the
//     landing teaser get_public_open_jobs (budget only) is untouched.
// Executed proof: src/test/pglite/browseRpcsFeeStamp.pglite.mjs.
//
// (Q2400, 2026-10-25: the stamp's PERCENT, helper_fee_percent, now follows it as the last column;
// src/test/browseCarriesFeePercent.test.ts owns that half.)
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql | pricing_mode text, distance_band text, helper_fee_flat_cents integer, helper_fee_percent numeric, | pricing_mode text, distance_band text, helper_fee_percent numeric,
// @mutate supabase/migrations/20261228061311_map_pins_say_when_only_the_area_is_known.sql |     j.helper_fee_flat_cents,\n |     NULL::integer AS helper_fee_flat_cents,\n
// @mutate supabase/migrations/20261025235701_browse_carries_helper_fee_percent.sql | GRANT EXECUTE ON FUNCTION public.get_open_jobs_for_map() TO anon, authenticated, service_role; | GRANT EXECUTE ON FUNCTION public.get_open_jobs_for_map() TO authenticated, service_role;
// @mutate supabase/migrations/20261025235701_browse_carries_helper_fee_percent.sql | COMMENT ON FUNCTION public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric) IS | SELECT 1 AS
// @mutate src/components/browseMap/mapJobToEnrichedJob.ts |     helper_fee_flat_cents: job.helper_fee_flat_cents ?? null, |     helper_fee_percent: null,
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const ROOT = path.resolve(__dirname, "../..");
const MIG = path.join(ROOT, "supabase/migrations");
const DEFS = effectiveDefs(MIG);

const PAY_INPUTS = ["budget", "urgent_fee", "is_group_job", "helpers_needed"];
// The browse surfaces that are functions (open_jobs_browse is a view; its own
// guard is openJobsBrowseStaysDefiner / openJobsBrowseFeeStamp).
const BROWSE_RPCS = ["get_ranked_open_jobs", "get_open_jobs_for_map", "get_public_open_jobs"];

function returnsTableCols(stmt: string): string[] {
  const m = blankSqlComments(stmt).match(/RETURNS\s+TABLE\s*\(([\s\S]*?)\)\s*\n/i);
  return m ? m[1].split(",").map((c) => c.trim().split(/\s+/)[0]) : [];
}

describe("browse RPCs carry the jobs fee-model stamp (Q1839)", () => {
  it("(A) every browse RPC returning a pay input returns helper_fee_flat_cents", () => {
    const paying: string[] = [];
    for (const name of BROWSE_RPCS) {
      const def = DEFS.get(name);
      expect(def, `${name} has a definition in the migrations`).toBeTruthy();
      const cols = returnsTableCols(def!.stmt);
      expect(cols.length, `${name}: RETURNS TABLE parsed`).toBeGreaterThan(5);
      if (!PAY_INPUTS.every((c) => cols.includes(c))) continue;
      paying.push(name);
      // The stamp, then its percent (Q2400), are the LAST two columns (additive).
      // Q2408 (20261104080753) appends date_window_end after them; still additive, nothing before them moved.
      // JOB-007 (20261204004751) appends the map's description after that; still additive.
      expect(cols.slice(cols.indexOf("helper_fee_flat_cents")), `${name}: the stamp and its percent are the LAST columns (additive)`).toEqual(
        [...(cols.includes("date_window_end") ? ["helper_fee_flat_cents", "helper_fee_percent", "date_window_end"] : ["helper_fee_flat_cents", "helper_fee_percent"]), ...(name === "get_open_jobs_for_map" ? ["description", "area_only"] : [])], // JFI-21 appends area_only
      );
      const body = blankSqlComments(def!.stmt.slice(def!.stmt.indexOf("$function$")));
      // The outer SELECT projects the stamp as its last column, right before
      // its FROM (public.jobs on the map, the scored CTE on the ranked feed).
      expect(body, `${name}: the outer SELECT projects it (then its percent) last`).toMatch(/\n\s*(?:j\.)?helper_fee_flat_cents,\s*(?:j\.)?helper_fee_percent(?:,\s*(?:j\.)?date_window_end)?(?:,\s*(?:CASE WHEN \(SELECT auth\.uid\(\)\) IS NULL THEN public\.mask_guest_contact\(j\.description\) ELSE j\.description END|public\.mask_guest_contact\(j\.description\)) AS description)?(?:,\s*\(j\.latitude IS NULL OR j\.longitude IS NULL\) AS area_only)?\s*\n\s*FROM (public\.jobs j|scored)\b/);
    }
    // Inventory floor: the ranked feed and the map both pay-carry.
    expect(paying.sort()).toEqual(["get_open_jobs_for_map", "get_ranked_open_jobs"]);
  });

  it("(B) the map adapter carries the stamp onto the card's job", () => {
    const src = blankComments(readFileSync(path.join(ROOT, "src/components/browseMap/mapJobToEnrichedJob.ts"), "utf8"));
    expect(src).toMatch(/helper_fee_flat_cents:\s*job\.helper_fee_flat_cents\b/);
    const card = blankComments(readFileSync(path.join(ROOT, "src/components/dashboard/JobCard.tsx"), "utf8"));
    expect(card).toMatch(/feeStamp=\{job\}/);
  });

  it("(C) the change kept the live contract and left the landing teaser alone", () => {
    const first = blankSqlComments(readFileSync(path.join(MIG, "20261017094018_browse_rpcs_carry_fee_stamp.sql"), "utf8"));
    expect(first).not.toMatch(/get_public_open_jobs/);
    // 20261017094018 did not redefine, alter or re-grant the view (the restated COMMENT
    // text names it in prose); Q2400 (20261025235701) appends one column to it.
    expect(first).not.toMatch(/\b(?:VIEW|ON)\s+(?:public\.)?open_jobs_browse\b/i);
    // The NEWEST restatement (Q2400) carries the contract now.
    const code = blankSqlComments(readFileSync(path.join(MIG, "20261025235701_browse_carries_helper_fee_percent.sql"), "utf8"));
    expect(code).not.toMatch(/get_public_open_jobs/);
    // The DROP removes the ranked feed's COMMENT (its security rationale,
    // 20260907052949); the migration restates it (lh-authz-rls review, 4b).
    expect(code).toMatch(/COMMENT ON FUNCTION public\.get_ranked_open_jobs\(integer, integer, boolean, numeric, numeric, numeric\) IS\s+'Public \/jobs feed, ranked\./);
    for (const [name, args] of [
      ["get_ranked_open_jobs", "integer, integer, boolean, numeric, numeric, numeric"],
      ["get_open_jobs_for_map", ""],
    ] as const) {
      const def = DEFS.get(name)!;
      // Q1848 restated get_ranked_open_jobs (memberships switch on the poster boost), same header.
      // Q2399 (card hold) restates both after Q2400, same header, adding only the 'held' listing.
      // Q2408 restates both (DROP + CREATE, same header) to add date_window_end and the window's-last-day filter.
      // Owner bug 2026-11-10 restates the map (DROP + CREATE, same header) to pin a job that never geocoded at its ZIP/parish centroid.
      // JOB-007 (fix queue 12-03 Q4-35) restates the map (DROP + CREATE, same header) to return the description.
      // JOB-154 (fix queue 12-03 Q4-38) restates both (CREATE OR REPLACE, same header) to mask the job text for every caller.
      // F268a (owner 11-12) restates the ranked feed (CREATE OR REPLACE, same header) to hand a no-session caller the guest copy of the description.
      expect(["20261025235701_browse_carries_helper_fee_percent.sql", "20261027185146_card_hold_at_post.sql", "20261104080753_map_and_ranked_read_date_window.sql", "20261110210539_map_pins_ungeocoded_jobs.sql", "20261112202620_guests_read_masked_job_description.sql", "20261114234033_guests_read_masked_job_text.sql", "20261115063613_ranked_jobs_hide_blocked_keep_guest_mask.sql", "20261203214603_ranked_jobs_far_distance_bands.sql", "20261204004751_job_alerts_take_home_and_map_description.sql", "20261208035957_job_text_masked_for_everyone_but_the_poster.sql", "20261221202010_map_pins_every_open_job.sql", "20261228061311_map_pins_say_when_only_the_area_is_known.sql", /* JOB-014: ranked, no photos without a session */ "20261221211101_guests_read_no_job_photos.sql"]).toContain(def.file);
      const head = def.stmt.slice(0, def.stmt.indexOf("$function$"));
      expect(head).toMatch(/LANGUAGE sql\s+STABLE SECURITY DEFINER\s+SET search_path TO 'public'\s+SET "TimeZone" TO 'America\/Chicago'/);
      const fn = `public.${name}(${args})`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(code).toMatch(new RegExp(`DROP FUNCTION IF EXISTS ${fn};`));
      expect(code).toMatch(new RegExp(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC, anon, authenticated, service_role;`));
      expect(code).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION ${fn} TO anon, authenticated, service_role;`));
    }
  });
});
