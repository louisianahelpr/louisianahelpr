/**
 * FTU-0118: one email track for a newcomer. Around day 3 a member gets the day 3 welcome email OR the first come-back
 * email, never both. Behaviour is proven in src/test/pglite/newcomerEmailTrack.pglite.mjs (41 PASS; NEW_MIGRATION=skip
 * and 5 planted defects each fail, 2026-12-24); the day 7 tips in src/test/edge/engagement-automations.test.ts.
 *
 * This file pins, from the NEWEST definitions, what a later restatement of one claim could drop: both skips, the shared
 * lock taken before the claim's query (PGlite has one connection, so the race itself is not run anywhere), the signs
 * of use being the same in the claim and in newcomers_not_back_yet, and the grants.
 *
 * @mutate supabase/migrations/20261224230713_one_track_welcome_claim.sql |            AND NOT EXISTS (SELECT 1 FROM public.newcomers_not_back_yet(ARRAY[p.user_id]))) | )
 * @mutate supabase/migrations/20261224230713_one_track_welcome_claim.sql | AND c3.email_step = 1) | AND c3.email_step = 2)
 * @mutate supabase/migrations/20261224230714_one_track_come_back_claim.sql | AND w3.email_step = 3)) | AND w3.email_step = 1))
 * @mutate supabase/migrations/20261224230713_one_track_welcome_claim.sql |   PERFORM pg_advisory_xact_lock(hashtextextended('newcomer_emails', 0)); | 
 * @mutate supabase/migrations/20261224230714_one_track_come_back_claim.sql | hashtextextended('newcomer_emails', 0) | hashtextextended('come_back_emails', 0)
 * @mutate supabase/migrations/20261224230714_one_track_come_back_claim.sql | ae.created_at >= p.created_at + interval '24 hours' | ae.created_at >= p.created_at + interval '48 hours'
 * @mutate supabase/migrations/20261224230714_one_track_come_back_claim.sql |        AND public.feature_enabled_for_user('come_back_emails', p.user_id) |        AND true
 * @mutate supabase/migrations/20261224230713_one_track_welcome_claim.sql |        AND public.feature_enabled_for_user('come_back_emails', p.user_id); | ;
 * @mutate supabase/migrations/20261224230713_one_track_welcome_claim.sql | REVOKE ALL ON FUNCTION public.newcomers_not_back_yet(uuid[]) FROM PUBLIC, anon, authenticated; | REVOKE ALL ON FUNCTION public.newcomers_not_back_yet(uuid[]) FROM PUBLIC;
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";

const DIR = join(process.cwd(), "supabase/migrations");
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
const sqlOf = (f: string) => blankSqlComments(readFileSync(join(DIR, f), "utf8"));

/** The newest CREATE FUNCTION of public.<name>, header and body, with its file's SQL. Any dollar tag. */
function newest(name: string): { body: string; sql: string } {
  const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  for (const f of [...files].reverse()) {
    if (!readFileSync(join(DIR, f), "utf8").includes(name)) continue;
    const sql = sqlOf(f);
    const at = [...sql.matchAll(head)].pop()?.index;
    if (at === undefined) continue;
    const tag = /AS\s+(\$\w*\$)/i.exec(sql.slice(at))![1];
    const open = sql.indexOf(tag, at);
    return { body: sql.slice(at, sql.indexOf(tag, open + tag.length)), sql };
  }
  throw new Error(`no migration defines public.${name}`);
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
/** The four "came back" checks: from the last_sign_in_at rule to the end of the analytics_events one. */
function signs(body: string): string {
  const m = /AND NOT \(u\.last_sign_in_at[\s\S]*?FROM public\.analytics_events ae[\s\S]*?interval '\d+ hours'\)/.exec(body);
  expect(m, "the signs of use were found").not.toBeNull();
  return squash(m![0]);
}
const welcome = newest("claim_welcome_emails");
const comeBack = newest("claim_come_back_emails");
const notBack = newest("newcomers_not_back_yet");

describe("FTU-0118: a newcomer is on one email track", () => {
  it("the day 3 welcome skips a member who got, or is due, the first come-back email", () => {
    const step3 = squash(/p_step = 3\b[\s\S]*?ORDER BY/.exec(welcome.body)![0]);
    expect(step3).toContain("NOT EXISTS (SELECT 1 FROM public.come_back_email_sends c3 WHERE c3.user_id = p.user_id AND c3.email_step = 1)");
    expect(step3).toContain("NOT EXISTS (SELECT 1 FROM public.newcomers_not_back_yet(ARRAY[p.user_id]))");
    // The day 1 welcome is everyone's: it must not ask either question.
    expect(squash(/p_step = 1\b[\s\S]*?p_step = 3\b/.exec(welcome.body)![0])).not.toMatch(/come_back_email_sends|not_back_yet/);
  });

  it("the first come-back email skips a member who got the day 3 welcome", () => {
    const step1 = squash(/p_step = 1\b[\s\S]*?p_step = 2\b/.exec(comeBack.body)![0]);
    expect(step1).toContain("NOT EXISTS (SELECT 1 FROM public.welcome_email_sends w3 WHERE w3.user_id = p.user_id AND w3.email_step = 3)");
  });

  it("both claims take the same transaction lock before they choose anyone", () => {
    const lock = "PERFORM pg_advisory_xact_lock(hashtextextended('newcomer_emails', 0));";
    for (const { body } of [welcome, comeBack]) {
      expect(body.indexOf(lock)).toBeGreaterThan(0);
      expect(body.indexOf(lock)).toBeLessThan(body.indexOf("RETURN QUERY"));
    }
  });

  it("'not back yet' means the same in the come-back claim and in newcomers_not_back_yet, switch included", () => {
    expect(signs(comeBack.body).match(/interval '24 hours'/g)).toHaveLength(4);
    expect(signs(notBack.body)).toBe(signs(comeBack.body));
    for (const { body } of [notBack, comeBack]) {
      expect(body).toMatch(/AND\s+public\.feature_enabled_for_user\('come_back_emails',\s*p\.user_id\)/);
    }
  });

  it("newcomers_not_back_yet is SECURITY DEFINER with an empty search_path, for service_role only", () => {
    expect(notBack.body).toMatch(/SECURITY DEFINER\s+SET search_path = ''/);
    expect(notBack.sql).toContain("REVOKE ALL ON FUNCTION public.newcomers_not_back_yet(uuid[]) FROM PUBLIC, anon, authenticated;");
    expect(notBack.sql.match(/GRANT [^;]*newcomers_not_back_yet[^;]*;/g)).toEqual([
      "GRANT EXECUTE ON FUNCTION public.newcomers_not_back_yet(uuid[]) TO service_role;",
    ]);
  });
});
