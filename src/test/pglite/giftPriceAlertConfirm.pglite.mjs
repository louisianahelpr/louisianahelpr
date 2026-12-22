#!/usr/bin/env node
/**
 * PGlite proof for *_gift_price_alert_confirm.sql (FTU-1024): alerts wait for a tap in the address's own inbox.
 *   - rows from before the change stay confirmed; replaying never confirms a row that is still waiting;
 *   - a signed-out sign-up is stored unconfirmed, answers confirm = true and asks the sender for the email at once;
 *   - the signed-in member on their own confirmed email needs no second step;
 *   - someone else's new list for a confirmed address waits in pending_items and changes nothing that is watched;
 *   - an unsubscribed address is still never turned back on by anyone but its own signed-in member.
 *
 *   node src/test/pglite/giftPriceAlertConfirm.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/giftPriceAlertConfirm.pglite.mjs # RED
 *   MUTANT=<name> node ...                                                   # each must FAIL
 *
 * Stubbed, and said so: auth.uid() reads test.uid; net.http_post writes a row to net.calls; the vault helpers return
 * fixed text.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const read = (end) => {
  const f = readdirSync(MIG_DIR).find((x) => x.endsWith(end));
  if (!f) throw new Error(`${end} not found`);
  return readFileSync(MIG_DIR + f, "utf8");
};
const MUTANTS = {
  confirmedAtOnce: ["CASE WHEN v_own_address THEN now() END", "now()"],
  strangerSwapsList: ["SET pending_items = v_items, confirm_sent_at = NULL", "SET items = v_items, confirm_sent_at = NULL"],
  noKick: ["IF NOT v_confirmed AND EXISTS", "IF false AND EXISTS"],
  backfillEveryRun: ["  END IF;\nEND\n$do$;", "  END IF;\n  UPDATE public.gift_price_alerts SET confirmed_at = consent_at;\nEND\n$do$;"],
  anonResubscribes: ["    IF NOT v_own_address THEN", "    IF false THEN"],
};
let mig = read("_gift_price_alert_confirm.sql");
const MUTANT = process.env.MUTANT ?? "";
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || mig.split(m[0]).length !== 2) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], () => m[1]);
}
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const ANN = "22222222-0000-0000-0000-000000000001";
const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth; CREATE SCHEMA net;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
  CREATE FUNCTION public.is_fixture_email(e text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$ SELECT e ILIKE '%@mailinator.com' $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email text, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE net.calls (url text, body jsonb);
  CREATE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds int DEFAULT 5000)
    RETURNS bigint LANGUAGE sql AS $f$ INSERT INTO net.calls VALUES (url, body); SELECT 1::bigint $f$;
  CREATE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'https://x.test' $f$;
  CREATE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'k' $f$;
  INSERT INTO auth.users VALUES ('${ANN}', 'ann@gmail.com', now());
`);
const base = read("_gift_price_alerts.sql");
await db.exec(base.slice(0, base.indexOf("-- ── Schedules")));
const item = (n) => ({ href: `https://shop.test/${n}`, name: `Gift ${n}`, guide: "mom" });
const sub = async (email, items) => {
  await db.exec("DELETE FROM public.gift_price_alert_hits");
  return (await db.query("SELECT public.gift_price_alert_subscribe($1, $2::jsonb, true) AS r", [email, JSON.stringify(items)])).rows[0].r;
};
const row = async (email) => (await db.query("SELECT * FROM public.gift_price_alerts WHERE email = $1", [email])).rows[0] ?? {};
const calls = async () => (await db.query("SELECT * FROM net.calls")).rows;
const asUid = (u) => db.exec(`SELECT set_config('test.uid', '${u}', false)`);

await sub("early@gmail.com", [item(1)]);
if (process.env.NEW_MIGRATION !== "skip") await db.exec(mig);
check(!!(await row("early@gmail.com")).confirmed_at, "a sign-up from before the change stays on");

let r = await sub("new@gmail.com", [item(1), item(2)]);
let w = await row("new@gmail.com");
check(r.items === 2 && r.confirm === true, "a signed-out sign-up is told to confirm");
check(w.confirmed_at === null && w.confirm_sent_at === null, "it is stored unconfirmed, with a confirm email owed");
const c = await calls();
check(c.length === 1 && c[0].url.endsWith("/functions/v1/gift-price-alerts") && c[0].body.confirm_only === true, "the sender is asked for the confirm email at once");

if (process.env.NEW_MIGRATION !== "skip") for (let k = 0; k < 2; k++) await db.exec(mig);
check((await row("new@gmail.com")).confirmed_at === null, "replaying the migration never confirms a waiting row");

await sub("early@gmail.com", [item(9)]);
w = await row("early@gmail.com");
check(w.items?.[0]?.href === item(1).href && w.pending_items?.[0]?.href === item(9).href, "a stranger's list for a confirmed address waits, and the watched list is untouched");

await db.exec("DELETE FROM net.calls");
await asUid(ANN);
r = await sub("ann@gmail.com", [item(3)]);
check(r.confirm === false && !!(await row("ann@gmail.com")).confirmed_at && (await calls()).length === 0, "a member on their own confirmed email needs no second step");
await asUid("");

await db.exec("UPDATE public.gift_price_alerts SET unsubscribed_at = now() WHERE email = 'ann@gmail.com'");
r = await sub("ann@gmail.com", [item(4)]);
check(r.was_unsubscribed === true && !!(await row("ann@gmail.com")).unsubscribed_at, "a signed-out request never turns an unsubscribed address back on");

const priv = (await db.query("SELECT has_function_privilege('anon','public.gift_price_alert_subscribe(text,jsonb,boolean)','EXECUTE') AS a, has_table_privilege('anon','public.gift_price_alerts','SELECT') AS t")).rows[0];
check(priv.a === true && priv.t === false, "anyone may sign up; nobody but the server reads the table");
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
