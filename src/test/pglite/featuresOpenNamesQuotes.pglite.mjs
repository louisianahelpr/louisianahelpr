#!/usr/bin/env node
/**
 * PGlite proof for 20261226065529 (NEW-10, audit 12-25): features_open_to_everyone() names 'quotes' once that switch is
 * open to everyone, to anon too, and still says nothing about any other switch or audience.
 *
 *   node src/test/pglite/featuresOpenNamesQuotes.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/featuresOpenNamesQuotes.pglite.mjs # RED: 'quotes' is missing
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const sql = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url), "utf8");

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
  CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text NOT NULL);
  INSERT INTO public.feature_switches VALUES
    ('declutter', 'everyone'), ('shops', 'testers'), ('rentals', 'off'), ('quotes', 'everyone'), ('identity_check', 'everyone');
`);
await db.exec(sql("20261019051933_features_open_to_everyone.sql"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(sql("20261226065529_features_open_to_everyone_names_quotes.sql"));

let failed = 0;
const is = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};
const ask = async (role) => {
  await db.exec(`SET ROLE ${role}`);
  const { rows } = await db.query("SELECT public.features_open_to_everyone() AS r");
  await db.exec("RESET ROLE");
  return rows[0].r;
};
is("anon: declutter and quotes, never shops (testers), rentals (off) or another switch", await ask("anon"), ["declutter", "quotes"]);
is("a member gets the same answer", await ask("authenticated"), ["declutter", "quotes"]);
await db.exec("UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'quotes'");
is("quotes back to testers: not named", await ask("anon"), ["declutter"]);
await db.exec("UPDATE public.feature_switches SET audience = 'off'");
is("nothing open: an empty list, not null", await ask("anon"), []);
const acl = (await db.query("SELECT proacl::text AS a FROM pg_proc WHERE proname = 'features_open_to_everyone'")).rows[0].a;
is("PUBLIC holds no grant", /[{,]=X/.test(acl), false);
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
