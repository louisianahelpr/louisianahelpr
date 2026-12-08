/**
 * A series VISIT (a child row, parent_job_id set) is never a public listing
 * (authz review HIGH, 2026-09-27; owner decision Q407 (5)). A visit a Helpr
 * gave up goes back to the SERIES: status `open`, no helper, still funded. Every
 * surface that shows or announces open jobs to non-parties read public.jobs
 * with no parent_job_id filter, so that vacated visit leaked into browse, the
 * map, ranked search, saved-search and parish alerts and instant matches.
 *
 * Class, built from the migrations themselves: every function or view whose
 * latest definition applies a public-visibility gate (seed_jobs_hidden_publicly,
 * early_access_cutoff or job_announceable_to) must also exclude visits, either
 * by `parent_job_id IS NULL`, an early return on `parent_job_id IS NOT NULL`,
 * or by going through job_announceable_to (which does). And every edge function
 * that reads open jobs for a non-party announcement filters
 * `.is("parent_job_id", null)`.
 *
 * @mutate supabase/migrations/20261104084501_apply_and_notices_read_date_window.sql |     AND p_job.parent_job_id IS NULL |     AND true
 * @mutate supabase/migrations/20261208041401_saved_search_jobs_centroid_and_category_words.sql |     OR NEW.parent_job_id IS NOT NULL |     OR false
 * @mutate supabase/functions/instant-job-match/index.ts |       .is("parent_job_id", null) |       .limit(1000)
 * @mutate supabase/migrations/20261207103734_shops_close_keeps_reviews.sql |        AND NOT (s.is_seed AND public.seed_jobs_hidden_publicly()) |        AND NOT (s.is_seed AND public.seed_jobs_hidden_publicly()) AND NOT EXISTS (SELECT 1 FROM public.jobs)
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { latestDefinitions } from "./helpers/jobsPrivacySource";

const GATES = ["seed_jobs_hidden_publicly", "early_access_cutoff", "job_announceable_to"];
/** The gates themselves and the pure location mask are helpers, not surfaces. */
// Q552: the test-account carve-out predicates read the switch; they list nothing.
const HELPERS = new Set([
  "function:seed_jobs_hidden_publicly", "function:early_access_cutoff", "function:mask_job_location",
  "function:seed_hidden_for", "function:seed_hidden_in_discovery", "function:seed_hidden_from_caller",
]);

/**
 * Surfaces that use a gate but list no JOB at all, each with why. The test
 * below proves each still reads no jobs table, so an entry cannot hide a real
 * listing surface later.
 */
const NOT_JOB_SURFACES = new Map([
  // Shops slice 1 (20261017061155): hides a test account's SHOP while seeds are hidden; since
  // 20261019042744 (SH2b) through shop_state_ok, the one rule members and link visitors share.
  ["function:shop_state_ok", "gates a shop row, not a job"],
  // SHO-002 (20261203154420): shop_state_ok for the shop chat RPCs, with the test-shop clause relaxed for an enrolled test account.
  ["function:shop_state_ok_for", "gates a shop row, not a job"],
  // Q2275 (20261021042132): Declutter saved-search alerts gate a test ITEM while seeds are hidden.
  ["function:deliver_saved_search_item_alerts", "gates a Declutter item, not a job"],
  // Shops H9 (20261105230819): keeps a test account's SHOP REVIEW out of the shop rating while seeds are hidden.
  ["function:shop_review_public", "gates a shop review, not a job"],
]);
const readsJobs = (code: string) => /\b(?:public\.)?jobs\b(?!_)/i.test(code);

const excludesVisits = (code: string) =>
  /parent_job_id\s+IS\s+NULL/i.test(code) ||
  /parent_job_id\s+IS\s+NOT\s+NULL/i.test(code) ||
  /job_announceable_to\s*\(/i.test(code);

describe("series visits are never a public listing (SQL surfaces)", () => {
  const surfaces = [...latestDefinitions()].filter(
    ([key, d]) => !HELPERS.has(key) && !NOT_JOB_SURFACES.has(key) && GATES.some((g) => new RegExp(`${g}\\s*\\(`, "i").test(d.code)),
  );

  it("the inventory finds the known surfaces", () => {
    expect(surfaces.length).toBeGreaterThanOrEqual(5);
    const keys = surfaces.map(([k]) => k);
    for (const k of [
      "view:open_jobs_browse",
      "function:get_ranked_open_jobs",
      "function:get_open_jobs_for_map",
      "function:job_announceable_to",
      "function:deliver_saved_search_alert",
    ]) {
      expect(keys).toContain(k);
    }
  });
  it("every not-a-job exemption still reads no jobs table", () => {
    const defs = new Map(latestDefinitions());
    for (const [key, why] of NOT_JOB_SURFACES) {
      const d = defs.get(key);
      expect(d, `${key} (${why}) has no definition`).toBeDefined();
      expect(readsJobs(d!.code), `${key} is exempt as "${why}" but reads jobs`).toBe(false);
    }
  });

  for (const [key, d] of surfaces) {
    it(`${key} (${d.file}) excludes series visits`, () => {
      expect(excludesVisits(d.code), `${key} applies a public-visibility gate but never filters parent_job_id`).toBe(true);
    });
  }
  it("job_announceable_to itself excludes visits directly", () => {
    const d = latestDefinitions().get("function:job_announceable_to")!;
    expect(d.code).toMatch(/parent_job_id\s+IS\s+NULL/i);
  });
});

describe("series visits are never a public listing (edge functions)", () => {
  const dir = "supabase/functions";
  const announcers = readdirSync(dir)
    .filter((f) => !f.startsWith("_") && existsSync(`${dir}/${f}/index.ts`))
    .map((f) => ({ f, src: readFileSync(`${dir}/${f}/index.ts`, "utf8") }))
    .filter(
      ({ src }) =>
        /job_announceable_to|early_access/.test(src) && /\.from\("jobs"\)[\s\S]{0,400}?\.eq\("status", "open"\)/.test(src),
    );

  it("the inventory is not empty (instant-job-match is in it)", () => {
    expect(announcers.length).toBeGreaterThanOrEqual(1);
    expect(announcers.map((a) => a.f)).toContain("instant-job-match");
  });
  for (const { f, src } of announcers) {
    it(`${f} filters parent_job_id on its open-jobs read`, () => {
      expect(src.replace(/\/\/.*$/gm, "")).toMatch(/\.is\("parent_job_id", null\)/);
    });
  }
});
