#!/usr/bin/env node
/**
 * PGlite proof for 20261216191800_shops_settings_open_at_strike_limit.sql (Shops audit 12-03, SHO-090 server half).
 *
 *   node src/test/pglite/shopsSettingsAtStrikeLimit.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsSettingsAtStrikeLimit.pglite.mjs  # RED: the shipped bodies
 *   MIGRATION_PATH=<planted copy> node ...                                         # RED on a planted defect
 *
 * World: shops / shop_pickup_addresses cut to the columns written; shops_assert_owner_eligible and the five settings
 * cut VERBATIM from their newest CREATE before this migration. Stubs, said so: require_feature (on), is_caller_banned
 * (from a table), member_under_18 (false), shop_active_strike_count (from a table).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? `${DIR}20261216191800_shops_settings_open_at_strike_limit.sql`;
const skip = process.env.NEW_MIGRATION === "skip";

function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

let failures = 0;
const check = (ok, name, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STRUCK = U(1), CLEAN = U(2), BANNED = U(3);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE TABLE public.banned (user_id uuid);
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS
    $$ SELECT EXISTS (SELECT 1 FROM public.banned b WHERE b.user_id = auth.uid()) $$;
  CREATE FUNCTION public.member_under_18(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE TABLE public.strikes (user_id uuid, n int);
  CREATE FUNCTION public.shop_active_strike_count(u uuid) RETURNS int LANGUAGE sql STABLE AS
    $$ SELECT COALESCE((SELECT n FROM public.strikes s WHERE s.user_id = u), 0) $$;
  CREATE TABLE public.shops (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid UNIQUE, cancel_policy text, ready_tap_cancel text,
    handover_mode text, daily_order_cap integer, updated_at timestamptz);
  CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, owner_id uuid, line1 text, line2 text, city text, postal_code text);
  INSERT INTO public.shops (owner_id) VALUES ('${STRUCK}'), ('${CLEAN}'), ('${BANNED}');
  INSERT INTO public.strikes VALUES ('${STRUCK}', 3), ('${BANNED}', 3);
  INSERT INTO public.banned VALUES ('${BANNED}');
`);
await db.exec([
  cutFn("20261027163240_payout_setup_only_when_owed.sql", "shops_assert_owner_eligible"),
  cutFn("20261103044956_shop_settings_declutter_wanted_not_found_is_404.sql", "shops_set_cancel_policy"),
  cutFn("20261103044956_shop_settings_declutter_wanted_not_found_is_404.sql", "shops_set_ready_tap_cancel"),
  cutFn("20261103044956_shop_settings_declutter_wanted_not_found_is_404.sql", "shops_set_handover_mode"),
  cutFn("20261103044956_shop_settings_declutter_wanted_not_found_is_404.sql", "shops_set_daily_order_cap"),
  cutFn("20261106180540_shops_pickup_zip_louisiana_only.sql", "shops_save_my_pickup_address"),
].join("\n"));
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const as = async (uid, sql) => {
  await db.query(`SELECT set_config('test.uid', $1, false)`, [uid]);
  try { await db.query(sql); return null; } catch (e) { return e.message; }
};
const calls = [
  ["cancel rule", "SELECT public.shops_set_cancel_policy('until_accept')"],
  ["ready-tap rule", "SELECT public.shops_set_ready_tap_cancel('never_shortens')"],
  ["handover", "SELECT public.shops_set_handover_mode('porch')"],
  ["daily limit", "SELECT public.shops_set_daily_order_cap(5)"],
  ["pickup address", "SELECT public.shops_save_my_pickup_address('12 Oak St', NULL, 'Lafayette', '70501')"],
];

try {
  for (const [name, sql] of calls) {
    const e = await as(STRUCK, sql);
    check(e === null, `at 3 strikes the ${name} saves`, e ?? "");
  }
  const row = (await db.query(`SELECT cancel_policy, ready_tap_cancel, handover_mode, daily_order_cap FROM public.shops WHERE owner_id = $1`, [STRUCK])).rows[0];
  const addr = (await db.query(`SELECT line1 FROM public.shop_pickup_addresses a JOIN public.shops s ON s.id = a.shop_id WHERE s.owner_id = $1`, [STRUCK])).rows[0];
  check(row?.cancel_policy === "until_accept" && row?.handover_mode === "porch" && row?.daily_order_cap === 5 && addr?.line1 === "12 Oak St",
    "the struck shop's settings and address are written", JSON.stringify({ row, addr }));
  // Controls: a shop with no strikes saves; a banned member is still refused; the strike block still guards
  // everything else (shops_assert_owner_eligible unchanged).
  check((await as(CLEAN, calls[0][1])) === null, "a shop with no strikes saves (control)");
  check(/account_restricted/.test((await as(BANNED, calls[0][1])) ?? ""), "a banned member is still refused");
  check(/account_restricted/.test((await as(BANNED, calls[4][1])) ?? ""), "a banned member's address save is still refused");
  check(/shop_strikes_blocked/.test((await as(STRUCK, "SELECT public.shops_assert_owner_eligible()")) ?? ""),
    "shops_assert_owner_eligible still refuses at 3 strikes (publishing, accepting, quoting unchanged)");
  const g = (await db.query(`SELECT has_function_privilege('authenticated', 'public.shops_assert_owner_settings_eligible()', 'EXECUTE') AS a`)).rows[0];
  check(skip || g.a === false, "members cannot call the settings check directly", JSON.stringify(g));
} catch (e) {
  check(false, "the proof ran", e.message);
}
console.log(failures === 0 ? "ALL PASS" : `${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
