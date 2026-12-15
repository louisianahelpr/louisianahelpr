#!/usr/bin/env node
/**
 * PGlite proof for DEC-502 (deep audit 12-03, Declutter; owner 2026-12-15 Q18 "A"):
 * 20261215213036_dec502_strikes_survive_deletion_by_phone_card_bank.sql on top of 20261102032514, applied 3x.
 *
 *   node src/test/pglite/dec502StrikesSurviveDeletion.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec502StrikesSurviveDeletion.pglite.mjs  # RED: identity hash only
 *
 * A member with no ID check, a verified phone and a card that paid deletes the account with active strikes: the
 * strikes are kept under the phone and card keys (no user id). A new account that confirms the same phone gets them
 * back with their dates; a new account that pays with the same card gets them back; a payout account works the same.
 * An unverified phone keeps nothing; removed or expired strikes are never kept; a missing salt never refuses the
 * deletion, the phone confirmation or the payment row. Stubs: auth.users (id, phone, phone_confirmed_at), profiles,
 * declutter_strikes, payment_fingerprints, ban_fingerprint (a salted sha256), normalize_phone_for_ban, declutter_notify,
 * log_cron_defect. pglite from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const BASE = "20261102032514_declutter_strikes_survive_deletion.sql";
const NEW = "20261215213036_dec502_strikes_survive_deletion_by_phone_card_bank.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: the identity-only retention (expect FAILs)");

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
const U = (n) => `50200000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ANN = U(1), ANN2 = U(2), BO = U(3), BO2 = U(4), CY = U(5), CY2 = U(6), DEE = U(7), DEE2 = U(8);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, phone text, phone_confirmed_at timestamptz);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE, identity_sha256 text);
CREATE TABLE public.declutter_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users (id) ON DELETE CASCADE,
  offender_side text, reason text, given_at timestamptz DEFAULT now(), expires_at timestamptz, removed_at timestamptz);
CREATE TABLE public.payment_fingerprints (user_id uuid REFERENCES auth.users (id) ON DELETE CASCADE, fingerprint_kind text,
  fingerprint_sha256 text, first_seen_at timestamptz DEFAULT now(), last_seen_at timestamptz DEFAULT now(),
  PRIMARY KEY (user_id, fingerprint_kind, fingerprint_sha256));
CREATE TABLE public.salt (v text); INSERT INTO public.salt VALUES ('s4lt');
CREATE FUNCTION public.ban_fingerprint(p_domain text, p_value text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF p_value IS NULL OR btrim(p_value) = '' THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.salt) THEN RAISE EXCEPTION 'ban_fingerprint_salt missing'; END IF;
  RETURN encode(sha256(((SELECT v FROM public.salt LIMIT 1) || ':' || p_domain || ':' || btrim(p_value))::bytea), 'hex');
END $f$;
CREATE FUNCTION public.normalize_phone_for_ban(p text) RETURNS text LANGUAGE sql AS $f$ SELECT right(regexp_replace(p, '\\D', '', 'g'), 10) $f$;
CREATE TABLE public.notes (user_id uuid, kind text, title text, body text, link text);
CREATE FUNCTION public.declutter_notify(u uuid, k text, t text, b text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $f$ INSERT INTO public.notes VALUES (u, k, t, b, l) $f$;
CREATE TABLE public.defects (fn text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.defects VALUES (a, b, c) $f$;
CREATE FUNCTION public.attach_unconfirmed_email_gate() RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
`);
await db.exec(readFileSync(DIR + BASE, "utf8"));
if (!skip) {
  const sql = readFileSync(DIR + NEW, "utf8");
  for (let i = 1; i <= 3; i++) {
    try { await db.exec(sql); check(true, `the migration applies (run ${i} of 3)`); } catch (e) { check(false, `the migration applies (run ${i} of 3)`, e.message); }
  }
}
const q = async (sql) => (await db.query(sql)).rows;
const tryq = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const H = (k) => "f".repeat(63) + k; // a stored (already salted) payment hash
async function member(id, { phone = null, confirmed = false, cards = [], banks = [], strikes = 2 } = {}) {
  await db.exec(`INSERT INTO auth.users VALUES ('${id}', ${phone ? `'${phone}'` : "NULL"}, ${confirmed ? "now()" : "NULL"});
    INSERT INTO public.profiles (user_id) VALUES ('${id}');`);
  for (const c of cards) await db.exec(`INSERT INTO public.payment_fingerprints (user_id, fingerprint_kind, fingerprint_sha256) VALUES ('${id}', 'card', '${c}')`);
  for (const b of banks) await db.exec(`INSERT INTO public.payment_fingerprints (user_id, fingerprint_kind, fingerprint_sha256) VALUES ('${id}', 'bank', '${b}')`);
  for (let i = 0; i < strikes; i++) await db.exec(`INSERT INTO public.declutter_strikes (user_id, offender_side, reason, given_at, expires_at) VALUES ('${id}', 'buyer', 'missed_checkout', now() - interval '${10 + i} days', now() - interval '${10 + i} days' + interval '1 year')`);
}
const active = async (id) => (await q(`SELECT * FROM public.declutter_strikes WHERE user_id = '${id}' AND removed_at IS NULL AND expires_at > now()`)).length;
const kept = async () => (await q(`SELECT count(*)::int AS n FROM public.declutter_retained_strikes`))[0].n;

// 1. Phone: verified phone, no ID, no card. A removed and an expired strike are never kept.
await member(ANN, { phone: "+1 (225) 555-0101", confirmed: true });
await db.exec(`INSERT INTO public.declutter_strikes (user_id, offender_side, reason, given_at, expires_at, removed_at) VALUES ('${ANN}', 'buyer', 'x', now(), now() + interval '1 year', now());
  INSERT INTO public.declutter_strikes (user_id, offender_side, reason, given_at, expires_at) VALUES ('${ANN}', 'buyer', 'y', now() - interval '2 years', now() - interval '1 year');`);
const given = (await q(`SELECT min(given_at) AS g FROM public.declutter_strikes WHERE user_id = '${ANN}' AND reason = 'missed_checkout'`))[0].g;
check((await tryq(`DELETE FROM auth.users WHERE id = '${ANN}'`)) === null, "a member with strikes deletes the account");
const rows1 = await q(`SELECT * FROM public.declutter_retained_strikes`);
check(rows1.length === 2 && rows1.every((r) => r.phone_sha256 && /^[0-9a-f]{64}$/.test(r.phone_sha256) && r.identity_sha256 === null),
  "with no ID check, the 2 active strikes are kept under the verified phone's one-way key", rows1);
check(!JSON.stringify(rows1).includes("5550101") && !JSON.stringify(rows1).includes(ANN), "  the row holds no phone number and no user id");
await member(ANN2, { phone: "225-555-0101", confirmed: false, strikes: 0 });
check(await active(ANN2) === 0, "a new account with the same phone, NOT confirmed, gets nothing yet");
await db.exec(`UPDATE auth.users SET phone_confirmed_at = now() WHERE id = '${ANN2}'`);
const back = await q(`SELECT * FROM public.declutter_strikes WHERE user_id = '${ANN2}' ORDER BY given_at`);
check(back.length === 2 && new Date(back[0].given_at).getTime() === new Date(given).getTime(),
  "confirming the same phone brings both strikes back with their original dates", back);
check(await kept() === 0, "  and moves them (nothing kept twice)");
check((await q(`SELECT 1 FROM public.notes WHERE user_id = '${ANN2}' AND title = 'Declutter strikes carried over'`)).length === 1, "  and the member is told, with how to appeal");

// 2. Card: the card that paid.
await member(BO, { cards: [H("1")] });
await db.exec(`DELETE FROM auth.users WHERE id = '${BO}'`);
check(await kept() === 2, "a member whose only key is a card that paid: the strikes are kept under it");
await member(BO2, { strikes: 0 });
await db.exec(`INSERT INTO public.payment_fingerprints (user_id, fingerprint_kind, fingerprint_sha256) VALUES ('${BO2}', 'card', '${H("2")}')`);
check(await active(BO2) === 0, "  another card brings nothing back");
await db.exec(`INSERT INTO public.payment_fingerprints (user_id, fingerprint_kind, fingerprint_sha256) VALUES ('${BO2}', 'card', '${H("1")}')`);
check(await active(BO2) === 2 && await kept() === 0, "  paying with the same card on a new account brings them back");

// 3. Payout account.
await member(CY, { banks: [H("3")] });
await db.exec(`DELETE FROM auth.users WHERE id = '${CY}'`);
await member(CY2, { strikes: 0 });
await db.exec(`INSERT INTO public.payment_fingerprints (user_id, fingerprint_kind, fingerprint_sha256) VALUES ('${CY2}', 'bank', '${H("3")}')`);
check(await active(CY2) === 2, "connecting the same payout account on a new account brings them back");

// 4. Nothing to key on: nothing kept (no user id is ever stored).
await member(DEE, { phone: "2255550199", confirmed: false });
await db.exec(`DELETE FROM auth.users WHERE id = '${DEE}'`);
check(await kept() === 0, "an unverified phone and no card: nothing is kept");

// 5. A missing salt never refuses the deletion or the phone confirmation.
await db.exec(`DELETE FROM public.salt`);
await member(DEE2, { phone: "2255550111", confirmed: true, cards: [H("9")] });
check((await tryq(`DELETE FROM auth.users WHERE id = '${DEE2}'`)) === null, "with the salt missing the deletion still goes through");
check(await kept() === 2, "  and the card key still keeps the strikes (only the phone key is lost)");
check((await tryq(`INSERT INTO auth.users VALUES ('${U(20)}', '2255550111', now())`)) === null, "  and a phone confirmation is never refused");

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
