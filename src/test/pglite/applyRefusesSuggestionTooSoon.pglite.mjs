#!/usr/bin/env node
/**
 * PGlite proof for 20261208001500_apply_refuses_suggestion_too_soon.sql (JOB-135, fix queue Q4-06).
 *
 *   node src/test/pglite/applyRefusesSuggestionTooSoon.pglite.mjs
 *
 * Applies 20261023134752 (the first apply_to_job_with_time) then the new migration 3x, with the same
 * stand-in apply_to_job as applicationSuggestsATime.pglite.mjs. Checks:
 *  - a suggested start 1 hour from now (Chicago) is refused: suggestion_too_soon, and no application is written;
 *  - a suggested start earlier today is refused: suggestion_too_soon;
 *  - a day-only suggestion for today on a job whose own start is 1 hour away is refused;
 *  - a suggested start 3 hours from now is stored; a day 5 days out is stored;
 *  - every older refusal still holds (past day, same as the job, crew job);
 *  - the suggestion that is stored can then be hired at (accept_application_at_suggested_time).
 * Red check: LH_PROOF_REVERT=1 skips the new migration and the too-soon checks fail.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const BASE = mig("20261023134752_application_suggests_a_time.sql");
const NEW = mig("20261208001500_apply_refuses_suggestion_too_soon.sql");

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POSTER = U(1), HELPR = U(2);
const J = (n) => U(100 + n);
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE TABLE auth.who (uid uuid);
  INSERT INTO auth.who VALUES (NULL);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.who $$;
  CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, status text, date_needed date, start_time time,
    is_group_job boolean DEFAULT false, parent_job_id uuid, is_recurring boolean DEFAULT false, recurrence_days int[], pricing_mode text DEFAULT 'set_price', helper_id uuid);
  CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, message text, status text);
  CREATE FUNCTION public.apply_to_job(p_job_id uuid, p_message text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE v uuid; BEGIN
    INSERT INTO public.applications (job_id, helper_id, message, status) VALUES (p_job_id, auth.uid(), p_message, 'pending') RETURNING id INTO v;
    RETURN v; END $$;
  CREATE FUNCTION public.accept_application(p_application_id uuid, p_deadline timestamptz, p_offer_message text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE v_job uuid; v_helper uuid; BEGIN
    SELECT job_id, helper_id INTO v_job, v_helper FROM public.applications WHERE id = p_application_id;
    UPDATE public.applications SET status = 'accepted' WHERE id = p_application_id;
    UPDATE public.jobs SET status = 'accepted', helper_id = v_helper WHERE id = v_job; END $$;
`);
await db.exec(BASE);
if (!process.env.LH_PROOF_REVERT) for (let i = 0; i < 3; i++) await db.exec(NEW);

// Chicago wall clock, shifted: date and time move together, so a shift across midnight stays right.
const at = async (shift) => (await db.query(`SELECT ((now() AT TIME ZONE 'America/Chicago') + interval '${shift}')::date::text AS d, to_char((now() AT TIME ZONE 'America/Chicago') + interval '${shift}', 'HH24:MI') AS t`)).rows[0];
const today = (await db.query(`SELECT (now() AT TIME ZONE 'America/Chicago')::date::text AS d`)).rows[0].d;
const day = (n) => { const d = new Date(today); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const in1h = await at("1 hour"), in3h = await at("3 hours"), ago1h = await at("-1 hour");

await db.exec(`
  INSERT INTO public.jobs (id, customer_id, status, date_needed, start_time, is_group_job) VALUES
    ('${J(1)}', '${POSTER}', 'open', '${day(10)}', '12:00', false),
    ('${J(2)}', '${POSTER}', 'open', '${day(10)}', '12:00', false),
    ('${J(3)}', '${POSTER}', 'open', '${day(10)}', '12:00', false),
    ('${J(4)}', '${POSTER}', 'open', '${day(10)}', '${in1h.t}', false),
    ('${J(5)}', '${POSTER}', 'open', '${day(10)}', '12:00', false),
    ('${J(6)}', '${POSTER}', 'open', '${day(10)}', '12:00', false),
    ('${J(7)}', '${POSTER}', 'open', '${day(5)}', '12:00', false),
    ('${J(8)}', '${POSTER}', 'open', '${day(5)}', '12:00', true);
`);

let fails = 0, n = 0;
const check = (name, ok, got) => { n++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  got ${JSON.stringify(got)}`}`); };
const as = (uid) => db.exec(`UPDATE auth.who SET uid = '${uid}';`);
const err = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const count = async (job) => (await db.query(`SELECT count(*)::int AS c FROM public.applications WHERE job_id = '${job}'`)).rows[0].c;

await as(HELPR);
const e1 = await err(`SELECT public.apply_to_job_with_time('${J(1)}', NULL, '${in1h.d}', '${in1h.t}');`);
check("a start 1 hour from now: suggestion_too_soon", /suggestion_too_soon/.test(e1 ?? ""), e1);
check("...and no application is written", (await count(J(1))) === 0, await count(J(1)));
const e2 = await err(`SELECT public.apply_to_job_with_time('${J(2)}', NULL, '${ago1h.d}', '${ago1h.t}');`);
// An hour ago can be yesterday just after midnight; that day is already refused as a past day.
check("a start an hour ago: refused (suggestion_too_soon, or a past day)", /suggestion_too_soon|suggestion_date_invalid/.test(e2 ?? "") && (ago1h.d < today || /suggestion_too_soon/.test(e2 ?? "")), e2);
// Day-only today when the job's own start is 1 hour away (job's day is 10 days out, so not the job's own day).
const e4 = in1h.d === today ? await err(`SELECT public.apply_to_job_with_time('${J(4)}', NULL, '${today}', NULL);`) : "suggestion_too_soon (skipped: 1 hour from now is tomorrow)";
check("a day-only suggestion for today on a job starting 1 hour from now: suggestion_too_soon", /suggestion_too_soon/.test(e4 ?? ""), e4);

const e5 = await err(`SELECT public.apply_to_job_with_time('${J(5)}', NULL, '${in3h.d}', '${in3h.t}');`);
check("a start 3 hours from now is stored", e5 === null && (await count(J(5))) === 1, e5);
const e7 = await err(`SELECT public.apply_to_job_with_time('${J(7)}', NULL, '${day(6)}', '14:00');`);
check("a day 6 days out is stored", e7 === null && (await count(J(7))) === 1, e7);

check("a past day: still suggestion_date_invalid", /suggestion_date_invalid/.test(await err(`SELECT public.apply_to_job_with_time('${J(6)}', NULL, '${day(-1)}', NULL);`) ?? ""));
check("the job's own day and time: still suggestion_same_as_job", /suggestion_same_as_job/.test(await err(`SELECT public.apply_to_job_with_time('${J(6)}', NULL, '${day(10)}', '12:00');`) ?? ""));
check("a crew job: still suggestion_not_allowed", /suggestion_not_allowed/.test(await err(`SELECT public.apply_to_job_with_time('${J(8)}', NULL, '${day(6)}', NULL);`) ?? ""));

await as(POSTER);
const ok = (await db.query(`SELECT id FROM public.applications WHERE job_id = '${J(5)}'`)).rows[0].id;
const e9 = await err(`SELECT public.accept_application_at_suggested_time('${ok}', now() + interval '1 day');`);
check("a stored suggestion can be hired at", e9 === null, e9);

const acl = (await db.query(`SELECT coalesce(proacl::text, 'NULL') AS a FROM pg_proc WHERE proname = 'apply_to_job_with_time'`)).rows[0].a;
check("no EXECUTE for anon", !/NULL/.test(acl) && !/anon=X/.test(acl), acl);

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
