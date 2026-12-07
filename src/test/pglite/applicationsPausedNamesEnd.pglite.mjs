#!/usr/bin/env node
/**
 * Fix queue 12-03 Q3-36 (review round) PGlite proof for
 * 20261208001000_applications_paused_names_its_end.sql (FTU-1658).
 *
 *   node src/test/pglite/applicationsPausedNamesEnd.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/applicationsPausedNamesEnd.pglite.mjs   # RED: the definition before it
 *
 * An admin's "Restrict applications" (helper_shadowbans) refuses an apply with
 * the stable code 'applications_paused' and the restriction's end in DETAIL
 * (the latest future expires_at, ISO UTC), so the app can say "until <date CT>".
 * An expired restriction, or none, lets the apply through.
 *
 * block_shadowbanned_applications is the NEWEST CREATE across
 * supabase/migrations (skip mode: the newest before the file under test),
 * applied three times (replay-safe) and bound to the real trigger name.
 * pglite is not a dependency (CLAUDE.md): it is loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readdirSync, readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const UNDER_TEST = "20261208001000_applications_paused_names_its_end.sql";
const FIXED = (process.env.NEW_MIGRATION ?? "") !== "skip";
if (!FIXED) console.log("NEW_MIGRATION=skip: the definition before the fix (expect FAILs)");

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
    return { file: files[i], stmt: `${sql.slice(at, close + tag[1].length)};` };
  }
  throw new Error(`no CREATE FUNCTION public.${name}`);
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
CREATE TABLE public.helper_shadowbans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), helper_id uuid NOT NULL,
  expires_at timestamptz NOT NULL, reason text);
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid NOT NULL);
CREATE FUNCTION public.is_helper_shadowbanned(_helper_id uuid) RETURNS boolean LANGUAGE sql STABLE
  AS $f$ SELECT EXISTS (SELECT 1 FROM public.helper_shadowbans WHERE helper_id = _helper_id AND expires_at > now()) $f$;
`);
const { file, stmt } = newestUpTo("block_shadowbanned_applications", LAST);
console.log(`block_shadowbanned_applications from ${file}`);
for (let i = 0; i < 3; i++) await db.exec(stmt);
await db.exec(`CREATE TRIGGER applications_block_shadowbanned BEFORE INSERT ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.block_shadowbanned_applications();`);

const H = (n) => `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`;
const apply = async (h) => {
  try {
    await db.query(`INSERT INTO public.applications (helper_id) VALUES ($1)`, [h]);
    return { ok: true };
  } catch (e) { return { ok: false, message: e.message, detail: e.detail }; }
};

const PAUSED = H(1);
await db.exec(`INSERT INTO public.helper_shadowbans (helper_id, expires_at) VALUES
  ('${PAUSED}', '2030-03-04 21:00:00+00'), ('${PAUSED}', '2030-03-01 15:30:00+00'), ('${PAUSED}', now() - interval '1 day')`);
const r1 = await apply(PAUSED);
check("FTU-1658 a paused Helpr is refused with the stable code applications_paused", !r1.ok && r1.message === "applications_paused", JSON.stringify(r1));
check("FTU-1658 ... and DETAIL carries the latest end, ISO UTC", r1.detail === "2030-03-04T21:00:00Z", JSON.stringify(r1));

const EXPIRED = H(2);
await db.exec(`INSERT INTO public.helper_shadowbans (helper_id, expires_at) VALUES ('${EXPIRED}', now() - interval '1 minute')`);
check("control: an expired restriction lets the apply through", (await apply(EXPIRED)).ok);
check("control: a Helpr with no restriction applies as usual", (await apply(H(3))).ok);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
