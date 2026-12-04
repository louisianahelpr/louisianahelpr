#!/usr/bin/env node
/**
 * PGlite proof for 20261203202032_failed_bank_cancel_tells_unaccepted.sql (JOB-499, Q1972): when a failed bank payment
 * cancels a hired job, everyone the function counts as hired but who had not confirmed (a crew member with no
 * helper_confirmed_at, a single job's unconfirmed Helpr, a pending direct offeree) gets exactly one "Job cancelled"
 * notice, "This job was cancelled; nothing is owed.", and nobody already told by the confirmed-Helpr notice is told
 * twice. Nothing else moves: the same outcome (bar the new unaccepted_told key), the same job row, the same poster
 * notice and the same confirmed-Helpr notices as the base definition.
 *
 *   node src/test/pglite/failedBankCancelTellsUnaccepted.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/failedBankCancelTellsUnaccepted.pglite.mjs  # RED (base definition)
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/failedBankCancelTellsUnaccepted.pglite.mjs
 *
 * World: two databases. BASE = 20261103010231's definition (the newest before this one). NEW = the same base, then
 * this migration 3x. pglite from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const root = new URL("../../../", import.meta.url).pathname;
const BASE_MIG = `${root}supabase/migrations/20261103010231_failed_bank_cancel_reposts_the_job.sql`;
const MIG = `${root}supabase/migrations/20261203202032_failed_bank_cancel_tells_unaccepted.sql`;
const NEW = process.env.MIGRATION_PATH ?? MIG;
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running on the base definition only (expect FAILs)");

const baseText = readFileSync(BASE_MIG, "utf8");
const BASE = baseText.slice(baseText.indexOf("CREATE OR REPLACE FUNCTION"));

const P = "11111111-1111-1111-1111-111111111111"; // poster
const H = "22222222-2222-2222-2222-222222222222"; // confirmed Helpr / crew member
const H2 = "33333333-3333-3333-3333-333333333333"; // hired, not confirmed
const O = "44444444-4444-4444-4444-444444444444"; // pending direct offeree
const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TYPE job_status AS ENUM ('open','accepted','in_progress','completed','cancelled','disputed');
CREATE TABLE public.jobs (
  id uuid primary key, title text, customer_id uuid, helper_id uuid, helper_confirmed_at timestamptz,
  helper_completed_at timestamptz, status job_status, payment_status text, stripe_payment_intent_id text,
  stripe_session_id text, is_group_job boolean default false, offered_to_helper_id uuid, direct_offer_status text,
  direct_offer_expires_at timestamptz, recurrence_days int[], parent_job_id uuid, cancelled_by uuid,
  cancelled_at timestamptz, cancellation_reason text, late_cancellation boolean, cancellation_fee numeric,
  cancellation_fee_status text);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, helper_confirmed_at timestamptz, helper_completed_at timestamptz);
CREATE TABLE public.payout_transfers (id uuid primary key default gen_random_uuid(), job_id uuid, status text);
CREATE TABLE public.dispute_settlement_claims (job_id uuid primary key, action text);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, job_id uuid, title text, message text, type text, link text, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
-- The money gate the offeree arm reads (Q2093), as 20260907060556_gate_helper_award_on_funded_escrow.sql defines it on prod.
CREATE OR REPLACE FUNCTION public.job_payment_is_funded(p_payment_status text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp
AS $fn$ SELECT COALESCE(p_payment_status, '') = ANY (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text]); $fn$;
`;

async function world(applyNew) {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(BASE);
  if (applyNew) {
    const sql = readFileSync(NEW, "utf8");
    for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
  }
  return db;
}

const T = "2026-11-01T12:00:00Z";
// helper/confirmed: jobs.helper_id + helper_confirmed_at. crew: [helper_id, confirmed?]. offer: pending offeree.
// expect: the user ids that must get exactly one new notice.
const SCENARIOS = [
  { name: "crew: one confirmed, one hired not confirmed", status: "accepted", crew: [[H, true], [H2, false]], expect: [H2] },
  { name: "pending direct offer, nobody hired yet", status: "open", offer: O, expect: [O] },
  { name: "single job, Helpr hired but not confirmed", status: "accepted", helper: H2, confirmed: false, expect: [H2] },
  { name: "single job, confirmed Helpr", status: "accepted", helper: H, confirmed: true, expect: [] },
  { name: "crew all confirmed", status: "in_progress", crew: [[H, true], [H2, true]], expect: [] },
  { name: "unconfirmed crew member is also the pending offeree (told once)", status: "accepted", crew: [[H, true], [O, false]], offer: O, expect: [O] },
  { name: "pending offeree already told as a confirmed crew member (not told again)", status: "accepted", crew: [[H, true]], offer: H, expect: [] },
  { name: "crew row with no helper yet (open seat)", status: "accepted", crew: [[H, true], [null, false]], expect: [] },
  { name: "nobody hired (not_hired, no write)", status: "open", expect: [] },
  { name: "a payout row (payout_moving, no write)", status: "accepted", helper: H2, confirmed: false, transfer: "pending", expect: [] },
  { name: "a part done on the crew (not_cancellable, no write)", status: "in_progress", crew: [[H, true], [H2, false]], crewDone: true, expect: [] },
];

const NEW_LINE = "This job was cancelled; nothing is owed.";

async function run(db) {
  const q = async (s, p = []) => (await db.query(s, p)).rows;
  const out = [];
  for (const [i, s] of SCENARIOS.entries()) {
    const J = `00000000-0000-0000-0000-${String(i + 1).padStart(12, "0")}`;
    await q(`insert into jobs (id, title, customer_id, helper_id, helper_confirmed_at, status, payment_status, stripe_payment_intent_id,
                               stripe_session_id, is_group_job, offered_to_helper_id, direct_offer_status, direct_offer_expires_at)
             values ($1, 'Mow the yard', $2, $3, $4, $5::job_status, 'escrow', 'pi_x', 'cs_x', $6, $7, $8, $9)`,
      [J, P, s.helper ?? null, s.helper && s.confirmed ? T : null, s.status, !!s.crew,
        s.offer ?? null, s.offer ? "pending" : null, s.offer ? "2026-11-05T12:00:00Z" : null]);
    for (const [uid, conf] of s.crew ?? []) {
      await q(`insert into group_job_helpers (job_id, helper_id, helper_confirmed_at, helper_completed_at) values ($1, $2, $3, $4)`,
        [J, uid, conf ? T : null, s.crewDone && conf ? T : null]);
    }
    if (s.transfer) await q(`insert into payout_transfers (job_id, status) values ($1, $2)`, [J, s.transfer]);
    await db.exec(`SET ROLE service_role`);
    const r = (await q(`select public.cancel_job_after_failed_bank_payment($1, 'pi_x', null) v`, [J]))[0].v;
    await db.exec(`RESET ROLE`);
    const job = (await q(`select status::text, payment_status, stripe_session_id, cancelled_by, cancellation_reason, late_cancellation,
                                 cancellation_fee, cancellation_fee_status, direct_offer_status, direct_offer_expires_at,
                                 (cancelled_at is not null) cancelled
                            from jobs where id = $1`, [J]))[0];
    const poster = await q(`select title, message, type, link from notifications where job_id = $1 and user_id = $2 order by created_at`, [J, P]);
    const all = await q(`select user_id, title, message, type, link from notifications where job_id = $1 and user_id <> $2 order by created_at`, [J, P]);
    const fresh = all.filter((n) => n.message.endsWith(NEW_LINE));
    const old = all.filter((n) => !n.message.endsWith(NEW_LINE));
    out.push({ J, s, r, job, poster, old, fresh });
  }
  return out;
}

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(ok ? "PASS" : "FAIL", name, ok ? "" : (detail ?? "")); };

const baseDb = await world(false);
const newDb = await world(!skip);
const A = await run(baseDb);
const B = await run(newDb);

let freshTotal = 0;
for (let i = 0; i < SCENARIOS.length; i++) {
  const a = A[i], b = B[i];
  const name = a.s.name;
  const { unaccepted_told: told, ...rest } = b.r;
  check(`${name}: same outcome (bar unaccepted_told)`, JSON.stringify(a.r) === JSON.stringify(rest), `${JSON.stringify(a.r)} vs ${JSON.stringify(b.r)}`);
  check(`${name}: same job row`, JSON.stringify(a.job) === JSON.stringify(b.job), `${JSON.stringify(a.job)} vs ${JSON.stringify(b.job)}`);
  check(`${name}: same poster notice`, JSON.stringify(a.poster) === JSON.stringify(b.poster), `${JSON.stringify(a.poster)} vs ${JSON.stringify(b.poster)}`);
  check(`${name}: same confirmed-Helpr notices`, JSON.stringify(a.old) === JSON.stringify(b.old), `${JSON.stringify(a.old)} vs ${JSON.stringify(b.old)}`);
  const got = b.fresh.map((n) => n.user_id).sort();
  const want = [...a.s.expect].sort();
  check(`${name}: exactly one "nothing is owed" notice for each of ${JSON.stringify(want)}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
  freshTotal += b.fresh.length;
  for (const n of b.fresh) {
    check(`${name}: new notice wording, title, type and link`,
      n.title === "Job cancelled" && n.message === `"Mow the yard": ${NEW_LINE}` && n.type === "warning" && n.link === `/jobs?job=${b.J}`,
      JSON.stringify(n));
  }
  const oldIds = new Set(b.old.map((n) => n.user_id));
  check(`${name}: nobody gets both notices`, b.fresh.every((n) => !oldIds.has(n.user_id)), JSON.stringify(b.fresh));
  if (b.r.outcome === "cancelled") {
    check(`${name}: unaccepted_told lists exactly the people told`, JSON.stringify([...(told ?? [])].sort()) === JSON.stringify(want), JSON.stringify(told));
  }
}
// Inventory floor: the new notice really fires (4 scenarios expect one each).
check("new notices written across the scenarios", freshTotal === 4, String(freshTotal));

const acl = (await newDb.query(`select has_function_privilege('anon', 'public.cancel_job_after_failed_bank_payment(uuid,text,uuid)', 'EXECUTE') a,
                             has_function_privilege('authenticated', 'public.cancel_job_after_failed_bank_payment(uuid,text,uuid)', 'EXECUTE') u,
                             has_function_privilege('service_role', 'public.cancel_job_after_failed_bank_payment(uuid,text,uuid)', 'EXECUTE') s`)).rows[0];
check("grants: anon and authenticated cannot execute; service_role can", !acl.a && !acl.u && acl.s, JSON.stringify(acl));

const failed = results.filter((x) => !x).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
