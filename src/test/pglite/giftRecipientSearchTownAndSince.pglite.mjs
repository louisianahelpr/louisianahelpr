#!/usr/bin/env node
/**
 * PGlite proof for 20261208023012_gift_recipient_search_town_and_since.sql (FTU-0679 + FTU-1370, fix queue 12-03 Q4-27).
 *
 *   node src/test/pglite/giftRecipientSearchTownAndSince.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/giftRecipientSearchTownAndSince.pglite.mjs  # RED: the old body
 *
 * The OLD body is the newest CREATE before this migration, verbatim (20261021131322), so NEW_MIGRATION=skip runs what
 * prod runs today. The name helpers are stubs that shorten to "First L." for anyone but the caller.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(url("20261208023012_gift_recipient_search_town_and_since.sql"), "utf8");

function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ME, ASH1, ASH2, BANNED] = [1, 2, 3, 4].map(id);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, avatar_url text, location text,
    created_at timestamptz, email_verified boolean, ban_status text, is_seed boolean);
  CREATE TABLE public.profile_search_rate_log (searcher_id uuid, created_at timestamptz DEFAULT now());
  CREATE FUNCTION public.member_display_name(p text, x text) RETURNS text LANGUAGE sql IMMUTABLE AS
    $$ SELECT CASE WHEN nullif(trim(p), '') IS NULL THEN NULL WHEN position(' ' in trim(p)) = 0 THEN trim(p)
       ELSE split_part(trim(p), ' ', 1) || ' ' || left(split_part(trim(p), ' ', 2), 1) || '.' END $$;
  CREATE FUNCTION public.display_name_for_viewer(p text, o uuid) RETURNS text LANGUAGE sql STABLE AS
    $$ SELECT CASE WHEN o = auth.uid() THEN p ELSE public.member_display_name(p, NULL) END $$;
  CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  INSERT INTO public.profiles VALUES
    ('${ME}', 'Lexi Lombas', NULL, 'Lafayette', '2026-08-01', true, NULL, false),
    ('${ASH1}', 'Ashley Boudreaux', NULL, 'Lafayette', '2026-10-05T15:00:00Z', true, NULL, false),
    ('${ASH2}', 'Ashley Broussard', NULL, '  ', '2026-11-12T15:00:00Z', true, NULL, false),
    ('${BANNED}', 'Ashley Banks', NULL, 'Houma', '2026-09-01', true, 'permanently_banned', false);
`);
await db.exec(cutFn("20261021131322_member_names_first_and_initial.sql", "search_profiles_by_name"));
await db.exec(`REVOKE ALL ON FUNCTION public.search_profiles_by_name(text) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.search_profiles_by_name(text) TO authenticated, service_role;`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(MIGRATION);

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); }
};

async function search(q, as = ME, role = "authenticated") {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${as ?? ""}', false); SET ROLE ${role};`);
  try {
    return (await db.query(`SELECT * FROM public.search_profiles_by_name($1)`, [q])).rows;
  } finally {
    await db.exec("RESET ROLE");
  }
}

const rows = await search("Ash");
ok(rows.length === 2, `FTU-0679: two Ashleys found, the banned one hidden (got ${rows.length})`);
ok(rows.every((r) => r.full_name === "Ashley B."), "FTU-0679: names stay 'First L.' (no surname)");
const a1 = rows.find((r) => r.user_id === ASH1);
const a2 = rows.find((r) => r.user_id === ASH2);
ok(a1 && a1.location === "Lafayette", `FTU-0679: the town comes back (${a1 && a1.location})`);
ok(a2 && a2.location === null, `FTU-0679: a blank town comes back NULL, not spaces (${a2 && JSON.stringify(a2.location)})`);
ok(a1 && a1.member_since instanceof Date && a1.member_since.toISOString() === "2026-10-05T15:00:00.000Z",
  `FTU-0679: member_since comes back (${a1 && a1.member_since})`);
ok(rows.every((r) => !("email" in r)), "FTU-0679: no email column");
ok(Object.keys(rows[0] ?? {}).sort().join(",") === "avatar_url,full_name,location,member_since,user_id",
  `FTU-0679: exactly the five columns (${Object.keys(rows[0] ?? {}).sort().join(",")})`);

let anonDenied = false;
try { await search("Ash", null, "anon"); } catch { anonDenied = true; }
ok(anonDenied, "grants: anon still cannot call it");
ok((await search("A")).length === 0, "the 2-character floor still holds");
const logged = (await db.query(`SELECT count(*)::int AS n FROM public.profile_search_rate_log WHERE searcher_id = $1`, [ME])).rows[0].n;
ok(logged === 2, `the rate log still records every call (${logged})`);

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
