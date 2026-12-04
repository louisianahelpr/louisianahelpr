#!/usr/bin/env node
/**
 * PGlite proof for 20261203200338_review_notice_pairs_the_reciprocal.sql (fix queue 12-03, Q1-11: JOB-365).
 *
 * A crew job: member B reviews the poster, then the poster reviews member A, who has not reviewed yet. A gets the held
 * wording ("You have a new review", no rating); only once A reviews the poster back does a reveal notice name a rating.
 * A one-Helpr job keeps its old behaviour (the second review of the pair is the revealed one).
 *
 *   node src/test/pglite/reviewNoticePairsTheReciprocal.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/reviewNoticePairsTheReciprocal.pglite.mjs # RED (the newest old body leaks the rating)
 *   MIGRATION_PATH=<planted copy> node ...                                            # RED on a planted defect
 *
 * World: the trigger function is cut VERBATIM from the migration (or, with NEW_MIGRATION=skip, from its newest older
 * CREATE in 20261108201000). Stubs: member_display_name (first word), log_notification (no-op).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261203200338_review_notice_pairs_the_reciprocal.sql`, "utf8");

function cutFn(src, name) {
  const at = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not found`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(src.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = src.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${src.slice(at, end)};`;
}

const U = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const POSTER = U(1), A = U(2), B = U(3), SOLO = U(4);
const CREW_JOB = U(10), SOLO_JOB = U(11);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE FUNCTION public.member_display_name(t text, f text DEFAULT 'A neighbor') RETURNS text LANGUAGE sql IMMUTABLE AS
    $$ SELECT coalesce(nullif(split_part(coalesce(t, ''), ' ', 1), ''), f) $$;
  CREATE FUNCTION public.log_notification(u uuid, t text, c text, s text, ti text, j uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
  CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, customer_id uuid);
  CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, reviews boolean);
  CREATE TABLE public.notifications (id bigserial PRIMARY KEY, user_id uuid, title text, message text, type text, link text, job_id uuid);
  CREATE TABLE public.reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, reviewer_id uuid, reviewee_id uuid, rating int);
  INSERT INTO public.profiles VALUES ('${POSTER}', 'Paula Poster'), ('${A}', 'Andre Crew'), ('${B}', 'Bea Crew'), ('${SOLO}', 'Sol Helpr');
  INSERT INTO public.jobs VALUES ('${CREW_JOB}', 'Move a couch', '${POSTER}'), ('${SOLO_JOB}', 'Mow the lawn', '${POSTER}');
`);
if (process.env.NEW_MIGRATION === "skip") {
  await db.exec(cutFn(readFileSync(`${DIR}20261108201000_jobs_notices_email.sql`, "utf8"), "notify_user_on_review"));
} else {
  for (let i = 0; i < 3; i++) await db.exec(SQL);
}
await db.exec(`CREATE TRIGGER on_review_notify AFTER INSERT ON public.reviews FOR EACH ROW EXECUTE FUNCTION public.notify_user_on_review();`);

let failed = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`OK   ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
const review = (job, by, of, stars) => db.query(`INSERT INTO public.reviews (job_id, reviewer_id, reviewee_id, rating) VALUES ($1, $2, $3, $4)`, [job, by, of, stars]);
const last = async (user) => (await db.query(`SELECT title, message, link FROM public.notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 1`, [user])).rows[0];

// Crew: B reviews the poster first.
await review(CREW_JOB, B, POSTER, 5);
let n = await last(POSTER);
ok("JOB-365 B's review of the poster is held for the poster (the poster has not reviewed B)", n?.title === "You have a new review", JSON.stringify(n));

// The poster reviews A, who has NOT reviewed the poster. B's review of the poster must not count as A's.
await review(CREW_JOB, POSTER, A, 2);
n = await last(A);
ok("JOB-365 A gets the held wording, not 'New review from'", n?.title === "You have a new review", JSON.stringify(n));
ok("JOB-365 A's notice names no rating", !!n && !/star/i.test(n.message) && !/\b2\b/.test(n.message), JSON.stringify(n));
ok("JOB-365 A's notice links the card where A can review back", n?.link === `/jobs?job=${CREW_JOB}`, JSON.stringify(n));

// The poster reviews B, who DID review the poster: that pair is complete, so B's notice is the reveal.
await review(CREW_JOB, POSTER, B, 4);
n = await last(B);
ok("JOB-365 B (pair complete) gets the reveal with the rating", n?.title === "New review from Paula" && /4-star/.test(n.message), JSON.stringify(n));

// A reviews the poster back: now the poster's notice is the reveal of A's rating.
await review(CREW_JOB, A, POSTER, 3);
n = await last(POSTER);
ok("JOB-365 A's review back completes the pair: the poster's notice reveals A's rating", n?.title === "New review from Andre" && /3-star/.test(n.message), JSON.stringify(n));

// One-Helpr job unchanged: first review held, the second of the pair revealed.
await review(SOLO_JOB, SOLO, POSTER, 5);
ok("JOB-365 one-Helpr job: the first review is held", (await last(POSTER))?.title === "You have a new review");
await review(SOLO_JOB, POSTER, SOLO, 5);
n = await last(SOLO);
ok("JOB-365 one-Helpr job: the second review of the pair is revealed", n?.title === "New review from Paula" && /5-star/.test(n.message), JSON.stringify(n));

const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'notify_user_on_review'`)).rows[0]?.a ?? "";
if (process.env.NEW_MIGRATION !== "skip") ok("JOB-365 notify_user_on_review stays service_role only", !/anon=|authenticated=|(^|[{,])=X\//.test(acl) && /service_role=X/.test(acl), acl);

console.log(failed ? `${failed} FAILED` : "ALL OK");
process.exit(failed ? 1 : 0);
