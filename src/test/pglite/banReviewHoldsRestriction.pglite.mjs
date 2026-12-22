#!/usr/bin/env node
/**
 * Fix queue 12-03 Q3-36 (review round) PGlite proof for
 * 20261209120100_ban_review_holds_restriction_and_warning_never_lowers_a_ban.sql.
 *
 *   node src/test/pglite/banReviewHoldsRestriction.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/banReviewHoldsRestriction.pglite.mjs   # RED: the definitions before it
 *
 * FTU-1633: the expiry sweep never lifts (or says 'open again' to) a member
 * whose ban-review case (user_violations.action_taken = 'pending_ban_review')
 * is still open; it keeps the restriction on and tells them once.
 * The sweep records the case's ORIGINAL end once (user_violations.review_due_at)
 * so the admin's card never reads the moving held date, and
 * my_ban_review_is_open() tells only the signed-in member whether their own
 * case is open (AccountBanned / StrikeBanner show no date then).
 * FTU-1636: admin_apply_account_action refuses a warning / strike suspension
 * on a banned account, and a temporary ban on a permanently banned one
 * ('already_banned'), writing nothing.
 *
 * Functions are the NEWEST CREATE across supabase/migrations (skip mode: the
 * newest in files before the one under test). Not modelled: RLS, the
 * profiles triggers (retain_ban_on_ban, refuse_unban_during_ban_review);
 * lift_ban_settlement_review is a stub that reports no review.
 *
 * pglite is not a dependency (CLAUDE.md): it is loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readdirSync, readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const UNDER_TEST = "20261209120100_ban_review_holds_restriction_and_warning_never_lowers_a_ban.sql";
const FIXED = (process.env.NEW_MIGRATION ?? "") !== "skip";
if (!FIXED) console.log("NEW_MIGRATION=skip: the definitions before the fix (expect FAILs)");

/** The newest CREATE of public.<name> in migration files up to and including `last`, any dollar tag. */
function newestUpTo(name, last) {
  const files = readdirSync(MIG_DIR).filter((f) => /^\d{14}_.+\.sql$/.test(f) && f <= last).sort();
  const head = new RegExp(String.raw`create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?${name}\s*\(`, "gi");
  for (let i = files.length - 1; i >= 0; i--) {
    const sql = readFileSync(MIG_DIR + files[i], "utf8");
    const starts = [...sql.matchAll(head)];
    if (!starts.length) continue;
    const at = starts[starts.length - 1].index;
    const tag = /\bas\s+(\$[A-Za-z_]*\$)/i.exec(sql.slice(at));
    const open = at + tag.index + tag[0].length;
    const close = sql.indexOf(tag[1], open);
    return { file: files[i], stmt: `${sql.slice(at, close + tag[1].length)};` };
  }
  throw new Error(`no CREATE FUNCTION public.${name}`);
}
const allFiles = readdirSync(MIG_DIR).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();
const LAST = FIXED ? allFiles[allFiles.length - 1] : allFiles.filter((f) => f < UNDER_TEST).pop();

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
  AS $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE
  AS $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $f$;
CREATE FUNCTION public.lift_ban_settlement_review(uuid, uuid, text) RETURNS jsonb LANGUAGE sql
  AS $f$ SELECT jsonb_build_object('lifted', false) $f$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, email text, ban_status text DEFAULT 'active',
  auto_suspended_until timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), read boolean, user_id uuid, type text,
  title text, message text, link text, created_at timestamptz DEFAULT now());
CREATE TABLE public.user_violations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, violation_type text NOT NULL,
  description text, reported_by uuid, action_taken text NOT NULL DEFAULT 'warning', created_at timestamptz DEFAULT now(),
  review_due_at timestamptz);
CREATE TABLE public.user_bans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, ban_type text NOT NULL,
  reason text NOT NULL, banned_by uuid NOT NULL, expires_at timestamptz, is_active boolean DEFAULT true);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_id text, target_type text, details jsonb);
CREATE TABLE public.cron_defects (job text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(text, text, text, jsonb) RETURNS void LANGUAGE sql
  AS $f$ INSERT INTO public.cron_defects VALUES ($1, $2, $3) $f$;
`);
let hasReviewOpenFn = true;
// The sweep also ends final warnings since 20261222200200 (finalWarningEnds.pglite.mjs); it asks this rule.
if (FIXED) await db.exec(newestUpTo("final_warning_ends_at", LAST).stmt);
for (const name of ["sweep_expired_auto_bans", "admin_apply_account_action", "my_ban_review_is_open"]) {
  let found;
  try { found = newestUpTo(name, LAST); } catch (e) {
    if (FIXED) throw e;
    console.log(`${name}: not defined before the fix`);
    hasReviewOpenFn = false;
    continue;
  }
  const { file, stmt } = found;
  console.log(`${name} from ${file}`);
  // Three times: replay-safe.
  for (let i = 0; i < 3; i++) await db.exec(stmt);
}

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const U = (n) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
await db.exec(`INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin')`);
const addUser = (u, st, untilSql = "NULL") =>
  db.exec(`INSERT INTO public.profiles VALUES ('${u}', 'T', 't@x.test', '${st}', ${untilSql})`);
const prof = async (u) => (await db.query(`SELECT ban_status, auto_suspended_until FROM public.profiles WHERE user_id = $1`, [u])).rows[0];
const notes = async (u) => (await db.query(`SELECT title, message, link FROM public.notifications WHERE user_id = $1 ORDER BY created_at`, [u])).rows;

// ── FTU-1633: the sweep ──────────────────────────────────────────────────────
const CASE = U(1);     // timer ran out, case still open
const PLAIN = U(2);    // timer ran out, no case: released as before
const DECIDED = U(3);  // timer ran out, case dismissed earlier: released
await addUser(CASE, "temp_banned", "now() - interval '1 minute'");
await addUser(PLAIN, "temp_banned", "now() - interval '1 minute'");
await addUser(DECIDED, "temp_banned", "now() - interval '1 minute'");
await db.exec(`
INSERT INTO public.user_violations (user_id, violation_type, action_taken, created_at) VALUES
  ('${CASE}', 'off_platform', 'pending_ban_review', now() - interval '7 days'),
  ('${DECIDED}', 'off_platform', 'review_dismissed', now() - interval '7 days');
`);

const caseEnd0 = (await prof(CASE)).auto_suspended_until;
const due = async (u) => (await db.query(`SELECT review_due_at FROM public.user_violations WHERE user_id = $1 AND action_taken = 'pending_ban_review'`, [u])).rows[0]?.review_due_at ?? null;
const n1 = (await db.query(`SELECT public.sweep_expired_auto_bans() AS n`)).rows[0].n;
const c1 = await prof(CASE);
check("FTU-1633 an open case keeps the restriction on (still temp_banned, end moved into the future)",
  c1.ban_status === "temp_banned" && c1.auto_suspended_until && new Date(c1.auto_suspended_until) > new Date(), JSON.stringify(c1));
check("FTU-1633 an open case never hears 'open again'",
  !(await notes(CASE)).some((r) => /open again/i.test(r.title)), JSON.stringify(await notes(CASE)));
const held = (await notes(CASE)).filter((r) => r.title === "Your pause is still on");
check("FTU-1633 ... it hears once that the pause is still on", held.length === 1 && held[0].link === "/account-banned", JSON.stringify(held));
check("control: no case, released and told as before",
  (await prof(PLAIN)).ban_status === "active" && (await notes(PLAIN)).some((r) => r.title === "Your account is open again"));
check("control: a dismissed (closed) case is released as before", (await prof(DECIDED)).ban_status === "active");
check("the sweep counts only the released accounts", n1 === 2, `returned ${n1}`);
check("no cron defect logged", (await db.query(`SELECT count(*)::int AS n FROM public.cron_defects`)).rows[0].n === 0);

check("FTU-1633 the sweep records the case's original end once (admin reads 'Past due since', not the moving date)",
  (await due(CASE))?.getTime() === new Date(caseEnd0).getTime(), `review_due_at ${await due(CASE)} vs original ${caseEnd0}`);

// Next day: the held end runs out again. Still held, still one notice.
await db.exec(`UPDATE public.profiles SET auto_suspended_until = now() - interval '1 minute' WHERE user_id = '${CASE}'`);
await db.query(`SELECT public.sweep_expired_auto_bans()`);
check("FTU-1633 a second run holds again without a second notice",
  (await prof(CASE)).ban_status === "temp_banned" && (await notes(CASE)).length === 1, JSON.stringify(await notes(CASE)));
check("FTU-1633 a second run keeps the ORIGINAL end on the case (it never moves)",
  (await due(CASE))?.getTime() === new Date(caseEnd0).getTime(), `review_due_at ${await due(CASE)}`);

// my_ban_review_is_open(): the member's own case only, a plain boolean.
const reviewOpenAs = async (uid) => {
  if (!hasReviewOpenFn) return null;
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);
  return (await db.query(`SELECT public.my_ban_review_is_open() AS v`)).rows[0].v;
};
check("FTU-1633 my_ban_review_is_open() is true for a member whose case is open", (await reviewOpenAs(CASE)) === true);
check("FTU-1633 ... false for a member with no case", (await reviewOpenAs(PLAIN)) === false);
check("FTU-1633 ... false for a closed (dismissed) case", (await reviewOpenAs(DECIDED)) === false);
check("FTU-1633 ... false (not NULL) with no signed-in user", (await reviewOpenAs(null)) === false);
await db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);

// ── FTU-1636: admin_apply_account_action ─────────────────────────────────────
const call = async (u, action, untilSql = "NULL") => {
  try {
    const r = await db.query(`SELECT public.admin_apply_account_action('${u}', '${ADMIN}', '${action}', 'Spam', ${untilSql}, true) AS v`);
    return { ok: true, v: r.rows[0].v };
  } catch (e) { return { ok: false, err: e.message }; }
};
const strikes = async (u) => (await db.query(`SELECT count(*)::int AS n FROM public.user_violations WHERE user_id = $1`, [u])).rows[0].n;
const WEEK = "now() + interval '7 days'";
let k = 10;
for (const st of ["banned", "temp_banned", "permanently_banned"]) {
  for (const action of ["warning", "formal_warning", "final_warning", "suspension"]) {
    const u = U(k++);
    await addUser(u, st, st === "temp_banned" ? "now() + interval '3 days'" : "NULL");
    const r = await call(u, action, action === "suspension" ? WEEK : "NULL");
    check(`FTU-1636 ${action} on a ${st} account is refused (already_banned) and writes nothing`,
      !r.ok && /already_banned/.test(r.err) && (await prof(u)).ban_status === st && (await strikes(u)) === 0,
      r.ok ? JSON.stringify(r.v) : r.err);
  }
}
{
  const u = U(k++);
  await addUser(u, "permanently_banned");
  const r = await call(u, "temporary", WEEK);
  check("FTU-1636 a temporary ban never shortens a permanent one (already_banned)",
    !r.ok && /already_banned/.test(r.err) && (await prof(u)).ban_status === "permanently_banned", r.ok ? JSON.stringify(r.v) : r.err);
}
{
  const u = U(k++);
  await addUser(u, "active");
  const r = await call(u, "warning");
  check("control: a warning on an account in good standing still applies", r.ok && (await prof(u)).ban_status === "final_warning", r.err ?? "");
  const u2 = U(k++);
  await addUser(u2, "temp_banned", "now() + interval '3 days'");
  const r2 = await call(u2, "permanent");
  check("control: a permanent ban on a temp-banned account still applies", r2.ok && (await prof(u2)).ban_status === "permanently_banned", r2.err ?? "");
  const u3 = U(k++);
  await addUser(u3, "temp_banned", "now() + interval '3 days'");
  const r3 = await call(u3, "temporary", "now() + interval '30 days'");
  check("control: a longer temporary ban on a temp-banned account still applies", r3.ok && (await prof(u3)).ban_status === "temp_banned", r3.err ?? "");
}

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
