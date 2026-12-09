#!/usr/bin/env node
/**
 * PGlite proof for 20261209235500_q4_52_free_notices_say_ask (fix queue 1203 Q4-52, FTU-1309): Free says "ask" and
 * "pickup", never "request" or "claim", on the giver's two server notices.
 *
 *   node src/test/pglite/q452FreeNoticesSayAsk.pglite.mjs                    # AFTER: the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q452FreeNoticesSayAsk.pglite.mjs # RED: the previous definitions
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR). Real bodies, VERBATIM from their
 * newest migrations before this one: declutter_request_free (20261103220428), declutter_take_item (20261208001000),
 * declutter_notice_type (20261209120008), member_display_name (20261021131322), declutter_names_hidden
 * (20261112010100), declutter_buyer_fee_cents (20261015023613), declutter_free_rules (20261027170717).
 * Stubbed, and said so: the feature, member, ban, block, seed and test-account gates answer "allowed";
 * declutter_hold_length / continue_day_label / declutter_price_text / declutter_free_hold_charge_words /
 * declutter_notice_ref do the minimum; declutter_notify records (user, kind from the real declutter_notice_type,
 * title, message).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FIX = "20261209235500_q4_52_free_notices_say_ask.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the previous definitions (expect FAILs)`);

// The LAST definition of a function in a file, through its closing dollar tag.
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const m = [...t.matchAll(new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${name}\\s*\\(`, "g"))].at(-1);
  if (!m) throw new Error(`${name} not in ${file}`);
  const open = /\nAS (\$\w*\$)/.exec(t.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  return t.slice(m.index, t.indexOf(`${open[1]};`, bodyStart) + open[1].length + 1);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const I = (n) => `22222222-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const SAM = U(1), ANN = U(2), CAL = U(3), NONAME = U(4);

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text, auto_suspended_until timestamptz);
  CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, sale_mode text DEFAULT 'offers', title text,
    current_price_cents integer, is_seed boolean NOT NULL DEFAULT false, updated_at timestamptz);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, item_id uuid, buyer_id uuid, wanted_id uuid, status text NOT NULL DEFAULT 'open',
    voided_by_line uuid, updated_at timestamptz, closed_at timestamptz);
  CREATE TABLE public.declutter_offer_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), offer_id uuid, actor_side text,
    action text, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, paid_with text);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    price_cents integer, source text, offer_id uuid, checkout_by timestamptz, status text DEFAULT 'in_cart', order_id uuid);
  CREATE TABLE public.declutter_free_pauses (user_id uuid, free_blocked_until timestamptz);
  CREATE TABLE public.declutter_free_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, requester_id uuid,
    seller_id uuid, status text NOT NULL DEFAULT 'open');
  CREATE TABLE public.notes (user_id uuid, kind text, title text, message text, at serial);
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_assert_member(p boolean) RETURNS uuid LANGUAGE sql AS $f$ SELECT auth.uid() $f$;
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.seed_hidden_for(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_hold_length(p integer, s text) RETURNS interval LANGUAGE sql AS $f$ SELECT interval '48 hours' $f$;
  CREATE FUNCTION public.continue_day_label(d date, t time) RETURNS text LANGUAGE sql AS $f$ SELECT 'Wed, Nov 11 at 2:00 PM' $f$;
  CREATE FUNCTION public.declutter_price_text(p integer) RETURNS text LANGUAGE sql AS $f$ SELECT '$' || to_char(p / 100.0, 'FM999990.00') $f$;
  CREATE FUNCTION public.declutter_free_hold_charge_words(u uuid) RETURNS text LANGUAGE sql AS $f$ SELECT 'Nothing is charged.' $f$;
  CREATE FUNCTION public.declutter_notice_ref(o uuid) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  ${fnFrom("20261021131322_member_names_first_and_initial.sql", "member_display_name")}
  ${fnFrom("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "declutter_names_hidden")}
  ${fnFrom("20261015023613_declutter_buyer_fee_f1.sql", "declutter_buyer_fee_cents")}
  ${fnFrom("20261027170717_declutter_free_section.sql", "declutter_free_rules")}
  ${fnFrom("20261209120008_wanted_reply_notice_says_offer.sql", "declutter_notice_type")}
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS
    $f$ INSERT INTO public.notes (user_id, kind, title, message) VALUES (p_user, public.declutter_notice_type(p_type, p_title, p_link), p_title, p_message) $f$;
  ${fnFrom("20261103220428_q2390_publish_manager_takedown_return_problem_free_request_not_found_is_404.sql", "declutter_request_free")}
  ${fnFrom("20261208001000_declutter_test_accounts_off_real_items.sql", "declutter_take_item")}
  INSERT INTO public.profiles (user_id, full_name) VALUES
    ('${SAM}', 'Sam Seller'), ('${ANN}', 'Ann Savoie'), ('${CAL}', 'Cal Comeaux'), ('${NONAME}', NULL);
  INSERT INTO public.declutter_items (id, seller_id, status, title, current_price_cents) VALUES
    ('${I(1)}', '${SAM}', 'live', 'Crib', 0), ('${I(2)}', '${SAM}', 'live', 'Stroller', 0), ('${I(3)}', '${SAM}', 'live', 'Lamp', 0);
`);

const runs = MODE === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) {
  try { await db.exec(readFileSync(MIG_DIR + FIX, "utf8")); } catch (e) { applyError = String(e.message ?? e); break; }
}
check(applyError === null, `applied ${FIX} x${runs} -> ${applyError ?? "ok"}`);

const as = async (uid, sql) => { await db.query(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`); return (await db.query(sql)).rows; };
const notes = async (uid) => (await db.query(`SELECT kind, title, message FROM public.notes WHERE user_id = '${uid}' ORDER BY at`)).rows;
const OLD = /\b(request|claimed|claim|buyer)\b/i;

// Ann asks for the crib: the giver's notice says she asked.
await as(ANN, `SELECT public.declutter_request_free('${I(1)}')`);
const ask = (await notes(SAM)).at(-1) ?? {};
check(ask.title === "A neighbor asked for your free item", `FTU-1309 ask: title says asked -> ${JSON.stringify(ask)}`);
check(ask.message === `Ann S. asked for "Crib". Open it to see who asked and pick who gets it.`, `ask: body unchanged, names who asked -> ${ask.message}`);
check(ask.kind === "declutter_offers", `ask: still the offers kind -> ${ask.kind}`);
check(!OLD.test(`${ask.title} ${ask.message}`), "ask: no request/claim words");

// Cal takes the stroller himself: the giver is told he's taking it, not that he "claimed" it.
await as(CAL, `SELECT public.declutter_take_item('${I(2)}', '${CAL}', 0, 'buy', NULL)`);
const take = (await notes(SAM)).at(-1) ?? {};
check(take.title === "A neighbor is taking your free item", `FTU-1309 take: title -> ${JSON.stringify(take)}`);
check(take.message === `Cal C. is taking "Stroller". They have 48 hours to choose a pickup.`, `FTU-1309 take: body -> ${take.message}`);
check(take.kind === "declutter_sales", `take: the same kind the old title had -> ${take.kind}`);

// No name on file: no "The buyer" on a free item.
await as(NONAME, `SELECT public.declutter_take_item('${I(3)}', '${NONAME}', 0, 'buy', NULL)`);
const anon = (await notes(SAM)).at(-1) ?? {};
check(!OLD.test(`${anon.title} ${anon.message}`), `FTU-1309 take with no name: no request/claim/buyer words -> ${JSON.stringify(anon)}`);

// Rows already sent keep their kind.
const oldKind = (await db.query(`SELECT public.declutter_notice_type('new_offers', 'Someone claimed your free item', '/declutter?view=selling') k`)).rows[0].k;
check(oldKind === "declutter_sales", `the old take title keeps its kind -> ${oldKind}`);

if (runs) {
  const acl = async (sig) => (await db.query(`SELECT proacl::text a FROM pg_proc WHERE oid = '${sig}'::regprocedure`)).rows[0]?.a ?? "";
  const rf = await acl("public.declutter_request_free(uuid)");
  check(/authenticated=X/.test(rf) && /service_role=X/.test(rf) && !/anon=/.test(rf), `request_free grants -> ${rf}`);
  const ti = await acl("public.declutter_take_item(uuid,uuid,integer,text,uuid)");
  check(/service_role=X/.test(ti) && !/authenticated=/.test(ti) && !/anon=/.test(ti), `take_item grants -> ${ti}`);
  const nt = await acl("public.declutter_notice_type(text,text,text)");
  check(/service_role=X/.test(nt) && !/authenticated=/.test(nt) && !/anon=/.test(nt), `notice_type grants -> ${nt}`);
}
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
