#!/usr/bin/env node
/**
 * PGlite proof for DEC-176 (Declutter deep audit 12-03): 20261215194308_dec176_declutter_handover_photo_purge.sql,
 * applied 3x. declutter_handover_photos_due lists the declutter-handover objects that may go now: an object older than
 * 24 hours that no row names ('orphan'), and the photos of an order settled 90+ days ago with nothing still open on it
 * ('settled'). Everything else stays: a fresh upload, an attached photo of a recent or still-open sale, an object of
 * another shape or bucket. Only the service role may run it. Stubs: storage.objects and the Declutter tables (columns
 * used), declutter_problem_window_open (true for one order).
 *
 *   node src/test/pglite/dec176HandoverPhotoPurge.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec176HandoverPhotoPurge.pglite.mjs  # RED
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261215194308_dec176_declutter_handover_photo_purge.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
const U = (n) => `17600000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1);
// Orders: OLD settled 120 days ago; RECENT handed over 10 days ago; OPENP old with an open problem; LIVER old with a
// refund request still returning; WIN old with its problem window open; DECIDED old, problem decided 5 days ago;
// PAID still paid.
const OLD = U(11), RECENT = U(12), OPENP = U(13), LIVER = U(14), WIN = U(15), DECIDED = U(16), PAID = U(17), REFUNDED = U(18);
const P = (folder, order, f) => `${SELLER}/declutter/${folder}/${order}/${f}.jpg`;

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA storage;
  CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text,
    created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (bucket_id, name));
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text, closed_at timestamptz, handed_over_at timestamptz);
  CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, set_out_photo_path text, picked_up_photo_path text,
    missed_set_out_photo_path text);
  CREATE TABLE public.declutter_order_talk_messages (id serial, photo_path text);
  CREATE TABLE public.declutter_problems (id serial, order_id uuid, status text, photo_paths text[] NOT NULL DEFAULT '{}',
    other_side_photo_paths text[] NOT NULL DEFAULT '{}', buyer_side_photo_paths text[] NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz, withdrawn_at timestamptz, buyer_side_at timestamptz);
  CREATE TABLE public.declutter_refund_requests (id serial, order_id uuid, status text, photo_paths text[] NOT NULL DEFAULT '{}',
    seller_photo_paths text[] NOT NULL DEFAULT '{}', return_photo_path text, returned_photo_path text,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), settled_at timestamptz,
    declined_at timestamptz, returned_at timestamptz);
  CREATE FUNCTION public.declutter_problem_window_open(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT p = '${WIN}'::uuid $$;
  INSERT INTO public.declutter_orders VALUES
    ('${OLD}', 'handed_over', NULL, now() - interval '120 days'),
    ('${RECENT}', 'handed_over', NULL, now() - interval '10 days'),
    ('${OPENP}', 'handed_over', NULL, now() - interval '120 days'),
    ('${LIVER}', 'handed_over', NULL, now() - interval '120 days'),
    ('${WIN}', 'handed_over', NULL, now() - interval '120 days'),
    ('${DECIDED}', 'handed_over', NULL, now() - interval '120 days'),
    ('${PAID}', 'paid', NULL, NULL),
    ('${REFUNDED}', 'refunded', now() - interval '100 days', NULL);
  INSERT INTO public.declutter_handovers VALUES
    ('${OLD}', '${P("handover", OLD, "porch")}', '${P("handover", OLD, "pick")}', NULL),
    ('${RECENT}', '${P("handover", RECENT, "porch")}', NULL, NULL),
    ('${OPENP}', '${P("handover", OPENP, "porch")}', NULL, NULL),
    ('${LIVER}', '${P("handover", LIVER, "porch")}', NULL, NULL),
    ('${WIN}', '${P("handover", WIN, "porch")}', NULL, NULL),
    ('${DECIDED}', '${P("handover", DECIDED, "porch")}', NULL, NULL),
    ('${PAID}', '${P("handover", PAID, "porch")}', NULL, '${P("handover", PAID, "missed")}'),
    ('${REFUNDED}', '${P("handover", REFUNDED, "porch")}', NULL, NULL);
  INSERT INTO public.declutter_order_talk_messages (photo_path) VALUES ('${P("talk", RECENT, "sent")}');
  INSERT INTO public.declutter_problems (order_id, status, photo_paths, other_side_photo_paths, buyer_side_photo_paths, created_at, decided_at) VALUES
    ('${OPENP}', 'open', ARRAY['${P("problem", OPENP, "a")}'], '{}', ARRAY['${P("problem", OPENP, "b")}'], now() - interval '100 days', NULL),
    ('${DECIDED}', 'decided', '{}', ARRAY['${P("problem", DECIDED, "c")}'], '{}', now() - interval '100 days', now() - interval '5 days');
  INSERT INTO public.declutter_refund_requests (order_id, status, seller_photo_paths, return_photo_path, returned_photo_path, created_at, updated_at) VALUES
    ('${LIVER}', 'returning', ARRAY['${P("problem", LIVER, "s")}'], '${P("return", LIVER, "drop")}', '${P("return", LIVER, "back")}',
      now() - interval '100 days', now() - interval '100 days');
  INSERT INTO storage.objects (bucket_id, name, created_at)
  SELECT 'declutter-handover', p, now() - interval '200 days' FROM (VALUES
    ('${P("handover", OLD, "porch")}'), ('${P("handover", OLD, "pick")}'),
    ('${P("handover", RECENT, "porch")}'), ('${P("talk", RECENT, "sent")}'),
    ('${P("handover", OPENP, "porch")}'), ('${P("problem", OPENP, "a")}'), ('${P("problem", OPENP, "b")}'),
    ('${P("handover", LIVER, "porch")}'), ('${P("problem", LIVER, "s")}'), ('${P("return", LIVER, "drop")}'), ('${P("return", LIVER, "back")}'),
    ('${P("handover", WIN, "porch")}'),
    ('${P("handover", DECIDED, "porch")}'), ('${P("problem", DECIDED, "c")}'),
    ('${P("handover", PAID, "porch")}'), ('${P("handover", PAID, "missed")}'),
    ('${P("handover", REFUNDED, "porch")}'),
    ('${P("talk", PAID, "never-sent")}'), ('${P("handover", PAID, "app-closed")}'),
    ('${SELLER}/declutter/odd/${PAID}/x.jpg'), ('${SELLER}/elsewhere.jpg')) v(p);
  INSERT INTO storage.objects (bucket_id, name, created_at) VALUES
    ('declutter-handover', '${P("talk", PAID, "fresh")}', now() - interval '2 hours'),
    ('job-photos', '${P("talk", PAID, "other-bucket")}', now() - interval '200 days');
`);
if (!skip) {
  const sql = readFileSync(DIR + FIX, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
const due = async (limit = 200, paths = null) => {
  try {
    return (await db.query(`SELECT storage_path, reason FROM public.declutter_handover_photos_due($1, $2) ORDER BY 1`, [limit, paths])).rows;
  } catch (e) { return { error: String(e.message ?? e) }; }
};
const rows = await due();
const reasonOf = (p) => (Array.isArray(rows) ? rows.find((r) => r.storage_path === p)?.reason : undefined);
const listed = (p) => reasonOf(p) !== undefined;

check(reasonOf(P("talk", PAID, "never-sent")) === "orphan", "a day-old chat photo never sent is listed as an orphan", rows);
check(reasonOf(P("handover", PAID, "app-closed")) === "orphan", "a day-old porch photo no handover holds (app closed before the RPC) is an orphan", rows);
check(reasonOf(P("handover", OLD, "porch")) === "settled" && reasonOf(P("handover", OLD, "pick")) === "settled",
  "the porch and pickup photos of a sale handed over 120 days ago are listed", rows);
check(reasonOf(P("handover", REFUNDED, "porch")) === "settled", "a refunded order closed 100 days ago: its photo is listed", rows);
check(!listed(P("handover", RECENT, "porch")) && !listed(P("talk", RECENT, "sent")), "a sale handed over 10 days ago keeps its photos", rows);
check(!listed(P("handover", OPENP, "porch")) && !listed(P("problem", OPENP, "a")) && !listed(P("problem", OPENP, "b")),
  "an old sale with an OPEN problem keeps every photo", rows);
check(!listed(P("handover", LIVER, "porch")) && !listed(P("problem", LIVER, "s")) && !listed(P("return", LIVER, "drop")) && !listed(P("return", LIVER, "back")),
  "an old sale whose refund request is still returning keeps every photo", rows);
check(!listed(P("handover", WIN, "porch")), "an old sale whose problem window is open keeps its photo", rows);
check(!listed(P("handover", DECIDED, "porch")) && !listed(P("problem", DECIDED, "c")), "a problem decided 5 days ago keeps the sale's photos", rows);
check(!listed(P("handover", PAID, "porch")) && !listed(P("handover", PAID, "missed")), "a paid order's attached photos stay (missed porch photo too)", rows);
check(!listed(P("talk", PAID, "fresh")), "an upload under 24 hours old stays", rows);
check(!listed(`${SELLER}/declutter/odd/${PAID}/x.jpg`) && !listed(`${SELLER}/elsewhere.jpg`), "an object of another shape is never listed", rows);
check(!listed(P("talk", PAID, "other-bucket")), "another bucket is never listed", rows);
check(Array.isArray(rows) && rows.length === 5, "exactly the five due objects are listed", rows);

const one = await due(1);
check(Array.isArray(one) && one.length === 1, "the limit holds", one);
const narrowed = await due(200, [P("handover", OLD, "porch"), P("handover", RECENT, "porch")]);
check(Array.isArray(narrowed) && narrowed.length === 1 && narrowed[0].storage_path === P("handover", OLD, "porch"),
  "p_paths narrows the list (the re-check before the remove)", narrowed);
// The re-check sees a path attached since the first read: it is no longer listed.
if (!skip) await db.exec(`INSERT INTO public.declutter_order_talk_messages (photo_path) VALUES ('${P("talk", PAID, "never-sent")}')`);
const re = await due(200, [P("talk", PAID, "never-sent")]);
check(!skip && Array.isArray(re) && re.length === 0, "a path attached since the first read is not listed on the re-check", re);

const acl = skip ? null : (await db.query(`SELECT has_function_privilege('authenticated', 'public.declutter_handover_photos_due(integer, text[])', 'EXECUTE') AS a,
  has_function_privilege('anon', 'public.declutter_handover_photos_due(integer, text[])', 'EXECUTE') AS b,
  has_function_privilege('service_role', 'public.declutter_handover_photos_due(integer, text[])', 'EXECUTE') AS c`)).rows[0];
check(acl?.a === false && acl?.b === false && acl?.c === true, "only the service role may run the list", acl);
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
