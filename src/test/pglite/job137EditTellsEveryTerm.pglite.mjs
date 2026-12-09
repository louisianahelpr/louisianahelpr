#!/usr/bin/env node
/**
 * PGlite proof for 20261208035802_open_job_edit_tells_applicants_every_term.sql (JOB-137, Jobs deep audit 12-03).
 *
 *   node src/test/pglite/job137EditTellsEveryTerm.pglite.mjs                     # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/job137EditTellsEveryTerm.pglite.mjs  # RED: the behaviour as on prod
 *
 * World: seriesWorld as of the edit-notice migration, that migration, job_offer_cutoff and job_payment_is_listed from
 * their newest definitions, the 12-03 restatement (20261203200000), then this file. One open job per new column, each
 * with a pending applicant; the poster changes that one column and the applicant must hear about it.
 */
import { PGlite, readMigration, newestFunctionSql, baseSchema, as, checker, USERS } from "./seriesWorld.mjs";

const MIG = "20261208035802_open_job_edit_tells_applicants_every_term.sql";
const FIX = readMigration(MIG);
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");
const { check, failures } = checker();
const { P, A, B } = USERS;

const db = new PGlite();
await db.exec(baseSchema("20261021111723"));
await db.exec(`
  alter table public.jobs add column if not exists materials_note text;
  alter table public.jobs add column if not exists requires_w9 boolean not null default false;
  alter table public.jobs add column if not exists scope_video_url text;
  alter table public.jobs add column if not exists date_window_end date;
`);
await db.exec(newestFunctionSql("job_offer_cutoff", MIG.slice(0, 14)).sql);
await db.exec(newestFunctionSql("job_payment_is_listed", MIG.slice(0, 14)).sql);
await db.exec(readMigration("20261021111723_open_job_edit_tells_applicants.sql"));
await db.exec(readMigration("20261203200000_passed_notice_and_offered_helpr_hears_edits.sql"));
if (!skip) for (let i = 1; i <= 3; i++) { await db.exec(FIX); console.log("apply", i, "ok"); }

// [column, SET clause, words the notice must name]
const CASES = [
  ["estimated_hours", "estimated_hours = 6", "the details"],
  ["materials_note", "materials_note = 'Bring a ladder'", "the details"],
  ["special_requirements", "special_requirements = 'Must lift 50 lb'", "the details"],
  ["require_photo_proof", "require_photo_proof = true", "the details"],
  ["helpers_needed", "helpers_needed = 3", "the details"],
  ["requires_w9", "requires_w9 = true", "the details"],
  ["credential_tier", "credential_tier = 1", "the details"],
  ["photos", "photos = array['https://x.test/a.jpg']", "the details"],
  ["scope_video_url", "scope_video_url = 'https://x.test/v.mp4'", "the details"],
  ["date_window_end", "date_window_end = current_date + 9", "the date and time"],
  ["is_flexible_schedule", "is_flexible_schedule = true", "the date and time"],
];
const J = (n) => `c0000000-0000-0000-0000-0000000007${String(n).padStart(2, "0")}`;
for (let i = 0; i < CASES.length; i++) {
  await db.exec(`
    insert into public.jobs (id, title, description, category, customer_id, status, date_needed, start_time, location, estimated_hours)
    values ('${J(i)}', 'Job ${i}', 'Work', 'yard_work', '${P}', 'open', current_date + 5, '09:00', '12 Oak St, Lafayette, LA 70508', 2);
    insert into public.applications (job_id, helper_id, status) values ('${J(i)}', '${A}', 'pending');
  `);
}
for (let i = 0; i < CASES.length; i++) {
  const [col, set, words] = CASES[i];
  const r = await as(db, "authenticated", P, `update public.jobs set ${set} where id = '${J(i)}'`);
  const n = (await db.query(`select message from public.notifications where job_id = '${J(i)}' and user_id = '${A}' and title = 'A job you applied to changed'`)).rows;
  check(`JOB-137: changing ${col} tells the pending applicant (${words})`,
    r.ok && n.length === 1 && n[0].message === `The person who posted "Job ${i}" changed ${words}. Check it still works for you.`,
    r.ok ? JSON.stringify(n) : r.err);
}

// Unchanged rules: an edit that touches none of the terms sends nothing; a rejected applicant hears nothing.
const K = "c0000000-0000-0000-0000-000000000799";
await db.exec(`
  insert into public.jobs (id, title, description, category, customer_id, status, date_needed, start_time, location, estimated_hours)
  values ('${K}', 'Quiet job', 'Work', 'yard_work', '${P}', 'open', current_date + 5, '09:00', '1 Elm St, Lafayette, LA 70508', 2);
  insert into public.applications (job_id, helper_id, status) values ('${K}', '${B}', 'rejected');
`);
let r = await as(db, "authenticated", P, `update public.jobs set estimated_hours = 2 where id = '${K}'`);
check("an edit that changes nothing sends nothing", r.ok && (await db.query(`select 1 from public.notifications where job_id = '${K}'`)).rows.length === 0, r.err);
r = await as(db, "authenticated", P, `update public.jobs set estimated_hours = 8 where id = '${K}'`);
check("a rejected applicant is not told", r.ok && (await db.query(`select 1 from public.notifications where job_id = '${K}'`)).rows.length === 0, r.err);

await db.close();
if (failures()) { console.log(`\n${failures()} FAILED`); process.exit(1); }
console.log("\nALL CHECKS PASSED");
