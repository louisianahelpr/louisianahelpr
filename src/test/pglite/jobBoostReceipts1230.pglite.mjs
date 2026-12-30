#!/usr/bin/env node
/**
 * PGlite proof for 20261230150343_job_boost_receipts.sql (owner question 27): every migration replayed in order.
 *
 *   node src/test/pglite/jobBoostReceipts1230.pglite.mjs            # GREEN (the migration is then applied twice more)
 *   BEFORE=1 node src/test/pglite/jobBoostReceipts1230.pglite.mjs   # RED: the chain without it
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const FILE = "20261230150343_job_boost_receipts.sql";
const before = process.env.BEFORE === "1";
const db = await allMigrationsDb(before ? { before: "20261230150343" } : {});
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const attempt = async (sql, params) => { try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { err: e.message }; } };
let seq = 0;
const uid = () => `${String(++seq).padStart(8, "0")}-0000-4000-8000-000000000000`;
const [POSTER, OTHER, JOB, GONE, ITEM_BUMP] = [uid(), uid(), uid(), uid(), uid()];
const replica = async (fn) => { await db.exec("SET session_replication_role = replica"); try { return await fn(); } finally { await db.exec("SET session_replication_role = origin"); } };
const asRole = async (role, id, sql, params) => {
  await db.exec(`SET ROLE ${role}; SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id ?? ""}'; SET request.jwt.claims = '${JSON.stringify({ role, ...(id ? { sub: id } : {}) })}'`);
  try { return await attempt(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; RESET request.jwt.claims; SET request.jwt.claim.sub = ''"); }
};
await replica(async () => {
  for (const id of [POSTER, OTHER]) await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 8)}@pglite-proof.dev`]);
  await db.query("INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, status, date_needed, start_time) VALUES ($1, 'Mow the yard', 'A job to do', 'cleaning', 50, '1 Oak St', $2, 'open', '2027-01-20', '10:00')", [JOB, POSTER]);
  await db.query("INSERT INTO public.declutter_bumps(id, seller_id, attempt_id, days, amount_cents, status, paid_at) VALUES ($1, $2, $3, 1, 100, 'paid', now())", [ITEM_BUMP, POSTER, uid()]);
});
// What the webhook sends (PostgREST's upsert with ignoreDuplicates), as the service key.
const pay = (payer, job, cents, session, pi) => asRole("service_role", null,
  "INSERT INTO public.job_boost_payments(payer_id, job_id, amount_cents, stripe_session_id, stripe_payment_intent_id) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (stripe_session_id) DO NOTHING", [payer, job, cents, session, pi]);
const mine = async (who) => { const r = await asRole("authenticated", who, "SELECT kind, order_id, title, charged_cents AS paid, refunded_cents AS back FROM public.my_card_extras() ORDER BY kind, title NULLS LAST"); return r.err ? r : r.rows; };

const paid = [await pay(POSTER, JOB, 300, "cs_1", "pi_1"), await pay(POSTER, JOB, 300, "cs_1", "pi_1"), await pay(POSTER, GONE, 300, "cs_2", "pi_2"), await pay(OTHER, null, 300, "cs_3", null)];
if (!before) for (let i = 0; i < 2; i++) await db.exec(readFileSync(MIGRATIONS_DIR + FILE, "utf8"));
const list = await mine(POSTER);
check("the payer sees each paid boost once (a second delivery adds nothing), by its job, beside what was there before", JSON.stringify(list) === JSON.stringify([
  { kind: "bump", order_id: null, title: null, paid: 100, back: 0 },
  { kind: "job_boost", order_id: JOB, title: "Mow the yard", paid: 300, back: 0 },
  { kind: "job_boost", order_id: null, title: null, paid: 300, back: 0 }]), { list, paid });
check("nobody sees another member's boost", (await mine(OTHER)).length === 1, await mine(OTHER));
const back = await asRole("service_role", null, "UPDATE public.job_boost_payments SET returned_cents = 100 WHERE stripe_payment_intent_id = 'pi_1' RETURNING id");
check("what came back is on it", back.rows?.length === 1 && (await mine(POSTER))[1]?.back === 100, back);
check("more back than was paid, a free one and one with no session are refused", /refund_fits/.test((await attempt("UPDATE public.job_boost_payments SET returned_cents = 301 WHERE stripe_session_id = 'cs_1'")).err ?? "")
  && /amount_cents/.test((await pay(POSTER, JOB, 0, "cs_4", null)).err ?? "") && /stripe_session_id/.test((await pay(POSTER, JOB, 300, null, null)).err ?? ""));
const denied = async (role, id, sql) => /permission denied/.test((await asRole(role, id, sql)).err ?? "");
check("no member or visitor reads or writes the table, and a visitor can't call the read", await denied("authenticated", POSTER, "SELECT * FROM public.job_boost_payments")
  && await denied("authenticated", POSTER, `INSERT INTO public.job_boost_payments(payer_id, amount_cents, stripe_session_id) VALUES ('${POSTER}', 1, 'x')`)
  && await denied("anon", null, "SELECT * FROM public.job_boost_payments") && await denied("anon", null, "SELECT * FROM public.my_card_extras()"));
const none = await asRole("authenticated", null, "SELECT * FROM public.my_card_extras()");
check("no one signed in: nothing (a payment whose payer is gone is never matched)", none.rows?.length === 0, none);
await attempt("DELETE FROM auth.users WHERE id = $1", [OTHER]);
const kept = await attempt("SELECT payer_id FROM public.job_boost_payments WHERE stripe_session_id = 'cs_3'");
check("a deleted account leaves the money record with no name on it", kept.rows?.length === 1 && kept.rows[0].payer_id === null, kept);
console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
