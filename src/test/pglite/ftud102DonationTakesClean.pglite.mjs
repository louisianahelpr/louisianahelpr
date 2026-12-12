#!/usr/bin/env node
/**
 * PGlite proof for 20261211235130_ftud_102_donation_partner_takes_clean (FTUD-102).
 *
 *   node src/test/pglite/ftud102DonationTakesClean.pglite.mjs                 # after (3x replay)
 *   MUTANT=nomigration node src/test/pglite/ftud102DonationTakesClean.pglite.mjs   # the old text stays: must FAIL
 *
 * World: declutter_donation_partners with the columns the migration reads, seeded with the 13 rows' "takes" as read
 * from prod (read-only, 2026-12-11), plus one row an admin has since edited. The REAL migration runs three times.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = fileURLToPath(new URL("../../../supabase/migrations/20261211235130_ftud_102_donation_partner_takes_clean.sql", import.meta.url));
const MUTANT = process.env.MUTANT ?? "";
let sql = readFileSync(MIG, "utf8");
if (MUTANT === "nomigration") sql = "select 1;";
else if (MUTANT) throw new Error(`unknown mutant ${MUTANT}`);
// The old texts, pulled from the migration's own VALUES (each id with its old text), are the seed.
const seed = [...sql.matchAll(/\('([0-9a-f-]{36})'::uuid,\s*'((?:[^']|'')*)'/g)].map((m) => [m[1], m[2]]);
const src = readFileSync(MIG, "utf8");
const seedFromFile = [...src.matchAll(/\('([0-9a-f-]{36})'::uuid,\s*'((?:[^']|'')*)'/g)].map((m) => [m[1], m[2]]);
let failures = 0;
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
check(seedFromFile.length === 11 && (MUTANT || seed.length === 11), "the migration names 11 rows to clean", seedFromFile.length);
const db = new PGlite();
await db.exec(`create table public.declutter_donation_partners (id uuid primary key, name text, takes text
  CHECK (takes IS NULL OR char_length(takes) <= 300), updated_at timestamptz not null default now());`);
for (const [id, old] of seedFromFile) await db.query("insert into public.declutter_donation_partners (id, takes) values ($1, $2)", [id, old.replace(/''/g, "'")]);
const CLEAN = ["484f5d53-c380-4cf5-8065-1f0d0ad5609c", "7016123b-d073-40a8-9d92-71199261426a"];
const cleanText = "Gently used clothing, furniture (no broken furniture), cookware, dinnerware, electronics, flat-screen TVs, tools, toys, small appliances. No building materials or car seats.";
for (const id of CLEAN) await db.query("insert into public.declutter_donation_partners (id, takes) values ($1, $2)", [id, cleanText]);
const EDITED = "99999999-0000-0000-0000-000000000001";
await db.query("insert into public.declutter_donation_partners (id, takes) values ($1, $2)", [EDITED, "Admin wrote this. Call 555-0100."]);
for (let i = 0; i < 3; i++) await db.exec(sql);
const rows = (await db.query("select id, takes from public.declutter_donation_partners")).rows;
const all = rows.map((r) => r.takes).join("\n");
const cleaned = rows.filter((r) => r.id !== EDITED);
check(!cleaned.some((r) => /\(\d{3}\)\s*\d{3}-\d{4}|\bcall\b/i.test(r.takes)), "no phone number or 'call' is left", all);
check(!cleaned.some((r) => /pickup|pick up|trailer/i.test(r.takes)), "no pickup or trailer offer is left", all);
check(!cleaned.some((r) => /\d(am|pm)/.test(r.takes) && !/\nHours: [^\n]*\d(am|pm)[^\n]*$/.test(r.takes)), "hours sit only on their own 'Hours:' line", all);
check(rows.filter((r) => /\nHours: /.test(r.takes)).length === 6, "six charities keep their hours on a line", rows.filter((r) => /\nHours: /.test(r.takes)).length);
check(rows.filter((r) => r.takes === cleanText).length === 2, "control: already-clean rows are untouched", null);
check(rows.find((r) => r.id === EDITED)?.takes === "Admin wrote this. Call 555-0100.", "control: a row an admin edited since is left alone", null);
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS (3x replay)");
process.exit(failures ? 1 : 0);
