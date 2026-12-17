#!/usr/bin/env node
/**
 * PGlite proof for 20261217110410_poster_card_charged_and_bank_arrived_notices.sql (Jobs audit 12-03 JOB-115, JOB-120).
 *   - a card hold captured at the hire (held -> escrow): the poster's row is 'Your card was charged' with the Helpr's
 *     name, the capture's own amount and, when this capture carried it, the one-time setup fee;
 *   - a bank payment settling (unpaid + stored PaymentIntent -> escrow) on an open job offered to nobody: 'Your bank
 *     payment arrived' and the job is posted; on a direct offer it says only that the payment arrived;
 *   - a card checkout (unpaid, no PaymentIntent before -> escrow) keeps 'Payment secured' word for word;
 *   - the Helpr's 'You're booked' row keeps; grants keep.
 *
 *   node src/test/pglite/posterChargedNotice.pglite.mjs                     # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/posterChargedNotice.pglite.mjs  # RED: 'Payment secured' everywhere, as on prod
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261217110410_poster_card_charged_and_bank_arrived_notices.sql";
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

const P = "11111111-1111-1111-1111-111111111111";
const H = "22222222-2222-2222-2222-222222222222";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid, status text default 'accepted',
  payment_status text, is_group_job boolean default false, date_needed date, start_time time, helper_confirmed_at timestamptz,
  onboarding_fee_amount numeric, stripe_payment_intent_id text, offered_to_helper_id uuid);
CREATE TABLE public.profiles (id uuid primary key, full_name text);
CREATE TABLE public.job_card_holds (job_id uuid primary key, state text, amount_cents int, onboarding_fee_cents int default 0,
  capture_amount_cents int);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.payout_transfers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, amount_cents int, status text,
  created_at timestamptz not null default clock_timestamp());
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null,
  type text, link text, job_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE FUNCTION public.log_notification(a uuid, b text, c text, d text, e text, f uuid, g text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT $$;
INSERT INTO public.profiles VALUES ('${H}', 'Hallie Hebert');
`);
for (const fn of ["member_display_name", "notify_on_payment_escrowed"]) await db.exec(newestBefore(fn, MIG));
await db.exec(`CREATE TRIGGER t AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_on_payment_escrowed();`);
if (!skip) {
  const sql = readFileSync(`${dir}${MIG}`, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
let n = 0;
const job = async (title, sets) => {
  const id = `00000000-0000-0000-0000-${String(++n).padStart(12, "0")}`;
  await db.query(`INSERT INTO jobs (id, title, customer_id, helper_id) VALUES ($1, $2, $3, $4)`, [id, title, P, H]);
  await db.query(`UPDATE jobs SET ${sets} WHERE id = $1`, [id]);
  await db.query(`DELETE FROM notifications`);
  return id;
};
const poster = async () => (await db.query(`SELECT title, message, type, link FROM notifications WHERE user_id = $1`, [P])).rows;

// JOB-115: a captured hold carrying the setup fee.
const j1 = await job("Paint", "payment_status = 'held'");
await db.query(`INSERT INTO job_card_holds (job_id, state, amount_cents, onboarding_fee_cents, capture_amount_cents) VALUES ($1, 'capturing', 5200, 200, 5200)`, [j1]);
await db.query(`UPDATE jobs SET payment_status = 'escrow', stripe_payment_intent_id = 'pi_1', onboarding_fee_amount = 2 WHERE id = $1`, [j1]);
let r = await poster();
check("JOB-115 one poster row", r.length === 1, r);
check("JOB-115 titled 'Your card was charged'", r[0]?.title === "Your card was charged", r);
check("JOB-115 names the Helpr, the amount and the setup fee",
  r[0]?.message === 'Hallie H. accepted "Paint", so your card was charged $52.00, including the one-time $2.00 setup fee. We hold it until you approve the work.', r);
check("type and link keep", r[0]?.type === "financial_alerts" && r[0]?.link === `/posts?job=${j1}`, r);
check("the Helpr's You're booked keeps", (await db.query(`SELECT title FROM notifications WHERE user_id = $1`, [H])).rows[0]?.title === "You're booked");

// JOB-115: the fee was collected on another job, so this capture left it out.
const j2 = await job("Mow", "payment_status = 'held'");
await db.query(`INSERT INTO job_card_holds (job_id, state, amount_cents, onboarding_fee_cents, capture_amount_cents) VALUES ($1, 'capturing', 4200, 200, 4000)`, [j2]);
await db.query(`UPDATE jobs SET payment_status = 'escrow', stripe_payment_intent_id = 'pi_2' WHERE id = $1`, [j2]);
r = await poster();
check("JOB-115 without the fee: the captured amount alone",
  r[0]?.message === 'Hallie H. accepted "Mow", so your card was charged $40.00. We hold it until you approve the work.', r);

// JOB-120: a bank payment settling on an open job offered to nobody.
const j3 = await job("Rake", "status = 'open', helper_id = NULL, payment_status = 'unpaid', stripe_payment_intent_id = 'pi_3'");
await db.query(`UPDATE jobs SET payment_status = 'escrow' WHERE id = $1`, [j3]);
r = await poster();
check("JOB-120 'Your bank payment arrived' and the job is posted",
  r[0]?.title === "Your bank payment arrived" && r[0]?.message === 'Your bank payment for "Rake" arrived, so your job is posted. Nearby Helprs can see it now.', r);

// JOB-120: a bank-paid direct offer is not visible to everyone.
const j4 = await job("Haul", `status = 'open', helper_id = NULL, offered_to_helper_id = '${H}', payment_status = 'unpaid', stripe_payment_intent_id = 'pi_4'`);
await db.query(`UPDATE jobs SET payment_status = 'escrow' WHERE id = $1`, [j4]);
r = await poster();
check("JOB-120 a direct offer says only that the payment arrived",
  r[0]?.message === 'Your bank payment for "Haul" arrived. We hold it until you approve the work.', r);

// A card checkout (PaymentIntent written with escrow in one update) keeps Payment secured.
const j5 = await job("Wash", "status = 'open', helper_id = NULL, payment_status = 'unpaid'");
await db.query(`UPDATE jobs SET payment_status = 'escrow', stripe_payment_intent_id = 'pi_5' WHERE id = $1`, [j5]);
r = await poster();
check("a card checkout keeps Payment secured word for word",
  r[0]?.title === "Payment secured" && r[0]?.message === 'Your payment for "Wash" is safely held and will be released after the job is completed.', r);

const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'notify_on_payment_escrowed'`)).rows[0]?.a ?? "";
check("grants keep", !/\b(anon|authenticated)=/.test(acl), acl);

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
