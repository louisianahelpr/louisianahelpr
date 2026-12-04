#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q5-143:
 *   20261204001900_declutter_free_pick_fallback_notices.sql
 *     FTU-1335  declutter_take_item, free branch: when the giver's pick falls back to take_item (auth.uid() = the giver),
 *               the giver gets no "Someone claimed your free item" notice and the asker is told their time couldn't be
 *               booked. A claim by the claimer keeps both old notices; a paid Buy now is unchanged.
 *
 *   node src/test/pglite/fixQueueQ5143.pglite.mjs                     # ALL PASS (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ5143.pglite.mjs  # RED: the previous definition
 *
 * World: the PREVIOUS take_item created first, VERBATIM from its newest migration (20261203173255), with
 * member_display_name (20261021131322), declutter_names_hidden (20261112010100) and declutter_buyer_fee_cents
 * (20261015023613) VERBATIM. Stubbed, and said so: seed_hidden_for / declutter_hold_length / continue_day_label /
 * declutter_price_text / declutter_free_hold_charge_words / declutter_notice_ref do the minimum; declutter_notify
 * records (user, title, message, link).
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const find = (suffix) => {
  const f = readdirSync(MIG_DIR).find((x) => x.endsWith(suffix));
  if (!f) throw new Error(`${suffix} not found`);
  return f;
};
const FIX = find("_declutter_free_pick_fallback_notices.sql");
function fnFrom(file, head) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.indexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const memberDisplayName = fnFrom("20261021131322_member_names_first_and_initial.sql", "CREATE OR REPLACE FUNCTION public.member_display_name");
const namesHidden = fnFrom("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "CREATE OR REPLACE FUNCTION public.declutter_names_hidden(");
const buyerFee = fnFrom("20261015023613_declutter_buyer_fee_f1.sql", "CREATE OR REPLACE FUNCTION public.declutter_buyer_fee_cents(");
const prevTake = fnFrom("20261203173255_declutter_checkout_offer_fixes.sql", "CREATE OR REPLACE FUNCTION public.declutter_take_item(");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const I = (n) => `22222222-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const SAM = U(1), ANN = U(2), CAL = U(3), EVE = U(4);

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text, auto_suspended_until timestamptz);
  CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, title text, current_price_cents integer,
    is_seed boolean NOT NULL DEFAULT false, updated_at timestamptz);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, item_id uuid, buyer_id uuid, wanted_id uuid, status text NOT NULL DEFAULT 'open',
    voided_by_line uuid, updated_at timestamptz, closed_at timestamptz);
  CREATE TABLE public.declutter_offer_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), offer_id uuid, actor_side text,
    action text, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    price_cents integer, source text, offer_id uuid, checkout_by timestamptz);
  CREATE TABLE public.notes (user_id uuid, title text, message text, link text, at serial);
  CREATE FUNCTION public.seed_hidden_for(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.declutter_hold_length(p integer, s text) RETURNS interval LANGUAGE sql AS $f$ SELECT interval '48 hours' $f$;
  CREATE FUNCTION public.continue_day_label(d date, t time) RETURNS text LANGUAGE sql AS $f$ SELECT 'Wed, Nov 11 at 2:00 PM' $f$;
  CREATE FUNCTION public.declutter_price_text(p integer) RETURNS text LANGUAGE sql AS $f$ SELECT '$' || to_char(p / 100.0, 'FM999990.00') $f$;
  CREATE FUNCTION public.declutter_free_hold_charge_words(u uuid) RETURNS text LANGUAGE sql AS $f$ SELECT 'Nothing is charged.' $f$;
  CREATE FUNCTION public.declutter_notice_ref(o uuid) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes (user_id, title, message, link) VALUES (p_user, p_title, p_message, p_link) $f$;
  ${memberDisplayName}
  ${namesHidden}
  ${buyerFee}
  INSERT INTO public.profiles (user_id, full_name) VALUES
    ('${SAM}', 'Sam Seller'), ('${ANN}', 'Ann Savoie'), ('${CAL}', 'Cal Comeaux'), ('${EVE}', 'Eve Evans');
  INSERT INTO public.declutter_items (id, seller_id, status, title, current_price_cents) VALUES
    ('${I(1)}', '${SAM}', 'live', 'Crib', 0), ('${I(2)}', '${SAM}', 'live', 'Stroller', 0), ('${I(3)}', '${SAM}', 'live', 'Lamp', 2500);
  ${prevTake}
`);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) {
  try { await db.exec(readFileSync(MIG_DIR + FIX, "utf8")); } catch (e) { applyError = String(e.message ?? e); break; }
}
check(applyError === null, `applied ${FIX} x${runs} -> ${applyError ?? "ok"}`);

const as = async (uid, sql) => { await db.query(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`); return (await db.query(sql)).rows; };
const notes = async (uid) => (await db.query(`SELECT title, message FROM public.notes WHERE user_id = '${uid}' ORDER BY at`)).rows;
const CLAIMED = "Someone claimed your free item", YOURS = "It's yours: pick a pickup time";

// The giver Sam picks Ann; the asked time couldn't be booked, so pick_free_request falls back to take_item as Sam.
await as(SAM, `SELECT public.declutter_take_item('${I(1)}', '${ANN}', 0, 'buy', NULL)`);
const samAfterPick = await notes(SAM);
check(!samAfterPick.some((n) => n.title === CLAIMED), `FTU-1335 giver's own pick: no "claimed" notice to the giver -> ${JSON.stringify(samAfterPick)}`);
const ann = (await notes(ANN)).find((n) => n.title === YOURS)?.message;
check(ann === `"Crib" is yours, but we couldn't book a pickup from your request. Choose a pickup within 48 hours or it goes back up. Nothing is charged.`,
  `FTU-1335 giver's own pick: the asker is told why -> ${ann}`);

// Cal claims the stroller himself: both old notices, word for word.
await as(CAL, `SELECT public.declutter_take_item('${I(2)}', '${CAL}', 0, 'buy', NULL)`);
const cal = (await notes(CAL)).find((n) => n.title === YOURS)?.message;
check(cal === `"Stroller" is free and held for you. Choose how you'll pick it up within 48 hours or it goes back up. Nothing is charged.`, `claimer's own claim: unchanged -> ${cal}`);
const samClaimed = (await notes(SAM)).filter((n) => n.title === CLAIMED).map((n) => n.message);
check(JSON.stringify(samClaimed) === JSON.stringify([`Cal C. claimed "Stroller". They have 48 hours to choose a pickup.`]), `claimer's own claim: giver still told -> ${JSON.stringify(samClaimed)}`);

// A paid Buy now is untouched.
await as(EVE, `SELECT public.declutter_take_item('${I(3)}', '${EVE}', 2500, 'buy', NULL)`);
const eve = (await notes(EVE)).find((n) => n.title === "Reserved: check out within 30 minutes")?.message;
check(eve?.startsWith(`"Lamp" is held for you at checkout for $26.95.`), `Buy now unchanged -> ${eve}`);

if (runs) {
  const acl = (await db.query(`SELECT proacl::text a FROM pg_proc WHERE oid = 'public.declutter_take_item(uuid,uuid,integer,text,uuid)'::regprocedure`)).rows[0]?.a ?? "";
  check(!/anon=|authenticated=/.test(acl), `take_item: no anon/authenticated -> ${acl}`);
}

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
