#!/usr/bin/env node
/**
 * PGlite proof for 20261212141000_declutter_still_available_notices_removed (DEC-489): the retired "Is ... still
 * available?" notices (link /declutter?tab=selling&still=<id>) are removed; every other notice stays, including other
 * Selling links.
 *
 *   node src/test/pglite/dec489StillAvailableNoticesRemoved.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/dec489StillAvailableNoticesRemoved.pglite.mjs   # RED: the old notices stay
 *
 * The migration is applied 3 times (replay safety). pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const MIGRATION = process.env.MIGRATION_PATH ?? join(REPO, "supabase/migrations/20261212141000_declutter_still_available_notices_removed.sql");
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

const db = new PGlite();
await db.exec(`
  CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid, title text, link text);
  INSERT INTO public.notifications (user_id, title, link) VALUES
    ('aaaaaaaa-0000-0000-0000-000000000001', 'Is "Lamp" still available?', '/declutter?tab=selling&still=11111111-0000-0000-0000-000000000001'),
    ('aaaaaaaa-0000-0000-0000-000000000002', 'Is "Chair" still available?', '/declutter?tab=selling&still=11111111-0000-0000-0000-000000000002'),
    ('aaaaaaaa-0000-0000-0000-000000000001', 'New offer', '/declutter?tab=selling&offer=22222222-0000-0000-0000-000000000001'),
    ('aaaaaaaa-0000-0000-0000-000000000001', 'Drop the price?', '/declutter?tab=selling&manage=33333333-0000-0000-0000-000000000001&drop=1'),
    ('aaaaaaaa-0000-0000-0000-000000000003', 'Card saved', '/declutter?tab=buying'),
    ('aaaaaaaa-0000-0000-0000-000000000003', 'Job update', '/jobs/still=x'),
    ('aaaaaaaa-0000-0000-0000-000000000003', 'No link', NULL);
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIGRATION, "utf8"));

let pass = 0;
let fail = 0;
const ok = (cond, label) => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const rows = (await db.query("SELECT title, link FROM public.notifications ORDER BY id")).rows;
ok(!rows.some((r) => (r.link ?? "").startsWith("/declutter?tab=selling&still=")), "DEC-489 no retired still-available notice is left");
ok(rows.length === 5, `every other notice stays (got ${rows.length} of 5)`);
ok(rows.some((r) => r.title === "New offer") && rows.some((r) => r.title === "Drop the price?"), "other Selling links stay");
ok(rows.some((r) => r.link === "/jobs/still=x") && rows.some((r) => r.link === null), "a look-alike link and a null link stay");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
