#!/usr/bin/env node
/**
 * PGlite proof for JPO-16 (20261228081332): a crew job offered to one Helpr is one spot offered to them, and the other
 * spots are open to everyone at once. Every migration replayed, the real functions and triggers together.
 *
 *   node src/test/pglite/crewDirectOffer.pglite.mjs                     # GREEN (the migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/crewDirectOffer.pglite.mjs  # RED: the offer nobody can accept
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const MIG = "20261228081332_crew_direct_offer_takes_a_spot.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const db = await allMigrationsDb({ before: "20261228081332" });
const apply = async () => { if (!skip) await db.exec(readFileSync(MIGRATIONS_DIR + MIG, "utf8")); };

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 300)}`}`); };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [ANN, BEN, CAT, DOT, EVE] = [1, 2, 3, 4, 5].map(uid);
const q = async (sql, p = []) => (await db.query(sql, p)).rows;

async function as(sub, sql, params = []) {
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', $2, true)", [sub, JSON.stringify({ sub, role: "authenticated", aal: "aal1" })]);
    await db.exec("SET LOCAL ROLE authenticated");
    const { rows } = await db.query(sql, params);
    await db.exec("COMMIT");
    return { rows };
  } catch (e) {
    await db.exec("ROLLBACK");
    return { err: e.message };
  }
}

await db.exec("SET session_replication_role = replica");
for (const [id, name, i] of [[ANN, "Ann Arceneaux", 1], [BEN, "Ben Breaux", 2], [CAT, "Cat Comeaux", 3], [DOT, "Dot Dupre", 4], [EVE, "Eve Elder", 5]]) {
  await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `u${i}@example.test`]);
  await db.query(`INSERT INTO public.profiles(user_id, full_name, email, email_verified, parish, stripe_account_id, stripe_payouts_enabled, date_of_birth)
    VALUES ($1, $2, $3, true, 'Lafayette', 'acct_' || $4::text, true, '1990-01-01') ON CONFLICT (user_id) DO UPDATE SET full_name = excluded.full_name, email_verified = true, parish = 'Lafayette', stripe_account_id = excluded.stripe_account_id, stripe_payouts_enabled = true`, [id, name, `u${i}@example.test`, String(i)]);
}
await db.query("UPDATE public.profiles SET terms_version_accepted = public.current_terms_version(), terms_accepted_at = now()");
await db.exec("SET session_replication_role = origin");

let n = 0;
/** An unpaid post (the row Post a job inserts), offered to one Helpr. */
async function post(over = {}) {
  const row = { id: `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, "0")}`, title: `Move a couch ${n}`, description: "Two flights", category: "moving", budget: 100, location: "1 Oak St, Lafayette, LA 70501", parish: "Lafayette",
    customer_id: ANN, status: "open", payment_status: "unpaid", date_needed: `2027-0${1 + Math.floor(n / 28) + 5}-${String(1 + (n % 28)).padStart(2, "0")}`, start_time: "09:00", is_group_job: true, helpers_needed: 3,
    offered_to_helper_id: BEN, direct_offer_status: "pending", direct_offer_expires_at: new Date(Date.now() + 24 * 3600e3).toISOString(), ...over };
  const keys = Object.keys(row);
  await db.exec("SET session_replication_role = replica");
  await db.query(`INSERT INTO public.jobs(${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
  await db.exec("SET session_replication_role = origin");
  return row.id;
}
const fund = (id, to = "held") => db.query("UPDATE public.jobs SET payment_status = $2 WHERE id = $1", [id, to]);
const job = async (id) => (await q("SELECT * FROM public.jobs WHERE id = $1", [id]))[0];
const seats = (id) => q("SELECT * FROM public.group_job_helpers WHERE job_id = $1 ORDER BY slot_no", [id]);
const notes = (id, u) => q("SELECT title, message FROM public.notifications WHERE user_id = $2 AND (job_id = $1 OR link LIKE '%' || $1::text || '%') ORDER BY created_at", [id, u]);
const listed = async (id, u) => (await as(u, "SELECT id FROM public.open_jobs_browse WHERE id = $1", [id])).rows?.length === 1;
const old = (id) => db.query("UPDATE public.jobs SET created_at = now() - interval '3 days' WHERE id = $1", [id]);

// A job stuck before the fix: funded, offer pending, nobody else can see it.
const stuck = await post();
await db.exec("SET session_replication_role = replica");
await fund(stuck); await old(stuck);
await db.exec("SET session_replication_role = origin");
for (let i = 0; i < 3; i++) await apply();
if (!skip) console.log("applied 3x");
check("an already stuck job is repaired: Ben holds one spot", (await seats(stuck)).length === 1, await seats(stuck));
check("an already stuck job is listed for everyone else", await listed(stuck, CAT), await job(stuck));
check("replays never seat twice or tell Ben twice", (await notes(stuck, BEN)).length === 1, await notes(stuck, BEN));

for (let size = 2; size <= 10; size++) {
  const id = await post({ helpers_needed: size, budget: 101 });
  await fund(id);
  const [s] = await seats(id);
  const j = await job(id);
  check(`crew of ${size}: the offer is one unanswered spot`, !!s && s.helper_id === BEN && s.helper_confirmed_at === null && s.response_deadline !== null, { s, j: j.direct_offer_status });
  check(`crew of ${size}: the job is still open with no offer on it`, j.status === "open" && j.offered_to_helper_id === null && j.direct_offer_status === null, j.direct_offer_status);
  check(`crew of ${size}: ${size - 1} spots are free for everyone`, (await q("SELECT public.crew_spots_open($1) AS c", [id]))[0].c === size - 1, await q("SELECT public.crew_spots_open($1) AS c", [id]));
  check(`crew of ${size}: Ben's share is his slot's share`, s?.share_cents === Math.floor(10100 / size) + (10100 % size > 0 ? 1 : 0), s?.share_cents);
}

// One offer, answered yes, card held then charged.
let id = await post({ helpers_needed: 2 });
check("before the money arrives nothing changes", (await job(id)).direct_offer_status === "pending" && (await seats(id)).length === 0);
await fund(id); await old(id);
let bn = await notes(id, BEN);
check("Ben gets one offer notice, with the time to answer by", bn.length === 1 && /offer/i.test(bn[0].title) && /accept by/.test(bn[0].message), bn);
check("Ben is not also told about a new job nearby", (await q("SELECT 1 FROM public.parish_match_alert_queue WHERE job_id = $1 AND user_id = $2", [id, BEN])).length === 0);
check("Cat is queued to hear about the free spot", (await q("SELECT 1 FROM public.parish_match_alert_queue WHERE job_id = $1 AND user_id = $2", [id, CAT])).length === 1);
check("Cat sees the job", await listed(id, CAT));
const dl = (await seats(id))[0]?.response_deadline;
check("the window is the 24 hours Ann picked", dl && Math.abs(new Date(dl) - Date.now() - 24 * 3600e3) < 5 * 60e3, dl);
let r = await as(BEN, "SELECT public.rpc_group_member_confirm($1)", [id]);
check("Accept on a held card waits for the charge", /payment_not_captured/.test(r.err ?? ""), r);
await fund(id, "escrow");
r = await as(BEN, "SELECT public.rpc_group_member_confirm($1)", [id]);
check("Accept goes through once the card is charged", !r.err && (await seats(id))[0]?.helper_confirmed_at !== null, r);
check("Ann is told Ben has his spot", (await notes(id, ANN)).some((x) => /Ben B\. confirmed their spot/.test(x.title)), await notes(id, ANN));
check("the charge does not offer the job again", (await notes(id, BEN)).length === 1, await notes(id, BEN));

// The other spot: Cat applies and is picked; the crew is full.
r = await as(CAT, "SELECT public.apply_to_job($1, 'I can help')", [id]);
const app = (await q("SELECT id FROM public.applications WHERE job_id = $1 AND helper_id = $2", [id, CAT]))[0];
check("Cat can apply while Ben's spot is his", !!app, r);
if (app) {
  await db.query("UPDATE public.profiles SET idv_status = 'verified', stripe_identity_verified = true WHERE user_id = $1", [ANN]);
  r = await as(ANN, "SELECT * FROM public.accept_group_application($1)", [app.id]);
  check("Ann fills the second spot and the crew is full", r.rows?.[0]?.roster_complete === true, r);
  check("shares add up to the budget", (await seats(id)).reduce((a, s) => a + s.share_cents, 0) === 10000, await seats(id));
  check("a full crew is booked", (await job(id)).status === "accepted");
}

// Declined, and left to run out: the spot reopens, no strike.
id = await post(); await fund(id, "escrow"); await old(id);
r = await as(BEN, "SELECT public.helper_cancel_booking($1)", [id]);
check("Ben can say no", !r.err && (await seats(id)).length === 0, r);
check("the job stays open and listed after a no", (await job(id)).status === "open" && await listed(id, CAT));
id = await post(); await fund(id);
await db.query("UPDATE public.group_job_helpers SET response_deadline = now() - interval '1 minute' WHERE job_id = $1", [id]);
await db.query("SELECT public.expire_unanswered_offers()");
check("an unanswered offer runs out and frees the spot", (await seats(id)).length === 0 && (await q("SELECT public.crew_spots_open($1) c", [id]))[0].c === 3);
check("no strike for either", (await q("SELECT count(*)::int c FROM public.user_violations WHERE user_id = $1", [BEN]))[0].c === 0);

// Many offers at once: one spot each, on their own jobs.
const many = [];
for (const h of [BEN, CAT, DOT]) { const j = await post({ offered_to_helper_id: h }); await fund(j); many.push([j, h]); }
const ok = [];
for (const [j, h] of many) ok.push((await seats(j)).map((s) => s.helper_id).join() === h);
check("three crews offered to three Helprs: each has their own spot", ok.every(Boolean), ok);

// An offer that cannot be taken never stops the payment and never hides the job.
await db.exec("SET session_replication_role = replica");
await db.query("INSERT INTO public.user_blocks(blocker_id, blocked_id, reason) VALUES ($1, $2, 'x')", [DOT, ANN]);
await db.exec("SET session_replication_role = origin");
id = await post({ offered_to_helper_id: DOT }); await fund(id); await old(id);
check("offered across a block: paid, no spot, open to the rest", (await job(id)).payment_status === "held" && (await seats(id)).length === 0 && await listed(id, CAT), await job(id));
const an = await notes(id, ANN);
check("Ann is told, in words that name no block", an.some((x) => x.title === "Direct offer closed" && !/block/i.test(x.message)), an);
await db.query("UPDATE public.profiles SET ban_status = 'banned' WHERE user_id = $1", [EVE]);
id = await post({ offered_to_helper_id: EVE }); await fund(id);
check("offered to a closed account: paid and open", (await job(id)).payment_status === "held" && (await seats(id)).length === 0 && (await job(id)).direct_offer_status === null, await job(id));

// A one-person job's offer (Book) works as before.
id = await post({ is_group_job: false, helpers_needed: 1 }); await fund(id, "escrow"); await old(id);
check("a one-person offer stays a direct offer", (await job(id)).direct_offer_status === "pending" && !(await listed(id, CAT)));
r = await as(BEN, "SELECT public.respond_to_direct_offer($1, true) AS a", [id]);
check("a one-person offer is accepted as before", (await job(id)).helper_id === BEN, r);

console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
