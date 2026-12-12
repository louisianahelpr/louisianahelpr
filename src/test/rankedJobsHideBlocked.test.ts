/**
 * Blocks hide jobs on the new member Home's "Jobs near you", on the Browse map and in the welcome emails, both
 * directions.
 *
 * get_ranked_open_jobs and get_open_jobs_for_map return no poster id, so no client can drop a blocked poster's job;
 * the RPCs have to. And the
 * service role has no session, so an edge function that calls it (welcome-emails) gets every job and must drop the
 * member's block partners itself, failing closed when the block read fails.
 *
 *   1. The newest definition of each of the two RPCs carries NOT EXISTS a user_blocks row between auth.uid() and the
 *      job's poster, in BOTH directions. Behaviour proven in src/test/pglite/rankedJobsHideBlocked.pglite.mjs
 *      (2026-11-15: NEW_MIGRATION=skip: 10 FAIL; applied 3x: ALL PASS; the superseded
 *      20261115023248, which restated the pre-mask bodies, fails its masking-plus-blocking checks, measured 2026-11-15).
 *      Q2807 (20261115064940): the same filter in get_public_open_jobs (the landing teaser) and in
 *      public_profile_by_handle's open-jobs list; and enqueue_instant_job_match skips a member in a block with the
 *      poster, either direction, BEFORE anything is queued. Behaviour proven in
 *      src/test/pglite/teaserProfileMatchHideBlocked.pglite.mjs (2026-11-15: NEW_MIGRATION=skip: 15 FAIL; applied 3x:
 *      ALL PASS).
 *   2. CLASS: every edge function that calls get_ranked_open_jobs reads user_blocks (both columns) and filters on it.
 *      The sender's behaviour (both directions, items too, fail closed) is proven in
 *      src/test/edge/welcome-emails.test.ts.
 *
 * @mutate supabase/migrations/20261208035957_job_text_masked_for_everyone_but_the_poster.sql | OR (b.blocker_id = j.customer_id AND b.blocked_id = (SELECT auth.uid()))\n      )\n  ) | )\n  )
 * @mutate supabase/migrations/20261208035957_job_text_masked_for_everyone_but_the_poster.sql | SELECT 1 FROM public.user_blocks b\n         WHERE | SELECT 1 FROM public.ban_settlement_queue b\n         WHERE false AND
 * @mutate supabase/migrations/20261208035957_job_text_masked_for_everyone_but_the_poster.sql | )\n          OR (b.blocker_id = j.customer_id AND b.blocked_id = (SELECT auth.uid()))\n    ) | )\n    )
 * @mutate supabase/migrations/20261208035957_job_text_masked_for_everyone_but_the_poster.sql | SELECT 1 FROM public.user_blocks b\n       WHERE | SELECT 1 FROM public.ban_settlement_queue b\n       WHERE false AND
 * @mutate supabase/migrations/20261115064940_teaser_profile_instant_match_hide_blocked.sql | OR (b.blocker_id = j.customer_id AND b.blocked_id = (SELECT auth.uid()))\n    )\n  ORDER BY | )\n  ORDER BY
 * @mutate supabase/migrations/20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql | OR (b.blocker_id = j.customer_id AND b.blocked_id = (SELECT auth.uid()))\n         )\n       ORDER BY j.date_needed | )\n       ORDER BY j.date_needed
 *   Q2809 (20261115073802): the public page's items list, listing_count and Wanted list carry the same rule.
 * @mutate supabase/migrations/20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql | OR (b.blocker_id = i.seller_id AND b.blocked_id = (SELECT auth.uid()))\n         )\n       ORDER BY coalesce | )\n       ORDER BY coalesce
 * @mutate supabase/migrations/20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql | OR (b.blocker_id = i.seller_id AND b.blocked_id = (SELECT auth.uid()))\n     ); | );
 * @mutate supabase/migrations/20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql | OR (b.blocker_id = w.user_id AND b.blocked_id = (SELECT auth.uid()))\n         )\n       ORDER BY w.created_at | )\n       ORDER BY w.created_at
 * @mutate supabase/migrations/20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql | WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = w.user_id) | WHERE (false)
 * @mutate supabase/migrations/20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql | OR (b.blocker_id = v_p.user_id AND b.blocked_id = (SELECT auth.uid()))\n     ); | OR false\n     );
 * @mutate supabase/migrations/20261115064940_teaser_profile_instant_match_hide_blocked.sql | OR (b.blocker_id = v_uid AND b.blocked_id = v_job.customer_id) | OR false
 * @mutate supabase/migrations/20261115064940_teaser_profile_instant_match_hide_blocked.sql | CONTINUE WHEN EXISTS ( | CONTINUE WHEN false AND EXISTS (
 * @mutate supabase/functions/welcome-emails/index.ts |           .from("user_blocks") |           .from("user_profiles")
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { resolve } from "node:path";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const REPO = resolve(__dirname, "..", "..");
const squash = (s: string) => s.replace(/\s+/g, " ");

describe("the job-browse RPCs with no poster id hide jobs across a block, both directions", () => {
  const defs = effectiveDefs(resolve(REPO, "supabase/migrations"));
  for (const fn of ["get_ranked_open_jobs", "get_open_jobs_for_map", "get_public_open_jobs", "public_profile_by_handle"]) it(`${fn}: the newest definition filters user_blocks between auth.uid() and the poster, either direction`, () => {
    const def = defs.get(fn);
    expect(def, `${fn} has a definition`).toBeTruthy();
    const body = squash(blankSqlComments(def!.stmt));
    expect(blockClauses(body).length, `${def!.file}: an AND NOT EXISTS (SELECT 1 FROM public.user_blocks … ) condition`).toBeGreaterThan(0);
    expect(twoWay(body, "j\\.customer_id"), `${def!.file}: both directions against j.customer_id`).toBe(1);
  });

  // Q2809 (20261115073802): one rule for the whole public page. The items list, listing_count and the Wanted list
  // carry the same two-way filter as the jobs list. Behaviour proven in
  // src/test/pglite/publicProfileWholePageHidesBlocked.pglite.mjs (2026-11-15: NEW_MIGRATION=skip: 4 FAIL; applied 3x:
  // ALL PASS).
  it("public_profile_by_handle: the items list, its count and the Wanted list use the jobs list's block rule", () => {
    const def = defs.get("public_profile_by_handle")!;
    const body = squash(blankSqlComments(def.stmt));
    // DEC-493 (20261206142829): the fifth is the Declutter "N sold" count, 0 across a block like the items list.
    // Owner 12-10 (20261210225145): the sixth is the sold-elsewhere part of that count, 0 across a block the same way.
    expect(blockClauses(body).length, def.file).toBe(6);
    expect(twoWay(body, "i\\.seller_id"), `${def.file}: the items list and listing_count`).toBe(2);
    expect(twoWay(body, "w\\.user_id"), `${def.file}: the Wanted list`).toBe(1);
    expect(twoWay(body, "v_p\\.user_id"), `${def.file}: the Declutter sold count`).toBe(2);
  });
});

/** Every `AND NOT EXISTS (SELECT 1 FROM public.user_blocks <b> WHERE …)` clause in a squashed body (260 chars each). */
function blockClauses(body: string): string[] {
  return [...body.matchAll(/AND NOT EXISTS \( SELECT 1 FROM public\.user_blocks \w+ WHERE /g)].map((m) => body.slice(m.index!, m.index! + 260));
}
/** How many of those clauses block auth.uid() and `col` in BOTH directions. */
function twoWay(body: string, col: string): number {
  const me = "\\(SELECT auth\\.uid\\(\\)\\)";
  return blockClauses(body).filter((clause) => {
    const b = /user_blocks (\w+) WHERE/.exec(clause)![1];
    return new RegExp(`${b}\\.blocker_id = ${me} AND ${b}\\.blocked_id = ${col}\\)`).test(clause)
      && new RegExp(`${b}\\.blocker_id = ${col} AND ${b}\\.blocked_id = ${me}`).test(clause);
  }).length;
}

describe("enqueue_instant_job_match never queues a member in a block with the poster (Q2807)", () => {
  const defs = effectiveDefs(resolve(REPO, "supabase/migrations"));
  it("the newest definition skips a blocked pair, either direction, before the queue insert", () => {
    const def = defs.get("enqueue_instant_job_match");
    expect(def, "enqueue_instant_job_match has a definition").toBeTruthy();
    const body = squash(blankSqlComments(def!.stmt));
    const at = body.search(/CONTINUE WHEN EXISTS \( SELECT 1 FROM public\.user_blocks \w+ WHERE /);
    expect(at, `${def!.file}: a CONTINUE WHEN EXISTS (SELECT 1 FROM public.user_blocks … ) skip`).toBeGreaterThan(-1);
    expect(at, "the skip comes before INSERT INTO public.job_match_queue").toBeLessThan(body.indexOf("INSERT INTO public.job_match_queue"));
    const clause = body.slice(at, at + 260);
    const b = /user_blocks (\w+) WHERE/.exec(clause)![1];
    expect(clause).toMatch(new RegExp(`${b}\\.blocker_id = v_job\\.customer_id AND ${b}\\.blocked_id = v_uid`));
    expect(clause).toMatch(new RegExp(`${b}\\.blocker_id = v_uid AND ${b}\\.blocked_id = v_job\\.customer_id`));
  });
});

describe("CLASS: an edge function that reads get_ranked_open_jobs drops the member's block partners itself", () => {
  const dir = resolve(REPO, "supabase/functions");
  const callers = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
    .map((d) => resolve(dir, d.name, "index.ts"))
    .filter((f) => existsSync(f) && /\.rpc\(\s*["']get_ranked_open_jobs["']/.test(blankComments(readFileSync(f, "utf8"))));

  it("finds the callers (inventory floor)", () => {
    expect(callers.length).toBeGreaterThan(0);
  });

  for (const f of callers) {
    it(`${f.slice(dir.length + 1)} reads user_blocks in both directions and filters with it`, () => {
      const src = blankComments(readFileSync(f, "utf8"));
      expect(src).toMatch(/\.from\(\s*["']user_blocks["']\s*\)/);
      expect(src).toMatch(/blocker_id\.eq\.[^,`]+,blocked_id\.eq\./);
      expect(src).toMatch(/blockedWith\.has\(/);
    });
  }
});
