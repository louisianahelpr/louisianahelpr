#!/usr/bin/env node
/**
 * PGlite proof for 20261212190100 (FTU-1174): when the seller says no to a refund, the buyer's notice names the
 * order's button, "Ask us to decide", instead of "report a problem".
 *
 *   node src/test/pglite/ftu1174RefundNoNoticeNamesButton.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/ftu1174RefundNoNoticeNamesButton.pglite.mjs # RED: the previous body
 *
 * World: the PREVIOUS declutter_answer_refund (20261109224952) is created first, then this migration 3x. Stubbed, and
 * said so: the tables are cut to the columns the decline path reads and writes; declutter_lock_order,
 * declutter_order_side, require_feature and is_caller_banned do the minimum; declutter_notify records the notice.
 * This proves the decline notice's words and that the decline still records 'declined', not the helpers.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = readdirSync(MIG_DIR).find((f) => f.endsWith("_ftu1174_refund_no_notice_names_the_button.sql"));
if (!THIS) throw new Error("migration not found");
const PREV_FILE = "20261109224952_notices_card_fee_and_our_team.sql";
const prevText = readFileSync(MIG_DIR + PREV_FILE, "utf8");
const head = "CREATE OR REPLACE FUNCTION public.declutter_answer_refund(";
const s = prevText.indexOf("\n" + head) + 1;
const END = "$function$\n;";
const e = prevText.indexOf(END, s);
if (s <= 0 || e < 0) throw new Error(`declutter_answer_refund not found in ${PREV_FILE}`);
const prev = prevText.slice(s, e + END.length);
const mig = readFileSync(MIG_DIR + THIS, "utf8");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const SELLER = "11111111-0000-0000-0000-000000000001", BUYER = "11111111-0000-0000-0000-000000000002";
const ORDER = "33333333-0000-0000-0000-000000000001", REQ = "55555555-0000-0000-0000-000000000001";

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  GRANT USAGE ON SCHEMA auth, public TO authenticated, anon;
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, items_cents integer, tax_cents integer DEFAULT 0);
  CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY, order_id uuid, status text, reason text,
    answer_by timestamptz, declined_at timestamptz, seller_note text, seller_photo_paths text[], offer_cents integer,
    offered_at timestamptz, offer_answer_by timestamptz, seller_side_at timestamptz);
  CREATE TABLE public.notes (user_id uuid, title text, message text, at serial);
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql AS
    $f$ SELECT * FROM public.declutter_orders WHERE id = p $f$;
  CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql AS
    $f$ SELECT CASE WHEN u = s THEN 'seller' WHEN u = b THEN 'buyer' END $f$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes (user_id, title, message) VALUES (p_user, p_title, p_message) $f$;
  INSERT INTO public.declutter_orders VALUES ('${ORDER}', '${BUYER}', '${SELLER}', 4000, 0);
  INSERT INTO public.declutter_refund_requests (id, order_id, status, reason, answer_by)
    VALUES ('${REQ}', '${ORDER}', 'open', 'not_as_described', now() + interval '1 day');
  ${prev}
  GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
`);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) {
  try { await db.exec(mig); } catch (e) { applyError = String(e.message ?? e); break; }
}
check(applyError === null, `applied ${THIS} x${runs} -> ${applyError ?? "ok"}`);

await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${SELLER}', true);`);
let out;
try { out = (await db.query(`SELECT public.declutter_answer_refund('${REQ}', 'decline', NULL) AS r`)).rows[0]?.r; await db.exec("COMMIT"); }
catch (e) { out = { error: String(e.message ?? e) }; await db.exec("ROLLBACK"); }
check(out?.result === "declined", `the decline still records -> ${JSON.stringify(out)}`);
const st = (await db.query(`SELECT status FROM public.declutter_refund_requests WHERE id = '${REQ}'`)).rows[0]?.status;
check(st === "declined", `request status -> ${st}`);
const n = (await db.query(`SELECT title, message FROM public.notes WHERE user_id = '${BUYER}' ORDER BY at DESC LIMIT 1`)).rows[0] ?? {};
check(n.title === "The seller said no"
  && n.message === "The seller didn't agree to a refund. If you still think something is wrong, tap Ask us to decide on your order within 24 hours.",
  `the buyer's notice names the button -> ${n.message}`);

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
