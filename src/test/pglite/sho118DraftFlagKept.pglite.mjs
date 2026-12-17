#!/usr/bin/env node
/**
 * PGlite proof for 20261216120600_shops_draft_flag_verdict_kept.sql (SHO-118): a DRAFT's flagged photo verdict is kept
 * when the same photos and words are judged again (a clean answer no longer replaces it); a clean draft verdict can be
 * re-recorded; a cleared verdict (photo or word change) takes a new answer; a live item keeps its own rule.
 *
 *   node src/test/pglite/sho118DraftFlagKept.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sho118DraftFlagKept.pglite.mjs # RED: the 20261112222000 body
 *
 * Stubbed, and said so: the tables cut to the columns read; admin_audit_log; declutter_notify writes a notices table.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = process.env.MIGRATION_PATH ?? MIG_DIR + "20261216120600_shops_draft_flag_verdict_kept.sql";
const OLD = MIG_DIR + "20261112222000_shops_item_rules_s2.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5b118000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function fnFrom(path, name) {
  const t = readFileSync(path, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const OWNER = U(1), SHOP = U(2), DRAFT = U(10), CLEAN = U(11), LIVE = U(12), P1 = U(20), P2 = U(21), P3 = U(22);
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid, owner_id uuid, status text, kind text DEFAULT 'made', subtype text DEFAULT 'art',
  title text, description text DEFAULT 'd', admin_approved_at timestamptz, submitted_at timestamptz, live_at timestamptz, updated_at timestamptz);
CREATE TABLE public.shop_item_private (item_id uuid PRIMARY KEY, ai_checked_at timestamptz, ai_flag_reason text, text_flag_reason text, updated_at timestamptz);
CREATE TABLE public.shop_item_photos (id uuid PRIMARY KEY, item_id uuid, position smallint);
CREATE TABLE public.admin_audit_log (action text, details jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.notices (user_id uuid, type text, title text, message text, link text);
CREATE FUNCTION public.declutter_notify(u uuid, t text, ti text, m text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.notices VALUES (u, t, ti, m, l) $$;
INSERT INTO public.shop_items (id, shop_id, owner_id, status, title, live_at) VALUES
  ('${DRAFT}', '${SHOP}', '${OWNER}', 'draft', 'Bowl', NULL),
  ('${CLEAN}', '${SHOP}', '${OWNER}', 'draft', 'Spoon', NULL),
  ('${LIVE}', '${SHOP}', '${OWNER}', 'live', 'Cup', now());
INSERT INTO public.shop_item_private (item_id) VALUES ('${DRAFT}'), ('${CLEAN}'), ('${LIVE}');
INSERT INTO public.shop_item_photos VALUES ('${P1}', '${DRAFT}', 0), ('${P2}', '${CLEAN}', 0), ('${P3}', '${LIVE}', 0);
`);
const body = skip ? fnFrom(OLD, "shops_record_item_ai_check") : readFileSync(NEW, "utf8");
for (let i = 0; i < (skip ? 1 : 3); i++) await db.exec(body);

const rec = (item, photo, title, flag) => db.query(
  `SELECT public.shops_record_item_ai_check($1, $2, ARRAY[$3]::uuid[], 'made', 'art', $4, 'd', $5) AS at`, [item, OWNER, photo, title, flag]);
const verdict = async (item) => (await db.query(`SELECT ai_checked_at, ai_flag_reason FROM public.shop_item_private WHERE item_id = $1`, [item])).rows[0];

// A draft flagged once, then asked again with the same photos and words, keeps the flag.
await rec(DRAFT, P1, "Bowl", "Looks like a knife.");
await rec(DRAFT, P1, "Bowl", null);
check((await verdict(DRAFT)).ai_flag_reason === "Looks like a knife.", "SHO-118: a draft's flag survives a clean re-ask", JSON.stringify(await verdict(DRAFT)));
// A clean draft verdict can be recorded again (nothing to keep).
await rec(CLEAN, P2, "Spoon", null);
await rec(CLEAN, P2, "Spoon", "Now flagged.");
check((await verdict(CLEAN)).ai_flag_reason === "Now flagged.", "a clean draft verdict can still become a flag");
// A photo or word change clears the verdict (shop_item_photos_void_ai_check / shops_update_item); a new answer lands.
await db.exec(`UPDATE public.shop_item_private SET ai_checked_at = NULL, ai_flag_reason = NULL WHERE item_id = '${DRAFT}'`);
await rec(DRAFT, P1, "Bowl", null);
const after = await verdict(DRAFT);
check(after.ai_checked_at !== null && after.ai_flag_reason === null, "a cleared draft verdict takes the new clean answer", JSON.stringify(after));
// A live item with a cleared verdict is judged as before (a flag takes it off the shop).
await rec(LIVE, P3, "Cup", "Flag.");
const live = (await db.query(`SELECT status FROM public.shop_items WHERE id = '${LIVE}'`)).rows[0];
check(live.status === "pending_review", "a live item's flag still holds it for an admin", JSON.stringify(live));

console.log(failures === 0 ? "ALL PASS" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
