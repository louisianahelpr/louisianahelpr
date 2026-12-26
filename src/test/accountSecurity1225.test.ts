/**
 * The 12-25 security audit (SEC-05, 07 to 13), one rule for each kind of mistake, each over the app's own inventory.
 * The database behaviour itself (guest, the member, somebody else) is proven on every migration by
 * src/test/pglite/accountSecurity1225.pglite.mjs (measured 2026-12-26: 95 checks pass, and 44 of them FAIL without the
 * four migrations).
 *
 * @mutate src/App.tsx | <TwoStepGate><AnimatedRoutes /></TwoStepGate> | <AnimatedRoutes />
 * @mutate supabase/functions/instant-payout/index.ts | await getUserTwoStep(supabaseClient, token) | await supabaseClient.auth.getUser(token)
 * @mutate supabase/migrations/20261226052632_two_step_code_required_by_server.sql | NOTIFY pgrst, 'reload schema'; | ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.api_pre_request';
 * @mutate supabase/migrations/20261226052632_two_step_code_required_by_server.sql | TO anon, authenticated, service_role; | TO authenticated, service_role;
 * @mutate scripts/ci/replay-migrations.sh |     CREATE TABLE auth.mfa_factors ( |     CREATE TABLE auth.mfa_factor (
 * @mutate scripts/ci/replay-migrations.sh |     CREATE TABLE auth.sessions ( |     CREATE TABLE auth.session (
 * @mutate scripts/ci/replay-migrations.sh |   ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS deleted_at timestamptz; |   SELECT 1;
 * @mutate supabase/migrations/20261226052633_blocks_views_pets_fees_private.sql | SET lock_timeout = '3s'; | SELECT 1;
 * @mutate supabase/migrations/20261226052632_two_step_code_required_by_server.sql | CREATE POLICY "Two-step code owed: no live rows" ON public.messages\n  AS RESTRICTIVE | CREATE POLICY "Two-step code owed: no live rows" ON public.messages\n  AS PERMISSIVE
 * @mutate supabase/migrations/20261226052633_blocks_views_pets_fees_private.sql |   USING ((SELECT auth.uid()) = blocker_id); |   USING ((SELECT auth.uid()) = blocker_id OR (SELECT auth.uid()) = blocked_id);
 * @mutate supabase/migrations/20261226052633_blocks_views_pets_fees_private.sql | REVOKE ALL ON FUNCTION public.declutter_my_block_partners() FROM PUBLIC, anon, authenticated; | REVOKE ALL ON FUNCTION public.declutter_my_block_partners() FROM PUBLIC, anon;
 * @mutate supabase/migrations/20261226052633_blocks_views_pets_fees_private.sql | DROP POLICY IF EXISTS "Users can read their own view counts" ON public.profile_views; | SELECT 1;
 * @mutate supabase/migrations/20261226052633_blocks_views_pets_fees_private.sql |     AND NOT EXISTS (SELECT 1 FROM public.user_blocks b\n                     WHERE (b.blocker_id = _uid | AND NOT EXISTS (SELECT 1 FROM public.saved_helpers b\n                     WHERE (b.blocker_id = _uid
 * @mutate supabase/migrations/20261226052633_blocks_views_pets_fees_private.sql |   IF NOT public.can_read_job_access_notes(p_job_id) THEN | IF false THEN
 * @mutate supabase/migrations/20261226052633_blocks_views_pets_fees_private.sql | CASE WHEN (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) THEN js.revenue_30d END AS revenue_30d | js.revenue_30d
 * @mutate supabase/migrations/20261226052634_analytics_events_write_limit.sql | CREATE TRIGGER trg_analytics_events_00_throttle BEFORE INSERT ON public.analytics_events\n | CREATE TRIGGER trg_analytics_events_00_throttle BEFORE UPDATE ON public.analytics_events\n
 * @mutate supabase/migrations/20261226052634_analytics_events_write_limit.sql | e.created_at > now() - interval '24 hours' LIMIT v_guest_day_cap | e.created_at > now() - interval '1 minute' LIMIT v_guest_day_cap
 * @mutate supabase/migrations/20261226052634_analytics_events_write_limit.sql | v_row_bytes      CONSTANT int := 4096; | v_row_bytes      CONSTANT int := 16384;
 * @mutate supabase/migrations/20261226052634_analytics_events_write_limit.sql |       PERFORM public.record_error_log_throttle_drop(v_drop); |       NULL;
 * @mutate src/test/helpers/dataExportInventory.ts | reason: "who blocked the person is the blocker's private choice" | reason: "OWED: the blocker's private choice"
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { EXEMPT, POSTER_SIDE_EXEMPT, replayedPolicies } from "./helpers/dataExportInventory";
import { effectiveDefs, migrationFiles } from "./helpers/effectiveFunctionDefs";

const ROOT = resolve(__dirname, "../..");
const MIG = join(ROOT, "supabase/migrations");
const files = migrationFiles(MIG).map((name) => ({ name, code: blankSqlComments(readFileSync(join(MIG, name), "utf8")) }));
const defs = effectiveDefs(MIG);
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
const policies = [...replayedPolicies()].map(([key, p]) => ({ ...p, name: key.slice(key.indexOf(":") + 1), flat: p.text.replace(/\s+/g, " ") }));
/** What a member may read of a table, by its own policies (the admin-only ones left out). */
const memberReads = (table: string) =>
  policies.filter((p) => p.table === table && p.permissive === "PERMISSIVE" && !/\bfor (?:insert|update|delete)\b/i.test(p.flat) && !/^[^(]*\(\s*(?:public\.)?has_role\(/i.test(p.flat));

describe("SEC-05: the two-step code is asked for everywhere", () => {
  it("every route sits inside TwoStepGate", () => {
    const app = blankComments(readFileSync(join(ROOT, "src/App.tsx"), "utf8"));
    expect(app.match(/<AnimatedRoutes\b/g)?.length).toBe(1);
    expect(app).toContain("<TwoStepGate><AnimatedRoutes /></TwoStepGate>");
  });

  it("no edge function asks auth.getUser() itself: getUserTwoStep() is the one way", () => {
    const dir = join(ROOT, "supabase/functions");
    let asked = 0;
    const own: string[] = [];
    for (const f of readdirSync(dir, { recursive: true } as never) as unknown as string[]) {
      if (!f.endsWith(".ts") || f === "_shared/twoStepUser.ts") continue;
      const code = blankComments(readFileSync(join(dir, f), "utf8"));
      asked += code.match(/\bgetUserTwoStep\(\w/g)?.length ?? 0;
      if (/\.auth\s*\.\s*(?:getUser|getClaims)\s*\(/.test(code)) own.push(f);
    }
    expect(asked, "the scan found no callers").toBeGreaterThan(45);
    expect(own, "use getUserTwoStep(client, authHeader) from _shared/twoStepUser.ts").toEqual([]);
  });

  it("the API's pre-request check is ready for every caller, and no migration switches it on yet", () => {
    // The switch lands alone, by docs/runbooks/two-step-switch.md; its own change names its migration here.
    expect(files.filter((f) => /pgrst\.db_pre_request/i.test(f.code)).map((f) => f.name)).toEqual([]);
    // Each caller runs it as their own role: one without EXECUTE would be refused everything once it is on.
    const grants = files.flatMap((f) => [...f.code.matchAll(/GRANT EXECUTE ON FUNCTION public\.api_pre_request\(\) TO ([^;]+);/g)].map((m) => m[1]));
    expect(grants[grants.length - 1]).toBe("anon, authenticated, service_role");
    expect(body("api_pre_request")).toMatch(/IF NOT public\.two_step_satisfied\(\) THEN RAISE EXCEPTION 'two_step_required'/);
    expect(body("two_step_satisfied")).toMatch(/auth\.mfa_factors f WHERE f\.user_id = \(SELECT auth\.uid\(\)\) AND f\.status = 'verified'/);
  });

  it("every live-update table and every stored file asks for it (they do not pass through the API)", () => {
    const published = new Set<string>();
    for (const { code } of files) {
      for (const m of code.matchAll(/alter\s+publication\s+supabase_realtime\s+(add|drop)\s+table\s+(?:only\s+)?(?:public\.)?"?(\w+)"?/gi)) {
        if (m[1].toLowerCase() === "add") published.add(m[2]);
        else published.delete(m[2]);
      }
    }
    expect(published.size).toBeGreaterThan(5);
    const gated = policies
      .filter((p) => p.permissive === "RESTRICTIVE" && /for select/i.test(p.flat) && p.flat.includes("(SELECT public.two_step_satisfied())"))
      .map((p) => p.table);
    expect([...published].filter((t) => !gated.includes(t)), "add the restrictive two-step policy to this live-update table").toEqual([]);
    const storage = files.map((f) => f.code).join("\n").replace(/\s+/g, " ");
    expect(storage).toContain('CREATE POLICY "Two-step code owed: no files" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.two_step_satisfied()))');
  });
});

describe("the four migrations can be deployed", () => {
  it("every auth table a migration reads is in the deploy gate's database: the image's own, or a stand-in made there", () => {
    const read = new Set(files.flatMap((f) => [...f.code.matchAll(/\bauth\.(?!admin\b)([a-z_]+)\b(?!\s*\()/g)].map((m) => m[1])));
    // (auth.admin is the auth server's client API, named in prose.)
    const gate = readFileSync(join(ROOT, "scripts/ci/replay-migrations.sh"), "utf8").split("for f in $(ls supabase/migrations")[0];
    const made = [...gate.matchAll(/^\s*CREATE TABLE auth\.(\w+) \(/gm)].map((m) => m[1]);
    // users is the image's own. identities is read only from plpgsql (the next test holds it to that).
    expect([...read].filter((t) => !made.includes(t)).sort(), "add a stand-in to scripts/ci/replay-migrations.sh").toEqual(["identities", "users"]);
    // The image's auth.users stops before these; the auth server adds them on real Supabase.
    for (const c of ["deleted_at", "banned_until", "is_anonymous"]) expect(gate).toContain(`ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS ${c} `);
  });

  it("nothing the gate runs or checks at once reads the auth table it lacks", () => {
    // auth.identities passes above only because a plpgsql body is not looked up until it is called. A SQL
    // function, a policy, a view, a DO block or a plain statement is looked up as the migration runs, and stops the gate.
    const lateBound = /CREATE (?:OR REPLACE )?FUNCTION(?:(?!\$\w*\$)[\s\S])*?\bLANGUAGE plpgsql\b(?:(?!\$\w*\$)[\s\S])*?AS (\$\w*\$)[\s\S]*?\1/gi;
    const readsNow = (code: string) => /\bauth\.identities\b/.test(code.replace(lateBound, ""));
    const fn = (lang: string) => `CREATE FUNCTION public.f() RETURNS int LANGUAGE ${lang} AS $x$ SELECT 1 FROM auth.identities $x$;`;
    expect([fn("plpgsql"), fn("sql"), fn("plpgsql") + fn("sql"), "CREATE POLICY p ON t USING (EXISTS (SELECT 1 FROM auth.identities));"].map(readsNow))
      .toEqual([false, true, true, true]);
    expect(files.filter((f) => readsNow(f.code)).map((f) => f.name)).toEqual([]);
  });

  it("each one that locks a table gives up after 3 seconds, and puts the setting back", () => {
    const ours = files.filter((f) => /^2026122605263[2-5]_/.test(f.name));
    expect(ours.length).toBe(4);
    const locks = ours.filter((f) => /^(?:CREATE POLICY|DROP POLICY|ALTER TABLE|CREATE TRIGGER|DROP TRIGGER)\b/m.test(f.code));
    expect(locks.map((f) => f.name.slice(0, 14))).toEqual(["20261226052632", "20261226052633", "20261226052634"]);
    for (const f of locks) {
      expect(f.code.trim(), f.name).toMatch(/^SET lock_timeout = '3s';/);
      expect(f.code.trim(), f.name).toMatch(/\nRESET lock_timeout;$/);
    }
  });
});

describe("SEC-07 / SEC-08: what somebody did about you is theirs", () => {
  // The columns that name the person a row is ABOUT, whose reading would tell them who acted. Same list the export keeps
  // back (EXEMPT in dataExportInventory.ts), so a member can neither download nor query it.
  const ABOUT: Record<string, string> = { user_blocks: "blocked_id", profile_views: "viewed_user_id" };

  it("no policy lets a member read a block or a profile view by being the one it is about", () => {
    for (const [table, column] of Object.entries(ABOUT)) {
      expect(EXEMPT[`${table}.${column}`], `${table}.${column} is kept out of the export`).toBeTruthy();
      const open = memberReads(table).filter((p) => p.flat.includes(column)).map((p) => p.name);
      expect(open, `${table}: a policy reads by ${column}`).toEqual([]);
    }
    expect(memberReads("user_blocks").map((p) => p.name)).toEqual(["Users can view the blocks they made"]);
    expect(memberReads("profile_views")).toEqual([]);
  });

  it("a member cannot call the function that lists everyone in a block with them", () => {
    let callable = false;
    for (const { code } of files) {
      for (const m of code.matchAll(/\b(grant|revoke)\s+(?:execute|all)\s+on\s+function\s+public\.declutter_my_block_partners\(\)\s+(?:to|from)\s+([^;]+);/gi)) {
        if (/\bauthenticated\b/i.test(m[2])) callable = m[1].toLowerCase() === "grant";
      }
    }
    expect(callable).toBe(false);
    // The list a member may call names only people they blocked or have messages with.
    expect(body("my_closed_chat_partners")).toMatch(/WHERE b\.blocked_id = \(SELECT auth\.uid\(\)\) AND EXISTS \(SELECT 1 FROM public\.messages m/);
  });
});

describe("SEC-09: every list of people leaves out a blocked pair", () => {
  it("each function that lists members to a member checks blocks", () => {
    const lists = [...defs.keys()].filter((fn) => /^(?:search_profiles|find_helprs$|get_helprs_near|get_my_saved_helpers$)/.test(fn)).sort();
    expect(lists).toEqual(["find_helprs", "get_helprs_near_me", "get_my_saved_helpers", "search_profiles_by_name"]);
    expect(lists.filter((fn) => !/public\.user_blocks|are_users_blocked/.test(body(fn)))).toEqual([]);
  });
});

describe("SEC-10: the pet care sheet follows the job's private notes", () => {
  it("get_job_pets and the job_pets read policy ask can_read_job_access_notes, which wants the Helpr's yes and a live job", () => {
    expect(body("get_job_pets")).toContain("IF NOT public.can_read_job_access_notes(p_job_id) THEN RETURN; END IF;");
    const reads = memberReads("job_pets");
    expect(reads.length).toBe(1);
    expect(reads[0].flat).toContain("j.customer_id = (SELECT auth.uid())) OR public.can_read_job_access_notes(job_id)");
    expect(reads[0].flat).not.toContain("helper_id");
    const rule = body("can_read_job_access_notes");
    expect(rule).toContain("j.status::text NOT IN ('completed', 'cancelled')");
    expect(rule).toContain("j.helper_id = auth.uid() AND j.helper_confirmed_at IS NOT NULL");
  });
});

describe("SEC-11: our income is not a member's to read", () => {
  it("a function a member can call never adds up fees without asking who is calling", () => {
    const allow = JSON.parse(readFileSync(join(ROOT, "scripts/ci/definer-exec-allowlist.json"), "utf8")) as { authenticated: Record<string, string> };
    const callable = [...new Set(Object.keys(allow.authenticated).map((sig) => sig.slice(0, sig.indexOf("("))))];
    expect(callable.length).toBeGreaterThan(500);
    const sums = callable.filter((fn) => /\bsum\s*\([^;]*?\b(?:platform_fee_amount|customer_fee_amount|platform_fee_cents)\b/i.test(body(fn)));
    expect(sums, "the scan no longer finds the function this began with").toContain("get_parish_activity");
    // Asks for an admin, or adds up only the caller's own rows.
    expect(sums.filter((fn) => !/has_role\(|is_admin\(|(?:=|IN) \(?(?:SELECT )?(?:auth\.uid\(\)|v_uid|_uid|v_me|v_user)/i.test(body(fn)))).toEqual([]);
    const parish = body("get_parish_activity");
    expect(parish).toContain("CASE WHEN (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) THEN js.revenue_30d END AS revenue_30d");
    expect(parish, "the order tells it too").not.toMatch(/ORDER BY[^;]*revenue/i);
  });
});

describe("SEC-12: a table a guest may write to has a limit", () => {
  /** Tables still without a 24-hour limit. error_logs: dropping crash reports for a day would hide an incident (Q2912). */
  const NO_DAY_LIMIT = ["error_logs"];
  it("every insert policy that accepts a row with no member has a throttle on its table", () => {
    const open = policies.filter((p) => /\bfor (?:insert|all)\b/i.test(p.flat) && /user_id is null/i.test(p.flat) && p.roles.some((r) => r === "public" || r === "anon")).map((p) => p.table);
    expect([...new Set(open)].sort()).toEqual(["analytics_events", "error_logs"]);
    const all = files.map((f) => f.code).join("\n");
    for (const table of new Set(open)) {
      const triggers = [...all.matchAll(new RegExp(String.raw`create\s+trigger\s+(\w*throttle\w*)\s+before\s+insert\s+on\s+public\.${table}\b[^;]*execute\s+function\s+public\.(\w+)`, "gi"))];
      expect(triggers.length, `${table} accepts a guest's rows with no limit`).toBeGreaterThan(0);
      const rule = body(triggers[triggers.length - 1][2]);
      expect(rule).toMatch(/interval '1 minute'.*RETURN NULL/);
      expect(rule, `${table}: a dropped row is recorded, or a flood goes unseen`).toMatch(/record_error_log_throttle_drop\(/);
      // A limit per minute alone never bounds the table.
      const daily = /interval '24 hours'/.test(rule);
      expect(daily, `${table}: ${daily ? "has a day limit now, take it off NO_DAY_LIMIT" : "no 24-hour limit"}`).toBe(!NO_DAY_LIMIT.includes(table));
      if (daily) {
        expect(rule, `${table}: the guests' limit has no 24-hour count`).toMatch(/user_id IS NULL AND e\.created_at > now\(\) - interval '24 hours' LIMIT v_guest_day_cap/);
        expect(rule, `${table}: a member's limit has no 24-hour count`).toMatch(/user_id = NEW\.user_id AND e\.created_at > now\(\) - interval '24 hours' LIMIT v_member_day_cap/);
      }
    }
  });

  it("the limits hold a day's guest rows under 100 MB, and leave room for the busiest real day", () => {
    const cap = (name: string) => Number(body("throttle_client_analytics_event").match(new RegExp(String.raw`${name} CONSTANT int := (\d+);`))?.[1]);
    expect(cap("v_guest_day_cap") * cap("v_row_bytes")).toBeLessThan(100_000_000);
    expect(cap("v_member_day_cap") * cap("v_row_bytes")).toBeLessThan(25_000_000);
    // Prod, read 2026-12-26: 1,175 guest rows and 1,169 from one member on the busiest day; largest row 862 bytes.
    expect(cap("v_guest_day_cap")).toBeGreaterThan(1175 * 4);
    expect(cap("v_member_day_cap")).toBeGreaterThan(1169 * 4);
    expect(cap("v_row_bytes")).toBeGreaterThan(862 * 4);
  });
});

describe("SEC-13: nothing stays owed to Download My Data", () => {
  it("no export inventory entry says OWED: a new kind of record joins the export in the change that adds it", () => {
    const owed = [...Object.entries(EXEMPT).map(([k, v]) => [k, v.reason]), ...Object.entries(POSTER_SIDE_EXEMPT)].filter(([, why]) => /\bOWED\b/.test(why)).map(([k]) => k);
    expect(Object.keys(EXEMPT).length).toBeGreaterThan(100);
    expect(owed).toEqual([]);
  });
});
