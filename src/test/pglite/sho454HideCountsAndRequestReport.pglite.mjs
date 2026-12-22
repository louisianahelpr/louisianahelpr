#!/usr/bin/env node
/**
 * PGlite proof for 20261221210830 (SHO-454, SHO-336, SHO-334): the hide dialog's counts come from the server and match
 * what the hide then does; a custom request can be reported by either side, about the other side's words only; the
 * shop's side of a request carries the buyer's first name.
 *
 *   node src/test/pglite/sho454HideCountsAndRequestReport.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sho454HideCountsAndRequestReport.pglite.mjs # RED: the old definitions
 *   MUTANT=<name> node ...                                                               # each must FAIL
 *
 * Stubs, said here: auth.uid(), has_role, is_test_subject (false), declutter_names_hidden and are_users_blocked (one
 * blocked member), and the refund sum (shop_refund_amounts and shop_write_refund both read the order's total less 30
 * cents, so a dialog that added up totals instead of refunds is caught). Every restated function is the real one.
 */
import os from "node:os";
import { readdirSync, readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261221210830_sho334_sho336_sho454_hide_counts_request_report.sql";
const skip = process.env.NEW_MIGRATION === "skip";

const MUTANTS = {
  countsTotals: ["COALESCE(sum(ra.refund_cents), 0)::bigint AS cents", "COALESCE(sum(so.total_cents), 0)::bigint AS cents"],
  countsClosed: ["AND so.status = 'accepted') ch", ") ch"],
  strangerReports: ["AND NEW.reporter_id IS DISTINCT FROM scr.buyer_id AND NEW.reporter_id IS DISTINCT FROM sh.owner_id)", "AND false)"],
  noNoteReport: ["AND NULLIF(btrim(COALESCE(scr.quote_note, '')), '') IS NULL)", "AND false)"],
  nameThroughBlock: ["OR public.declutter_names_hidden(s.owner_id, r.buyer_id) THEN NULL", "THEN NULL"],
};

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `6e0b6e0c-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1), OWNER = U(2), BUYER = U(3), STRANGER = U(4), HIDDEN_BUYER = U(5), SHOP = U(10), QUIET = U(11);
const ASKED = U(20), PRICED = U(21), FROM_HIDDEN = U(22);

function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(p uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p AND role = r) $f$;
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql STABLE AS 'SELECT NULL::void';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
CREATE FUNCTION public.is_server_context() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT auth.uid() IS NULL';
CREATE FUNCTION public.is_test_subject(uuid) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT b = '${HIDDEN_BUYER}'::uuid $f$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, is_seed boolean DEFAULT false);
CREATE TABLE public.jobs (id uuid PRIMARY KEY);
CREATE TABLE public.messages (id uuid PRIMARY KEY, sender_id uuid, receiver_id uuid, content text, attachment_url text);
CREATE TABLE public.declutter_wanted (id uuid PRIMARY KEY); CREATE TABLE public.declutter_questions (id uuid PRIMARY KEY);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY); CREATE TABLE public.declutter_reviews (id uuid PRIMARY KEY);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY); CREATE TABLE public.rental_listings (id uuid PRIMARY KEY);
CREATE TABLE public.home_talk_messages (id uuid PRIMARY KEY); CREATE TABLE public.home_talks (id uuid PRIMARY KEY);
CREATE TABLE public.shop_reviews (id uuid PRIMARY KEY);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, about text DEFAULT '', paused boolean NOT NULL DEFAULT false,
  hidden_at timestamptz, hidden_by uuid, hidden_reason text, updated_at timestamptz, is_seed boolean DEFAULT false,
  instagram_url text, facebook_url text, tiktok_url text);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid, owner_id uuid, title text, status text, is_seed boolean DEFAULT false);
CREATE TABLE public.shop_item_subtypes (slug text PRIMARY KEY, kind text);
CREATE TABLE public.shop_talks (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid);
CREATE TABLE public.shop_talk_messages (id uuid PRIMARY KEY, talk_id uuid, sender_id uuid, sender_side text, body text);
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, description text, wanted_date date,
  payment_plan text, status text, quote_cents integer, quote_note text, ready_from date, quoted_at timestamptz, expires_at timestamptz,
  created_at timestamptz DEFAULT now(), closed_reason text, subtype text, is_seed boolean DEFAULT false);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid,
  status text NOT NULL, captured_at timestamptz, close_reason text, closed_at timestamptz, ready_date date DEFAULT current_date,
  is_digital boolean NOT NULL DEFAULT false, stripe_payment_intent_id text, total_cents integer NOT NULL DEFAULT 2000);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz);
CREATE FUNCTION public.shop_order_unaccounted_hand_refund(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text, fee_policy text,
  card_fee_cents integer, refund_cents integer, note text);
CREATE FUNCTION public.shop_refund_amounts(p uuid, r text) RETURNS TABLE (refund_cents integer) LANGUAGE sql STABLE AS
  $f$ SELECT total_cents - 30 FROM public.shop_orders WHERE id = p $f$;
CREATE FUNCTION public.shop_write_refund(p uuid, reason text, note text) RETURNS public.shop_refunds LANGUAGE sql AS $f$
  INSERT INTO public.shop_refunds (order_id, reason, fee_policy, card_fee_cents, refund_cents, note)
  SELECT p, reason, 'full_shop_pays_fee', 30, a.refund_cents, note FROM public.shop_refund_amounts(p, reason) a RETURNING * $f$;
${fnFrom("20261121233442_member_display_name_skips_suffixes.sql", "member_display_name")}
CREATE FUNCTION public.shop_return_stock(uuid) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE TABLE public.reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid, reported_type text NOT NULL, reported_id uuid,
  reason text DEFAULT 'spam', description text, status text NOT NULL DEFAULT 'pending', reported_content text,
  CONSTRAINT reports_reported_type_check CHECK (reported_type IN ('job', 'shop', 'message')));
CREATE TABLE public.notifications (user_id uuid, title text, message text, type text, link text);
CREATE TABLE public.error_logs (severity text, message text, tags jsonb, context jsonb);
${fnFrom("20261109224952_notices_card_fee_and_our_team.sql", "shop_lock_open_charged_order")}
${fnFrom("20261206204013_shops_hide_always_tells_owner.sql", "shops_admin_set_hidden")}
${fnFrom("20261112094500_shops_review_report.sql", "report_message_party_and_copy")}
${fnFrom("20261112094500_shops_review_report.sql", "notify_reporter_report_outcome")}
CREATE TRIGGER t_copy BEFORE INSERT ON public.reports FOR EACH ROW EXECUTE FUNCTION public.report_message_party_and_copy();
CREATE TRIGGER t_out AFTER UPDATE OF status ON public.reports FOR EACH ROW EXECUTE FUNCTION public.notify_reporter_report_outcome();
INSERT INTO auth.users VALUES ('${ADMIN}'), ('${OWNER}'), ('${BUYER}'), ('${STRANGER}'), ('${HIDDEN_BUYER}');
INSERT INTO public.profiles (user_id, full_name) VALUES ('${OWNER}', 'Olive Owner'), ('${BUYER}', 'Bea Buyer'), ('${HIDDEN_BUYER}', 'Hidden Person'), ('${STRANGER}', 'Sam Stranger');
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${OWNER}', 'Bayou Candles'), ('${QUIET}', '${OWNER}', 'Quiet Shop');
INSERT INTO public.shop_custom_requests (id, shop_id, buyer_id, description, status, quote_note, expires_at) VALUES
  ('${ASKED}', '${SHOP}', '${BUYER}', 'A very rude request', 'asked', NULL, now() + interval '7 days'),
  ('${PRICED}', '${SHOP}', '${BUYER}', 'A cake', 'quoted', 'A very rude note', now() + interval '7 days'),
  ('${FROM_HIDDEN}', '${SHOP}', '${HIDDEN_BUYER}', 'A candle', 'asked', NULL, now() + interval '7 days');
INSERT INTO public.shop_orders (shop_id, buyer_id, seller_id, status, captured_at, stripe_payment_intent_id, total_cents) VALUES
  ('${SHOP}', '${BUYER}', '${OWNER}', 'accepted', now(), 'pi_1', 2000), ('${SHOP}', '${BUYER}', '${OWNER}', 'accepted', now(), 'pi_2', 5000),
  ('${SHOP}', '${BUYER}', '${OWNER}', 'held', NULL, 'pi_3', 900), ('${SHOP}', '${BUYER}', '${OWNER}', 'handed_over', now(), 'pi_4', 7000);
`);
if (skip) {
  const file = (stamp) => readdirSync(DIR).find((f) => f.startsWith(`${stamp}_`));
  await db.exec(fnFrom(file("20261217022409"), "shops_admin_reported"));
  await db.exec(fnFrom(file("20261217021244"), "shops_my_custom_requests"));
} else {
  let mig = readFileSync(DIR + THIS, "utf8");
  const M = process.env.MUTANT ?? "";
  if (M) {
    const m = MUTANTS[M];
    if (!m || mig.split(m[0]).length !== 2) throw new Error(`mutant ${M} did not apply`);
    mig = mig.replace(m[0], m[1]);
  }
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}

const as = (id) => db.exec(`SELECT set_config('test.uid', '${id ?? ""}', false)`);
const tryq = async (sql) => { try { return { rows: (await db.query(sql)).rows, err: null }; } catch (e) { return { rows: [], err: e.message }; } };
const report = async (who, id) => {
  await as(who);
  return tryq(`INSERT INTO public.reports (reporter_id, reported_type, reported_id) VALUES ('${who}', 'shop_custom_request', '${id}') RETURNING id, reported_content`);
};

// SHO-454: the dialog's numbers, then the hide's answer.
await as(ADMIN);
const before = (await tryq(`SELECT * FROM public.shops_admin_reported(ARRAY['${SHOP}', '${QUIET}']::uuid[]) ORDER BY label`));
const busy = before.rows[0] ?? {}, quiet = before.rows[1] ?? {};
check(busy.open_charged_count === 2 && busy.waiting_count === 1, "SHO-454: two paid orders open and one waiting", JSON.stringify(busy));
check(Number(busy.open_charged_cents) === 1970 + 4970, "SHO-454: the amount is what the refunds will be", String(busy.open_charged_cents));
check(quiet.open_charged_count === 0 && Number(quiet.open_charged_cents) === 0 && quiet.waiting_count === 0, "SHO-454: a shop with no orders reads zero", JSON.stringify(quiet));
const hid = await tryq(`SELECT public.shops_admin_set_hidden('${SHOP}', true, 'Selling alcohol') AS r`);
check(hid.rows[0]?.r?.hidden === true && hid.rows[0]?.r?.refunded === 2 && hid.rows[0]?.r?.closed === 1, "SHO-454: the hide answers with the same counts", hid.err ?? JSON.stringify(hid.rows));
const refunded = await tryq(`SELECT sum(refund_cents)::int AS c FROM public.shop_refunds`);
check(refunded.rows[0]?.c === Number(busy.open_charged_cents), "SHO-454: the refunds written add up to what the dialog said");
const shown = await tryq(`SELECT public.shops_admin_set_hidden('${SHOP}', false, NULL) AS r`);
check(shown.rows[0]?.r?.hidden === false && shown.rows[0]?.r?.refunded === 0, "SHO-454: Show again answers hidden false", shown.err ?? "");
await as(BUYER);
check(/not_admin/.test((await tryq(`SELECT * FROM public.shops_admin_reported(ARRAY['${SHOP}']::uuid[])`)).err ?? ""), "the read stays for admins only");

// SHO-336: each side reports the other side's words.
const byShop = await report(OWNER, ASKED);
check(byShop.rows[0]?.reported_content === "Shop: Bayou Candles\nThe buyer's request: A very rude request", "SHO-336: the shop reports the buyer's words", byShop.err ?? JSON.stringify(byShop.rows));
const byBuyer = await report(BUYER, PRICED);
check(byBuyer.rows[0]?.reported_content === "Shop: Bayou Candles\nThe shop's price note: A very rude note", "SHO-336: the buyer reports the shop's note", byBuyer.err ?? "");
check(/report_target_not_found/.test((await report(BUYER, ASKED)).err ?? ""), "SHO-336: a buyer has nothing to report before there is a price note");
check(/report_target_not_found/.test((await report(STRANGER, PRICED)).err ?? ""), "SHO-336: a stranger cannot report it, or learn it exists");
check(/report_target_not_found/.test((await report(OWNER, U(99))).err ?? ""), "SHO-336: a missing request reads the same");
await as(ADMIN);
const rows = (await tryq(`SELECT status, owner_id FROM public.shops_admin_reported(ARRAY['${PRICED}']::uuid[]) ORDER BY status`)).rows;
check(rows.length === 2 && rows[0].status === "buyer" && rows[0].owner_id === BUYER && rows[1].owner_id === OWNER, "SHO-336: the queue reads who wrote each side", JSON.stringify(rows));
await tryq(`UPDATE public.reports SET status = 'resolved' WHERE id = '${byShop.rows[0]?.id ?? U(98)}'`);
const told = (await tryq(`SELECT message FROM public.notifications WHERE user_id = '${OWNER}'`)).rows;
check(/report about a custom request \(case HLP-/.test(told[0]?.message ?? ""), "SHO-336: the outcome names it", JSON.stringify(told));

// SHO-334: the first name, for the shop's side only.
const mine = async (who) => { await as(who); return (await tryq(`SELECT public.shops_my_custom_requests() AS r`)).rows[0]?.r ?? []; };
const shopSide = await mine(OWNER), buyerSide = await mine(BUYER);
check(shopSide.find((r) => r.id === ASKED)?.buyer_first_name === "Bea", "SHO-334: the shop sees the buyer's first name, not the last");
check(shopSide.some((r) => r.id === FROM_HIDDEN) && !shopSide.find((r) => r.id === FROM_HIDDEN).buyer_first_name, "SHO-334: a name the chat would hide stays hidden");
check(buyerSide.length === 2 && buyerSide.every((r) => !r.buyer_first_name), "SHO-334: the buyer's own side carries no name");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
