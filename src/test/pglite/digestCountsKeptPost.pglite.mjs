#!/usr/bin/env node
/**
 * PGlite proof for the daily digest in 20261228083918 (review F6): a kept post paid for on day 3 is counted the day its
 * money came, and nothing else from before yesterday is.
 *
 *   node src/test/pglite/digestCountsKeptPost.pglite.mjs                     # GREEN: every migration
 *   NEW_MIGRATION=skip node src/test/pglite/digestCountsKeptPost.pglite.mjs  # RED: before that one
 */
import { allMigrationsDb } from "./lib/allMigrations.mjs";

const db = await allMigrationsDb(process.env.NEW_MIGRATION === "skip" ? { before: "20261228083918" } : {});
let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const ANN = "11111111-0000-4000-8000-000000000000", BEN = "22222222-0000-4000-8000-000000000000";
const rowsAsSaved = async (work) => {
  await db.exec("SET session_replication_role = replica");
  const out = await work();
  await db.exec("SET session_replication_role = origin");
  return out;
};
await rowsAsSaved(async () => {
  for (const [id, name] of [[ANN, "Ann Able"], [BEN, "Ben Bird"]]) {
    await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${name[0]}@example.test`]);
    await db.query("INSERT INTO public.profiles(user_id, full_name, parish, email_verified) VALUES ($1, $2, 'Lafayette', true) ON CONFLICT (user_id) DO UPDATE SET parish = 'Lafayette', email_verified = true", [id, name]);
  }
});
let n = 0;
const job = (hoursAgo, over = {}) => rowsAsSaved(async () => {
  const j = { id: `bbbbbbbb-0000-4000-8000-${String(++n).padStart(12, "0")}`, title: `Rake ${n}`, description: "Rake", category: "yard_work", budget: 60, customer_id: ANN, status: "open", payment_status: "escrow", parish: "Lafayette", start_time: "09:00", location: "1 Oak St, Lafayette, LA 70501", ...over };
  const at = new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
  const all = { ...j, date_needed: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), created_at: at, updated_at: at };
  const keys = Object.keys(all);
  await db.query(`INSERT INTO public.jobs(${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(all));
  return j.id;
});
const set = (id, sql) => rowsAsSaved(() => db.query(`UPDATE public.jobs SET ${sql} WHERE id = $1`, [id]));
const run = async () => {
  await db.exec("DELETE FROM public.notifications");
  await q("SELECT public.sweep_daily_job_digest()");
  return (await q("SELECT message FROM public.notifications WHERE user_id = $1 AND title LIKE 'New jobs in%'", [BEN]))[0]?.message ?? null;
};
const ONE = "1 new job posted in the last 24 hours.", TWO = "2 new jobs posted in the last 24 hours.";
const says = async (name, want) => { const got = await run(); check(name, got === want, got); };

// The digest is for people who have used jobs before.
await job(900, { customer_id: BEN, status: "completed" });
await job(5);
await says("a job posted today is counted, as before", ONE);
const old = await job(72);
await set(old, "updated_at = now() - interval '1 hour'");
await says("an old job that was only edited today is not new", ONE);
const kept = await job(72);
await rowsAsSaved(() => db.query("INSERT INTO public.job_checkout_nudges(job_id, user_id) VALUES ($1, $2)", [kept, ANN]));
await set(kept, "updated_at = now() - interval '2 hours'");
await says("a kept post paid for on day 3 is counted", TWO);
await set(kept, "updated_at = now() - interval '30 hours'");
await says("and only on the day it was paid", ONE);
await set(kept, "updated_at = now() - interval '2 hours', payment_status = 'unpaid'");
await says("a kept post still not paid for is not counted", ONE);

console.log(fails ? `${fails} FAIL` : "ALL PASS");
process.exit(fails ? 1 : 0);
