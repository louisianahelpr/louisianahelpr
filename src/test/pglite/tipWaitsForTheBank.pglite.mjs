#!/usr/bin/env node
/**
 * PGlite proof for 20261222200101_tip_waits_for_the_bank.sql (JOB-389, JOB-379): a paid tip for a Helpr with no working
 * bank says it is saved until they add one; a waiting row needs no transfer id; a tip the bank took back can be marked.
 *
 *   node src/test/pglite/tipWaitsForTheBank.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/tipWaitsForTheBank.pglite.mjs  # RED
 *
 * World: notify_helper_on_tip and tip_hold_redrives' status check from the newest earlier migrations, then this one 3x.
 * pglite from ~/.lh-pglite.
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const root = new URL("../../../", import.meta.url).pathname;
const dir = `${root}supabase/migrations/`;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261222200101_tip_waits_for_the_bank.sql";
const NEW = process.env.MIGRATION_PATH ?? `${dir}${MIG}`;
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function newestBefore(fn, before) {
  const re = new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fn}\\s*\\([\\s\\S]*?AS\\s+(\\$[A-Za-z_]*\\$)[\\s\\S]*?\\1\\s*;`, "gi");
  let found = "";
  for (const f of files) {
    if (f >= before) break;
    for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(re)) found = m[0];
  }
  if (!found) throw new Error(`no definition of ${fn}`);
  return found;
}

const T = "11111111-1111-1111-1111-111111111111"; // tipper
const H = "22222222-2222-2222-2222-222222222222"; // Helpr
const HH = "33333333-3333-3333-3333-333333333333"; // Helpr on a payout hold
const NB = "55555555-5555-5555-5555-555555555555"; // Helpr with no bank
const PO = "66666666-6666-6666-6666-666666666666"; // payouts turned off
const J = "44444444-4444-4444-4444-444444444444";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.jobs (id uuid primary key, title text);
CREATE TABLE public.profiles (user_id uuid, full_name text, stripe_account_id text, stripe_payouts_enabled boolean);
CREATE TABLE public.tips (id uuid primary key default gen_random_uuid(), job_id uuid, tipper_id uuid, helper_id uuid, amount numeric, payment_status text, CONSTRAINT tips_payment_status_valid CHECK (payment_status IN ('pending','paid','failed')));
CREATE TABLE public.tip_hold_redrives (tip_id uuid primary key, helper_id uuid not null, transfer_id text not null, amount_cents int not null, status text not null,
  CONSTRAINT tip_hold_redrives_status_check CHECK (status IN ('owed','reversed','repaying','repaid','failed','not_reversed','kept')));
CREATE TABLE public.payout_holds (helper_id uuid primary key, reason text);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null, type text, link text, job_id uuid);
CREATE TABLE public.notification_preferences (user_id uuid, financial_alerts boolean default true);
CREATE TABLE public.nlog (u uuid, status text, title text, reason text);
CREATE FUNCTION public.log_notification(a uuid, b text, c text, d text, e text, f uuid, g text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.nlog VALUES (a, d, e, g) $$;
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text) RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE(NULLIF(split_part(btrim(p_full),' ',1),'') || COALESCE(' ' || NULLIF(left(split_part(btrim(p_full),' ',2),1),'') || '.', ''), p_fallback) $$;
INSERT INTO jobs VALUES ('${J}','Mow two lawns');
INSERT INTO profiles VALUES ('${T}','Pat Poster',null,null),('${H}','Yusef Bell','acct_1',true),('${HH}','Hal Held','acct_2',true),('${NB}','Nan Bank',null,null),('${PO}','Pia Off','acct_3',false);
INSERT INTO payout_holds VALUES ('${HH}','review');
`);
await db.exec(newestBefore("notify_helper_on_tip", MIG));
await db.exec(`CREATE TRIGGER trg_notify_helper_tip AFTER INSERT OR UPDATE ON public.tips FOR EACH ROW EXECUTE FUNCTION public.notify_helper_on_tip();
GRANT EXECUTE ON FUNCTION public.notify_helper_on_tip() TO anon, authenticated, service_role;`);
console.log("base md5", (await db.query(`select md5(pg_get_functiondef('public.notify_helper_on_tip()'::regprocedure)) m`)).rows[0].m);
if (!skip) {
  const sql = readFileSync(NEW, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

const SW = "88888888-8888-4888-8888-888888888888";
const q = async (s, p = []) => (await db.query(s, p)).rows;
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(ok ? "PASS" : "FAIL", name, ok ? "" : (detail ?? "")); };
const toHelpr = async (u) => Number((await q(`select count(*)::int n from notifications where user_id=$1`, [u]))[0].n);

const notes = (u) => q(`select title, message, link from notifications where user_id=$1`, [u]);
const refused = async (s) => { try { await db.exec(s); return false; } catch { return true; } };
const pay = async (u, amt) => {
  await db.exec(`INSERT INTO tips(job_id,tipper_id,helper_id,amount,payment_status) VALUES ('${J}','${T}','${u}',${amt},'pending')`);
  await db.exec(`UPDATE tips SET payment_status='paid' WHERE helper_id='${u}' AND amount=${amt}`);
};
await pay(H, 15);
let n = await notes(H);
check("a Helpr with a bank: the same one notice as before", n.length === 1 && n[0].title === "Pat P. tipped you $15.00" && n[0].message === 'All of it is yours, for "Mow two lawns".' && n[0].link.startsWith("/tips/"), JSON.stringify(n));
for (const [name, u] of [["no payout account", NB], ["payouts turned off", PO]]) {
  await pay(u, 20);
  n = await notes(u);
  check(`${name}: told it is saved, with a way to add the bank`, n.length === 1 && n[0].message === 'It is saved for you, for "Mow two lawns". Add your bank and we send it.' && n[0].link === "/profile?tab=payment", JSON.stringify(n));
}
await db.exec(`INSERT INTO profiles VALUES ('${SW}','Sam Switch','acct_4',true); INSERT INTO notification_preferences VALUES ('${SW}', false)`);
await pay(SW, 7);
check("a Helpr with money alerts off still gets the notice in the app (the switch gates only the push)", (await toHelpr(SW)) === 1, String(await toHelpr(SW)));
await pay(HH, 9);
check("a Helpr on a payout hold still hears nothing yet", (await toHelpr(HH)) === 0);
check("a tip can be marked disputed", !(await refused(`UPDATE tips SET payment_status='disputed' WHERE helper_id='${H}'`)));
await db.exec(`UPDATE tips SET payment_status=${skip ? "'pending'" : "'disputed'"} WHERE helper_id='${H}'`);
await db.exec(`UPDATE tips SET payment_status='paid' WHERE helper_id='${H}'`);
check("a won chargeback (disputed back to paid) is not a new tip", (await toHelpr(H)) === 1, String(await toHelpr(H)));
check("a tip can be marked refunded", !(await refused(`UPDATE tips SET payment_status='refunded' WHERE helper_id='${H}'`)));
check("an unknown tip status is refused", await refused(`UPDATE tips SET payment_status='gone' WHERE helper_id='${H}'`));
const row = (id, cols, vals) => refused(`INSERT INTO tip_hold_redrives(tip_id,helper_id,amount_cents,${cols}) VALUES ('${id}','${NB}',500,${vals})`);
const u = (k) => `77777777-7777-7777-7777-77777777777${k}`;
check("a tip waiting for a bank needs no transfer id", !(await row(u(1), "transfer_id,status,held_for", "NULL,'reversed','no_bank'")));
check("a payout-hold row still needs its transfer id", await row(u(2), "transfer_id,status", "NULL,'reversed'"));
check("a waiting row can never be 'owed' (nothing to reverse)", await row(u(3), "transfer_id,status,held_for", "NULL,'owed','no_bank'"));
check("an unknown reason is refused", await row(u(4), "transfer_id,status,held_for", "'tr_1','reversed','other'"));
check("a waiting row can be cancelled", !(await refused(`UPDATE tip_hold_redrives SET status='cancelled' WHERE tip_id='${u(1)}'`)));

const acl = String((await q(`select proacl::text a from pg_proc where proname='notify_helper_on_tip'`))[0]?.a ?? "");
check("no anon or authenticated execute", !/(^|[{,])anon=/.test(acl) && !/(^|[{,])authenticated=/.test(acl) && /service_role=X/.test(acl), acl);

const failed = results.filter((x) => !x).length;
console.log(failed ? `${failed} FAILED of ${results.length}` : `ALL PASS (${results.length})`);
process.exit(failed ? 1 : 0);
