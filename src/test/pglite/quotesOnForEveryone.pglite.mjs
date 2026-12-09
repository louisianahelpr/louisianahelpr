#!/usr/bin/env node
/**
 * PGlite proof for 20261209204414_quotes_on_for_everyone (owner 2026-12-09: Quotes on for everyone once Q2116 is
 * fixed). Prod state read 2026-12-09: 'quotes' is 'testers', with one admin_audit_log row (off -> testers, 2026-10-17).
 *
 *   node src/test/pglite/quotesOnForEveryone.pglite.mjs                     # all PASS
 *   MUTANT=oldGuard node src/test/pglite/quotesOnForEveryone.pglite.mjs     # the usual any-audit-row guard: RED
 *
 * Real: feature_switches_audit_change and its trigger (newest definition). Stubbed, said so: the two tables reduced
 * to the columns read and written; auth.uid() is NULL (a server context).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261209204414_quotes_on_for_everyone.sql";
const MUTANT = process.env.MUTANT ?? "";

function newestDefinition(name) {
  let last = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql")).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    for (const m of sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))) {
      const rest = sql.slice(m.index);
      const tag = /\bAS\s+(\$\w*\$)/i.exec(rest);
      last = rest.slice(0, rest.indexOf(tag[1], tag.index + tag[0].length) + tag[1].length) + ";";
    }
  }
  return last;
}

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const db = new PGlite();
await db.exec(`
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text NOT NULL, updated_at timestamptz DEFAULT now());
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb, created_at timestamptz DEFAULT now());
INSERT INTO public.feature_switches (key, audience) VALUES ('quotes', 'testers'), ('declutter', 'testers');
INSERT INTO public.admin_audit_log (action, target_type, target_id, details, created_at)
  VALUES ('set_feature_switch', 'feature_switch', 'quotes', '{"from":"off","to":"testers"}', '2026-10-17 12:21:03+00');
`);
await db.exec(newestDefinition("feature_switches_audit_change"));
await db.exec(`CREATE TRIGGER feature_switches_audit_change AFTER UPDATE OF audience ON public.feature_switches
  FOR EACH ROW EXECUTE FUNCTION public.feature_switches_audit_change();`);
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT === "oldGuard") mig = mig.replace("\n        AND a.created_at >= timestamptz '2026-12-09 20:44:14+00');", ");");
const q = async (s) => (await db.query(s)).rows;

for (let k = 1; k <= 3; k++) await db.exec(mig);
const sw = await q(`SELECT key, audience FROM public.feature_switches ORDER BY key`);
check(sw.find((r) => r.key === "quotes")?.audience === "everyone", "quotes is on for everyone (over the 2026-10-17 testers row)", JSON.stringify(sw));
check(sw.find((r) => r.key === "declutter")?.audience === "testers", "no other switch moves", JSON.stringify(sw));
const rows = await q(`SELECT details FROM public.admin_audit_log WHERE target_id = 'quotes' ORDER BY created_at`);
check(rows.length === 2 && rows[1].details.to === "everyone", "the flip is audited once, applied 3x", JSON.stringify(rows));
// An admin's later choice is never overridden by a replay.
await db.exec(`UPDATE public.feature_switches SET audience = 'off' WHERE key = 'quotes'`);
await db.exec(mig);
check((await q(`SELECT audience FROM public.feature_switches WHERE key = 'quotes'`))[0].audience === "off", "a replay after an admin's later choice changes nothing");

console.log(failures ? `\n${failures} FAILED` : "\nall PASS");
process.exit(failures ? 1 : 0);
