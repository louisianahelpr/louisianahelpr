#!/usr/bin/env node
/**
 * PGlite proof for 20261215235305_payout_hold_deny_tell_the_helpr (FTU-1634).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/payoutHoldDenyTellsHelpr.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/payoutHoldDenyTellsHelpr.pglite.mjs   # RED: the live definitions
 *
 * Fixture: payout_holds as created by 20261004162921, a minimal notifications table (the columns the insert names),
 * admin_audit_log, has_role and auth.uid(). The LIVE definitions (admin_set_payout_hold from 20261004162921,
 * admin_deny_payout_hold from 20261103103000) are applied first, then the new migration (twice: replay-safe).
 * Checks: an admin hold sends the Helpr one notice without the internal reason; a deny sends one notice carrying
 * the admin's reason; a non-admin's call is refused and sends nothing; a system hold (a direct insert, as the ban
 * review and Declutter checks write) still sends nothing.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const cut = (sql, name) => {
  const i = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  return sql.slice(i, sql.indexOf("$fn$;", i) + 5);
};
const MODE = process.env.NEW_MIGRATION ?? "";

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const HELPER = "bbbbbbbb-0000-4000-8000-000000000002";
const OTHER = "cccccccc-0000-4000-8000-000000000003";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
INSERT INTO auth.users (id) VALUES ('${ADMIN}'), ('${HELPER}'), ('${OTHER}');
CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.payout_holds (
  helper_id     uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  reason        text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  held_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  held_at       timestamptz NOT NULL DEFAULT now(),
  denied_reason text CHECK (denied_reason IS NULL OR length(btrim(denied_reason)) BETWEEN 1 AND 1000),
  denied_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  denied_at     timestamptz,
  CONSTRAINT payout_holds_denial_whole CHECK ((denied_at IS NULL) = (denied_reason IS NULL))
);
CREATE TABLE public.admin_audit_log (id bigserial PRIMARY KEY, admin_id uuid, action text, target_id text, target_type text, details jsonb);
CREATE TABLE public.notifications (id bigserial PRIMARY KEY, user_id uuid NOT NULL, title text NOT NULL, message text NOT NULL, type text NOT NULL, link text, job_id uuid, created_at timestamptz DEFAULT now());
`);
await db.exec(cut(mig("20261004162921_payout_holds_server_side.sql"), "admin_set_payout_hold"));
await db.exec(cut(mig("20261103103000_refund_mode_rent_waive_payout_deny_repair_cancel_not_found_is_404.sql"), "admin_deny_payout_hold"));
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the LIVE definitions (expect FAILs)`);
else {
  const NEW = mig("20261215235305_payout_hold_deny_tell_the_helpr.sql");
  await db.exec(NEW);
  await db.exec(NEW);
}

const as = async (uid, sql) => {
  await db.exec(`SELECT set_config('request.uid', '${uid}', false)`);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { error: e.message }; }
};
const notes = async (uid) => (await db.query(`SELECT title, message, link FROM public.notifications WHERE user_id = '${uid}' ORDER BY id`)).rows;

// A non-admin's hold is refused and tells no one.
const refused = await as(OTHER, `SELECT public.admin_set_payout_hold('${HELPER}', 'x')`);
check("a non-admin cannot hold a payout", !!refused.error, refused.error ?? "");
check("a refused hold sends nothing", (await notes(HELPER)).length === 0);

// Admin hold: one notice, without the internal reason.
const held = await as(ADMIN, `SELECT public.admin_set_payout_hold('${HELPER}', 'INTERNAL: card matches banned account')`);
check("the admin hold succeeds", !held.error, held.error ?? "");
let n = await notes(HELPER);
check("the hold sends the Helpr one notice", n.length === 1, JSON.stringify(n));
check("the hold notice says the payouts are on hold", /on hold/.test(n[0]?.title ?? ""), n[0]?.title);
check("the hold notice leaves out the internal reason", !/INTERNAL|banned/.test(n[0]?.message ?? ""), n[0]?.message);
check("the hold notice opens Support", n[0]?.link === "/support", n[0]?.link);

// Admin deny: one more notice, carrying the reason.
const denied = await as(ADMIN, `SELECT public.admin_deny_payout_hold('${HELPER}', 'The item you sold was reported stolen')`);
check("the admin deny succeeds", !denied.error, denied.error ?? "");
n = await notes(HELPER);
check("the deny sends the Helpr one more notice", n.length === 2, String(n.length));
check("the deny notice gives the admin's reason", (n[1]?.message ?? "").includes("Why: The item you sold was reported stolen."), n[1]?.message);

// A system hold (direct write) still sends nothing.
await db.exec(`INSERT INTO public.payout_holds (helper_id, reason, held_by, held_at) VALUES ('${OTHER}', 'system check', NULL, now())`);
check("a system hold sends nothing", (await notes(OTHER)).length === 0);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
