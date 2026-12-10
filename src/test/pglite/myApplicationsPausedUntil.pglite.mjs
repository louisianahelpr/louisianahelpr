#!/usr/bin/env node
/**
 * Fix queue 12-03 Q3-36 (review round 3) PGlite proof for
 * 20261209121000_my_applications_paused_until.sql (FTU-1658).
 *
 *   node src/test/pglite/myApplicationsPausedUntil.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/myApplicationsPausedUntil.pglite.mjs   # RED: no such function before it
 *
 * A Helpr reads the end of their OWN active "Restrict applications" row (the
 * latest future expires_at), and only their own: another member's row, an
 * expired row, or no signed-in user gives NULL. anon cannot call it.
 *
 * my_applications_paused_until is the NEWEST CREATE across supabase/migrations
 * (skip mode: the newest before the file under test), applied three times
 * (replay-safe). pglite is not a dependency (CLAUDE.md): it is loaded from
 * ~/.lh-pglite.
 */
import os from "node:os";
import { readdirSync, readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const UNDER_TEST = "20261209121000_my_applications_paused_until.sql";
const FIXED = (process.env.NEW_MIGRATION ?? "") !== "skip";
if (!FIXED) console.log("NEW_MIGRATION=skip: the tree before the fix (expect FAILs)");

/** The newest CREATE of `name` (any dollar-quote tag) up to `last`, with the GRANT/REVOKE lines after it. */
function newestUpTo(name, last) {
  const files = readdirSync(MIG_DIR).filter((f) => /^\d{14}_.+\.sql$/.test(f) && f <= last).sort();
  const head = new RegExp(String.raw`create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?${name}\s*\(`, "gi");
  for (let i = files.length - 1; i >= 0; i--) {
    const sql = readFileSync(MIG_DIR + files[i], "utf8");
    const starts = [...sql.matchAll(head)];
    if (!starts.length) continue;
    const at = starts[starts.length - 1].index;
    const tag = /\bas\s+(\$[A-Za-z_]*\$)/i.exec(sql.slice(at));
    const open = at + tag.index + tag[0].length;
    const close = sql.indexOf(tag[1], open);
    const grants = [...sql.slice(close).matchAll(new RegExp(String.raw`^(?:REVOKE|GRANT)[^;]*${name}[^;]*;`, "gim"))].map((m) => m[0]);
    return { file: files[i], stmt: `${sql.slice(at, close + tag[1].length)};\n${grants.join("\n")}` };
  }
  return null;
}
const allFiles = readdirSync(MIG_DIR).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();
const LAST = FIXED ? allFiles[allFiles.length - 1] : allFiles.filter((f) => f < UNDER_TEST).pop();

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
  AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
CREATE TABLE public.helper_shadowbans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), helper_id uuid NOT NULL,
  expires_at timestamptz NOT NULL, reason text);
`);
const def = newestUpTo("my_applications_paused_until", LAST);
check("my_applications_paused_until exists", !!def, def ? `from ${def.file}` : "no CREATE FUNCTION");
if (!def) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
for (let i = 0; i < 3; i++) await db.exec(def.stmt);

const H = (n) => `dddddddd-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = H(1);
const OTHER = H(2);
await db.exec(`INSERT INTO public.helper_shadowbans (helper_id, expires_at) VALUES
  ('${ME}', '2030-03-04 21:00:00+00'), ('${ME}', '2030-03-01 15:30:00+00'), ('${ME}', now() - interval '1 day'),
  ('${OTHER}', '2031-01-01 00:00:00+00'), ('${H(3)}', now() - interval '1 minute')`);

const ask = async (uid, role = "authenticated") => {
  try {
    await db.exec(`SET test.uid = '${uid ?? ""}'; SET ROLE ${role};`);
    const r = await db.query(`SELECT to_char(public.my_applications_paused_until() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS v`);
    return { ok: true, v: r.rows[0].v };
  } catch (e) {
    return { ok: false, message: e.message };
  } finally {
    await db.exec(`RESET ROLE;`);
  }
};

const mine = await ask(ME);
check("FTU-1658 a paused Helpr reads the latest end of their own restriction", mine.ok && mine.v === "2030-03-04T21:00:00Z", JSON.stringify(mine));
const other = await ask(H(4));
check("FTU-1658 a member with no restriction reads NULL (never another member's end)", other.ok && other.v === null, JSON.stringify(other));
const expired = await ask(H(3));
check("control: an expired restriction reads NULL", expired.ok && expired.v === null, JSON.stringify(expired));
const nobody = await ask(null);
check("control: no signed-in user reads NULL", nobody.ok && nobody.v === null, JSON.stringify(nobody));
const anon = await ask(ME, "anon");
check("control: anon cannot call it", !anon.ok && /permission denied/.test(anon.message), JSON.stringify(anon));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
