#!/usr/bin/env node
/**
 * PGlite proof for 20261209235500_held_review_about_you.sql (fix queue 12-03, packet Q4-72, JOB-376 part 3).
 *
 *   node src/test/pglite/q472HeldReviewAboutYou.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q472HeldReviewAboutYou.pglite.mjs # RED: the function does not exist
 *
 * job_reviews_held_for_me(job) lists, for the signed-in caller only, the reviews ABOUT them on that job that are still
 * held (pair not complete, not live yet): reviewer id + the day it shows. Nothing else, and nothing for anyone else.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261209235500_held_review_about_you.sql", "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const POSTER = "b0000000-0000-4000-8000-000000000001";
const HELPR = "b0000000-0000-4000-8000-000000000002";
const STRANGER = "b0000000-0000-4000-8000-000000000003";
const J_HELD = "c0000000-0000-4000-8000-000000000001"; // the poster reviewed the Helpr; the Helpr has not reviewed back
const J_PAIR = "c0000000-0000-4000-8000-000000000002"; // both reviewed
const J_LIVE = "c0000000-0000-4000-8000-000000000003"; // one review, already past its 14 days
const J_REMOVED = "c0000000-0000-4000-8000-000000000004"; // held, but removed by an admin

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, reviewer_id uuid, reviewee_id uuid,
  rating int, feedback text, status text NOT NULL DEFAULT 'published', feedback_visible_at timestamptz, created_at timestamptz DEFAULT now());
INSERT INTO public.reviews (job_id, reviewer_id, reviewee_id, rating, feedback_visible_at, status) VALUES
  ('${J_HELD}', '${POSTER}', '${HELPR}', 2, '2099-01-05 18:00+00', 'published'),
  ('${J_PAIR}', '${POSTER}', '${HELPR}', 5, now() - interval '1 minute', 'published'),
  ('${J_PAIR}', '${HELPR}', '${POSTER}', 5, now() - interval '1 minute', 'published'),
  ('${J_LIVE}', '${POSTER}', '${HELPR}', 4, now() - interval '1 day', 'published'),
  ('${J_REMOVED}', '${POSTER}', '${HELPR}', 1, '2099-01-05 18:00+00', 'removed');
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(NEW);

async function ask(uid, job) {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try {
    const r = await db.query(`SELECT reviewer_id, shows_at FROM public.job_reviews_held_for_me(${job ? `'${job}'::uuid` : "NULL::uuid"})`);
    return r.rows;
  } catch (e) {
    return `error: ${e.message}`;
  }
}

const held = await ask(HELPR, J_HELD);
check("held review about the Helpr: one row, the poster's id and the day it shows",
  Array.isArray(held) && held.length === 1 && held[0].reviewer_id === POSTER && new Date(held[0].shows_at).toISOString() === "2099-01-05T18:00:00.000Z",
  JSON.stringify(held));
check("no rating or words come back", Array.isArray(held) && held[0] && Object.keys(held[0]).sort().join() === "reviewer_id,shows_at");
check("the reviewer (poster) reads nothing about their own review", JSON.stringify(await ask(POSTER, J_HELD)) === "[]");
check("a stranger reads nothing", JSON.stringify(await ask(STRANGER, J_HELD)) === "[]");
check("both reviewed (pair complete): nothing held", JSON.stringify(await ask(HELPR, J_PAIR)) === "[]");
check("already live: nothing held", JSON.stringify(await ask(HELPR, J_LIVE)) === "[]");
check("a removed review: nothing held", JSON.stringify(await ask(HELPR, J_REMOVED)) === "[]");
check("NULL job: no rows", JSON.stringify(await ask(HELPR, null)) === "[]");
check("signed out: no rows", JSON.stringify(await ask(null, J_HELD)) === "[]");
if (!skip) {
  const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'job_reviews_held_for_me'`)).rows[0]?.a ?? "";
  check("anon cannot call it, authenticated can", !/(^|[{,])anon=/.test(acl) && /authenticated=X/.test(acl) && !/(^|[{,])=X/.test(acl), acl);
}

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
