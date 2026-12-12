#!/usr/bin/env node
/**
 * PGlite proof for 20261212020000_declutter_q5_39_order_talk_shows_handover.sql (packet Q5-39 review, DEC-514).
 *
 *   node src/test/pglite/q539OrderTalkHandover.pglite.mjs                    # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/q539OrderTalkHandover.pglite.mjs # RED: the 20261112060000 body, no new keys
 *
 * declutter_order_talk_view says handed_over (status is not paid) and both_here (neither account is gone), so the
 * screen words a closed chat truthfully. Stubbed and said so: auth.uid() from a setting, declutter_order_side,
 * declutter_order_talk_until (paid = an hour from now, handed over with a problem open = infinity, as 20261030004216
 * answers), are_users_blocked and declutter_names_hidden. pglite is loaded from ~/.lh-pglite (override PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
function cut(file, name) {
  const sql = read(file);
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}
let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); if (!ok) failures++; };

const BUYER = "a0000000-0000-4000-8000-000000000001";
const SELLER = "a0000000-0000-4000-8000-000000000002";
const O_PAID = "b0000000-0000-4000-8000-000000000001";
const O_HANDED = "b0000000-0000-4000-8000-000000000002"; // handed over, a problem open: until = infinity
const O_GONE = "b0000000-0000-4000-8000-000000000003"; // paid, the seller's account deleted

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text);
CREATE TABLE public.declutter_order_talks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid);
CREATE TABLE public.declutter_order_talk_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), talk_id uuid, sender_side text, body text, photo_path text, created_at timestamptz DEFAULT now());
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $$;
CREATE FUNCTION public.declutter_order_talk_until(p uuid) RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN (SELECT status FROM public.declutter_orders WHERE id = p) = 'paid' THEN now() + interval '1 hour' ELSE 'infinity'::timestamptz END $$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
INSERT INTO public.declutter_orders VALUES ('${O_PAID}', '${BUYER}', '${SELLER}', 'paid'), ('${O_HANDED}', '${BUYER}', '${SELLER}', 'handed_over'), ('${O_GONE}', '${BUYER}', NULL, 'paid');
`);
await db.exec(cut("20261112060000_declutter_order_talk_photos.sql", "declutter_order_talk_view"));
if (!skip) {
  await db.exec(read("20261212020000_declutter_q5_39_order_talk_shows_handover.sql"));
  await db.exec(read("20261212020000_declutter_q5_39_order_talk_shows_handover.sql")); // replay-safe
}
const view = async (id) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${BUYER}', false)`);
  return (await db.query("SELECT public.declutter_order_talk_view($1::uuid) AS v", [id])).rows[0].v;
};
const paid = await view(O_PAID);
check("paid order: handed_over false, both_here true", paid.handed_over === false && paid.both_here === true, JSON.stringify([paid.handed_over, paid.both_here]));
const handed = await view(O_HANDED);
check("handed-over order with open problem: open_until null AND handed_over true", handed.open_until === null && handed.handed_over === true, JSON.stringify([handed.open_until, handed.handed_over]));
const gone = await view(O_GONE);
check("seller account gone: open false, both_here false", gone.open === false && gone.both_here === false, JSON.stringify([gone.open, gone.both_here]));
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
