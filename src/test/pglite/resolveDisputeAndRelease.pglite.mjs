#!/usr/bin/env node
/**
 * PGlite proof for 20261221202004_resolve_dispute_and_release (JOB-215): the dispute's close and the payout's
 * schedule land together or not at all.
 *
 *   node src/test/pglite/resolveDisputeAndRelease.pglite.mjs
 *
 * The RPC runs VERBATIM, applied 3x. jobs/disputes/dispute_settlement_claims are cut down to the columns it
 * reads, and trg_hold stands in for the real refusals (a refund request or ban review holding the money):
 * a BEFORE UPDATE that raises on escrow -> payout_pending, the same shape as
 * trg_refuse_payout_pending_while_refund_requested.
 */
import { PGlite, readMigration } from "./seriesWorld.mjs";

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const POSTER = "11111111-1111-1111-1111-111111111111";
const HELPR = "22222222-2222-2222-2222-222222222222";
const JOB = "20000000-0000-4000-8000-000000000001";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status public.job_status, payment_status text,
  dispute_status text, dispute_resolved_at timestamptz, helper_completed_at timestamptz, poster_completed_at timestamptz,
  payout_scheduled_at timestamptz, held boolean DEFAULT false);
CREATE TABLE public.disputes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, opener_id uuid, status text, decided_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.dispute_settlement_claims (job_id uuid, action text, claimed_at timestamptz DEFAULT now(), money_step_at timestamptz);
CREATE FUNCTION public.dispute_settlement_claim_ttl() RETURNS interval LANGUAGE sql IMMUTABLE AS $$ SELECT interval '10 minutes' $$;
CREATE FUNCTION public.hold() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF NEW.held AND NEW.payment_status = 'payout_pending' AND OLD.payment_status = 'escrow' THEN RAISE EXCEPTION 'refund_request_open'; END IF; RETURN NEW; END $$;
CREATE TRIGGER trg_hold BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.hold();
`);
const MIG = readMigration("20261221202004_resolve_dispute_and_release.sql");
for (let i = 0; i < 3; i++) await db.exec(MIG);

const world = async (job = {}) => {
  const j = { status: "disputed", payment_status: "escrow", done: "now()", held: false, opener: POSTER, ...job };
  await db.exec(`TRUNCATE public.jobs, public.disputes, public.dispute_settlement_claims;
    INSERT INTO public.jobs VALUES ('${JOB}','${POSTER}','${HELPR}','${j.status}','${j.payment_status}','open',NULL,${j.done},NULL,NULL,${j.held});
    INSERT INTO public.disputes (job_id, opener_id, status) VALUES ('${JOB}','${j.opener}','open');`);
};
const run = async (user = POSTER) => {
  try { return { out: (await db.query(`SELECT public.resolve_dispute_and_release('${JOB}','${user}', now() + interval '3 days') r`)).rows[0].r }; }
  catch (e) { return { err: e.message }; }
};
const state = async () => (await db.query(`SELECT j.status::text s, j.payment_status p, j.dispute_status ds, j.payout_scheduled_at pay, j.poster_completed_at pd, d.status d
  FROM public.jobs j JOIN public.disputes d ON d.job_id = j.id`)).rows[0];
const untouched = (s) => s.s === "disputed" && s.p === "escrow" && s.d === "open" && s.ds === "open" && s.pay === null && s.pd === null;

await world();
let r = await run(); let s = await state();
check("S1 success closes the dispute and schedules the payout", r.out === "released" && s.s === "completed" && s.p === "payout_pending" && s.d === "withdrawn" && s.ds === "resolved" && s.pay && s.pd, JSON.stringify({ r, s }));
const pay1 = String(s.pay);
r = await run(); s = await state();
check("S2 a second tap changes nothing", r.out === "not_disputed" && String(s.pay) === pay1, JSON.stringify(r));

for (const [name, job, setup, want, user] of [
  ["R1 a refund request holding the money", { held: true }, "", /refund_request_open/],
  ["R2 an admin settling it", {}, `INSERT INTO public.dispute_settlement_claims VALUES ('${JOB}','release', now(), now())`, /dispute_settlement_in_progress/],
  ["R3 no done from the Helpr", { done: "NULL" }, "", /before_helpr_done/],
  ["R4 money not held", { payment_status: "escrow" }, `UPDATE public.jobs SET payment_status = 'refunded'`, /not_held/],
  ["R5 the Helpr opened it", { opener: HELPR }, "", /not_opener/],
  ["R6 the Helpr calling", {}, "", /not_opener/, HELPR],
]) {
  await world(job);
  if (setup) await db.exec(setup);
  r = await run(user); s = await state();
  if (name.startsWith("R4")) s.p = "escrow";
  check(`${name}: refused, and the dispute is still open with nothing moved`, want.test(r.err ?? "") && untouched(s), JSON.stringify({ r, s }));
}
await world({ payment_status: "payout_pending" });
r = await run(); s = await state();
check("S3 approved before the dispute: only the case closes, its payout stands", r.out === "already_released" && s.s === "completed" && s.p === "payout_pending" && s.d === "withdrawn", JSON.stringify({ r, s }));
await world();
await db.exec(`INSERT INTO public.dispute_settlement_claims VALUES ('${JOB}','sweep', now() - interval '1 hour', NULL)`);
r = await run();
check("S4 an expired sweep claim does not block", r.out === "released", JSON.stringify(r));
const acl = (await db.query(`SELECT r, has_function_privilege(r, 'public.resolve_dispute_and_release(uuid,uuid,timestamptz)', 'EXECUTE') ok FROM unnest(ARRAY['anon','authenticated','service_role']) r`)).rows;
check("A1 service role only", acl.every((a) => a.ok === (a.r === "service_role")), JSON.stringify(acl));
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
