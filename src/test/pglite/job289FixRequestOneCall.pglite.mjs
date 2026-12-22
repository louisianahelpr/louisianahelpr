#!/usr/bin/env node
/**
 * PGlite proof for 20261221202009_request_fix_in_one_call (JOB-289).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/job289FixRequestOneCall.pglite.mjs
 *
 * OLD: a poster's plain UPDATE pushed the acceptance deadline out for ever, and flipped a job into revision_requested
 * with nobody told. NEW: both refused; rpc_request_fix writes the request, moves the job (deadline set by the server)
 * and tells the Helpr in one transaction, once; the Helpr's side, the service role and a definer RPC still pass.
 */
import { PGlite, readMigration, checker, USERS, as, baseSchema, newestFunctionSql } from "./seriesWorld.mjs";

const BEFORE = "20261221202009";
const FIX = readMigration("20261221202009_request_fix_in_one_call.sql");
const { P, A, X } = USERS;
const J = (n) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const { check, failures } = checker();
const db = new PGlite();
await db.exec(baseSchema(BEFORE).replace("auto_suspended_until timestamptz);", "auto_suspended_until timestamptz, under_13_blocked_at timestamptz);"));
await db.exec(`
  alter table public.jobs add column if not exists revision_note text, add column if not exists revision_requested_at timestamptz,
    add column if not exists revision_completed_at timestamptz, add column if not exists revision_deadline timestamptz,
    add column if not exists revision_acceptance_deadline timestamptz, add column if not exists revision_count int default 0,
    add column if not exists payment_confirm_notif_sent boolean default false,
    add column if not exists release_last_chance_notif_sent_at timestamptz,
    add column if not exists revision_scope_flagged boolean default false,
    add column if not exists is_group_job boolean default false;
  create table public.job_revisions (id uuid primary key default gen_random_uuid(), job_id uuid, requested_by uuid,
    description text, photos text[], status text, created_at timestamptz default now(), resolved_at timestamptz, helper_response text);
  grant all on public.job_revisions to authenticated, service_role;
  ${newestFunctionSql("member_display_name", BEFORE).sql}
  ${newestFunctionSql("set_revision_deadline", BEFORE).sql}
  create trigger trg_set_revision_deadline before update on public.jobs for each row execute function public.set_revision_deadline();
`);
const seed = () => db.exec(`
  delete from public.notifications; delete from public.job_revisions; delete from public.jobs;
  insert into public.jobs (id, title, customer_id, helper_id, status, is_group_job) values
    ('${J(1)}', 'Paint fence', '${P}', '${A}', 'in_progress', false),
    ('${J(2)}', 'Move out', '${P}', null, 'in_progress', true),
    ('${J(3)}', 'Done one', '${P}', '${A}', 'completed', false);`);
const job = async (n) => (await db.query(`select * from public.jobs where id = '${J(n)}'`)).rows[0];
const count = async (t) => Number((await db.query(`select count(*) c from public.${t}`)).rows[0].c);
const msg = (r) => (typeof r === "string" ? r : String(r?.error?.message ?? r?.error ?? r?.message ?? JSON.stringify(r)));
const ask = (who, n, text = "Missed the back corner", photos = "'{}'") =>
  as(db, "authenticated", who, `select public.rpc_request_fix('${J(n)}', '${text}', ${photos})`);
const push = (who) => as(db, "authenticated", who,
  `update public.jobs set revision_acceptance_deadline = now() + interval '9 years' where id = '${J(1)}' returning id`);
const flip = (who) => as(db, "authenticated", who,
  `update public.jobs set status = 'revision_requested' where id = '${J(1)}' returning id`);

await seed();
await push(P); 
check("old: a poster pushes the fix clock out", (await job(1)).revision_acceptance_deadline !== null);
await flip(P);
check("old: a poster flips the job with nobody told", (await job(1)).status === "revision_requested" && (await count("notifications")) === 0);

for (let i = 0; i < 3; i++) await db.exec(FIX);
await seed();
for (const [name, who] of [["poster", P], ["Helpr", A]]) {
  const r = msg(await push(who));
  check(`new: the ${name} cannot touch the fix clock`, (await job(1)).revision_acceptance_deadline === null, r);
  const f = msg(await flip(who));
  check(`new: the ${name} cannot flip the status`, (await job(1)).status === "in_progress", f);
}
check("a stranger cannot ask", /job_not_found/.test(msg(await ask(X, 1))));
check("the Helpr cannot ask", /job_not_found/.test(msg(await ask(A, 1))));
check("a crew is sent to Report a problem", /crew_job_no_revision/.test(msg(await ask(P, 2))));
check("a finished job is refused", /job_not_in_progress/.test(msg(await ask(P, 3))));
check("no words, no request", /fix_needs_description/.test(msg(await ask(P, 1, "   "))));
check("a photo from another job is refused", /fix_photos_invalid/.test(msg(await ask(P, 1, "x", `array['${J(2)}/revisions/a.jpg']`))));
check("a refusal writes nothing", (await count("job_revisions")) === 0 && (await count("notifications")) === 0);

const ok = await ask(P, 1, "Missed the back corner", `array['${J(1)}/revisions/a.jpg']`);
const after = await job(1);
check("the poster asks", after.status === "revision_requested" && after.revision_note === "Missed the back corner", msg(ok));
check("the server set the due time", after.revision_deadline !== null);
check("one request row", (await count("job_revisions")) === 1);
const note = (await db.query(`select * from public.notifications`)).rows;
check("one notice, to the Helpr, in the template's words", note.length === 1 && note[0].user_id === A
  && / asked for a fix$/.test(note[0].title) && note[0].message.includes(' asked for a fix on "Paint fence": "Missed the back corner". Next: fix it, then tap Mark fix done.'), JSON.stringify(note));
check("a double tap is refused, one notice", /fix_already_asked/.test(msg(await ask(P, 1))) && (await count("notifications")) === 1);
await flip(P);
const out = msg(await as(db, "authenticated", P, `update public.jobs set status = 'in_progress' where id = '${J(1)}' returning id`));
check("the poster cannot flip it back out", (await job(1)).status === "revision_requested", out);
const fixed = await as(db, "service_role", null, `update public.jobs set revision_completed_at = now(), revision_acceptance_deadline = now() + interval '72 hours' where id = '${J(1)}' returning id`);
check("the server marks the fix done", (await job(1)).revision_completed_at !== null, msg(fixed));
const again = await ask(P, 1, "Still not right");
check("after the fix is sent, a second ask lands", (await count("job_revisions")) === 2 && (await count("notifications")) === 2, msg(again));
if (failures()) process.exit(1);
console.log("job289FixRequestOneCall: all checks passed");
