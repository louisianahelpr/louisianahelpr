#!/usr/bin/env node
/**
 * PGlite proof for 20261229051030_enum_words_that_exist.sql (W-SEEN): four functions named a word their enum lacks,
 * so every call failed. The enums here are prod's own, read from types.ts, never made up: the older proofs' made-up
 * 'withdrawn' is what hid two of the four.
 *
 *   node src/test/pglite/enumWordsThatExist.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/enumWordsThatExist.pglite.mjs  # RED
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const root = new URL("../../../", import.meta.url).pathname;
const dir = `${root}supabase/migrations/`;
const MIG = "20261229051030_enum_words_that_exist.sql";
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const skip = process.env.NEW_MIGRATION === "skip";

const types = readFileSync(`${root}src/integrations/supabase/types.ts`, "utf8");
const words = (name) => {
  const at = types.indexOf(`      ${name}:`, types.indexOf("    Enums: {", types.indexOf("  public: {")));
  return [...types.slice(at, types.slice(at + 8).search(/\n {6}\w+:|\n {4}\}/) + at + 8).matchAll(/"([^"]+)"/g)].map((m) => `'${m[1]}'`).join(",");
};
/** The newest CREATE of a function before this migration. */
const before = (name) => {
  for (const f of files.filter((x) => x < MIG).reverse()) {
    const sql = readFileSync(dir + f, "utf8");
    const at = sql.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (at < 0) continue;
    const tag = /AS\s+(\$\w*\$)/i.exec(sql.slice(at))[1];
    const open = sql.indexOf(tag, at);
    return `${sql.slice(at, sql.indexOf(tag, open + tag.length) + tag.length)};`;
  }
  throw new Error(`no ${name}`);
};

const [P, H, X, Z] = [1, 2, 3, 4].map((n) => `${String(n).repeat(8)}-1111-1111-1111-111111111111`);
const J = "aaaaaaaa-0000-0000-0000-000000000001";
const S = "aaaaaaaa-0000-0000-0000-000000000002";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.application_status AS ENUM (${words("application_status")});
CREATE TYPE public.job_status AS ENUM (${words("job_status")});
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid, recurring_helper_id uuid, budget numeric default 50,
  status public.job_status default 'open', recurrence_days int[], recurrence_weeks int, parent_job_id uuid, date_needed date, series_ended_on date,
  series_split_ok boolean, is_group_job boolean default false, cancellation_reason text, is_seed boolean default false, is_auto_created boolean default false, updated_at timestamptz default now());
CREATE TABLE public.applications (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid,
  status public.application_status default 'pending', poster_viewed_at timestamptz, created_at timestamptz default now());
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, job_id uuid, title text, message text, type text, link text, created_at timestamptz default now());
CREATE TABLE public.profiles (user_id uuid, full_name text, ban_status text, auto_suspended_until timestamptz);
CREATE TABLE public.series_visit_holds (parent_job_id uuid, visit_date date);
CREATE TABLE public.recurring_visit_releases (parent_job_id uuid, visit_date date);
CREATE TABLE public.series_date_offers (parent_job_id uuid, helper_id uuid, offered_at timestamptz default now(), primary key (parent_job_id, helper_id));
CREATE TABLE public.bell (kind text);
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.member_display_name(text, text) RETURNS text LANGUAGE sql AS $$ SELECT $1 $$;
CREATE FUNCTION public.series_visit_dates(d date, days int[], weeks int) RETURNS SETOF date LANGUAGE sql AS $$ SELECT d + 7 * g FROM generate_series(0, weeks) g $$;
CREATE FUNCTION public.admin_activity_name(uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'x'::text $$;
CREATE FUNCTION public.admin_activity_money(integer) RETURNS text LANGUAGE sql AS $$ SELECT '$1'::text $$;
CREATE FUNCTION public.admin_activity_notice(uuid, uuid, k text, text, text, text, text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.bell VALUES (k) $$;
${["mark_applications_viewed", "offer_series_dates", "series_offer_candidates", "admin_activity_on_job"].map(before).join("\n")}
CREATE TRIGGER bell AFTER INSERT OR UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.admin_activity_on_job();
`);
if (!skip) for (let i = 1; i <= 3; i++) { await db.exec(readFileSync(dir + MIG, "utf8")); console.log("apply", i, "ok"); }

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
const as = async (who, sql) => {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [who]);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { err: e.message, rows: [] }; }
};
await db.exec(`
INSERT INTO profiles VALUES ('${P}','Pat'),('${H}','Hal'),('${X}','Xan'),('${Z}','Zed');
INSERT INTO jobs (id, title, customer_id) VALUES ('${J}', 'Mow', '${P}');
INSERT INTO applications (job_id, helper_id, status) VALUES ('${J}', '${H}', 'pending'), ('${J}', '${X}', 'rejected');
INSERT INTO jobs (id, title, customer_id, helper_id, recurring_helper_id, status, recurrence_days, recurrence_weeks, date_needed, series_split_ok)
  VALUES ('${S}', 'Walks', '${P}', '${H}', '${H}', 'accepted', '{1}', 3, current_date + 2, true);
INSERT INTO applications (job_id, helper_id, status) VALUES ('${S}', '${H}', 'accepted'), ('${S}', '${X}', 'rejected');
`);

let r = await as(H, `SELECT mark_applications_viewed('${J}')`);
const seen = async () => (await db.query(`SELECT helper_id FROM applications WHERE poster_viewed_at IS NOT NULL`)).rows.map((x) => x.helper_id);
check("someone else opening the list marks nothing", (await seen()).length === 0, await seen());
r = await as(P, `SELECT mark_applications_viewed('${J}')`);
check("the poster opening it marks the waiting application seen", !r.err && (await seen()).join() === H, r.err ?? (await seen()));

r = await as(P, `SELECT * FROM series_offer_candidates('${S}')`);
check("the people to offer dates to load: the turned-down applicant", r.rows.length === 1 && Object.values(r.rows[0])[0] === X, r.err ?? r.rows);
r = await as(P, `SELECT offer_series_dates('${S}', '${X}') v`);
check("the dates can be offered to them", r.rows[0]?.v.open_dates === 3, r.err ?? r.rows);
await as(P, `SELECT offer_series_dates('${S}', '${X}') v`);
const rings = async () => (await db.query("SELECT count(*)::int n FROM notifications WHERE title = 'Visit dates offered to you'")).rows[0].n;
check("a second tap the same day rings them once", (await rings()) === 1, await rings());
await db.exec("UPDATE notifications SET created_at = now() - interval '2 days'");
await as(P, `SELECT offer_series_dates('${S}', '${X}') v`);
check("another day rings again", (await rings()) === 2, await rings());
r = await as(P, `SELECT offer_series_dates('${S}', '${Z}') v`);
check("not to someone with no application (never applied, or withdrew)", /not_an_applicant/.test(r.err ?? ""), r);
r = await as(X, `SELECT offer_series_dates('${S}', '${X}') v`);
check("not by anyone but the poster", /not_authorized/.test(r.err ?? ""), r);

await db.exec(`DELETE FROM bell; UPDATE jobs SET status = 'accepted', helper_id = '${H}' WHERE id = '${J}'; UPDATE jobs SET status = 'completed' WHERE id = '${J}'; UPDATE jobs SET status = 'cancelled' WHERE id = '${S}';`);
const bell = (await db.query("SELECT kind FROM bell")).rows.map((x) => x.kind).join();
check("the admin bell rings for an offer, a finish and a cancel", bell === "job_offer,job_done,job_cancelled", bell);
await db.exec(`DELETE FROM bell; INSERT INTO jobs (id, title, customer_id) VALUES ('aaaaaaaa-0000-0000-0000-000000000003', 'Old', '${P}'); DELETE FROM bell; UPDATE jobs SET status = 'cancelled', cancellation_reason = 'Job listing expired: no Helpr hired' WHERE title = 'Old';`);
check("not for a listing that expired on its own", (await db.query("SELECT 1 FROM bell")).rows.length === 0);
const acl = (await db.query(`SELECT proname, has_function_privilege('anon', oid, 'EXECUTE') a, has_function_privilege('authenticated', oid, 'EXECUTE') u FROM pg_proc WHERE proname IN ('mark_applications_viewed','offer_series_dates','series_offer_candidates','admin_activity_on_job') ORDER BY 1`)).rows;
check("signed-out callers run none; members run the three they need", acl.every((x) => !x.a && x.u === (x.proname !== "admin_activity_on_job")), acl);
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
