#!/usr/bin/env node
/**
 * PGlite proof for 20261130030041_proof_arrays_only_grow_from_clients (Q2839).
 *
 *   node src/test/pglite/proofArraysOnlyGrowFromClients.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/proofArraysOnlyGrowFromClients.pglite.mjs   # RED: prod today
 *
 * Fixture: a jobs table with the columns the trigger reads, RLS on with prod's two UPDATE policies in their
 * column-unlimited shape ("Customers can update their own jobs", "Helpers can update their assigned jobs"), and
 * table-level UPDATE for authenticated (measured live 2026-09-24). The migration is applied 3x, then, as each party:
 *   - the poster cannot empty or shrink the Helpr's proof arrays, on a completed, a disputed, a Helpr-done or an
 *     in-progress job (RED on prod: all work);
 *   - the Helpr cannot remove a photo once the job is completed / disputed / marked done;
 *   - the Helpr can still ADD photos (PhotoProof appends) at any stage, and may still remove one before marking done;
 *   - other columns still update; the service role (e2e teardown, edge functions) and a SECURITY DEFINER RPC
 *     (runs as its owner) can still remove a path.
 * pglite is not a dependency (CLAUDE.md): ~/.lh-pglite (override with PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const NEW = readFileSync(new URL("../../../supabase/migrations/20261130030041_proof_arrays_only_grow_from_clients.sql", import.meta.url).pathname, "utf8");
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against prod's (unguarded) jobs table (expect FAILs)`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const POSTER = "11111111-0000-0000-0000-000000000001";
const HELPR = "11111111-0000-0000-0000-000000000002";
const job = (n) => `22222222-0000-0000-0000-00000000000${n}`;
const B = (n) => `${job(n)}/before-1.jpg`;
const A = (n) => `${job(n)}/after-1.jpg`;

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status text,
  disputed_at timestamptz, helper_completed_at timestamptz, poster_completed_at timestamptz, title text,
  proof_before_urls text[], proof_after_urls text[]);
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, UPDATE ON public.jobs TO authenticated, anon, service_role;
CREATE POLICY "Customers can update their own jobs" ON public.jobs FOR UPDATE TO authenticated
  USING (auth.uid() = customer_id) WITH CHECK (auth.uid() = customer_id);
CREATE POLICY "Helpers can update their assigned jobs" ON public.jobs FOR UPDATE TO authenticated
  USING (auth.uid() = helper_id) WITH CHECK (auth.uid() = helper_id);
CREATE POLICY "parties read" ON public.jobs FOR SELECT TO authenticated
  USING (auth.uid() IN (customer_id, helper_id));
INSERT INTO public.jobs VALUES
  ('${job(1)}', '${POSTER}', '${HELPR}', 'completed',          NULL,  now(), NULL, 'done',      ARRAY['${B(1)}'], ARRAY['${A(1)}']),
  ('${job(2)}', '${POSTER}', '${HELPR}', 'disputed',           now(), now(), NULL, 'disputed',  ARRAY['${B(2)}'], ARRAY['${A(2)}']),
  ('${job(3)}', '${POSTER}', '${HELPR}', 'in_progress',        NULL,  now(), NULL, 'helprdone', ARRAY['${B(3)}'], ARRAY['${A(3)}']),
  ('${job(4)}', '${POSTER}', '${HELPR}', 'in_progress',        NULL,  NULL,  NULL, 'working',   ARRAY['${B(4)}'], ARRAY['${A(4)}']),
  ('${job(5)}', '${POSTER}', '${HELPR}', 'in_progress',        NULL,  NULL,  NULL, 'comeback',  ARRAY['${B(5)}'], ARRAY['${A(5)}']),
  ('${job(6)}', '${POSTER}', '${HELPR}', 'revision_requested', NULL,  NULL,  NULL, 'revision',  ARRAY['${B(6)}'], ARRAY['${A(6)}']),
  ('${job(7)}', '${POSTER}', '${HELPR}', 'cancelled',          NULL,  NULL,  NULL, 'cancelled', ARRAY['${B(7)}'], ARRAY['${A(7)}']),
  ('${job(8)}', '${POSTER}', NULL,       'in_progress',        NULL,  NULL,  NULL, 'nohelpr',   ARRAY['${B(8)}'], ARRAY['${A(8)}']);
-- A "coming back" answer resets helper_completed_at; the refund request it answered stays (lh-authz-rls review #1).
CREATE TABLE public.refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, status text);
ALTER TABLE public.refund_requests ENABLE ROW LEVEL SECURITY; -- unreadable to the caller: the answer must not depend on it
INSERT INTO public.refund_requests (job_id, status) VALUES ('${job(5)}', 'coming_back');
-- A SECURITY DEFINER writer (every RPC runs as its owner): must still pass.
CREATE FUNCTION public.server_detach(p uuid) RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = public AS
  $$ UPDATE public.jobs SET proof_after_urls = '{}' WHERE id = p RETURNING 1 $$;
GRANT EXECUTE ON FUNCTION public.server_detach(uuid) TO authenticated;
`);
if (!MODE) {
  for (let i = 0; i < 3; i++) await db.exec(NEW);
  check("applies 3x", true);
}

/** Run `sql` as `uid` (authenticated, or anon when uid is null) in a rolled-back transaction: rows affected or the error. */
async function as(uid, sql, role = "authenticated") {
  await db.exec("BEGIN");
  try {
    await db.exec(`SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', true);`);
    const res = await db.query(sql);
    return { n: res.affectedRows ?? res.rows.length };
  } catch (e) {
    return { err: String(e.message ?? e) };
  } finally {
    await db.exec("ROLLBACK");
  }
}
const refused = (r) => Boolean(r.err && /proof_photos_locked/.test(r.err));
const wrote = (r) => !r.err && r.n === 1;
const set = (n, col, val) => `UPDATE public.jobs SET ${col} = ${val} WHERE id = '${job(n)}'`;

for (const [n, label] of [[1, "completed"], [2, "disputed"], [3, "Helpr-marked-done"], [4, "in-progress"]]) {
  const r = await as(POSTER, set(n, "proof_after_urls", "'{}'"));
  check(`the poster cannot empty the Helpr's after photos on a ${label} job`, refused(r), r.err ?? `n=${r.n}`);
  const r2 = await as(POSTER, set(n, "proof_before_urls", `ARRAY['${job(n)}/before-fake.jpg']`));
  check(`the poster cannot replace the Helpr's before photo on a ${label} job`, refused(r2), r2.err ?? `n=${r2.n}`);
}
for (const [n, label] of [[1, "completed"], [2, "disputed"], [3, "marked done"], [5, "under a refund request (coming back)"],
  [6, "in revision"], [7, "cancelled"]]) {
  const r = await as(HELPR, set(n, "proof_after_urls", "'{}'"));
  check(`the Helpr cannot remove a photo once the job is ${label}`, refused(r), r.err ?? `n=${r.n}`);
}
const nobody = await as(POSTER, set(8, "proof_after_urls", "'{}'"));
check("the poster cannot remove photos on a job whose Helpr is gone (NULL helper_id)", refused(nobody), nobody.err ?? `n=${nobody.n}`);
const add = await as(HELPR, set(1, "proof_after_urls", `ARRAY['${A(1)}', '${job(1)}/after-2.jpg']`));
check("the Helpr can still add an after photo (PhotoProof appends), even on a completed job", wrote(add), add.err ?? `n=${add.n}`);
const add4 = await as(HELPR, set(4, "proof_before_urls", `ARRAY['${B(4)}', '${job(4)}/before-2.jpg']`));
check("the Helpr can still add a before photo while working", wrote(add4), add4.err ?? `n=${add4.n}`);
const drop4 = await as(HELPR, set(4, "proof_after_urls", "'{}'"));
check("the Helpr may still remove their own photo before marking done", wrote(drop4), drop4.err ?? `n=${drop4.n}`);
const other = await as(POSTER, set(1, "title", "'renamed'"));
check("the poster's other columns still update (the arrays untouched)", wrote(other), other.err ?? `n=${other.n}`);
const same = await as(POSTER, set(1, "proof_after_urls", `ARRAY['${A(1)}']`));
check("rewriting the same array is not a removal", wrote(same), same.err ?? `n=${same.n}`);
const svc = await as(null, set(1, "proof_after_urls", "'{}'"), "service_role");
check("the service role can still detach a path (e2e teardown, edge functions)", wrote(svc), svc.err ?? `n=${svc.n}`);
const rpc = await as(HELPR, `SELECT public.server_detach('${job(2)}') AS n`);
check("a SECURITY DEFINER RPC (runs as its owner) can still remove a path", !rpc.err, rpc.err ?? "");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
