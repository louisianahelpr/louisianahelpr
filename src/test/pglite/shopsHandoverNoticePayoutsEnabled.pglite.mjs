#!/usr/bin/env node
/**
 * PGlite proof for 20261217012951_shops_handover_notice_needs_payouts_enabled.sql (SHO-071, Shops deep audit 12-03).
 * The shop's handover notice says "$X is on its way to your payout account" only when Stripe says the account can be
 * paid (profiles.stripe_payouts_enabled); an account id alone (setup unfinished, or refused) gets the setup words and
 * the payout setup link. Nothing about the money changes (the payout row is the same).
 *
 *   node src/test/pglite/shopsHandoverNoticePayoutsEnabled.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsHandoverNoticePayoutsEnabled.pglite.mjs # RED: the body before it
 *
 * Stubbed, and said so: tables cut to the columns read; no debt, no setup fee; declutter_notify records title,
 * message and link; pickup orders only (the Helpr task block is not reached).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261217012951_shops_handover_notice_needs_payouts_enabled.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a0c-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), READY = U(2), UNFINISHED = U(3), NONE = U(4);
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, status text NOT NULL,
  captured_at timestamptz, close_reason text, closed_at timestamptz, handed_over_at timestamptz, ready_date date,
  handover_mode text NOT NULL DEFAULT 'in_person', fulfillment text NOT NULL DEFAULT 'pickup', helpr_unfilled_at timestamptz,
  items_cents integer NOT NULL DEFAULT 5000, delivery_cents integer NOT NULL DEFAULT 0, is_digital boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, confirmed_at timestamptz, confirmed_how text, problem_at timestamptz);
CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, items_cents integer, debt_cents integer,
  amount_cents integer, status text, next_attempt_at timestamptz);
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_kind text, source_id uuid, status text,
  delivered_at timestamptz, stuck_stage text);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, stripe_account_id text, stripe_payouts_enabled boolean NOT NULL DEFAULT false,
  onboarding_fee_paid boolean DEFAULT true);
CREATE TABLE public.notices (user_id uuid, title text, message text, link text);
CREATE FUNCTION public.shop_order_is_service(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.declutter_consume_fee_debt(uuid, text, integer) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.declutter_setup_fee_from_payout_cents(uuid) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.setup_fee_other_payout_first(uuid, uuid, integer) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.setup_fee_later_words(integer) RETURNS text LANGUAGE sql AS \$f\$ SELECT '' \$f\$;
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  \$f\$ INSERT INTO public.notices VALUES (u, ti, m, l) \$f\$;
INSERT INTO public.profiles (user_id, stripe_account_id, stripe_payouts_enabled) VALUES
  ('${BUYER}', NULL, false), ('${READY}', 'acct_ready', true), ('${UNFINISHED}', 'acct_unfinished', false), ('${NONE}', NULL, false);
`);
if (skip) {
  await db.exec(fnFrom("20261203155644_shops_helpr_delivery_pays_the_helpr.sql", "shop_complete_handover"));
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const q = async (s) => (await db.query(s)).rows;
const finish = async (seller) => {
  const id = (await q(`INSERT INTO public.shop_orders (buyer_id, seller_id, status, captured_at, ready_date)
    VALUES ('${BUYER}', '${seller}', 'accepted', now(), current_date - 1) RETURNING id`))[0].id;
  await q(`SELECT public.shop_complete_handover('${id}', 'buyer')`);
  const n = (await q(`SELECT message, link FROM public.notices WHERE user_id = '${seller}' ORDER BY ctid DESC LIMIT 1`))[0] ?? {};
  const p = (await q(`SELECT amount_cents, status FROM public.shop_payouts WHERE order_id = '${id}'`))[0] ?? {};
  return { ...n, ...p };
};
try {
  const r = await finish(READY);
  check(r.message === "$50.00 is on its way to your payout account." && r.link === "/shops/dashboard",
    "payouts enabled: on its way, to the dashboard", JSON.stringify(r));
  const u = await finish(UNFINISHED);
  check(u.message === "Set up payouts to get your $50.00. We send it as soon as you do." && u.link === "/profile?tab=payment",
    "SHO-071: an account id without payouts enabled is told to set up, linked to the payout screen", JSON.stringify(u));
  const z = await finish(NONE);
  check(z.message === "Set up payouts to get your $50.00. We send it as soon as you do." && z.link === "/profile?tab=payment",
    "no account at all: the same setup words and link (no 'in Settings')", JSON.stringify(z));
  check(r.amount_cents === 5000 && u.amount_cents === 5000 && u.status === "pending" && z.status === "pending",
    "the payout rows are the same either way (words only)", JSON.stringify([r, u, z]));
} catch (err) { check(false, `threw: ${err.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
