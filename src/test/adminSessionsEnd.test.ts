/**
 * SEC-04 (security audit 2026-12-25): admin sign-ins end.
 *
 * THE BUG: nothing ever ended an admin sign-in, so old ones piled up and stayed usable. That test runs sign out is held by
 * mintOnlyTestAccounts, noAnonPasswordGrants and testSessionsAreSignedOut; this holds the part that ends old ones.
 *
 * Behaviour, applied 3 times on every migration: src/test/pglite/adminSignIns1227.pglite.mjs. This guard pins the
 * newest definition: it can only touch admins, only after 30 days, nobody but the daily job may run it, and the daily job
 * is still scheduled. cronCatchUpPolicy, cronLivenessCoverage and cronWorkVisibility hold the job's other rows.
 *
 * @mutate supabase/migrations/20261228042001_admin_sign_ins_end_after_30_days.sql |      AND greatest(s.created_at, s.refreshed_at AT TIME ZONE 'UTC', s.updated_at) < now() - interval '30 days'; |      AND s.created_at < now() - interval '30 days';
 * @mutate supabase/migrations/20261228042001_admin_sign_ins_end_after_30_days.sql | FROM PUBLIC, anon, authenticated, service_role; | FROM PUBLIC, anon;
 * @mutate supabase/migrations/20261228042001_admin_sign_ins_end_after_30_days.sql | cron.schedule('admin-idle-sessions', '33 9 * * *', | cron.schedule('admin-idle-sessions-off', '33 9 * * *',
 * @mutate supabase/migrations/20261228042001_admin_sign_ins_end_after_30_days.sql |                   WHERE ur.user_id = s.user_id AND ur.role = 'admin'::public.app_role)\n     AND greatest |                   WHERE ur.user_id = s.user_id)\n     AND greatest
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const MIG = join(__dirname, "..", "..", "supabase", "migrations");
const NAME = "end_idle_admin_sessions";
const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
const files = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort();
const sql = files.map((f) => readFileSync(join(MIG, f), "utf8"));

describe("old admin sign-ins end (SEC-04)", () => {
  const def = effectiveDefs(MIG).get(NAME);

  it("ends only an admin's sign-in, last used over 30 days ago by the newest of its three times", () => {
    expect(files.length).toBeGreaterThan(400);
    expect(def, `${NAME} is defined`).toBeDefined();
    const body = flat(def!.stmt);
    expect(body).toContain("DELETE FROM auth.sessions s WHERE EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = s.user_id AND ur.role = 'admin'::public.app_role) AND greatest(s.created_at, s.refreshed_at AT TIME ZONE 'UTC', s.updated_at) < now() - interval '30 days';");
    expect(body.match(/DELETE FROM/g)).toHaveLength(1);
    expect(body).toMatch(/end_idle_admin_sessions\(\) RETURNS/); // no argument: the caller chooses nothing
    expect(body).toContain("SET search_path TO ''");
  });

  it("no app role and no service key may run it, and nothing later hands it out", () => {
    const grants = sql.flatMap((s) => flat(s).match(new RegExp(`(?:GRANT|REVOKE)[^;]*FUNCTION public\\.${NAME}\\(\\)[^;]*;`, "g")) ?? []);
    expect(grants).toEqual([`REVOKE ALL ON FUNCTION public.${NAME}() FROM PUBLIC, anon, authenticated, service_role;`]);
  });

  it("a daily job runs it", () => {
    const events = sql.flatMap((s) => [...flat(s).matchAll(/cron\.(schedule|unschedule)\('admin-idle-sessions'(?:, '([^']+)')?/g)]);
    const last = events[events.length - 1];
    expect(last?.[1]).toBe("schedule");
    expect(last?.[2]).toBe("33 9 * * *");
    expect(sql.some((s) => s.includes("cron_record_work('admin-idle-sessions', to_jsonb(public.end_idle_admin_sessions()))"))).toBe(true);
  });
});
