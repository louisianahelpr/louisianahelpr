#!/usr/bin/env node
/**
 * PGlite proof for 20261221210909_shop_specials.sql (SHO-502): one special per shop, up to 30 days; its followers are
 * told once when it starts, through the same shops_following kind and 24-hour collapse as a new item.
 *
 *   node src/test/pglite/shopSpecials.pglite.mjs                       # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopSpecials.pglite.mjs    # RED
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/shopSpecials.pglite.mjs
 *
 * Real: shop_text_clean, shop_contact_leak_reason, contact_leak_reason, shop_local_today and export_my_data (its body is
 * rewritten, not run). Stubbed, and said so: auth.uid from a setting; the shops switch, bans and shop_state_ok from
 * columns; shops_assert_owner_eligible = signed in; shop_extras_readable = not hidden and not paused, or the owner;
 * one shop makes shop_state_ok throw, to prove a failing notice never fails the save.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = FILES.find((f) => f.endsWith("_shop_specials.sql"));
const migration = readFileSync(process.env.MIGRATION_PATH ?? MIG_DIR + THIS, "utf8");

/** The newest CREATE FUNCTION of `name` in a migration before this one. */
function lift(name) {
  for (const f of FILES.filter((x) => x < THIS).reverse()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const at = sql.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (at < 0) continue;
    const tag = /AS (\$\w*\$)/.exec(sql.slice(at))[1];
    const open = sql.indexOf(tag, at);
    return sql.slice(at, sql.indexOf(";", sql.indexOf(tag, open + tag.length)) + 1);
  }
  throw new Error(`no definition of ${name}`);
}

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  ${detail}`}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const S = (n) => `22222222-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const [MAKER, ANN, BEN, BLOCKED, OFF, SEEDOWNER, OTHER, BOOM, ADMIN] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(U);
const [SHOP, OTHERSHOP, SEEDSHOP, BOOMSHOP] = [1, 2, 3, 4].map(S);

const db = await PGlite.create();
await db.exec(`
  SET check_function_bodies = off;
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TYPE public.app_role AS ENUM ('admin');
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean NOT NULL DEFAULT false, banned boolean NOT NULL DEFAULT false);
  CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = p AND is_seed) $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = auth.uid() AND banned) $f$;
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT u = '${ADMIN}'::uuid $f$;
  CREATE TABLE public.user_blocks (a uuid, b uuid);
  CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT EXISTS (SELECT 1 FROM public.user_blocks WHERE (a = x AND b = y) OR (a = y AND b = x)) $f$;
  CREATE TABLE public.switch_off (user_id uuid);
  CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT k = 'shops' AND NOT EXISTS (SELECT 1 FROM public.switch_off WHERE user_id = u) $f$;
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE plpgsql STABLE AS $f$
  BEGIN IF NOT public.feature_enabled_for_user(k, auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF; END $f$;
  CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE plpgsql STABLE AS $f$
  BEGIN IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF; RETURN auth.uid(); END $f$;
  CREATE FUNCTION public.attach_unconfirmed_email_gate() RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid UNIQUE, name text, paused boolean NOT NULL DEFAULT false,
    hidden_at timestamptz, is_seed boolean NOT NULL DEFAULT false, updated_at timestamptz);
  CREATE FUNCTION public.shop_state_ok(p uuid) RETURNS boolean LANGUAGE plpgsql STABLE AS $f$
  BEGIN
    IF p = '${BOOMSHOP}' THEN RAISE EXCEPTION 'boom'; END IF;
    RETURN EXISTS (SELECT 1 FROM public.shops WHERE id = p AND hidden_at IS NULL);
  END $f$;
  CREATE FUNCTION public.shop_extras_readable(p uuid) RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT EXISTS (SELECT 1 FROM public.shops WHERE id = p AND ((hidden_at IS NULL AND NOT paused) OR owner_id = auth.uid())) $f$;
  CREATE TABLE public.shop_follows (user_id uuid, shop_id uuid, PRIMARY KEY (user_id, shop_id));
  CREATE TABLE public.notification_type_pref_map (type text PRIMARY KEY, pref_column text, description text);
  INSERT INTO public.notification_type_pref_map VALUES ('shops_following', 'shops_following', 'old');
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text,
    type text, link text, actor_id uuid, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
`);
for (const fn of ["shop_local_today", "contact_leak_reason", "shop_text_clean", "shop_contact_leak_reason", "export_my_data"]) await db.exec(lift(fn));
await db.exec(`
  INSERT INTO public.profiles (user_id, is_seed) VALUES ('${MAKER}', false), ('${SEEDOWNER}', true), ('${OTHER}', false);
  INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${MAKER}', 'Oak Lane Bakes'), ('${OTHERSHOP}', '${OTHER}', 'Cane Row'),
    ('${SEEDSHOP}', '${SEEDOWNER}', 'Test shop'), ('${BOOMSHOP}', '${BOOM}', 'Boom');
  INSERT INTO public.user_blocks VALUES ('${BLOCKED}', '${MAKER}');
  INSERT INTO public.switch_off VALUES ('${OFF}');
  INSERT INTO public.shop_follows SELECT u, s FROM unnest(ARRAY['${ANN}','${BEN}','${BLOCKED}','${OFF}','${MAKER}']::uuid[]) u,
    unnest(ARRAY['${SHOP}','${OTHERSHOP}','${SEEDSHOP}','${BOOMSHOP}']::uuid[]) s
    WHERE s <> '${OTHERSHOP}' OR u IN ('${ANN}', '${BEN}');
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(migration);

const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const as = (uid) => db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
const today = (await rows("SELECT public.shop_local_today()::text d"))[0].d;
const day = (n) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const attempt = async (sql, p) => { try { return { v: Object.values((await rows(sql, p))[0])[0] }; } catch (e) { return { err: e.message, code: e.code }; } };
const save = (title, body, from, to) => attempt("SELECT public.shops_set_my_special($1, $2, $3, $4)", [title, body, from === null ? null : day(from), to === null ? null : day(to)]);
const read = (shop) => attempt("SELECT public.shops_shop_special($1)", [shop]);
const told = async (shop) => { try { return await rows("SELECT user_id, title, message, type, read FROM public.notifications WHERE link = $1 ORDER BY created_at, user_id", [`/shops/${shop}`]); } catch { return []; } };
const age = () => db.exec("UPDATE public.notifications SET created_at = created_at - interval '25 hours'");
const raw = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };

// Who may save, and what.
await as(null);
check((await save("Ten percent off", "", 0, 3)).err === "not_authenticated", "a signed-out visitor cannot save a special", JSON.stringify(await save("x", "", 0, 3)));
await as(ANN);
check((await save("Ten percent off", "", 0, 3)).err === "shop_not_found", "a member with no shop cannot save one");
await as(MAKER);
for (const [name, args, err] of [
  ["a two-letter title", ["Hi", "", 0, 3], "invalid_special"],
  ["an 81-letter title", ["a b ".repeat(20) + "c", "", 0, 3], "invalid_special"],
  ["details over 300", ["King cake week", "a b ".repeat(76), 0, 3], "invalid_special"],
  ["31 days", ["King cake week", "", 0, 31], "invalid_special_dates"],
  ["a last day before the first", ["King cake week", "", 3, 2], "invalid_special_dates"],
  ["a start yesterday", ["King cake week", "", -1, 3], "invalid_special_dates"],
  ["a start 61 days away", ["King cake week", "", 61, 62], "invalid_special_dates"],
  ["no dates", ["King cake week", "", null, null], "invalid_special_dates"],
]) { const r = await save(...args); check(r.err === err, `refused: ${name}`, JSON.stringify(r)); }
const leak = await save("King cake week", "Call me at 225-555-0147", 0, 3);
check(leak.code === "23514" && /in your special\. Keep phone numbers/.test(leak.err ?? ""), "a phone number in the details is refused in plain words", JSON.stringify(leak));
check((await told(SHOP)).length === 0, "nothing refused tells anyone");

// Saved for today: everyone who should hear does, once.
const first = await save("  King cake week ", "Ten percent off", 0, 30);
check(first.v?.title === "King cake week" && first.v?.live === true && first.v?.ends_on === day(30), "a 30-day special is saved, tidied and live", JSON.stringify(first));
let t = await told(SHOP);
check(t.map((r) => r.user_id).join() === [ANN, BEN].join(), "told: the followers, not the owner, a blocked follower or one with Shops off", JSON.stringify(t));
check(t[0]?.type === "shops_following" && t[0]?.message === "Special at Oak Lane Bakes: King cake week" && t[0]?.title === "New from Oak Lane Bakes", "the notice names the shop and the special", JSON.stringify(t[0]));
await age();
await save("King cake week two", "Ten percent off", 0, 20);
check((await told(SHOP)).length === 2, "changing its words a day later tells nobody again");
check((await rows("SELECT count(*)::int n FROM public.shop_specials WHERE shop_id = $1", [SHOP]).catch(() => [{}]))[0].n === 1, "one special per shop");
check(/duplicate key/.test((await raw(`INSERT INTO public.shop_specials (shop_id, title, starts_on, ends_on) VALUES ('${SHOP}', 'Second one', '${today}', '${today}')`)) ?? ""), "the table itself refuses a second one");
check(/shop_specials_dates_check/.test((await raw(`UPDATE public.shop_specials SET ends_on = starts_on + 31`)) ?? ""), "the table itself refuses 31 days");

// Who sees it.
await as(null);
check((await read(SHOP)).v?.title === "King cake week two", "anyone with the link sees a running special");
await db.exec(`UPDATE public.shops SET paused = true WHERE id = '${SHOP}'`);
check((await read(SHOP)).v === null, "a paused shop's special is not shown");
await db.exec(`UPDATE public.shops SET paused = false WHERE id = '${SHOP}'`);

// Saved ahead: only the owner sees it, and the daily pass tells the followers on the day.
await as(OTHER);
await save("Cane syrup sale", "", 2, 5);
check((await read(OTHERSHOP)).v?.live === false, "the owner sees a special that is waiting");
await as(ADMIN);
check((await read(OTHERSHOP)).v?.live === false, "so does an admin");
await as(ANN);
check((await read(OTHERSHOP)).v === null, "a visitor does not see one that has not started");
const sweep = () => attempt("SELECT public.shop_specials_start_sweep()", []);
check((await sweep()).v === 0 && (await told(OTHERSHOP)).length === 0, "nobody is told before its first day");
await raw(`ALTER TABLE public.shop_specials DISABLE TRIGGER USER; UPDATE public.shop_specials SET starts_on = '${today}' WHERE shop_id = '${OTHERSHOP}'; ALTER TABLE public.shop_specials ENABLE TRIGGER USER;`);
await db.exec(`UPDATE public.shops SET paused = true WHERE id = '${OTHERSHOP}'`);
check((await sweep()).v === 0 && (await told(OTHERSHOP)).length === 0, "a paused shop tells nobody and is tried again");
await db.exec(`UPDATE public.shops SET paused = false WHERE id = '${OTHERSHOP}'`);
await db.exec(`INSERT INTO public.notifications (user_id, title, message, type, link, read) VALUES ('${ANN}', 'New from Cane Row', 'New item', 'shops_following', '/shops/${OTHERSHOP}?item=9', true)`);
check((await sweep()).v === 1, "the daily pass tells them on the first day");
t = await told(OTHERSHOP);
check(t.length === 2 && t.every((r) => !r.read && r.message === "Special at Cane Row: Cane syrup sale"), "a notice from the same shop within 24 hours is rewritten, not doubled", JSON.stringify(t));
check((await sweep()).v === 0 && (await told(OTHERSHOP)).length === 2, "the next pass tells nobody again");

// A new first day is a new special; an ended one gives its place up.
await age();
await as(OTHER);
await raw(`ALTER TABLE public.shop_specials DISABLE TRIGGER USER; UPDATE public.shop_specials SET starts_on = starts_on - 9, ends_on = starts_on - 1 WHERE shop_id = '${OTHERSHOP}'; ALTER TABLE public.shop_specials ENABLE TRIGGER USER;`);
await as(ANN);
check((await read(OTHERSHOP)).v === null, "an ended special is gone from the page");
await as(OTHER);
await save("Cane syrup again", "", 0, 1);
check((await told(OTHERSHOP)).length === 4, "a special saved over an ended one tells the followers");

// Test shops, a failing notice, hidden shops, taking it down.
await as(SEEDOWNER);
await save("Test special", "", 0, 1);
check((await read(SEEDSHOP)).v?.live === true && (await told(SEEDSHOP)).length === 0, "a test shop tells nobody");
await as(BOOM);
check((await save("Boom special", "", 0, 1)).v?.live === true, "a failing notice never fails the save");
await as(MAKER);
await db.exec(`UPDATE public.shops SET hidden_at = now() WHERE id = '${SHOP}'`);
check((await save("King cake week", "", 0, 3)).err === "shop_hidden" && (await attempt("SELECT public.shops_remove_my_special()", [])).err === "shop_hidden", "a hidden shop cannot change its special");
await db.exec(`UPDATE public.shops SET hidden_at = NULL WHERE id = '${SHOP}'`);
check((await attempt("SELECT public.shops_remove_my_special()", [])).v === true && (await read(SHOP)).v === null, "the owner takes it down");
check((await attempt("SELECT public.shops_remove_my_special()", [])).v === false, "a second take-down says there was none");
check((await rows("SELECT count(*)::int n FROM public.shop_specials").catch(() => [{}]))[0].n === 3, "nobody else's special was touched");

// Grants, settings and the member's own export.
const can = async (role, fn) => (await attempt("SELECT has_function_privilege($1, $2, 'EXECUTE')", [role, `public.${fn}`])).v;
check((await can("anon", "shops_shop_special(uuid)")) === true && (await can("anon", "shops_set_my_special(text,text,date,date)")) === false && (await can("anon", "shops_remove_my_special()")) === false, "a signed-out visitor may only read");
check((await can("authenticated", "shop_specials_start_sweep()")) === false && (await attempt("SELECT has_table_privilege('authenticated', 'public.shop_specials', 'SELECT')", [])).v === false, "members cannot run the daily pass or read the table");
check((await rows("SELECT description d FROM public.notification_type_pref_map"))[0].d.includes("specials"), "the notification setting mentions specials");
const def = (await rows("SELECT pg_get_functiondef('public.export_my_data(uuid)'::regprocedure) d").catch(() => [{ d: "" }]))[0].d;
check(def.split("jsonb_build_object('shop_specials'").length === 2 && def.split("jsonb_build_object('shop_item_variants'").length === 2, "Download my data has the special once, and still has what followed it");

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
