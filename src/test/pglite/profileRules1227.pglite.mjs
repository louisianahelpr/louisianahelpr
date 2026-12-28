#!/usr/bin/env node
/**
 * PGlite proof for the profile audit's database rules (12-27): PRO-03 crew members earn the referral bonus, PRO-04 the
 * public page counts crew jobs, PRO-10 an expired license or insurance stops showing and says so, PRO-13 no phone
 * numbers in any public profile field, PRO-14 a verified name is locked. Every migration replayed in order.
 *
 *   node src/test/pglite/profileRules1227.pglite.mjs                     # GREEN (the five migrations applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/profileRules1227.pglite.mjs  # RED: the original holes
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const MIGS = [
  "20261228063349_crew_members_earn_the_referral_bonus.sql",
  "20261228063351_public_page_counts_crews_and_live_badges.sql",
  "20261228063352_expired_licenses_tell_everyone.sql",
  "20261228063354_profile_text_has_no_phone_numbers.sql",
  "20261228063355_verified_name_is_locked.sql",
];
const skip = process.env.NEW_MIGRATION === "skip";
const db = await allMigrationsDb({ before: MIGS[0].slice(0, 14) });
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migrations (expect FAILs)");
else for (let i = 1; i <= 3; i++) { for (const m of MIGS) await db.exec(readFileSync(MIGRATIONS_DIR + m, "utf8")); console.log("apply", i, "ok"); }

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [CAM, HAL, IDA, REF, ADA, SOL] = [1, 2, 3, 4, 5, 6].map(uid);
const J = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function as(role, sub, sql, params = []) {
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.jwt.claims', $3, true)",
      [sub ?? "", role, JSON.stringify(sub ? { sub, role, aal: "aal1" } : { role })]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const { rows } = await db.query(sql, params);
    await db.exec("COMMIT");
    return { rows, v: rows[0] ? Object.values(rows[0])[0] : undefined };
  } catch (e) {
    await db.exec("ROLLBACK");
    return { err: e.message, code: e.code };
  }
}
const member = (sub, sql, p) => as("authenticated", sub, sql, p);
const guest = (sql, p) => as("anon", null, sql, p);
const service = (sql, p) => as("service_role", null, sql, p);
const quiet = async (fn) => { await db.exec("SET session_replication_role = replica"); await fn(); await db.exec("SET session_replication_role = origin"); };

await quiet(async () => {
  for (const [id, name, i] of [[CAM, "Cam Customer", 1], [HAL, "Hal Helpr", 2], [IDA, "Ida Crew", 3], [REF, "Rey Friend", 4], [ADA, "Ada Admin", 5], [SOL, "Sol Solo", 6]]) {
    await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `u${i}@example.test`]);
    await db.query(`INSERT INTO public.profiles(user_id, full_name, email, email_verified, handle, is_seed, age_attested_at) VALUES ($1, $2, $3, true, $4, false, now())
      ON CONFLICT (user_id) DO UPDATE SET full_name = excluded.full_name, email_verified = true, handle = excluded.handle, is_seed = false, age_attested_at = now()`, [id, name, `u${i}@example.test`, `m-${i}x`]);
  }
  await db.query("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin')", [ADA]);
});
const job = (n, over = {}) => quiet(async () => {
  const row = { id: J(n), title: "Clean out a garage", description: "x", category: "cleaning", budget: 90, location: "1 Oak St, Lafayette, LA", customer_id: CAM, helper_id: null,
    is_group_job: true, helpers_needed: 2, status: "in_progress", payment_status: "escrow", date_needed: new Date().toISOString().slice(0, 10), start_time: "09:00", is_seed: false, ...over };
  const keys = Object.keys(row);
  await db.query(`INSERT INTO public.jobs(${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
});
const roster = (n, ids) => quiet(async () => { for (const id of ids) await db.query("INSERT INTO public.group_job_helpers(job_id, helper_id) VALUES ($1, $2)", [J(n), id]); });
/** Completes a job with only the referral trigger firing (every other rule on jobs has its own proof). */
const complete = async (n) => {
  await db.exec("ALTER TABLE public.jobs DISABLE TRIGGER USER; ALTER TABLE public.jobs ENABLE TRIGGER check_referral_bonus_on_job");
  await db.query("UPDATE public.jobs SET status = 'completed', payment_status = 'released' WHERE id = $1", [J(n)]);
  await db.exec("ALTER TABLE public.jobs ENABLE TRIGGER USER");
};

// PRO-03 -----------------------------------------------------------------------------------------------------------------
await quiet(async () => {
  const code = (await db.query("INSERT INTO public.referral_codes(user_id, code) VALUES ($1, 'REY5X') RETURNING id", [REF])).rows[0].id;
  await db.query("INSERT INTO public.referrals(referrer_id, referred_id, referral_code_id) VALUES ($1, $2, $3), ($1, $4, $3)", [REF, HAL, code, IDA]);
});
await job(1); await roster(1, [HAL, IDA]);
await job(2, { is_group_job: false, helper_id: REF, helpers_needed: 1 });
await complete(2); // Rey, who invited both, has finished a job of his own.
let credits = (await db.query("SELECT count(*)::int n FROM public.referral_credits")).rows[0].n;
check("PRO-03 CONTROL nothing is earned while the friends have not finished one", credits === 0, credits);
await complete(1);
credits = (await db.query("SELECT user_id, amount, reason FROM public.referral_credits ORDER BY user_id, reason")).rows;
check("PRO-03 a crew of two finishes: each member and the friend who invited them get $5", credits.length === 4 && credits.every((c) => Number(c.amount) === 5)
  && credits.filter((c) => c.user_id === REF).length === 2 && [HAL, IDA].every((m) => credits.some((c) => c.user_id === m && c.reason === "first_job_bonus")), credits);
let r = await member(REF, "SELECT status FROM public.referral_my_friends()");
check("PRO-03 the friends list says earned, not waiting on them", r.rows?.length === 2 && r.rows.every((x) => x.status === "earned"), r);
await db.query("SELECT public.referral_settle_for($1, $2)", [HAL, J(1)]);
credits = (await db.query("SELECT count(*)::int n FROM public.referral_credits")).rows[0].n;
check("PRO-03 settling again pays nobody twice", credits === (skip ? 0 : 4) && !skip, credits);

// Review F1: Mia's whole share went back to the customer, Ned was paid. Rey invited both.
const [MIA, NED] = [7, 8].map(uid);
await quiet(async () => {
  const code = (await db.query("SELECT id FROM public.referral_codes WHERE code = 'REY5X'")).rows[0].id;
  for (const [id, name, i] of [[MIA, "Mia Crew", 7], [NED, "Ned Crew", 8]]) {
    await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `u${i}@example.test`]);
    await db.query(`INSERT INTO public.profiles(user_id, full_name, email, email_verified, handle, is_seed, age_attested_at) VALUES ($1, $2, $3, true, $4, false, now())
      ON CONFLICT (user_id) DO UPDATE SET full_name = excluded.full_name`, [id, name, `u${i}@example.test`, `m-${i}x`]);
    await db.query("INSERT INTO public.referrals(referrer_id, referred_id, referral_code_id) VALUES ($1, $2, $3)", [REF, id, code]);
  }
});
await job(5); await roster(5, [MIA, NED]);
await quiet(async () => {
  for (const [id, slot, what] of [[MIA, 1, "refund"], [NED, 2, "pay"]]) {
    await db.query("INSERT INTO public.crew_dispute_member_outcomes(dispute_id, job_id, helper_id, slot_no, share_cents, member_outcome) VALUES ($1, $2, $3, $4, 4500, $5)", [uid(9), J(5), id, slot, what]);
  }
});
await complete(5);
credits = (await db.query("SELECT user_id, referred_user_id FROM public.referral_credits WHERE user_id = ANY($1::uuid[]) OR referred_user_id = ANY($1::uuid[])", [[MIA, NED]])).rows;
check("PRO-03 a crew member whose whole share was refunded earns nothing, nor does who invited them; the paid one does", credits.length === 2
  && !credits.some((c) => c.user_id === MIA || c.referred_user_id === MIA) && credits.some((c) => c.user_id === NED) && credits.some((c) => c.user_id === REF && c.referred_user_id === NED), credits);

// PRO-04 -----------------------------------------------------------------------------------------------------------------
const page = async (h) => (await guest("SELECT public.public_profile_by_handle($1) AS v", [h])).v;
await job(3, { is_group_job: false, helper_id: HAL, helpers_needed: 1, status: "completed", payment_status: "released", category: "yard_work" });
let p = await page("m-2x");
check("PRO-04 the public page counts the solo job and the crew job, and both kinds of work", p?.helpr?.jobs_done === 2 && JSON.stringify([...p.helpr.categories].sort()) === '["cleaning","yard_work"]', p?.helpr);
check("PRO-04 it agrees with the same page's own stats", p?.helpr?.jobs_done === p?.stats?.completed_jobs_as_helper, p?.stats);
p = await page("m-6x");
check("PRO-04 CONTROL somebody who was not on the crew has none", p?.helpr?.jobs_done === 0, p?.helpr);

// PRO-10 -----------------------------------------------------------------------------------------------------------------
const today = (await db.query("SELECT (now() AT TIME ZONE 'America/Chicago')::date::text d")).rows[0].d;
const plus = (n) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const license = (on, ins = null) => quiet(() => db.query(`UPDATE public.profiles SET is_licensed = true, license_status = 'verified', license_expires_at = $2, business_name = 'Hal Electric',
  is_insured = $3::date IS NOT NULL, insurance_status = CASE WHEN $3::date IS NULL THEN 'none' ELSE 'verified' END, insurance_expires_at = $3::date WHERE user_id = $1`, [HAL, on, ins]));
const safe = async () => (await member(CAM, "SELECT license_status, insurance_status, business_name FROM public.get_safe_profiles(ARRAY[$1]::uuid[])", [HAL])).rows?.[0];
await license(plus(40));
p = await page("m-2x");
check("PRO-10 CONTROL a license in date shows its badge", p?.licensed === true && p?.business_name === "Hal Electric" && (await safe())?.license_status === "verified", [p?.licensed, await safe()]);
await license(today);
p = await page("m-2x");
check("PRO-10 on the day it runs out the badge and the business name are off the public page", p?.licensed === false && p?.business_name === null && p?.license_expired === true, [p?.licensed, p?.business_name, p?.license_expired]);
let s = await safe();
check("PRO-10 and off every list of Helprs, which reads 'expired'", s?.license_status === "expired" && s?.business_name === null, s);
await license(today, plus(100));
p = await page("m-2x");
check("PRO-10 insurance still in date keeps its own badge", p?.licensed === false && p?.insured === true && p?.insurance_expired === false, p && [p.licensed, p.insured]);

const has = async (fn) => (await db.query("SELECT to_regprocedure($1) IS NOT NULL ok", [fn])).rows[0].ok;
const sweep = async () => ((await has("public.sweep_credential_expiry()")) ? (await service("SELECT public.sweep_credential_expiry()")) : { v: null });
const notes = async (who) => (await db.query("SELECT title, message FROM public.notifications WHERE user_id = $1 AND (title ILIKE '%expire%' OR title ILIKE '%venc%') ORDER BY created_at", [who])).rows;
await job(4, { is_group_job: false, helper_id: HAL, helpers_needed: 1, status: "accepted", credential_tier: 2, title: "Rewire a shed", date_needed: plus(3) });
await license(plus(20));
r = await sweep(); let n = await notes(HAL);
check("PRO-10 the Helpr hears it a month before", r.v === 1 && n.length === 1 && /^Your license expires /.test(n[0].title), [r, n]);
check("PRO-10 and is told to send the new one on the day, not to swap a good one early", /stays on your page until that day; send us the new one here then/.test(n[0]?.message ?? ""), n);
r = await sweep();
check("PRO-10 once, not every run", r.v === 0, r);
await license(plus(5)); await sweep(); n = await notes(HAL);
check("PRO-10 and again in the last week", n.length === 2, n);
check("PRO-10 the customer hears nothing before the day", (await notes(CAM)).length === 0, await notes(CAM));
await license(today); r = await sweep(); n = await notes(HAL);
check("PRO-10 and the day it ends, in plain words", n[n.length - 1]?.title === "Your license expired" && /badge is off your page/.test(n[n.length - 1]?.message ?? ""), [r, n]);
n = await notes(CAM);
check("PRO-10 the person who booked them for a licensed job hears it once", n.length === 1 && n[0].title === "Your Helpr's license expired" && /Hal H\.'s license ran out .*Rewire a shed/.test(n[0].message), n);
await sweep();
check("PRO-10 no repeats to either", (await notes(CAM)).length === 1 && (await notes(HAL)).length === 3, [await notes(CAM), await notes(HAL)]);
// Review F5: a new document is being checked when the old one runs out.
await job(6, { is_group_job: false, helper_id: HAL, helpers_needed: 1, status: "accepted", credential_tier: 2, title: "Wire a porch light", date_needed: plus(3) });
await license(plus(-1));
await quiet(() => db.query("UPDATE public.profiles SET license_status = 'pending' WHERE user_id = $1", [HAL]));
const heard = (await notes(HAL)).length;
await sweep(); n = (await notes(CAM)).filter((x) => /porch light/.test(x.message));
check("PRO-10 the customer hears the old one ran out while the new one is being checked", n.length === 1 && /We're checking the new one now\./.test(n[0].message), n);
check("PRO-10 the Helpr, who already sent it, hears nothing more", (await notes(HAL)).length === heard, await notes(HAL));
await quiet(() => db.query("UPDATE public.profiles SET language = 'es' WHERE user_id = $1", [HAL]));
await license(plus(28), null); await sweep(); n = await notes(HAL);
check("PRO-10 in Spanish for a Spanish reader", /^Su licencia vence el \d+ de \w+$/.test(n[n.length - 1]?.title ?? ""), n);
r = await member(HAL, "SELECT public.sweep_credential_expiry()");
check("PRO-10 members cannot run the sweep", /permission denied/.test(r.err ?? ""), r);

// PRO-13 -----------------------------------------------------------------------------------------------------------------
for (const [col, bad, good] of [["skills", "Call 337-555-0199 for cheap yard work", "Yard work and hauling"], ["location", "Lafayette - text 337-555-0199", "Lafayette"], ["full_name", "Sol 337-555-0199", "Sol Solis"]]) {
  r = await member(SOL, `UPDATE public.profiles SET ${col} = $1 WHERE user_id = $2 RETURNING user_id`, [bad, SOL]);
  check(`PRO-13 a phone number in ${col} is refused`, /Phone number detected/.test(r.err ?? ""), r);
  r = await member(SOL, `UPDATE public.profiles SET ${col} = $1 WHERE user_id = $2 RETURNING user_id`, [good, SOL]);
  check(`PRO-13 CONTROL ordinary words in ${col} save`, r.rows?.length === 1, r);
}
r = await member(SOL, "UPDATE public.profiles SET full_name = 'Zelle Solis' WHERE user_id = $1 RETURNING full_name", [SOL]);
check("PRO-13 somebody named Zelle can save their name", r.rows?.[0]?.full_name === "Zelle Solis", r);
r = await member(SOL, "UPDATE public.profiles SET skills = 'Yard work, pay by Zelle' WHERE user_id = $1 RETURNING user_id", [SOL]);
check("PRO-13 CONTROL a payment app is still refused in what they help with", /mentioned in what you help with/.test(r.err ?? ""), r);
r = await member(SOL, "UPDATE public.profiles SET business_name = 'Sol Yard 337-555-0199' WHERE user_id = $1 RETURNING user_id", [SOL]);
check("PRO-13 a phone number in the business name is refused", /Phone number detected in your business name/.test(r.err ?? ""), r);

// PRO-14 -----------------------------------------------------------------------------------------------------------------
await quiet(() => db.query("UPDATE public.profiles SET idv_status = 'verified' WHERE user_id = $1", [IDA]));
r = await member(IDA, "UPDATE public.profiles SET full_name = 'Somebody Else' WHERE user_id = $1 RETURNING full_name", [IDA]);
check("PRO-14 a verified member cannot change their name", /name_locked_verified/.test(r.err ?? "") && /Message us/.test(r.err), r);
r = await member(IDA, "UPDATE public.profiles SET full_name = ' Ida  Crew ', bio = 'Hi' WHERE user_id = $1 RETURNING bio", [IDA]);
check("PRO-14 saving the form with the same name still works", r.rows?.[0]?.bio === "Hi", r);
r = await member(SOL, "UPDATE public.profiles SET full_name = 'Sol Renamed' WHERE user_id = $1 RETURNING full_name", [SOL]);
check("PRO-14 an unverified member still changes theirs", r.rows?.[0]?.full_name === "Sol Renamed", r);
r = await service("UPDATE public.profiles SET full_name = 'Ida Crewe' WHERE user_id = $1 RETURNING full_name", [IDA]);
check("PRO-14 our side can still correct a verified name", r.rows?.[0]?.full_name === "Ida Crewe", r);

console.log(`\n${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
