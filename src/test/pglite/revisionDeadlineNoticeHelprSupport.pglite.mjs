#!/usr/bin/env node
/**
 * PGlite proof for 20261209104937_revision_deadline_notice_helpr_support (FTU-0391, wording only).
 *
 *   npx tsx src/test/pglite/revisionDeadlineNoticeHelprSupport.pglite.mjs [--replay] [--before]
 *
 * --before installs open_dispute_as's previous definition (20261110205345): W2-W4 FAIL, S1 PASS.
 *
 *   S1 wording only: the body equals the previous definition with the string literals blanked; grants service_role only
 *   W2 the poster's revision-deadline notice: "Helpr support will decide it. Add your side."
 *   W3 the Helpr's and each crew member's: "Helpr support will decide the payment. Add your side." (twice)
 *   W4 the system branch no longer says "our team" or carries an em dash
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261209104937_revision_deadline_notice_helpr_support.sql";
const MIGRATION = readFileSync(DIR + THIS, "utf8");
const REPLAY = process.argv.includes("--replay");
const BEFORE = process.argv.includes("--before");
const FN = "open_dispute_as";

/** The newest CREATE FUNCTION public.<fn> statement in `sql` (any dollar tag), or null. */
function lastDefinition(sql, fn) {
  const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+(?:public\\.)?${fn}\\s*\\(`, "gi");
  let out = null;
  for (const m of sql.matchAll(head)) {
    const rest = sql.slice(m.index);
    const tag = rest.match(/\bAS\s+(\$[A-Za-z_0-9]*\$)/);
    const close = rest.indexOf(tag[1], tag.index + tag[0].length);
    out = rest.slice(0, close + tag[1].length) + ";";
  }
  return out;
}
/** The previous definition: the newest one in any migration BEFORE this one. */
function previousDefinition(fn) {
  let out = null;
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".sql") && x < THIS).sort()) {
    const d = lastDefinition(readFileSync(DIR + f, "utf8"), fn);
    if (d) out = d;
  }
  return out;
}
/** A body with every '...' literal blanked and -- comments dropped: what must not change. */
const shape = (src) => src.replace(/--[^\n]*/g, "").replace(/'(?:[^']|'')*'/g, "''").replace(/\s+/g, " ").trim();

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
-- plpgsql bodies are parsed at CREATE, not planned: the tables they name need not exist for this proof.
SET check_function_bodies = on;
`);
const prev = previousDefinition(FN);
if (!prev) throw new Error(`no previous definition of ${FN}`);
if (BEFORE) {
  await db.exec(prev);
} else {
  for (let i = 1; i <= (REPLAY ? 3 : 1); i++) await db.exec(MIGRATION);
}
const r = await db.query(`SELECT prosrc, proacl::text AS acl FROM pg_proc WHERE proname = $1`, [FN]);
const src = r.rows[0]?.prosrc ?? "";
const acl = r.rows[0]?.acl ?? "";
if (!BEFORE) check("grants: service_role only, never PUBLIC/anon/authenticated", /service_role=X/.test(acl) && !/anon=|authenticated=|[{,]=/.test(acl), acl);
const prevBody = (() => { const tag = prev.match(/\bAS\s+(\$[A-Za-z_0-9]*\$)/); const s = tag.index + tag[0].length; return prev.slice(s, prev.indexOf(tag[1], s)); })();
check("S1 wording only: the body equals its previous definition with the string literals blanked", src.length > 5000 && shape(src) === shape(prevBody));
const sys = src.slice(src.indexOf("IF _system THEN\n    IF _customer IS NOT NULL"), src.indexOf("ELSIF _crew THEN"));
check("W2 poster: 'The payment stays on hold and Helpr support will decide it. Add your side.'",
  sys.includes("'The payment stays on hold and Helpr support will decide it. Add your side.'"));
check("W3 Helpr + crew: 'Helpr support will decide the payment. Add your side.' twice",
  (sys.match(/'Helpr support will decide the payment\. Add your side\.'/g) ?? []).length === 2);
check("W4 the revision-deadline notices say no 'our team' and no em dash", sys.length > 1000 && !/our team/i.test(sys) && !sys.includes("—"), String(sys.length));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
