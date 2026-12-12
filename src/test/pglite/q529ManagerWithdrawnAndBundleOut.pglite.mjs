/**
 * Q5-29 PGlite proof (DEC-550, DEC-102).
 *
 *   node src/test/pglite/q529ManagerWithdrawnAndBundleOut.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q529ManagerWithdrawnAndBundleOut.pglite.mjs   # RED: the older definitions
 *
 * REAL, read from the migrations: declutter_manager_offer, declutter_manager_end, declutter_answer_bundle,
 * declutter_notice_ref, declutter_retire_ref_notices (and the trigger from the new migration). STUBBED (said so):
 * require_feature, is_caller_banned, are_users_blocked, declutter_manager_first_name, member_under_18,
 * declutter_member_out (a table), declutter_assert_member, and declutter_notify, which writes the notice the way the
 * real one does for the parts under test (it takes the ref set by declutter_notice_ref, then clears it).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SKIP = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); if (!ok) failures++; };

/** One CREATE FUNCTION statement out of one migration file. */
function extract(file, name) {
  const sql = readFileSync(MIG + file, "utf8");
  const head = new RegExp(String.raw`create\s+or\s+replace\s+function\s+public\.${name}\s*\(`, "gi");
  const starts = [...sql.matchAll(head)];
  if (!starts.length) throw new Error(`${name} not in ${file}`);
  const at = starts[starts.length - 1].index;
  const tag = /\bas\s+(\$[A-Za-z_]*\$)/i.exec(sql.slice(at));
  const open = at + tag.index + tag[0].length;
  const close = sql.indexOf(tag[1], open);
  return sql.slice(at, sql.indexOf(";", close + tag[1].length) + 1);
}

const NEW = "20261211210050_q5_29_manager_withdrawn_notice_and_bundle_member_out.sql";
const db = new PGlite();
const q = async (sql, p) => (await db.query(sql, p)).rows;
const S = "aaaaaaaa-0000-0000-0000-000000000001", M = "aaaaaaaa-0000-0000-0000-000000000002", B = "aaaaaaaa-0000-0000-0000-000000000003", B2 = "aaaaaaaa-0000-0000-0000-000000000004";
const as = (uid) => db.exec(`SELECT set_config('t.uid', '${uid}', false)`);

await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, first_name text);
INSERT INTO public.profiles VALUES ('${S}', 'Kaci'), ('${M}', 'Lexi'), ('${B}', 'Ben'), ('${B2}', 'Cam');
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text, link text,
  read boolean DEFAULT false, created_at timestamptz DEFAULT now(), declutter_ref uuid);
CREATE TABLE public.declutter_manager_grants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, manager_id uuid,
  status text DEFAULT 'offered', share_type text, share_pct int, share_cents int, can_list boolean, can_prices boolean, can_offers boolean,
  can_messages boolean, can_pickups boolean, ended_at timestamptz, ended_by uuid, updated_at timestamptz, responded_at timestamptz);
CREATE TABLE public.out_members (user_id uuid);
CREATE TABLE public.declutter_bundle_requests (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, respond_by timestamptz, card_asked_at timestamptz, closed_at timestamptz);
CREATE TABLE public.declutter_bundle_request_items (request_id uuid, item_id uuid, outcome text);
CREATE TABLE public.declutter_buyer_cards (user_id uuid);
CREATE FUNCTION public.require_feature(t text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_manager_first_name(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT first_name FROM public.profiles WHERE user_id = u $$;
CREATE FUNCTION public.member_under_18(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.out_members WHERE user_id = u) $$;
CREATE FUNCTION public.declutter_assert_member(p boolean) RETURNS uuid LANGUAGE sql AS $$ SELECT auth.uid() $$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE plpgsql AS $$
  DECLARE v_ref uuid := nullif(current_setting('declutter.notice_ref', true), '')::uuid;
  BEGIN
    INSERT INTO public.notifications (user_id, title, message, link, declutter_ref) VALUES (p_user, p_title, p_message, p_link, v_ref);
    PERFORM set_config('declutter.notice_ref', '', true);
  END $$;
`);

const REF = "20261102113853_declutter_notices_retire_when_their_subject_moves_on.sql";
await db.exec(extract(REF, "declutter_notice_ref"));
await db.exec(extract(REF, "declutter_retire_ref_notices"));
if (SKIP) {
  console.log("NEW_MIGRATION=skip: the older definitions, no trigger (expect FAILs)");
  await db.exec(extract("20261203174219_declutter_manager_invite_opens_selling.sql", "declutter_manager_offer"));
  await db.exec(extract("20261110205345_push_titles_fit_lock_screen.sql", "declutter_manager_end"));
  await db.exec(extract("20261110205345_push_titles_fit_lock_screen.sql", "declutter_answer_bundle"));
} else {
  const mig = readFileSync(MIG + NEW, "utf8");
  for (let k = 0; k < 3; k++) await db.exec(mig);
  check("the migration applies 3x", true);
}

// DEC-550: a seller offers, then takes the offer back.
await as(S);
const gid = (await q(`SELECT public.declutter_manager_offer('${M}', 'percent', 10, true, true, false, false, false) AS id`))[0].id;
let asked = await q(`SELECT * FROM public.notifications WHERE user_id = '${M}' AND title LIKE '%asked you%'`);
check("DEC-550 the offer notice is sent unread", asked.length === 1 && asked[0].read === false);
check("DEC-550 the offer notice carries the grant id", asked[0]?.declutter_ref === gid, String(asked[0]?.declutter_ref));
await new Promise((r) => setTimeout(r, 20));
check("DEC-550 taking it back returns 'withdrawn'", (await q(`SELECT public.declutter_manager_end('${gid}') AS s`))[0].s === "withdrawn");
const took = await q(`SELECT * FROM public.notifications WHERE user_id = '${M}' AND title = 'Kaci took back their offer'`);
check("DEC-550 the invitee is told the offer was taken back, once", took.length === 1 && took[0].read === false && /nothing to answer/i.test(took[0].message ?? ""));
asked = await q(`SELECT read FROM public.notifications WHERE user_id = '${M}' AND title LIKE '%asked you%'`);
check("DEC-550 the old 'asked you' notice is retired (read)", asked.length === 1 && asked[0].read === true);
check("DEC-550 the seller gets no notice about her own take-back", (await q(`SELECT 1 FROM public.notifications WHERE user_id = '${S}'`)).length === 0);

// An accepted-then-ended grant still sends only the 'ended' notice.
const g2 = (await q(`INSERT INTO public.declutter_manager_grants (seller_id, manager_id, status) VALUES ('${S}', '${M}', 'active') RETURNING id`))[0].id;
await q(`SELECT public.declutter_manager_end('${g2}')`);
check("DEC-550 ending an active grant still sends the 'ended' notice only",
  (await q(`SELECT title FROM public.notifications WHERE user_id = '${M}' AND title LIKE '%ended your Declutter access%'`)).length === 1
  && (await q(`SELECT 1 FROM public.notifications WHERE user_id = '${M}' AND title LIKE '%took back%'`)).length === 1);

// DEC-102: the seller answers a bundle from a buyer who is out of Declutter, and from one who is not.
const ITEM = "bbbbbbbb-0000-0000-0000-000000000001";
for (const [id, buyer] of [["cccccccc-0000-0000-0000-000000000001", B], ["cccccccc-0000-0000-0000-000000000002", B2]]) {
  await q(`INSERT INTO public.declutter_bundle_requests VALUES ('${id}', '${buyer}', '${S}', 'open', now() + interval '1 day', NULL, NULL)`);
  await q(`INSERT INTO public.declutter_bundle_request_items VALUES ('${id}', '${ITEM}', NULL)`);
}
await q(`INSERT INTO public.out_members VALUES ('${B}')`);
await as(S);
let err = "";
try { await q(`SELECT public.declutter_answer_bundle('cccccccc-0000-0000-0000-000000000001', NULL)`); } catch (e) { err = e.message; }
check("DEC-102 a buyer out of Declutter is refused as other_side_unavailable", err === "other_side_unavailable", err || "no error");
check("DEC-102 nothing was asked of that buyer (no card notice)", (await q(`SELECT 1 FROM public.notifications WHERE user_id = '${B}'`)).length === 0);
const ok = (await q(`SELECT public.declutter_answer_bundle('cccccccc-0000-0000-0000-000000000002', NULL) AS n`))[0].n;
check("DEC-102 a buyer who is in good standing goes on to the card step (-1: no card saved)", Number(ok) === -1, String(ok));

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
