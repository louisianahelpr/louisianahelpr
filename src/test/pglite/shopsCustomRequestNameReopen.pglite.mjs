#!/usr/bin/env node
/**
 * PGlite proof for 20261221212003_shops_custom_request_name_and_reopened.sql (fix queue 12-03 Q5-103):
 *   SHO-334 shops_my_custom_requests returns buyer_first_name on the shop's rows (first word of the name), NULL
 *           across a block or ban (declutter_names_hidden), NULL for a deleted buyer, NULL on the buyer's own rows.
 *   SHO-350 the reopen trigger stamps reopened_at when a held order closes and the price is good again; the read
 *           returns reopened = true only on that quoted row.
 *
 *   node src/test/pglite/shopsCustomRequestNameReopen.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsCustomRequestNameReopen.pglite.mjs # RED: the old bodies
 *
 * Stubbed, and said so: require_feature no-op; are_users_blocked from a table; declutter_names_hidden = blocked
 * either way; declutter_notify records; auth.uid() from a setting. The trigger and read are the migration's own.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261221212003_shops_custom_request_name_and_reopened.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a11-0000-0000-0000-${String(n).padStart(12, "0")}`;
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, anonymized_at timestamptz);
CREATE TABLE public.blocks (a uuid, b uuid);
CREATE TABLE public.notices (uid uuid, title text);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, paused boolean DEFAULT false, hidden_at timestamptz,
  custom_orders text DEFAULT 'full_hold');
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, status text);
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, description text, wanted_date date,
  payment_plan text DEFAULT 'full_hold', status text, quote_cents int, quote_note text, quoted_at timestamptz, expires_at timestamptz,
  closed_at timestamptz, order_id uuid, ready_from date, subtype text, at_buyer boolean, closed_reason text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.shop_item_subtypes (slug text PRIMARY KEY, kind text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.member_display_name(n text, p_fallback text) RETURNS text LANGUAGE sql AS 'SELECT coalesce(nullif(btrim(n), $z$$z$), p_fallback)';
CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.blocks WHERE (a = x AND b = y) OR (a = y AND b = x)) $f$;
CREATE FUNCTION public.declutter_names_hidden(x uuid, y uuid) RETURNS boolean LANGUAGE sql AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.blocks WHERE (a = x AND b = y) OR (a = y AND b = x)) $f$;
CREATE FUNCTION public.declutter_notify(u uuid, k text, t text, b text, l text, o uuid) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.notices VALUES (u, t) $f$;
`);
if (skip) {
  await db.exec(`ALTER TABLE public.shop_custom_requests ADD COLUMN reopened_at timestamptz;`);
  await db.exec(fnFrom("20261206213618_shops_custom_price_ready_from.sql", "shop_orders_custom_request_reopen"));
  await db.exec(`CREATE TRIGGER trg_shop_orders_custom_request_reopen AFTER UPDATE OF status ON public.shop_orders
    FOR EACH ROW EXECUTE FUNCTION public.shop_orders_custom_request_reopen();`);
  await db.exec(fnFrom("20261217021244_shops_audit_ml_sho05.sql", "shops_my_custom_requests"));
  await db.exec(`GRANT EXECUTE ON FUNCTION public.shops_my_custom_requests() TO authenticated;`);
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
await db.exec(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;`);
const OWNER = U(1), ANN = U(2), BLOCKED = U(3), GONE = U(4), SHOP = U(10), ORDER = U(30);
const R_ANN = U(20), R_BLOCKED = U(21), R_GONE = U(22), R_REOPEN = U(23);
await db.exec(`
INSERT INTO public.profiles VALUES ('${OWNER}', 'Olive Owner', NULL), ('${ANN}', '  Ann Marie Doe ', NULL), ('${BLOCKED}', 'Bob Block', NULL),
  ('${GONE}', 'Deleted user', now());
INSERT INTO public.blocks VALUES ('${OWNER}', '${BLOCKED}');
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Olive''s');
INSERT INTO public.shop_orders VALUES ('${ORDER}', 'held');
INSERT INTO public.shop_custom_requests (id, shop_id, buyer_id, description, status, created_at) VALUES
  ('${R_ANN}', '${SHOP}', '${ANN}', 'a cake', 'requested', now() - interval '3 hours'),
  ('${R_BLOCKED}', '${SHOP}', '${BLOCKED}', 'a pie', 'requested', now() - interval '2 hours'),
  ('${R_GONE}', '${SHOP}', '${GONE}', 'a tart', 'requested', now() - interval '1 hour');
INSERT INTO public.shop_custom_requests (id, shop_id, buyer_id, description, status, quote_cents, quoted_at, expires_at, order_id) VALUES
  ('${R_REOPEN}', '${SHOP}', '${ANN}', 'cookies', 'accepted', 2000, now() - interval '1 day', now() + interval '6 days', '${ORDER}');
`);
const read = async (uid) => {
  await db.exec(`SET test.uid = '${uid}'; SET ROLE authenticated;`);
  try { return (await db.query(`SELECT public.shops_my_custom_requests() AS v`)).rows[0].v; }
  catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE; SET test.uid = '';`); }
};
let shop = await read(OWNER);
const row = (rows, id) => (Array.isArray(rows) ? rows : []).find((r) => r.id === id);
check(row(shop, R_ANN)?.buyer_first_name === "Ann", "SHO-334 the shop reads the buyer's first name", JSON.stringify(row(shop, R_ANN)));
check(row(shop, R_BLOCKED) === undefined || row(shop, R_BLOCKED)?.buyer_first_name == null, "SHO-334 no name across a block");
check(row(shop, R_GONE)?.buyer_first_name === null, "SHO-334 no name for a deleted buyer", JSON.stringify(row(shop, R_GONE)));
const buyer = await read(ANN);
check(row(buyer, R_ANN) && row(buyer, R_ANN).buyer_first_name === null, "SHO-334 the buyer's own row carries no name", JSON.stringify(row(buyer, R_ANN)));
check(row(shop, R_REOPEN)?.reopened === false, "SHO-350 an ordered request reads reopened false", JSON.stringify(row(shop, R_REOPEN)));
await db.exec(`UPDATE public.shop_orders SET status = 'declined' WHERE id = '${ORDER}'`);
const after = row(await read(ANN), R_REOPEN);
check(after?.status === "quoted" && after?.reopened === true, "SHO-350 a held order that closed reopens the price with reopened true", JSON.stringify(after));
const stamped = (await db.query(`SELECT reopened_at IS NOT NULL AS s FROM public.shop_custom_requests WHERE id = $1`, [R_REOPEN])).rows[0]?.s;
check(stamped === true, "SHO-350 the trigger stamps reopened_at");
check(row(await read(ANN), R_ANN)?.reopened === false, "SHO-350 a request never ordered reads reopened false");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
