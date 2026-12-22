#!/usr/bin/env node
/**
 * PGlite proof for 20261222070302 (SHO-359): while shop_downloads is off for a member, a new download and an item turned
 * into one are refused; an existing download can still be edited, other kinds are untouched, and testers can add one.
 *   node src/test/pglite/sho359DownloadsSwitch.pglite.mjs                    # ALL OK (new migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sho359DownloadsSwitch.pglite.mjs # red
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const db = new PGlite();
const TESTER = "00000000-0000-4000-8000-000000000001";
const MEMBER = "00000000-0000-4000-8000-000000000002";
// feature_enabled_for stands in for the real one (proven in hiddenFeatureSwitches.pglite.mjs): testers = TESTER.
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('t.uid', true), '')::uuid $$;
  CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text NOT NULL, description text);
  CREATE FUNCTION public.feature_enabled_for(p_key text) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT COALESCE((SELECT f.audience = 'everyone' OR (f.audience = 'testers' AND auth.uid() = '${TESTER}'::uuid)
                       FROM public.feature_switches f WHERE f.key = p_key), false) $$;
  CREATE TABLE public.shop_items (id int PRIMARY KEY, kind text NOT NULL, title text);
  INSERT INTO public.shop_items VALUES (1, 'digital', 'Old ebook'), (2, 'made', 'Mug');
`);
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261222070302_sho359_downloads_wait_for_their_switch.sql`, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
let bad = 0;
const run = async (name, uid, sql, want) => {
  let got = "ok";
  await db.exec(`SET t.uid = '${uid}'; BEGIN;`);
  try {
    await db.exec(sql);
  } catch (e) {
    got = String(e.message).slice(0, 80);
  }
  await db.exec("ROLLBACK");
  if (got !== want) bad++;
  console.log(got === want ? "OK  " : "FAIL", name, got === want ? "" : `got ${got}`);
};
const add = (kind) => `INSERT INTO public.shop_items VALUES (9, '${kind}', 'New')`;
await run("a member cannot add a download", MEMBER, add("digital"), "downloads_not_open");
await run("a member cannot turn an item into a download", MEMBER, "UPDATE public.shop_items SET kind = 'digital' WHERE id = 2", "downloads_not_open");
await run("a member still edits a download they have", MEMBER, "UPDATE public.shop_items SET kind = 'digital', title = 'New name' WHERE id = 1", "ok");
await run("a member adds any other kind", MEMBER, add("made"), "ok");
await run("a tester adds a download", TESTER, add("digital"), "ok");
await run("server work is not held back", "", add("digital"), "ok");
await db.exec("UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'shop_downloads'");
await run("open to everyone: a member adds a download", MEMBER, add("digital"), "ok");
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
