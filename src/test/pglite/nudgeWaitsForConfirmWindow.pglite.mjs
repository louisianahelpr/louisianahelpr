#!/usr/bin/env node
/**
 * PGlite proof for 20261217110250_nudge_waits_for_the_confirm_window (JOB-247).
 *
 *   node src/test/pglite/nudgeWaitsForConfirmWindow.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/nudgeWaitsForConfirmWindow.pglite.mjs # RED (20261205180016's body)
 *
 *   W1 a job 5 days out: 'not_open', no notice written
 *   W2 a job tomorrow (the window opened at midnight Central): 'sent', one notice
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const cutFn = (file, name) => {
  const sql = mig(file);
  const m = [...sql.matchAll(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`, "g"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const start = m.index + open.index + open[0].length;
  return sql.slice(m.index, sql.indexOf(open[1], start) + open[1].length) + ";";
};
const skip = process.env.NEW_MIGRATION === "skip";
const P = "00000000-0000-0000-0000-00000000000a", H = "00000000-0000-0000-0000-00000000000b";
const FAR = "00000000-0000-0000-0000-0000000000f1", SOON = "00000000-0000-0000-0000-0000000000f2";

const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
create table public.jobs (id uuid primary key, customer_id uuid, helper_id uuid, title text, status text, date_needed date, start_time time,
  helper_confirmed_at timestamptz, helper_dayof_confirmed_at timestamptz, poster_confirmed_at timestamptz);
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text, message text, type text, link text,
  job_id uuid, created_at timestamptz default now());
create table public.profiles (user_id uuid primary key, full_name text);
insert into public.profiles values ('${P}', 'Sam T');
create function public.member_display_name(n text, f text) returns text language sql immutable as $$ select coalesce(n, f) $$;
create function public.is_caller_banned() returns boolean language sql as $$ select false $$;
insert into public.jobs values
  ('${FAR}', '${P}', '${H}', 'Far job', 'accepted', ((now() AT TIME ZONE 'America/Chicago')::date + 5), '09:00', now(), null, null),
  ('${SOON}', '${P}', '${H}', 'Soon job', 'accepted', ((now() AT TIME ZONE 'America/Chicago')::date + 1), '23:00', now(), null, null);
`);
if (skip) await db.exec(cutFn("20261205180016_confirm_repost_keeps_no_strike_line.sql", "nudge_confirm"));
else for (let i = 0; i < 3; i++) await db.exec(mig("20261217110250_nudge_waits_for_the_confirm_window.sql"));
await db.exec(`select set_config('test.uid', '${P}', false)`);

let fail = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  got ${JSON.stringify(got)}`}`); if (!ok) fail++; };
const nudge = async (j) => (await db.query(`select public.nudge_confirm('${j}') as r`)).rows[0].r;
const count = async (j) => (await db.query(`select count(*)::int as n from public.notifications where job_id = '${j}'`)).rows[0].n;

const far = await nudge(FAR);
check("W1 five days out: not_open, nothing written", far === "not_open" && (await count(FAR)) === 0, { far, n: await count(FAR) });
const soon = await nudge(SOON);
check("W2 tomorrow: sent", soon === "sent" && (await count(SOON)) === 1, { soon, n: await count(SOON) });

console.log(fail ? `\n${fail} FAIL` : "\nALL PASS");
process.exit(fail ? 1 : 0);
