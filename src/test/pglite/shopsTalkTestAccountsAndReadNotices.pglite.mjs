#!/usr/bin/env node
/**
 * PGlite proof for 20261203154420_shops_talk_test_accounts_and_read_aware_notices.sql (fix queue 12-03, Q1-04).
 *
 * SHO-002: with test data hidden (seed_jobs_hidden_publicly on), an enrolled test account can open, send on and read
 * a test shop's chat (the plain Message, an order's chat and a custom request's chat); a real member still gets
 * shop_not_found; the owner of an admin-hidden shop still reads shop_off and cannot send; an owner out of good standing
 * still closes the chat.
 * SHO-384: notice, the other side reads (by replying), a second message 5 minutes later -> a second notice row and no
 * notification_dedupe_suppressions row; without a read, the 15-minute throttle still holds.
 *
 *   node src/test/pglite/shopsTalkTestAccountsAndReadNotices.pglite.mjs                    # ALL OK (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsTalkTestAccountsAndReadNotices.pglite.mjs # RED (the old bodies)
 *   MIGRATION_PATH=<planted copy> node ...                                                 # RED on a planted defect
 *
 * World: cut-down prod-shaped tables. The functions this file replaces are first created VERBATIM from their newest
 * CREATE before it (cutFn), so NEW_MIGRATION=skip runs the shipped bodies. Real too: shop_state_ok, seed_hidden_for,
 * shop_talk_side, declutter_notice_type (the notice's type), and the dedupe trigger. Stubs: require_feature (no-op),
 * is_caller_banned (false), are_users_blocked (none), declutter_names_hidden (false), shop_owner_in_good_standing
 * (not in public.bad_standing), seed_jobs_hidden_publicly (public.seed_switch), declutter_notify (one bell row typed
 * by the real declutter_notice_type, as declutter_notify_strict writes it).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261203154420_shops_talk_test_accounts_and_read_aware_notices.sql`, "utf8");

/** The newest CREATE of a function in one older migration, verbatim (any dollar tag). */
function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const U = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const TOWNER = U(1), TESTER = U(2), REAL = U(3), ROWNER = U(4), RBUYER = U(5);
const SEED_SHOP = U(10), REAL_SHOP = U(11);
const SEED_ORDER = U(30), SEED_REQUEST = U(40);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TABLE auth.users (id uuid PRIMARY KEY);
  CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_names_hidden(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE TABLE public.seed_switch (on_ boolean NOT NULL);
  INSERT INTO public.seed_switch VALUES (true);
  CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT (SELECT on_ FROM public.seed_switch) $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, is_seed boolean DEFAULT false);
  CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);
  CREATE TABLE public.store_review_accounts (user_id uuid PRIMARY KEY);
  CREATE TABLE public.bad_standing (user_id uuid PRIMARY KEY);
  CREATE FUNCTION public.shop_owner_in_good_standing(p uuid) RETURNS boolean LANGUAGE sql STABLE AS
    $$ SELECT p IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bad_standing b WHERE b.user_id = p) $$;
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid NOT NULL, name text NOT NULL, hidden_at timestamptz,
    is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, seller_id uuid, status text);
  CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid);
  CREATE TABLE public.shop_talks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid NOT NULL REFERENCES public.shops(id),
    buyer_id uuid NOT NULL REFERENCES auth.users(id), created_at timestamptz NOT NULL DEFAULT now(), buyer_notified_at timestamptz,
    shop_notified_at timestamptz, buyer_read_at timestamptz, shop_read_at timestamptz, CONSTRAINT shop_talks_one_per_pair UNIQUE (shop_id, buyer_id));
  CREATE TABLE public.shop_talk_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), talk_id uuid NOT NULL REFERENCES public.shop_talks(id),
    sender_id uuid, sender_side text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, title text NOT NULL,
    message text NOT NULL, type text NOT NULL, link text, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.notification_dedupe_suppressions (id bigserial PRIMARY KEY, user_id uuid NOT NULL, type text, title text, link text,
    suppressed_at timestamptz NOT NULL DEFAULT now());
`);
await db.exec([
  cutFn("20261111000957_shops_notice_kinds_reconcile.sql", "declutter_notice_type"),
  cutFn("20261101160649_store_reviewer_sees_no_seed_data.sql", "seed_hidden_for").replace(/\$function\$/g, "$f$"),
  cutFn("20261019042744_shops_public_page.sql", "shop_state_ok"),
  cutFn("20261105185006_shops_talk.sql", "shop_talk_side"),
  // The bodies this migration replaces, as they ship before it.
  cutFn("20261105185006_shops_talk.sql", "shops_open_talk"),
  cutFn("20261105225245_shops_talk_inbox_and_reports.sql", "shops_send_talk_message"),
  cutFn("20261105225245_shops_talk_inbox_and_reports.sql", "shops_open_order_talk"),
  cutFn("20261112223654_shops_check_sweep_request_talk.sql", "shops_talk_view"),
  cutFn("20261112223654_shops_check_sweep_request_talk.sql", "shops_open_request_talk"),
  cutFn("20260912045624_suppress_exact_duplicate_notifications.sql", "suppress_exact_duplicate_notification"),
].join("\n"));
await db.exec(`
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, title, message, type, link)
      VALUES (p_user, p_title, p_message, public.declutter_notice_type(p_type, p_title, p_link), p_link) $$;
  CREATE TRIGGER suppress_exact_duplicate_notification BEFORE INSERT ON public.notifications
    FOR EACH ROW EXECUTE FUNCTION public.suppress_exact_duplicate_notification();
  INSERT INTO public.profiles (user_id, full_name, is_seed) VALUES ('${TOWNER}', 'Tess Owner', true), ('${TESTER}', 'Tom Tester', true),
    ('${REAL}', 'Rae Real', false), ('${ROWNER}', 'Ruth Owner', false), ('${RBUYER}', 'Ann Buyer', false);
  INSERT INTO public.test_accounts VALUES ('${TOWNER}'), ('${TESTER}');
  INSERT INTO auth.users SELECT user_id FROM public.profiles;
  INSERT INTO public.shops (id, owner_id, name, is_seed) VALUES ('${SEED_SHOP}', '${TOWNER}', 'Helpr Test Shop', true),
    ('${REAL_SHOP}', '${ROWNER}', 'Ruth''s Bakery', false);
  INSERT INTO public.shop_orders VALUES ('${SEED_ORDER}', '${SEED_SHOP}', '${TESTER}', '${TOWNER}', 'accepted');
  INSERT INTO public.shop_custom_requests VALUES ('${SEED_REQUEST}', '${SEED_SHOP}', '${TESTER}');
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);

let failed = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`OK   ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
const as = async (uid, sql, params = []) => {
  await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false)`);
  try { return { rows: (await db.query(sql, params)).rows, err: null }; } catch (e) { return { rows: [], err: e.message }; }
  finally { await db.exec(`SELECT set_config('test.uid', '', false)`); }
};
const send = (uid, talk, body) => as(uid, `SELECT public.shops_send_talk_message($1, $2) AS id`, [talk, body]);
const view = async (uid, talk) => (await as(uid, `SELECT public.shops_talk_view($1) AS v`, [talk])).rows[0]?.v;

// ---------- SHO-002: the test shop's chat, test data hidden.
const tOpen = await as(TESTER, `SELECT public.shops_open_talk($1) AS id`, [SEED_SHOP]);
const SEED_TALK = tOpen.rows[0]?.id;
ok("SHO-002 an enrolled test account opens the test shop's chat", !tOpen.err && !!SEED_TALK, tOpen.err ?? "");
const tSend = SEED_TALK ? await send(TESTER, SEED_TALK, "Is the test cake ready?") : { err: "no talk" };
ok("SHO-002 and sends on it", !tSend.err, tSend.err ?? "");
const tView = SEED_TALK ? await view(TESTER, SEED_TALK) : null;
ok("SHO-002 the chat reads open, not shop_off, for the test account", tView?.open === true && tView?.shop_off === false, JSON.stringify(tView));
const oView = SEED_TALK ? await view(TOWNER, SEED_TALK) : null;
ok("SHO-002 the test shop's owner (a test account) reads it open too", oView?.open === true, JSON.stringify(oView));
const oSend = SEED_TALK ? await send(TOWNER, SEED_TALK, "Yes, come get it") : { err: "no talk" };
ok("SHO-002 the test shop's owner answers", !oSend.err, oSend.err ?? "");
const tOrder = await as(TESTER, `SELECT public.shops_open_order_talk($1) AS id`, [SEED_ORDER]);
ok("SHO-002 a test order's chat opens (the same thread)", !tOrder.err && tOrder.rows[0]?.id === SEED_TALK, tOrder.err ?? JSON.stringify(tOrder.rows));
const tReq = await as(TOWNER, `SELECT public.shops_open_request_talk($1) AS id`, [SEED_REQUEST]);
ok("SHO-002 a test custom request's chat opens", !tReq.err && tReq.rows[0]?.id === SEED_TALK, tReq.err ?? JSON.stringify(tReq.rows));
const rOpen = await as(REAL, `SELECT public.shops_open_talk($1) AS id`, [SEED_SHOP]);
ok("SHO-002 a real member still gets shop_not_found on the test shop", /shop_not_found/.test(rOpen.err ?? ""), rOpen.err ?? "opened");
await db.exec(`INSERT INTO public.store_review_accounts VALUES ('${TESTER}')`);
const srOpen = await send(TESTER, SEED_TALK, "As a store reviewer");
ok("SHO-002 a store review account is hidden from test rows like the public", /talk_closed/.test(srOpen.err ?? ""), srOpen.err ?? "sent");
await db.exec(`DELETE FROM public.store_review_accounts`);
// An admin-hidden shop: never relaxed, for the tester or the owner.
await db.exec(`UPDATE public.shops SET hidden_at = now() WHERE id = '${SEED_SHOP}'`);
const hOwner = await view(TOWNER, SEED_TALK);
ok("SHO-002 the owner of a hidden shop still reads shop_off", hOwner?.shop_off === true && hOwner?.open === false, JSON.stringify(hOwner));
const hOwnerSend = await send(TOWNER, SEED_TALK, "Still here");
ok("SHO-002 and cannot send", /talk_closed/.test(hOwnerSend.err ?? ""), hOwnerSend.err ?? "sent");
const hTester = await as(TESTER, `SELECT public.shops_open_talk($1) AS id`, [SEED_SHOP]);
ok("SHO-002 a test account gets shop_not_found on a hidden test shop", /shop_not_found/.test(hTester.err ?? ""), hTester.err ?? "opened");
await db.exec(`UPDATE public.shops SET hidden_at = NULL WHERE id = '${SEED_SHOP}'`);
await db.exec(`INSERT INTO public.bad_standing VALUES ('${TOWNER}')`);
const bSend = await send(TESTER, SEED_TALK, "Out of standing?");
ok("SHO-002 an owner out of good standing still closes the chat", /talk_closed/.test(bSend.err ?? ""), bSend.err ?? "sent");
await db.exec(`DELETE FROM public.bad_standing`);
// The switch off: everyone sees the test shop, as before.
await db.exec(`UPDATE public.seed_switch SET on_ = false`);
const offOpen = await as(REAL, `SELECT public.shops_open_talk($1) AS id`, [SEED_SHOP]);
ok("SHO-002 with test data shown, a real member opens it (unchanged)", !offOpen.err, offOpen.err ?? "");
await db.exec(`UPDATE public.seed_switch SET on_ = true`);
const g = (await db.query(`SELECT to_regprocedure('public.shop_state_ok_for(uuid, uuid)') IS NULL AS missing`)).rows[0].missing ? null : (await db.query(`SELECT has_function_privilege('authenticated', 'public.shop_state_ok_for(uuid, uuid)', 'EXECUTE') AS m,
  has_function_privilege('anon', 'public.shop_state_ok_for(uuid, uuid)', 'EXECUTE') AS a,
  has_function_privilege('service_role', 'public.shop_state_ok_for(uuid, uuid)', 'EXECUTE') AS s`)).rows[0];
ok("SHO-002 the helper is service_role only", g && g.m === false && g.a === false && g.s === true, JSON.stringify(g));

// ---------- SHO-384: a reply after a read always notifies.
const rTalk = (await as(RBUYER, `SELECT public.shops_open_talk($1) AS id`, [REAL_SHOP])).rows[0]?.id;
const ownerNotices = async () => Number((await db.query(`SELECT count(*)::int AS n FROM public.notifications WHERE user_id = $1`, [ROWNER])).rows[0].n);
await send(RBUYER, rTalk, "Do you have king cake today?");
ok("SHO-384 the first message notifies the shop", (await ownerNotices()) === 1, String(await ownerNotices()));
// The owner reads (replying marks their side read) at +3 min; the buyer answers at +5 min.
await db.exec(`UPDATE public.shop_talks SET shop_notified_at = now() - interval '5 minutes' WHERE id = '${rTalk}'`);
await send(ROWNER, rTalk, "Yes, two left");
await db.exec(`UPDATE public.shop_talks SET shop_read_at = now() - interval '2 minutes' WHERE id = '${rTalk}'`);
const second = await send(RBUYER, rTalk, "Great, I'll come at 4");
ok("SHO-384 the buyer's answer sends", !second.err, second.err ?? "");
ok("SHO-384 the answer after the owner read notifies the shop again (2 notice rows)", (await ownerNotices()) === 2, String(await ownerNotices()));
const types = (await db.query(`SELECT DISTINCT type FROM public.notifications WHERE user_id = $1`, [ROWNER])).rows.map((r) => r.type);
ok("SHO-384 each notice is a shops_messages notice", types.length === 1 && types[0] === "shops_messages", JSON.stringify(types));
const sup = Number((await db.query(`SELECT count(*)::int AS n FROM public.notification_dedupe_suppressions WHERE user_id = $1`, [ROWNER])).rows[0].n);
ok("SHO-384 no notification_dedupe_suppressions row for it", sup === 0, String(sup));
// Unread: the 15-minute throttle still holds.
await send(RBUYER, rTalk, "Also, any pralines?");
ok("SHO-384 a third message the owner has not read yet sends no notice (throttle kept)", (await ownerNotices()) === 2, String(await ownerNotices()));
// The same rule on the buyer's side.
const buyerNotices = async () => Number((await db.query(`SELECT count(*)::int AS n FROM public.notifications WHERE user_id = $1`, [RBUYER])).rows[0].n);
const before = await buyerNotices();
await db.exec(`UPDATE public.shop_talks SET buyer_read_at = now() WHERE id = '${rTalk}'`);
await send(ROWNER, rTalk, "Pralines too");
ok("SHO-384 the shop's answer after the buyer read notifies the buyer", (await buyerNotices()) === before + 1, `${before} -> ${await buyerNotices()}`);
// The dedupe trigger still drops a non-chat exact repeat.
await db.exec(`INSERT INTO public.notifications (user_id, title, message, type, link) VALUES ('${RBUYER}', 'Hi', 'Same', 'info', '/x')`);
await db.exec(`INSERT INTO public.notifications (user_id, title, message, type, link) VALUES ('${RBUYER}', 'Hi', 'Same', 'info', '/x')`);
const dup = Number((await db.query(`SELECT count(*)::int AS n FROM public.notifications WHERE user_id = $1 AND title = 'Hi'`, [RBUYER])).rows[0].n);
ok("SHO-384 any other exact repeat inside 10 minutes is still dropped", dup === 1, String(dup));

console.log(failed ? `\n${failed} FAILED` : "\nALL OK");
process.exit(failed ? 1 : 0);
