#!/usr/bin/env node
/**
 * PGlite proof for 20261221202006_badge_reads_schedule_asks.sql (JOB-206): my_badge_reads(['schedule_asks']) returns
 * only the jobs whose LIVE date/time request waits on the caller. A later migration (20261221210810_*.sql) states the function
 * again for the shop section, so it is applied next and the same checks run on the definition that wins. Run: node src/test/pglite/job206ScheduleAsksBadge.pglite.mjs
 */
import { readFileSync } from "node:fs";
import os from "node:os";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

const SQL = readFileSync(new URL("../../../supabase/migrations/20261221202006_badge_reads_schedule_asks.sql", import.meta.url), "utf8");
const LATER = /CREATE OR REPLACE FUNCTION public\.my_badge_reads\([\s\S]*?\n(\$\w*\$);/i.exec(
  readFileSync(new URL("../../../supabase/migrations/20261221210810_sho331_sho482_sho483_badge_reads_shop_steps.sql", import.meta.url), "utf8"))[0];
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const JOB = (n) => `00000000-0000-4000-8000-00000000000${n}`;
let failed = 0;
const ok = (cond, name, detail = "") => {
  if (!cond) failed++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : ` ${detail}`}`);
};

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO authenticated;
CREATE TABLE public.job_schedule_change_requests (job_id uuid, requested_by uuid, responder_id uuid, status text, expires_at timestamptz);
ALTER TABLE public.job_schedule_change_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY both_parties ON public.job_schedule_change_requests FOR SELECT TO authenticated
  USING (requested_by = (SELECT auth.uid()) OR responder_id = (SELECT auth.uid()));
GRANT SELECT ON public.job_schedule_change_requests TO authenticated;
INSERT INTO public.job_schedule_change_requests VALUES
  ('${JOB(1)}', '${B}', '${A}', 'pending', now() + interval '1 day'),
  ('${JOB(2)}', '${B}', '${A}', 'pending', now() - interval '1 minute'),
  ('${JOB(3)}', '${B}', '${A}', 'declined', now() + interval '1 day'),
  ('${JOB(4)}', '${A}', '${B}', 'pending', now() + interval '1 day');
`);
for (let i = 0; i < 3; i++) await db.exec(SQL);

async function asks(uid) {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', false); SET ROLE authenticated;`);
  const r = await db.query("SELECT public.my_badge_reads(ARRAY['schedule_asks']) AS j");
  await db.exec("RESET ROLE;");
  return r.rows[0].j;
}
for (const [file, sql] of [["202006", null], ["210810", LATER]]) {
  if (sql) {
    await db.exec("GRANT SELECT ON public.job_schedule_change_requests TO authenticated;");
    for (let i = 0; i < 3; i++) await db.exec(sql);
  }
  const a = await asks(A);
  ok(JSON.stringify(a.schedule_asks) === JSON.stringify([JOB(1)]), `${file}: the responder gets the one live request (not the expired or answered ones, nor the one they asked)`, JSON.stringify(a));
  const b = await asks(B);
  ok(JSON.stringify(b.schedule_asks) === JSON.stringify([JOB(4)]), `${file}: the other side gets only the request put to them`, JSON.stringify(b));
  await db.exec("REVOKE SELECT ON public.job_schedule_change_requests FROM authenticated;");
  const denied = await asks(A);
  ok("schedule_asks" in denied && denied.schedule_asks === null, `${file}: a failed read answers null, so the app falls back to its own read`, JSON.stringify(denied));
}

console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
