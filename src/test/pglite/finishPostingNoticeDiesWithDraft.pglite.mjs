#!/usr/bin/env node
/**
 * PGlite proof for 20261217013030_finish_posting_notice_dies_with_its_draft.sql (JOB-558, audit 1216):
 *   D1 deleting an unpaid job deletes its UNREAD "Finish posting your job" nudge
 *   D2 a READ nudge stays, with its link nulled (as before)
 *   D3 every other notice naming the job keeps its row, link nulled (as before)
 *   B1 the backfill removes unread nudges already stranded (link and job_id NULL), and nothing else
 *
 *   node src/test/pglite/finishPostingNoticeDiesWithDraft.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/finishPostingNoticeDiesWithDraft.pglite.mjs  # RED
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const BASE = readFileSync(`${dir}20260923034829_notification_links_die_with_their_job.sql`, "utf8");
const MIG = readFileSync(`${dir}20261217013030_finish_posting_notice_dies_with_its_draft.sql`, "utf8");
const skip = process.env.NEW_MIGRATION === "skip";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE TABLE public.jobs (id uuid primary key);
CREATE TABLE public.notifications (id serial primary key, user_id uuid, title text, link text, read boolean default false,
  job_id uuid REFERENCES public.jobs(id) ON DELETE SET NULL);
`);
await db.exec(BASE);
const J = "00000000-0000-0000-0000-0000000000aa";
const K = "00000000-0000-0000-0000-0000000000bb";
await db.query(`INSERT INTO jobs VALUES ($1), ($2)`, [J, K]);
await db.query(`INSERT INTO notifications (title, link, read, job_id) VALUES
  ('Finish posting your job', '/post-job?finish=' || $1::text, false, $1::uuid),
  ('Finish posting your job', '/post-job?finish=' || $1::text, true, $1::uuid),
  ('Payment failed', '/posts?job=' || $1::text, false, $1::uuid),
  ('Finish posting your job', NULL, false, NULL),
  ('Finish posting your job', NULL, true, NULL),
  ('Something else', NULL, false, NULL),
  ('Finish posting your job', '/post-job?finish=' || $2::text, false, $2::uuid)`, [J, K]);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(MIG);
await db.query(`DELETE FROM jobs WHERE id = $1`, [J]);

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
const rows = (await db.query(`SELECT title, link, read, job_id FROM notifications ORDER BY id`)).rows;
const unreadNudgeForJ = rows.filter((r) => r.title === "Finish posting your job" && !r.read && r.link === null && r.job_id === null);
check("D1 + B1 no unread, untappable 'Finish posting your job' is left", unreadNudgeForJ.length === 0, rows);
check("D2 the read nudge stays, link nulled", rows.some((r) => r.title === "Finish posting your job" && r.read && r.link === null), rows);
check("D3 another notice for the job keeps its row, link nulled", rows.some((r) => r.title === "Payment failed" && r.link === null), rows);
check("the other job's nudge is untouched", rows.some((r) => r.title === "Finish posting your job" && r.link?.includes(K)), rows);
check("an unrelated notice is untouched", rows.some((r) => r.title === "Something else"), rows);

if (fails) { console.log(skip ? `RED as expected: ${fails} failing` : `${fails} FAILED`); process.exit(skip ? 0 : 1); }
console.log(skip ? "UNEXPECTED: all passed without the migration" : "ALL PASS");
if (skip) process.exit(1);
