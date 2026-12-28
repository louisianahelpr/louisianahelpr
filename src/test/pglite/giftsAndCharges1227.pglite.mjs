#!/usr/bin/env node
/**
 * PGlite proof for the profile audit (12-27): PRO-08 a gift card nobody has paid for stays hidden from the person it is
 * for, PRO-07 a job keeps the day its payment was taken. Every migration replayed in order.
 *
 *   node src/test/pglite/giftsAndCharges1227.pglite.mjs                     # GREEN (both migrations applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/giftsAndCharges1227.pglite.mjs  # RED: the original holes
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const MIGS = ["20261228095619_unpaid_gifts_stay_hidden.sql", "20261228095620_when_the_card_was_charged.sql"];
const skip = process.env.NEW_MIGRATION === "skip";
const db = await allMigrationsDb({ before: MIGS[0].slice(0, 14) });
// The shared harness answers null here; the read rule matches a gift by the signed-in email, as Supabase's own does.
await db.exec("CREATE OR REPLACE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.email', true),'') $$");
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migrations (expect FAILs)");
else for (let i = 1; i <= 3; i++) { for (const m of MIGS) await db.exec(readFileSync(MIGRATIONS_DIR + m, "utf8")); console.log("apply", i, "ok"); }

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [DOT, RAY] = [1, 2].map(uid);
const J = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const quiet = async (fn) => { await db.exec("SET session_replication_role = replica"); await fn(); await db.exec("SET session_replication_role = origin"); };

async function member(sub, email, sql, params = []) {
  await db.exec("BEGIN");
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.email', $2, true), set_config('request.jwt.claim.role', 'authenticated', true),
      set_config('request.jwt.claims', $3, true)`, [sub, email, JSON.stringify({ sub, email, role: "authenticated", aal: "aal1" })]);
    await db.exec("SET LOCAL ROLE authenticated");
    const { rows } = await db.query(sql, params);
    await db.exec("COMMIT");
    return { rows };
  } catch (e) {
    await db.exec("ROLLBACK");
    return { rows: [], err: e.message };
  }
}

await quiet(async () => {
  for (const [id, name, i] of [[DOT, "Dot Donor", 1], [RAY, "Ray Friend", 2]]) {
    await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `u${i}@example.test`]);
    await db.query(`INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, $2, $3, true)
      ON CONFLICT (user_id) DO UPDATE SET full_name = excluded.full_name, email_verified = true`, [id, name, `u${i}@example.test`]);
  }
  for (const [amount, state, to] of [[25, "pending", null], [26, "pending", RAY], [27, "abandoned", null], [30, "paid", null], [31, "paid", RAY], [32, "refunded", RAY]]) {
    await db.query("INSERT INTO public.gift_cards(donor_id, recipient_id, recipient_email, amount, status, payment_status) VALUES ($1, $2, 'U2@example.test', $3, 'sent', $4)", [DOT, to, amount, state]);
  }
});

// PRO-08 -----------------------------------------------------------------------------------------------------------------
const amounts = (r) => r.rows.map((x) => Number(x.amount)).sort((a, b) => a - b).join();
let r = await member(RAY, "u2@example.test", "SELECT amount FROM public.gift_cards");
check("PRO-08 the friend sees only the gifts that were paid for (by account and by email)", amounts(r) === "30,31,32", r);
r = await member(DOT, "u1@example.test", "SELECT * FROM jsonb_array_elements(to_jsonb(public.get_my_sent_gift_cards()))");
check("PRO-08 CONTROL the sender's own list is unchanged", r.rows.length === 6, r);
await quiet(() => db.exec("UPDATE public.gift_cards SET payment_status = 'paid' WHERE amount = 25"));
r = await member(RAY, "u2@example.test", "SELECT amount FROM public.gift_cards");
check("PRO-08 it shows the moment it is paid", r.rows.some((x) => Number(x.amount) === 25) && !r.rows.some((x) => Number(x.amount) === 26), r);

// PRO-07: only the stamp trigger fires here; every other rule on jobs has its own proof. ----------------------------------
await db.exec("ALTER TABLE public.jobs DISABLE TRIGGER USER");
if (!skip) await db.exec("ALTER TABLE public.jobs ENABLE TRIGGER trg_jobs_stamp_card_charged_at");
const OLD = "2026-10-27T15:00:00.000Z";
const job = (n, pay) => db.query(`INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, status, payment_status, date_needed, start_time)
  VALUES ($1, 'Clean out a garage', 'x', 'cleaning', 90, '1 Oak St, Lafayette, LA', $2, 'open', $3, current_date, '09:00')`, [J(n), DOT, pay]);
const pay = (n, to) => db.query("UPDATE public.jobs SET payment_status = $2 WHERE id = $1", [J(n), to]);
const day = async (n) => {
  try { return (await db.query("SELECT card_charged_at d FROM public.jobs WHERE id = $1", [J(n)])).rows[0].d?.toISOString() ?? null; } catch (e) { return `no column: ${e.message}`; }
};
/** Moves the stored day back with the stamp switched off, so a second stamp would show. */
const backdate = (n) => quiet(async () => { try { await db.query("UPDATE public.jobs SET card_charged_at = $2 WHERE id = $1", [J(n), OLD]); } catch { /* the skip run has no column */ } });
const fresh = (d) => /^\d{4}-/.test(d ?? "") && d !== OLD;

await job(1, "unpaid");
check("PRO-07 an unpaid job has no day", (await day(1)) === null, await day(1));
await pay(1, "escrow");
check("PRO-07 the payment being taken stamps the day", fresh(await day(1)), await day(1));
await backdate(1);
await pay(1, "released");
await db.query("UPDATE public.jobs SET status = 'completed' WHERE id = $1", [J(1)]);
check("PRO-07 finishing and paying out leave the day alone", (await day(1)) === OLD, await day(1));
await pay(1, "chargeback"); await pay(1, "escrow");
check("PRO-07 a chargeback won is not a new charge", (await day(1)) === OLD, await day(1));
await pay(1, "refunded"); await pay(1, "escrow");
check("PRO-07 a job refunded and paid for again has the new day", fresh(await day(1)), await day(1));
await job(2, "escrow");
check("PRO-07 a visit made already paid has its day", fresh(await day(2)), await day(2));
await backdate(2);
if (!skip) await db.query("UPDATE public.jobs SET card_charged_at = '2020-01-01' WHERE id = $1", [J(2)]);
check("PRO-07 nobody can write the day by hand", (await day(2)) === OLD, await day(2));
r = await member(DOT, "u1@example.test", "SELECT id, card_charged_at FROM public.jobs WHERE customer_id = $1 AND card_charged_at IS NOT NULL", [DOT]);
check("PRO-07 the person who paid can read it", r.rows.length === 2, r);

console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
