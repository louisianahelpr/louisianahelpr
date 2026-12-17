#!/usr/bin/env node
/**
 * PGlite proof for 20261217014814_admin_job_payout_holds_list.sql (Jobs audit JOB-577): an admin lists every job payout
 * hold with its job's title and budget; a member and anon cannot read it; the table stays server-only.
 *
 *   node src/test/pglite/adminJobPayoutHoldsList.pglite.mjs                    # GREEN (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/adminJobPayoutHoldsList.pglite.mjs # RED (no list on the server)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261217014814_admin_job_payout_holds_list.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, MEMBER, JOB1, JOB2, JOB3] = [1, 2, 11, 12, 13].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated; GRANT USAGE ON SCHEMA public TO anon, authenticated;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, budget numeric(10,2), status text, payment_status text, is_seed boolean);
CREATE TABLE public.job_payout_holds (job_id uuid PRIMARY KEY REFERENCES public.jobs(id) ON DELETE CASCADE, reason text NOT NULL,
  held_at timestamptz NOT NULL DEFAULT now(), held_by uuid);
ALTER TABLE public.job_payout_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.job_payout_holds FROM PUBLIC, anon, authenticated;
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.jobs VALUES ('${JOB1}', 'Fence repair', 120.50, 'accepted', 'escrow', NULL), ('${JOB2}', 'Yard', 80, 'completed', 'escrow', true),
  ('${JOB3}', 'Not held', 50, 'open', 'unpaid', false);
INSERT INTO public.job_payout_holds VALUES ('${JOB1}', 'gift difference underfunded', now() - interval '2 days', NULL),
  ('${JOB2}', 'manual', now() - interval '1 day', '${ADMIN}');
`);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(readFileSync(DIR + THIS, "utf8"));
    if (i === 0) await db.exec(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;`);
  }
}

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) fails += 1; };
async function as(who, sql, role = "authenticated") {
  try {
    await db.exec(`BEGIN; SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${who}', true);`);
    const r = await db.query(sql);
    await db.exec("COMMIT;");
    return { rows: r.rows, err: "" };
  } catch (e) {
    await db.exec("ROLLBACK;");
    return { rows: [], err: String(e.message ?? e) };
  }
}
const LIST = `SELECT * FROM public.admin_job_payout_holds()`;
const a = await as(ADMIN, LIST);
check(a.err === "" && a.rows.length === 2, `an admin lists both holds (${a.err || a.rows.length})`);
check(a.rows[0]?.job_id === JOB1 && a.rows[0]?.title === "Fence repair" && Number(a.rows[0]?.budget) === 120.5, "oldest first, with the job's title and budget");
check(a.rows[0]?.held_by_system === true && a.rows[1]?.held_by_system === false, "says which the system placed");
check(a.rows[0]?.is_seed === false && a.rows[1]?.is_seed === true, "marks a test job (null reads as real)");
check(a.rows[0]?.reason === "gift difference underfunded" && a.rows[0]?.payment_status === "escrow", "carries the reason and payment status");
check(/admin_only/.test((await as(MEMBER, LIST)).err), "a member is refused");
check(/permission denied/.test((await as(MEMBER, LIST, "anon")).err), "anon cannot execute it");
check(/permission denied/.test((await as(ADMIN, `SELECT * FROM public.job_payout_holds`)).err), "the table itself stays server-only");
console.log(fails === 0 ? "\nGREEN: every check passed" : `\nRED: ${fails} check(s) failed`);
process.exit(fails === 0 ? 0 : 1);
