#!/usr/bin/env node
/**
 * PGlite proof for 20261212140500_declutter_card_saved_opens_buying (DEC-483): the "Card saved" notice opens the
 * Buying tab ('/declutter?tab=buying'), not Browse ('/declutter'). Its words, the card row, the wallet claim and the
 * grants are unchanged.
 *
 *   node src/test/pglite/dec483CardSavedOpensBuying.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/dec483CardSavedOpensBuying.pglite.mjs   # RED: the link is bare /declutter
 *
 * Applies the one-wallet slice and the prior definition (20261204083605) once, then the new migration 3 times
 * (replay safety). pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const BASE = join(REPO, "supabase/migrations/20261018090700_one_wallet_stripe_customers.sql");
const PRIOR = join(REPO, "supabase/migrations/20261204083605_declutter_card_saved_notice_no_automatic_charges.sql");
const MIGRATION = process.env.MIGRATION_PATH ?? join(REPO, "supabase/migrations/20261212140500_declutter_card_saved_opens_buying.sql");
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

const A = "aaaaaaaa-0000-0000-0000-000000000001";
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
  GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  INSERT INTO auth.users VALUES ('${A}', 'a@x.test');
  CREATE TABLE public.declutter_buyer_cards (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    stripe_customer_id text NOT NULL CHECK (stripe_customer_id ~ '^cus_'),
    payment_method_id text NOT NULL CHECK (payment_method_id ~ '^pm_'),
    brand text, last4 text, card_mode text, saved_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE public.notifications (user_id uuid, title text, message text, link text);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notifications VALUES (p_user, p_title, p_body, p_link) $$;
`);
await db.exec(readFileSync(BASE, "utf8"));
await db.exec(readFileSync(PRIOR, "utf8"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIGRATION, "utf8"));

let pass = 0;
let fail = 0;
const ok = (cond, label) => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const q = async (s) => { try { return (await db.query(s)).rows; } catch (e) { return { error: String(e.message ?? e) }; } };
async function as(role, s) {
  try { await db.exec(`SET ROLE ${role};`); return (await db.query(s)).rows; }
  catch (e) { return { error: String(e.message ?? e) }; }
  finally { await db.exec("RESET ROLE;"); }
}

const saved = await as("service_role", `SELECT public.declutter_save_card('${A}', 'cus_TESTa1', 'pm_1', 'visa', '4242', 'test')`);
ok(Array.isArray(saved), "service role saves a card");
const n = (await q(`SELECT title, message, link FROM public.notifications WHERE user_id='${A}'`))[0] ?? {};
ok(n.link === "/declutter?tab=buying", `DEC-483 the Card saved notice opens Buying (got: ${n.link})`);
ok(n.title === "Card saved", "unchanged: the title");
ok(n.message === "We saved this card so your next Declutter buy is quicker. It's only charged when you tap Pay, or for automatic tips or repeating jobs if you turn those on.",
  "unchanged: the words");
ok((await q(`SELECT stripe_customer_id FROM public.stripe_customers WHERE user_id='${A}' AND wallet_mode='test'`))[0]?.stripe_customer_id === "cus_TESTa1",
  "unchanged: the card's customer is still claimed for the wallet");
ok((await q(`SELECT payment_method_id FROM public.declutter_buyer_cards WHERE user_id='${A}'`))[0]?.payment_method_id === "pm_1",
  "unchanged: the card row is stored");
const denied = await as("authenticated", `SELECT public.declutter_save_card('${A}', 'cus_X', 'pm_X', 'visa', '4242', 'test')`);
ok(!Array.isArray(denied) && /permission denied/.test(denied.error), "authz: a member still cannot call declutter_save_card");
const anon = await as("anon", `SELECT public.declutter_save_card('${A}', 'cus_X', 'pm_X', 'visa', '4242', 'test')`);
ok(!Array.isArray(anon) && /permission denied/.test(anon.error), "authz: anon still cannot call declutter_save_card");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
