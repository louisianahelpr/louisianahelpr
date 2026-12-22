/**
 * The prod money-loop test job (e2e/prod-lifecycle.spec.ts) must never fan out to real Helprs.
 *
 * The 1.0.7 release gate went red on 2026-12-10 (e2e-real-backend runs 48527046991 and 48617446780):
 * 20261209233500 (JOB-050) made jobs_location_rederives_place fill a parish the client did not send from the
 * job's ZIP, so the spec's `parish: null` + "…, LA 70808" came back "East Baton Rouge" and the spec stopped at
 * its own parish assertion (before funding; nothing was queued, checked on prod 2026-12-10).
 *
 * Two layers, both read from source here:
 *  (a) THE GATE. The effective notify_helpers_on_job_post and notify_saved_searches_on_new_job return before
 *      queueing anyone when `is_seed AND seed_jobs_hidden_publicly()`. The spec's job is a seed job (derived from
 *      the @mailinator.com poster). The flag's live value is prod state, not source: it read TRUE on 2026-12-10.
 *  (b) A NULL PARISH. The spec's insert, up to its create-payment call, sends `parish: null`, no `zip_code`,
 *      a `location` that none of the INSERT branch's ZIP patterns in the NEWEST jobs_location_rederives_place
 *      can read, and asserts the returned parish is null before funding. The INSERT branch must not derive a
 *      parish from the city either (it does not today; the UPDATE branch does), or (b) no longer holds.
 *
 * Can fail on the original bug: with the spec's old location ("4412 Highland Rd, Baton Rouge, LA 70808") the
 * INSERT branch's `(\d{5})(?:-\d{4})?\s*$` reads 70808.
 *
 * @mutate e2e/prod-lifecycle.spec.ts | location: "4412 Highland Rd, Baton Rouge, LA", | location: "4412 Highland Rd, Baton Rouge, LA 70808",
 * @mutate e2e/prod-lifecycle.spec.ts | parish: null, | parish: "East Baton Rouge",
 * @mutate supabase/migrations/20261209233500_q4_67_review_followup.sql |     IF NEW.parish IS NOT NULL THEN | NEW.parish := public.get_parish_for_city(NEW.location); IF NEW.parish IS NOT NULL THEN
 * @mutate supabase/migrations/20261221202003_saved_search_jobs_measure_from_origin.sql |   IF COALESCE(NEW.is_seed, false) AND public.seed_jobs_hidden_publicly() THEN | IF false THEN
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const SPEC = "e2e/prod-lifecycle.spec.ts";
const DIR = "supabase/migrations";
const defs = effectiveDefs(DIR);

/** The money loop's POST region: from the jobs insert up to (not including) the first create-payment call. */
function postRegion(): string {
  const code = blankComments(readFileSync(SPEC, "utf8"));
  const start = code.indexOf("/rest/v1/jobs?select=id,parish,is_seed");
  const end = code.indexOf("/functions/v1/create-payment", start);
  expect(start, `${SPEC}: the money-loop jobs insert was not found`).toBeGreaterThan(-1);
  expect(end, `${SPEC}: no create-payment call after the jobs insert`).toBeGreaterThan(start);
  return code.slice(start, end);
}

/** The INSERT branch of the newest jobs_location_rederives_place, comments blanked. */
function insertBranch(): string {
  const def = defs.get("jobs_location_rederives_place");
  expect(def, "jobs_location_rederives_place has no definition in the migrations").toBeTruthy();
  const body = blankSqlComments(def!.stmt);
  const i = body.search(/IF\s+TG_OP\s*=\s*'INSERT'\s+THEN/i);
  expect(i, "jobs_location_rederives_place: no INSERT branch found").toBeGreaterThan(-1);
  // The branch runs to the END IF that balances its IF (nested IF ... END IF blocks inside it counted).
  let depth = 0;
  for (const m of body.slice(i).matchAll(/\bEND\s+IF\b|\bIF\b/gi)) {
    depth += /^END/i.test(m[0]) ? -1 : 1;
    if (depth === 0) return body.slice(i, i + m.index!);
  }
  throw new Error("jobs_location_rederives_place: the INSERT branch's IF never closes");
}

describe("the prod money-loop test job never fans out to real Helprs", () => {
  it("(b) its insert sends a null parish, no zip_code, and a location the INSERT trigger cannot read a ZIP from", () => {
    const region = postRegion();
    const locs = [...region.matchAll(/\blocation:\s*"([^"]*)"/g)].map((m) => m[1]);
    expect(locs, "exactly one string-literal location in the money-loop insert").toHaveLength(1);
    expect(region, "the insert must send parish: null").toMatch(/\bparish:\s*null\b/);
    expect(region, "the insert must not send a zip_code (the INSERT trigger derives parish from it)").not.toMatch(/\bzip_code\s*:/);
    expect(region, "the returned parish must be asserted null before funding").toMatch(/expect\(\s*job\.parish\b[\s\S]*?\)\s*\.toBeNull\(\)/);

    const branch = insertBranch();
    // Every pattern the INSERT branch applies to NEW.location.
    const pats = [...branch.matchAll(/COALESCE\(\s*NEW\.location\s*,\s*''\s*\)\s+FROM\s+'((?:[^']|'')*)'/gi)].map((m) =>
      m[1].replace(/''/g, "'"),
    );
    // Today: one pattern. A branch that read the location some other way would leave this list short of reality.
    expect(pats.length, "INSERT branch ZIP patterns on NEW.location").toBeGreaterThan(0);
    const unread = branch.replace(/COALESCE\(\s*NEW\.location\s*,\s*''\s*\)\s+FROM\s+'(?:[^']|'')*'/gi, "");
    expect(unread, "the INSERT branch reads NEW.location some way this guard does not model").not.toMatch(/NEW\.location/i);
    expect(branch, "the INSERT branch derives parish from the city: a ZIP-less test address no longer keeps parish null").not.toMatch(
      /get_parish_for_city/i,
    );
    for (const p of pats) {
      expect(new RegExp(p).test(locs[0]), `location ${JSON.stringify(locs[0])} matches the INSERT ZIP pattern ${p}`).toBe(false);
    }
  });

  it("(a) both funded-job fan-outs return early for a seed job while seed jobs are hidden", () => {
    const fns = ["notify_helpers_on_job_post", "notify_saved_searches_on_new_job"];
    for (const fn of fns) {
      const def = defs.get(fn);
      expect(def, `${fn} has no definition in the migrations`).toBeTruthy();
      const body = blankSqlComments(def!.stmt);
      const gate = body.search(
        /IF\s+COALESCE\(\s*NEW\.is_seed\s*,\s*false\s*\)\s+AND\s+public\.seed_jobs_hidden_publicly\(\)\s+THEN\s+RETURN\s+NEW\s*;/i,
      );
      expect(gate, `${fn} (${def!.file}): no is_seed + seed_jobs_hidden_publicly() early return`).toBeGreaterThan(-1);
      const firstQueue = body.search(/INSERT\s+INTO/i);
      expect(firstQueue, `${fn}: no queue INSERT found`).toBeGreaterThan(-1);
      expect(gate, `${fn}: the seed gate must come before the first queue INSERT`).toBeLessThan(firstQueue);
    }
    expect(fns.length).toBeGreaterThan(1);
  });
});
