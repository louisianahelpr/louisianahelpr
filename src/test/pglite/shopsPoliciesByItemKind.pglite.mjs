#!/usr/bin/env node
/**
 * PGlite proof for 20261216020516_shops_policies_by_item_kind_and_member_extras.sql (Shops audit 12-03, SHO-160 and
 * SHO-175, lane ml-sho-04).
 *
 *   node src/test/pglite/shopsPoliciesByItemKind.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsPoliciesByItemKind.pglite.mjs # RED: 20261019072541's bodies
 *
 * Real: shop_extras_readable and shops_shop_policies (the migration under test, run verbatim). Stubbed, and said so:
 * tables cut to the columns read; auth.uid() reads a setting; has_role reads an admins list; shop_visible_to reads a
 * per-viewer list (its own rules are proved where it is defined); shop_link_visible = NOT paused (as 20261019042744).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261216020516_shops_policies_by_item_kind_and_member_extras.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a0f-0000-0000-0000-${String(n).padStart(12, "0")}`;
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
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $f$ SELECT NULLIF(current_setting('t.uid', true), '')::uuid $f$;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.admins (id uuid);
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.admins a WHERE a.id = u) $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, paused boolean NOT NULL DEFAULT false,
  cancel_policy text DEFAULT 'until_accept', ready_tap_cancel text DEFAULT 'from_day_before', custom_orders text NOT NULL DEFAULT 'off');
CREATE TABLE public.shop_items (id uuid, shop_id uuid, kind text, status text, preorder_ready_by date);
CREATE TABLE public.visible (shop_id uuid, viewer uuid);
CREATE FUNCTION public.shop_visible_to(p_shop uuid, p_viewer uuid) RETURNS boolean LANGUAGE sql AS $f$
  SELECT EXISTS (SELECT 1 FROM public.visible v WHERE v.shop_id = p_shop AND v.viewer = p_viewer) $f$;
CREATE FUNCTION public.shop_link_visible(p_shop uuid) RETURNS boolean LANGUAGE sql AS $f$
  SELECT EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop AND NOT s.paused) $f$;
`);
if (skip) {
  await db.exec(fnFrom("20261019072541_shops_faqs.sql", "shop_extras_readable"));
  await db.exec(fnFrom("20261019072541_shops_faqs.sql", "shops_shop_policies"));
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
const OWNER = U(1), MEMBER = U(2), STRANGER = U(3);
const DATED = U(10), PRE_ONLY = U(11), DL_ONLY = U(12), CUSTOM_ONLY = U(13), MIXED = U(14), PAUSED = U(15);
await db.exec(`
INSERT INTO public.shops (id, owner_id, paused, custom_orders) VALUES
  ('${DATED}', '${OWNER}', false, 'off'), ('${PRE_ONLY}', '${OWNER}', false, 'off'), ('${DL_ONLY}', '${OWNER}', false, 'off'),
  ('${CUSTOM_ONLY}', '${OWNER}', false, 'full_hold'), ('${MIXED}', '${OWNER}', false, 'off'), ('${PAUSED}', '${OWNER}', true, 'off');
INSERT INTO public.shop_items (id, shop_id, kind, status, preorder_ready_by) VALUES
  ('${U(20)}', '${DATED}', 'made', 'live', NULL),
  ('${U(21)}', '${PRE_ONLY}', 'made', 'live', '2026-12-30'),
  ('${U(22)}', '${PRE_ONLY}', 'made', 'draft', NULL),
  ('${U(23)}', '${DL_ONLY}', 'digital', 'live', NULL),
  ('${U(24)}', '${DL_ONLY}', 'made', 'withdrawn', NULL),
  ('${U(25)}', '${MIXED}', 'made', 'live', NULL), ('${U(26)}', '${MIXED}', 'home_food', 'live', '2026-12-30'),
  ('${U(27)}', '${MIXED}', 'digital', 'live', NULL),
  ('${U(28)}', '${PAUSED}', 'made', 'live', NULL);
INSERT INTO public.visible VALUES ('${PAUSED}', '${MEMBER}');
`);
const as = async (uid, id) => {
  await db.exec(`SELECT set_config('t.uid', '${uid ?? ""}', false);`);
  return (await db.query(`SELECT public.shops_shop_policies($1) AS v`, [id])).rows[0].v;
};
const flags = (v) => v && [v.has_dated_items, v.has_preorders, v.has_downloads].join(",");
check(flags(await as(null, DATED)) === "true,false,false", "SHO-160: a shop of dated items: hold and cancel lines only", JSON.stringify(await as(null, DATED)));
check(flags(await as(null, PRE_ONLY)) === "false,true,false", "SHO-160: preorders only (a draft item doesn't count): no hold line", JSON.stringify(await as(null, PRE_ONLY)));
check(flags(await as(null, DL_ONLY)) === "false,false,true", "SHO-160: downloads only (a withdrawn item doesn't count): no hold line", JSON.stringify(await as(null, DL_ONLY)));
check(flags(await as(null, CUSTOM_ONLY)) === "true,false,false", "SHO-160: custom orders on, no items: the hold and cancel lines stay", JSON.stringify(await as(null, CUSTOM_ONLY)));
check(flags(await as(null, MIXED)) === "true,true,true", "SHO-160: all three", JSON.stringify(await as(null, MIXED)));
const d = await as(null, DATED);
check(d?.cancel_policy === "until_accept" && d?.ready_tap_cancel === "from_day_before", "the two settings are unchanged");
check((await as(null, PAUSED)) === null, "SHO-175: a guest on a paused shop still reads nothing (shop_link_visible)");
check((await as(STRANGER, PAUSED)) === null, "SHO-175: a member the paused shop's page isn't shown to reads nothing");
check((await as(MEMBER, PAUSED)) !== null, "SHO-175: a member who sees the paused shop's page reads its policies", JSON.stringify(await as(MEMBER, PAUSED)));
check((await as(OWNER, PAUSED)) !== null, "the owner still reads their own paused shop's policies");
await db.exec(`SELECT set_config('t.uid', '${MEMBER}', false);`);
check((await db.query(`SELECT public.shop_extras_readable($1) AS v`, [PAUSED])).rows[0].v === true, "SHO-175: shop_extras_readable opens the FAQs the same way");
check((await db.query(`SELECT public.shop_extras_readable(NULL) AS v`)).rows[0].v === false, "a NULL shop is never readable");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
