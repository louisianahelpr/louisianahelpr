#!/usr/bin/env node
/**
 * PGlite proof for 20261203200000_passed_notice_and_offered_helpr_hears_edits.sql (FTU-0329, JOB-054, audits 12-03).
 *
 *   node src/test/pglite/q416NoticesAndOfferEdits.pglite.mjs                     # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q416NoticesAndOfferEdits.pglite.mjs  # RED: the behaviour as on prod
 *
 * World 1 (FTU-0329): notify_on_application from its newest earlier definition on a small applications table.
 * World 2 (JOB-054): seriesWorld as of the edit-notice migration (the same world openJobEditTellsApplicants.pglite.mjs
 * uses), that migration, job_offer_cutoff and job_payment_is_listed from their newest definitions; then this file.
 * pglite from ~/.lh-pglite.
 */
import { PGlite, readMigration, newestFunctionSql, baseSchema, as, checker, USERS } from "./seriesWorld.mjs";

const MIG = "20261203200000_passed_notice_and_offered_helpr_hears_edits.sql";
const FIX = readMigration(MIG);
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");
const { check, failures } = checker();
const { P, A, B, C } = USERS;

// ── World 1: the "Not picked this time" notice ──────────────────────────────
{
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA net; CREATE TABLE net.calls (id serial, body jsonb);
    CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls(body) VALUES (body) RETURNING id::bigint $$;
    CREATE SCHEMA vault; CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
    CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid, offered_to_helper_id uuid,
      direct_offer_status text, category text, date_needed date, start_time time, expires_at timestamptz);
    CREATE TABLE public.applications (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid,
      status text, closed_reason text, decline_reason text);
    CREATE TABLE public.notifications (id serial primary key, user_id uuid, title text not null, message text not null, type text, link text);
    CREATE TABLE public.notification_preferences (user_id uuid, email_job_applications boolean default true);
    CREATE TABLE public.profiles (user_id uuid, full_name text, email text);
    CREATE FUNCTION public.member_display_name(p_full text, p_fallback text) RETURNS text LANGUAGE sql AS $$
      SELECT COALESCE(NULLIF(split_part(btrim(p_full),' ',1),'') || COALESCE(' ' || NULLIF(left(split_part(btrim(p_full),' ',2),1),'') || '.', ''), p_fallback) $$;
    CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.application_email_should_wait(a uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.job_category_group(c text) RETURNS text LANGUAGE sql AS $$ SELECT c $$;
    INSERT INTO public.profiles VALUES ('${P}','Pat Poster','p@x.test'),('${A}','Yusef Bell','a@x.test'),('${B}','Ana Cruz','b@x.test'),('${C}','Cal Dee','c@x.test');
  `);
  await db.exec(newestFunctionSql("notify_on_application", MIG.slice(0, 14)).sql);
  await db.exec(`CREATE TRIGGER t AFTER INSERT OR UPDATE ON public.applications FOR EACH ROW EXECUTE FUNCTION public.notify_on_application();`);
  if (!skip) for (let i = 1; i <= 3; i++) { await db.exec(FIX); console.log("world 1 apply", i, "ok"); }
  const OPEN = "a0000000-0000-4000-8000-000000000001";
  const FILLED = "a0000000-0000-4000-8000-000000000002";
  await db.exec(`
    INSERT INTO public.jobs (id, title, customer_id, helper_id, category) VALUES
      ('${OPEN}', 'Mow the yard', '${P}', NULL, 'yard_work'),
      ('${FILLED}', 'Paint a fence', '${P}', '${C}', 'painting');
    INSERT INTO public.applications (job_id, helper_id, status) VALUES
      ('${OPEN}', '${A}', 'pending'), ('${OPEN}', '${B}', 'pending'), ('${FILLED}', '${A}', 'pending');
    DELETE FROM public.notifications;
    UPDATE public.applications SET status = 'rejected' WHERE job_id = '${OPEN}' AND helper_id = '${A}';
    UPDATE public.applications SET status = 'rejected', decline_reason = 'I need someone with a mower' WHERE job_id = '${OPEN}' AND helper_id = '${B}';
    UPDATE public.applications SET status = 'rejected', decline_reason = 'Found a painter' WHERE job_id = '${FILLED}' AND helper_id = '${A}';
  `);
  const rows = (await db.query(`SELECT user_id, title, message, link FROM public.notifications ORDER BY id`)).rows;
  const toA = rows.find((r) => r.user_id === A && r.message.includes("Mow the yard"));
  const toB = rows.find((r) => r.user_id === B);
  const filled = rows.find((r) => r.user_id === A && r.message.includes("Paint a fence"));
  check("FTU-0329: a pass on a job nobody holds names the poster, never 'went with someone else'",
    toA?.message === 'Pat P. passed on your application for "Mow the yard". Tap to see similar open jobs.', toA?.message);
  check("FTU-0329: the poster's reason still rides along",
    toB?.message === 'Pat P. passed on your application for "Mow the yard": I need someone with a mower. Tap to see similar open jobs.', toB?.message);
  check("FTU-0329: the title and the similar-jobs link are unchanged",
    toA?.title === "Not picked this time" && toA?.link === "/jobs?tab=browse&cat=yard_work", JSON.stringify(toA));
  check("FTU-0329: a job a Helpr holds still says 'They went with someone else'",
    filled?.message === 'They went with someone else for "Paint a fence": Found a painter. Tap to see similar open jobs.', filled?.message);
  await db.close();
}

// ── World 2: the Helpr holding a direct offer hears the edit ────────────────
{
  const EDIT = "20261021111723_open_job_edit_tells_applicants.sql";
  const db = new PGlite();
  await db.exec(baseSchema("20261021111723"));
  await db.exec(newestFunctionSql("job_offer_cutoff", MIG.slice(0, 14)).sql);
  await db.exec(newestFunctionSql("job_payment_is_listed", MIG.slice(0, 14)).sql);
  await db.exec(readMigration(EDIT));
  if (!skip) for (let i = 1; i <= 3; i++) { await db.exec(FIX); console.log("world 2 apply", i, "ok"); }
  const J = (n) => `c0000000-0000-0000-0000-0000000006${String(n).padStart(2, "0")}`;
  await db.exec(`
    insert into public.jobs (id, title, description, category, customer_id, status, date_needed, start_time, location,
      offered_to_helper_id, direct_offer_status, direct_offer_expires_at, payment_status)
    values
      ('${J(1)}', 'Haul a couch', 'One couch', 'moving', '${P}', 'open', current_date + 5, '09:00', '12 Oak St, Lafayette, LA 70508',
       '${A}', 'pending', now() + interval '4 days', 'escrow'),
      ('${J(2)}', 'Wash a truck', 'One truck', 'cleaning', '${P}', 'open', current_date + 5, '09:00', '1 Elm St, Lafayette, LA 70508',
       '${B}', 'pending', now() + interval '4 days', 'unpaid');
  `);
  const offeredNotes = async (uid) =>
    (await db.query(`select title, message, link from public.notifications where user_id = '${uid}' order by id`)).rows;

  let r = await as(db, "authenticated", P, `update public.jobs set date_needed = current_date + 1, start_time = '08:00', location = '9 Pine St, Lafayette, LA 70508' where id = '${J(1)}'`);
  check("the poster's edit of a direct-offer job lands", r.ok, r.err);
  const toA = await offeredNotes(A);
  check("JOB-054: the Helpr holding a funded direct offer is told what changed",
    toA.length === 1 && toA[0].title === "A job offered to you changed"
      && /^The person who posted "Haul a couch" changed the date and time and the place\. Check it still works for you\.$/.test(toA[0].message)
      && toA[0].link === `/jobs/${J(1)}`, JSON.stringify(toA));
  const clamp = (await db.query(`select direct_offer_expires_at <= public.job_offer_cutoff(date_needed, start_time) as ok from public.jobs where id = '${J(1)}'`)).rows[0];
  check("JOB-054: the offer window no longer runs past the new start", clamp.ok === true, JSON.stringify(clamp));
  r = await as(db, "authenticated", P, `update public.jobs set title = 'Haul two couches' where id = '${J(1)}'`);
  check("JOB-054: a second edit within the hour sends nothing more", r.ok && (await offeredNotes(A)).length === 1, r.err);

  r = await as(db, "authenticated", P, `update public.jobs set location = '2 Elm St, Lafayette, LA 70508' where id = '${J(2)}'`);
  check("an unfunded offer (not listed yet, the Helpr has not seen it) sends nothing", r.ok && (await offeredNotes(B)).length === 0, r.err);
  await db.close();
}

if (failures()) { console.log(`\n${failures()} FAILED`); process.exit(1); }
console.log("\nALL CHECKS PASSED");
