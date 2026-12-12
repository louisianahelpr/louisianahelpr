#!/usr/bin/env node
/**
 * PGlite proof for 20261212175247_declutter_buying_notice_not_emailed.sql (DEC-480).
 *
 *   node src/test/pglite/declutterBuyingNoticeNotEmailed.pglite.mjs                 # after (trigger applied 3x)
 *   MUTANT=noSkip node src/test/pglite/declutterBuyingNoticeNotEmailed.pglite.mjs   # the title left out: must FAIL
 *
 * The seller's "Someone's buying your item" notice (Buy now tapped, nothing paid) is saved but not emailed; the buyer's
 * "Reserved: check out within 30 minutes", a "New offer" and a listing check still are; "Buyer paid" still is not.
 * The real trigger from the migration; email_declutter_notice() is a stub that records the title.
 * pglite is loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = fileURLToPath(new URL("../../../supabase/migrations/20261212175247_declutter_buying_notice_not_emailed.sql", import.meta.url));
const MUTANT = process.env.MUTANT ?? "";
let src = readFileSync(MIG, "utf8");
const MUTANTS = {
  noSkip: ["'Someone''s buying your item')", "'not this one')"],
};
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !src.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  src = src.replace(m[0], m[1]);
}
let failures = 0;
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
const db = new PGlite();
await db.exec(`
  create table public.notifications (id serial primary key, user_id uuid, type text, title text, message text, link text);
  create table public.emails (title text);
  create function public.email_declutter_notice() returns trigger language plpgsql as $f$
    begin insert into public.emails values (NEW.title); return NEW; end $f$;
`);
for (let i = 0; i < 3; i++) await db.exec(src);
const cases = [
  ["declutter_sales", "Someone's buying your item", false],
  ["declutter_sales", "Reserved: check out within 30 minutes", true],
  ["declutter_offers", "New offer", true],
  ["declutter_sales", "Buyer paid", false],
  ["declutter_listings", "Your listing needs a change", true],
];
for (const [type, title] of cases) {
  await db.query("insert into public.notifications (user_id, type, title, message, link) values (gen_random_uuid(), $1, $2, 'm', '/declutter')", [type, title]);
}
const sent = new Set((await db.query("select title from public.emails")).rows.map((r) => r.title));
const saved = (await db.query("select count(*)::int as n from public.notifications")).rows[0].n;
check(saved === cases.length, "every notice is still saved (bell and push stay)", saved);
for (const [, title, emailed] of cases) check(sent.has(title) === emailed, `${title}: ${emailed ? "emailed" : "not emailed"}`, [...sent]);
if (failures) { console.log(`${failures} FAIL`); process.exit(1); }
console.log("ALL PASS");
