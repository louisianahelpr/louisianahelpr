#!/usr/bin/env node
/**
 * PGlite proof for 20261204070904_gift_recipient_search_shows_town (fix queue 12-03, FTU-0679 / FTU-1370): the gift
 * card name search returns each member's town (city only, never a street or ZIP) and the date they joined, so two
 * "Ashley B." rows can be told apart. Same name rule, same filters, same grants as before.
 *
 *   node src/test/pglite/giftRecipientSearchShowsTown.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/giftRecipientSearchShowsTown.pglite.mjs # RED: the body before it
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261204070904_gift_recipient_search_shows_town.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the body before it (expect FAILs)`);

function bodyBefore(name) {
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  return found;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `41000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = id(1), A1 = id(2), A2 = id(3), A3 = id(4), BANNED = id(5);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.display_name_for_viewer(n text, o uuid) RETURNS text LANGUAGE sql AS $$
  SELECT CASE WHEN o = auth.uid() THEN n ELSE split_part(n, ' ', 1) || ' ' || left(split_part(n, ' ', 2), 1) || '.' END $$;
CREATE FUNCTION public.member_display_name(n text, x uuid) RETURNS text LANGUAGE sql AS $$
  SELECT CASE WHEN btrim(coalesce(n, '')) = '' THEN NULL ELSE split_part(n, ' ', 1) || ' ' || left(split_part(n, ' ', 2), 1) || '.' END $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE TABLE public.profile_search_rate_log (searcher_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, avatar_url text, location text, created_at timestamptz,
  email_verified boolean DEFAULT true, ban_status text, is_seed boolean DEFAULT false);
INSERT INTO public.profiles (user_id, full_name, location, created_at, ban_status) VALUES
  ('${ME}', 'Pat Moore', 'Baton Rouge, LA', '2026-01-01', NULL),
  ('${A1}', 'Ashley Breaux', '123 Main St, Lafayette, LA 70501', '2026-10-05T15:00:00Z', NULL),
  ('${A2}', 'Ashley Boudreaux', 'Garden District, New Orleans', '2026-03-10T15:00:00Z', NULL),
  ('${A3}', 'Ashley Bell', '456 Oak Ave', '2026-05-01T15:00:00Z', NULL),
  ('${BANNED}', 'Ashley Banned', 'Houma, LA', '2026-05-01T15:00:00Z', 'permanently_banned');
GRANT USAGE ON SCHEMA public TO authenticated, anon;
`);
if (MODE) await db.exec(bodyBefore("search_profiles_by_name"));
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

await db.exec(`SELECT set_config('request.jwt.claim.sub', '${ME}', false); SET ROLE authenticated;`);
let rows = [];
try {
  rows = (await db.query(`SELECT * FROM public.search_profiles_by_name('Ashley')`)).rows;
} catch (e) {
  check("search runs as a signed-in member", false, String(e.message ?? e));
}
const by = (uid) => rows.find((r) => r.user_id === uid);
check("3 members found (banned left out)", rows.length === 3, `got ${rows.length}`);
check("names stay First L.", rows.every((r) => /^Ashley B\.$/.test(r.full_name)), rows.map((r) => r.full_name).join(", "));
check("street address gives the town only", by(A1)?.town === "Lafayette", String(by(A1)?.town));
check("neighborhood is dropped", by(A2)?.town === "New Orleans", String(by(A2)?.town));
check("a bare street is no town", by(A3) !== undefined && by(A3).town === null, String(by(A3)?.town));
check("no row leaks a street or ZIP", rows.every((r) => !/\d/.test(r.town ?? "")));
check("member_since is the join date", by(A1)?.member_since instanceof Date && by(A1).member_since.toISOString().startsWith("2026-10-05"),
  String(by(A1)?.member_since));

await db.exec(`RESET ROLE;`);
const acl = (await db.query(`SELECT has_function_privilege('anon', 'public.search_profiles_by_name(text)', 'EXECUTE') AS anon,
  has_function_privilege('authenticated', 'public.search_profiles_by_name(text)', 'EXECUTE') AS auth`)).rows[0];
check("anon can't call it, members can", acl.anon === false && acl.auth === true, JSON.stringify(acl));

console.log(failures ? `\n${failures} FAIL` : "\nall PASS");
process.exit(failures ? 1 : 0);
