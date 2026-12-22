#!/usr/bin/env node
/**
 * FTU-1437 proof for 20261221210701_payout_reminders_wait_while_stripe_checks, applied three times as written.
 *
 * Run:  node src/test/pglite/payoutRemindersWaitWhileChecking.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/payoutRemindersWaitWhileChecking.pglite.mjs # RED: 20261031220849's body
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(`${MIG}20261221210701_payout_reminders_wait_while_stripe_checks.sql`, "utf8");
const OLD = readFileSync(`${MIG}20261031220849_id_check_asked_when_hired_restated.sql`, "utf8");
const skip = process.env.NEW_MIGRATION === "skip";

function cut(sql, name) {
  const at = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(at));
  const close = sql.indexOf(open[1], at + open.index + open[0].length);
  return sql.slice(at, sql.indexOf(";", close) + 1);
}
let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, helper_id uuid, status text NOT NULL, payment_status text, accepted_at timestamptz);
  CREATE TABLE public.group_job_helpers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid NOT NULL, helper_id uuid NOT NULL, joined_at timestamptz);
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, stripe_account_id text, stripe_payouts_enabled boolean, is_seed boolean, needs_id boolean);
  CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);
  CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, remind_payout_followups boolean);
  CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text, updated_at timestamptz);
  CREATE TABLE public.payout_setup_reminders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), helper_id uuid NOT NULL,
    reminder_key text NOT NULL, reminder_stage text NOT NULL, job_id uuid, claimed_at timestamptz NOT NULL DEFAULT now(), UNIQUE (helper_id, reminder_key));
  CREATE FUNCTION public.feature_enabled_for_user(text, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.payout_waits_on_identity(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT COALESCE((SELECT needs_id FROM public.profiles WHERE user_id = $1), false) $$;
  INSERT INTO public.feature_switches VALUES ('payout_after_hire', 'everyone', now() - interval '40 hours'), ('payout_setup', 'everyone', now() - interval '40 hours');
`);
if (skip) {
  await db.exec("ALTER TABLE public.profiles ADD COLUMN stripe_payout_checking_at timestamptz;");
  await db.exec(cut(OLD, "claim_payout_setup_reminders"));
} else for (let i = 0; i < 3; i++) await db.exec(NEW);

const u = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const cases = [
  // [id, account, payouts_enabled, needs_id, checking stamp, reminded?, words]
  [1, null, null, false, "NULL", true, "no account yet: reminded"],
  [2, "acct_2", false, false, "NULL", true, "account started, Stripe still needs something (no stamp): reminded"],
  [3, "acct_3", false, false, "now() - interval '1 hour'", false, "Stripe is checking the bank: not reminded to set up payouts"],
  [4, "acct_4", false, false, "now() - interval '73 hours'", true, "a stamp over 72 hours old (a missed Stripe update): reminded again"],
  [5, "acct_5", false, true, "now() - interval '1 hour'", true, "Stripe is checking, but the ID check is still owed: reminded (the ID words)"],
  [6, "acct_6", true, false, "NULL", false, "payouts on: never"],
  [7, null, null, false, "now()", true, "a stamp left behind with no account counts for nothing: reminded"],
];
for (const [n, acct, on, id, at] of cases) {
  await db.exec(`INSERT INTO public.profiles (user_id, stripe_account_id, stripe_payouts_enabled, is_seed, needs_id, stripe_payout_checking_at)
    VALUES ('${u(n)}', ${acct ? `'${acct}'` : "NULL"}, ${on}, false, ${id}, ${at});
    INSERT INTO public.jobs VALUES ('${u(100 + n)}', 'Hire ${n}', '${u(n)}', 'accepted', 'escrow', now() - interval '2 hours');`);
}
const rows = (await db.query("SELECT helper_id, stage FROM public.claim_payout_setup_reminders(100)")).rows;
for (const [n, , , , , want, words] of cases) check(words, rows.some((r) => r.helper_id === u(n)) === want, JSON.stringify(rows.filter((r) => r.helper_id === u(n)).map((r) => r.stage)));

if (!skip) {
  const locked = (await db.query("SELECT public.profiles_locked_update_columns() AS c")).rows[0].c;
  check("a member cannot write the stamp", locked.includes("stripe_payout_checking_at"));
  const prev = readFileSync(`${MIG}20261209120000_idv_failure_code.sql`, "utf8");
  await db.exec(cut(prev, "profiles_locked_update_columns"));
  const before = (await db.query("SELECT public.profiles_locked_update_columns() AS c")).rows[0].c;
  check("every column locked before is still locked", before.length > 10 && before.every((c) => locked.includes(c)), `${before.length} -> ${locked.length}`);
}
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
