#!/usr/bin/env node
/**
 * PGlite proof for 20261209200500_q4_54_no_show_notice_and_refunded_helpr.sql (fix queue 12-03, packet Q4-54).
 *
 *   node src/test/pglite/q454RefundedHelprAndNoShowNotice.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q454RefundedHelprAndNoShowNotice.pglite.mjs # RED: the newest old bodies
 *
 * DEC-526: declutter_setup_helpr on a REFUNDED order with the buyer's own linked job answers with that job and nothing
 * to offer (items/item_details empty); a refunded order with no linked job, someone else's order, or a job that is not
 * the caller's is still item_not_found. A paid order answers as before.
 * FTU-1160: the seller's first no-show report tells the buyer (paid and free) "If you were there, report it on your order."
 * Real bodies: the new migration's, or with NEW_MIGRATION=skip the newest ones before it (20261203175522, 20261103061500).
 * Everything they call is stubbed. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261209200500_q4_54_no_show_notice_and_refunded_helpr.sql", "utf8");
const OLD_NO_SHOW = readFileSync(MIGDIR + "20261203175522_declutter_porch_no_show_and_free_pause.sql", "utf8");
const OLD_HELPR = readFileSync(MIGDIR + "20261103061500_homes_declutter_helpr_reads_not_found_is_404.sql", "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD function bodies (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

/** One CREATE OR REPLACE FUNCTION statement, whatever its dollar tag. */
function fnBody(sql, name) {
  const start = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  if (start < 0) throw new Error(`no ${name}`);
  const tag = sql.slice(start).match(/AS (\$[a-z_]*\$)/)[1];
  const open = sql.indexOf(tag, start);
  const close = sql.indexOf(`${tag};`, open + tag.length);
  return sql.slice(start, close + tag.length + 1);
}

const SELLER = "b0000000-0000-4000-8000-000000000001";
const BUYER = "b0000000-0000-4000-8000-000000000002";
const OTHER = "b0000000-0000-4000-8000-000000000003";
const O_REF_JOB = "c0000000-0000-4000-8000-000000000001";
const O_REF_NONE = "c0000000-0000-4000-8000-000000000002";
const O_PAID = "c0000000-0000-4000-8000-000000000003";
const O_REF_OTHERS_JOB = "c0000000-0000-4000-8000-000000000004";
const O_MISS_PAID = "c0000000-0000-4000-8000-000000000005";
const O_MISS_FREE = "c0000000-0000-4000-8000-000000000006";
const J1 = "d0000000-0000-4000-8000-000000000001";
const J2 = "d0000000-0000-4000-8000-000000000002";
const I1 = "e0000000-0000-4000-8000-000000000001";
const I2 = "e0000000-0000-4000-8000-000000000002";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text,
  paid_at timestamptz, handed_over_at timestamptz, paid_with text);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, category text, delivery_size text);
CREATE TABLE public.declutter_cart_items (order_id uuid, buyer_id uuid, item_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, category text, status text, payment_status text, customer_id uuid);
CREATE TABLE public.declutter_order_jobs (order_id uuid, job_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, slot_start timestamptz, slot_end timestamptz, pickup_day date,
  porch_mode text, porch_until timestamptz, buyer_missed_at timestamptz, updated_at timestamptz);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, seller_confirmed_at timestamptz, no_show_reported_at timestamptz,
  picked_up_at timestamptz, set_out_at timestamptz, set_out_photo_path text, missed_set_out_photo_path text, set_out_note text,
  set_out_distance_m numeric);
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.notes (user_id uuid, title text, body text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_seller_out(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql AS $$ SELECT * FROM public.declutter_orders WHERE id = p $$;
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $$;
CREATE FUNCTION public.declutter_pickup_anchor(timestamptz, date) RETURNS timestamptz LANGUAGE sql AS $$ SELECT $1 $$;
CREATE FUNCTION public.declutter_start_no_show_answer(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION public.declutter_close_paid_order(uuid, text, text, text, text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION public.declutter_notify(u uuid, k text, title text, body text, link text, actor uuid) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notes VALUES (u, title, body) $$;
INSERT INTO public.declutter_orders VALUES
  ('${O_REF_JOB}', '${BUYER}', '${SELLER}', 'refunded', 'pickup_home', now() - interval '2 days', NULL, 'card'),
  ('${O_REF_NONE}', '${BUYER}', '${SELLER}', 'refunded', 'pickup_home', now() - interval '2 days', NULL, 'card'),
  ('${O_PAID}', '${BUYER}', '${SELLER}', 'paid', 'pickup_home', now() - interval '2 days', NULL, 'card'),
  ('${O_REF_OTHERS_JOB}', '${BUYER}', '${SELLER}', 'refunded', 'pickup_home', now() - interval '2 days', NULL, 'card'),
  ('${O_MISS_PAID}', '${BUYER}', '${SELLER}', 'paid', 'pickup_home', now() - interval '1 day', NULL, 'card'),
  ('${O_MISS_FREE}', '${BUYER}', '${SELLER}', 'paid', 'pickup_home', now() - interval '1 day', NULL, 'free');
INSERT INTO public.declutter_items VALUES ('${I1}', 'Oak chair', 'furniture', 'medium'), ('${I2}', 'Lamp', 'home', 'small');
INSERT INTO public.declutter_cart_items (order_id, buyer_id, item_id) VALUES
  ('${O_REF_JOB}', '${BUYER}', '${I1}'), ('${O_PAID}', '${BUYER}', '${I1}'), ('${O_MISS_FREE}', '${BUYER}', '${I2}');
INSERT INTO public.jobs VALUES ('${J1}', 'Move my chair', 'moving', 'open', 'paid', '${BUYER}'),
  ('${J2}', 'Someone else', 'moving', 'open', 'paid', '${OTHER}');
INSERT INTO public.declutter_order_jobs (order_id, job_id) VALUES ('${O_REF_JOB}', '${J1}'), ('${O_PAID}', '${J1}'), ('${O_REF_OTHERS_JOB}', '${J2}');
INSERT INTO public.declutter_bookings (order_id, slot_start) VALUES
  ('${O_MISS_PAID}', now() - interval '1 hour'), ('${O_MISS_FREE}', now() - interval '1 hour');
INSERT INTO public.declutter_handovers (order_id) VALUES ('${O_MISS_PAID}'), ('${O_MISS_FREE}');
`);
if (skip) {
  await db.exec(fnBody(OLD_NO_SHOW, "declutter_report_no_show"));
  await db.exec(fnBody(OLD_HELPR, "declutter_setup_helpr"));
} else {
  for (let i = 0; i < 3; i++) await db.exec(NEW);
}

async function as(uid, sql) {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try {
    return (await db.query(sql)).rows[0];
  } catch (e) {
    return { error: e.message };
  }
}
const helpr = (uid, order) => as(uid, `SELECT public.declutter_setup_helpr('${order}'::uuid) AS v`);

const refJob = await helpr(BUYER, O_REF_JOB);
check("DEC-526 refunded + own linked job: answers with the job", refJob.v?.jobs?.length === 1 && refJob.v.jobs[0].job_id === J1, JSON.stringify(refJob));
check("DEC-526 refunded: nothing offered (items and item_details empty)", refJob.v && refJob.v.items.length === 0 && refJob.v.item_details.length === 0 && refJob.v.status === "refunded");
check("DEC-526 refunded with no linked job: item_not_found", String((await helpr(BUYER, O_REF_NONE)).error).includes("item_not_found"));
check("DEC-526 refunded with only someone else's job: item_not_found", String((await helpr(BUYER, O_REF_OTHERS_JOB)).error).includes("item_not_found"));
check("DEC-526 not the buyer (the seller): item_not_found", String((await helpr(SELLER, O_REF_JOB)).error).includes("item_not_found"));
const paid = await helpr(BUYER, O_PAID);
check("paid order answers as before (items offered, job listed)", paid.v?.items?.[0] === "Oak chair" && paid.v.jobs.length === 1, JSON.stringify(paid));
check("signed out: not_authenticated", String((await helpr(null, O_REF_JOB)).error).includes("not_authenticated"));

await as(SELLER, `SELECT public.declutter_report_no_show('${O_MISS_PAID}'::uuid) AS v`);
await as(SELLER, `SELECT public.declutter_report_no_show('${O_MISS_FREE}'::uuid) AS v`);
const notes = (await db.query(`SELECT title, body FROM public.notes WHERE user_id = '${BUYER}' ORDER BY title`)).rows;
const paidNote = notes.find((n) => n.title === "You missed your pickup");
const freeNote = notes.find((n) => n.title === "You missed your free pickup");
check("FTU-1160 paid first miss: the buyer's notice says how to say they were there",
  !!paidNote && paidNote.body.endsWith("If you were there, report it on your order."), paidNote?.body);
check("FTU-1160 free first miss: the asker's notice says it too",
  !!freeNote && freeNote.body.includes('"Lamp"') && freeNote.body.endsWith("If you were there, report it on your order."), freeNote?.body);
const missed = (await db.query(`SELECT count(*)::int AS n FROM public.declutter_bookings WHERE buyer_missed_at IS NOT NULL`)).rows[0].n;
check("first miss still clears the booking for one rebook (unchanged)", missed === 2, String(missed));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
