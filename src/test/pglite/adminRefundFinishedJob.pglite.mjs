#!/usr/bin/env node
/**
 * PGlite proof (2026-12-27): a full admin refund of a FINISHED job closes it on the real database, every migration
 * replayed in order. The writes are create-payment admin_refund_general's own: claim to 'cancelling', then close.
 *
 *   node src/test/pglite/adminRefundFinishedJob.pglite.mjs            # GREEN
 *   OLD_CLOSE=1 node src/test/pglite/adminRefundFinishedJob.pglite.mjs # RED: the write before the fix (status 'cancelled')
 */
import { allMigrationsDb } from "./lib/allMigrations.mjs";

const old = process.env.OLD_CLOSE === "1";
const db = await allMigrationsDb();
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const one = async (sql, params) => Object.values((await db.query(sql, params)).rows[0] ?? { x: null })[0];
const attempt = async (sql) => { try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { err: e.message }; } };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [POSTER, HELPER, MATE, ADMIN] = [1, 2, 3, 4].map(uid);
const JOBS = { plain: uid(5), crew: uid(6), visit: uid(7), haul: uid(8) };
const ITEM = uid(9);

await db.exec("SET session_replication_role = replica");
for (const id of [POSTER, HELPER, MATE, ADMIN]) {
  await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await db.query("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, 'A B', $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
}
await db.query("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin') ON CONFLICT DO NOTHING", [ADMIN]);
const job = (id, extra = {}) => {
  const row = { id, title: "Job", description: "x", category: "assembly", budget: 50, location: "1 Oak St", customer_id: POSTER, helper_id: HELPER, status: "completed",
    payment_status: "payout_pending", stripe_payment_intent_id: `pi_${id.slice(0, 4)}`, payout_scheduled_at: new Date(Date.now() + 864e5).toISOString(),
    date_needed: "2026-12-20", start_time: "10:00", completed_at: new Date().toISOString(), helper_confirmed_at: new Date().toISOString(), ...extra };
  const cols = Object.keys(row);
  return db.query(`INSERT INTO public.jobs(${cols.join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
};
await job(JOBS.plain);
await job(JOBS.crew, { helper_id: null, is_group_job: true, helpers_needed: 2 });
for (const [i, m] of [HELPER, MATE].entries()) await db.query("INSERT INTO public.group_job_helpers(job_id, helper_id, slot_no, share_cents, helper_confirmed_at, helper_completed_at) VALUES ($1, $2, $3, 2500, now(), now())", [JOBS.crew, m, i + 1]);
await job(JOBS.visit, { parent_job_id: JOBS.plain, is_recurring: false });
await job(JOBS.haul);
await db.query(`INSERT INTO public.declutter_items(id, seller_id, status, title, category, condition_stars, delivery_size, price_cents, current_price_cents, area_label, area_lat, area_lng)
  VALUES ($1, $2, 'ended', 'Sofa', 'furniture', 4, 'large', 5000, 5000, 'Mandeville', 30.36, -90.07)`, [ITEM, POSTER]);
await db.query("INSERT INTO public.declutter_item_photos(item_id, seller_id, storage_path, position) VALUES ($1, $2, $3, 1)", [ITEM, POSTER, `${POSTER}/declutter/${ITEM}/1.jpg`]);
await db.query("INSERT INTO public.declutter_haul_aways(item_id, job_id, prior_status) VALUES ($1, $2, 'live')", [ITEM, JOBS.haul]);
await db.exec("SET session_replication_role = origin");

const state = (id) => one("SELECT status || '/' || payment_status FROM public.jobs WHERE id = $1", [id]);
const claim = (id) => attempt(`UPDATE public.jobs SET payment_status = 'cancelling' WHERE id = '${id}' AND status = 'completed' AND payment_status = 'payout_pending' RETURNING id`);
const CANCEL = `status = 'cancelled', payment_status = 'refunded', cancelled_at = now(), cancelled_by = '${ADMIN}', cancellation_reason = '[ADMIN REFUND] x'`;
const close = (id) => attempt(`UPDATE public.jobs SET ${old ? CANCEL : "payment_status = 'refunded'"} WHERE id = '${id}' AND status = 'completed' AND payment_status IN ('cancelling', 'refunded') RETURNING id`);
const asServer = async (fn) => {
  await db.exec("SET ROLE service_role; SET request.jwt.claim.role = 'service_role'; SET request.jwt.claims = '{\"role\":\"service_role\"}'");
  try { return await fn(); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; RESET request.jwt.claims"); }
};
const asMember = async (id, sql) => {
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.role = 'authenticated'; SET request.jwt.claim.sub = '${id}'; SET request.jwt.claims = '{"role":"authenticated","sub":"${id}"}'`);
  try { return await attempt(sql); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; RESET request.jwt.claims; SET request.jwt.claim.sub = ''"); }
};

for (const [name, id] of Object.entries(JOBS)) {
  const claimed = await asServer(() => claim(id));
  check(`${name}: the refund's claim lands, and a second tap's does not`, claimed.rows?.length === 1 && (await asServer(() => claim(id))).rows?.length === 0, claimed);
  const closed = await asServer(() => close(id));
  check(`${name}: it closes completed / refunded in one go`, closed.rows?.length === 1 && (await state(id)) === "completed/refunded", { closed, now: await state(id) });
  check(`${name}: closing it again changes nothing`, (await asServer(() => close(id))).rows?.length === 1 && (await state(id)) === "completed/refunded");
}

check("no payout list holds any of them", (await one("SELECT count(*)::int FROM public.jobs WHERE payment_status IN ('escrow', 'payout_pending')")) === 0
  && (await one("SELECT count(*)::int FROM public.crew_members_due_early_payout()")) === 0);
check("the haul-away item is back on sale, once", (await one("SELECT status FROM public.declutter_items WHERE id = $1", [ITEM])) === "live"
  && (await one("SELECT count(*)::int FROM public.notifications WHERE title = 'Back on sale'")) === 1);
check("the database tells the Helpr nothing on this close (the edge function does)", (await one("SELECT count(*)::int FROM public.notifications WHERE user_id IN ($1, $2)", [HELPER, MATE])) === 0);

// 20261228052849: our fee sums leave a refunded job out; the counts of finished jobs keep it.
await db.exec(`SET session_replication_role = replica; UPDATE public.jobs SET platform_fee_amount = 5, customer_fee_amount = 1, parish = 'St. Tammany', helper_id = '${HELPER}', is_group_job = false, updated_at = now(), poster_completed_at = now(); UPDATE public.jobs SET payment_status = 'released' WHERE id = '${JOBS.visit}'; SET session_replication_role = origin`);
const digest = await one("SELECT public.owner_daily_summary_stats(now() - interval '1 day')");
check("the owner's email counts 4 finished jobs and one job's fee", digest.jobs_completed === 4 && Number(digest.job_fee_revenue) === 5, digest);
await db.exec(`SET request.jwt.claim.sub = '${ADMIN}'`);
const parish = (await db.query("SELECT completed_jobs_30d AS n, revenue_30d::float AS rev FROM public.get_parish_activity(50) WHERE parish = 'St. Tammany'")).rows[0];
await db.exec("SET request.jwt.claim.sub = ''");
check("the admin's parish card counts 4 finished jobs and one job's fees", parish?.n === 4 && parish?.rev === 6, parish);

// The guard is untouched: nobody but an admin moves a finished job's status.
await db.exec("SET session_replication_role = replica; UPDATE public.jobs SET payment_status = 'payout_pending', status = 'completed'; SET session_replication_role = origin");
const server = await asServer(() => attempt(`UPDATE public.jobs SET status = 'cancelled' WHERE id = '${JOBS.plain}' RETURNING id`));
check("the server still can't cancel a finished job", /Invalid job status transition: completed -> cancelled/.test(server.err ?? ""), server);
for (const [who, id] of [["poster", POSTER], ["Helpr", HELPER]]) {
  for (const set of ["status = 'cancelled'", "status = 'open'", "payment_status = 'refunded'"]) {
    const r = await asMember(id, `UPDATE public.jobs SET ${set} WHERE id = '${JOBS.plain}' RETURNING id`);
    check(`the ${who} still can't write ${set}`, (!!r.err || r.rows.length === 0) && (await state(JOBS.plain)) === "completed/payout_pending", r);
  }
}
console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ""}`);
process.exit(fails ? 1 : 0);
