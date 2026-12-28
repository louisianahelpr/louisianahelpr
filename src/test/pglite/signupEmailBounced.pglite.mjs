#!/usr/bin/env node
/**
 * PGlite proof for 20261228090329_a_new_sign_up_hears_its_email_bounced (HSU-11): anon may ask about one new account by
 * its id and hears yes only when that account's confirmation email bounced. Unknown, confirmed, old and delivered
 * accounts all answer false; a complaint is not a bounce; a signed-in member and the table itself stay shut.
 *
 *   node src/test/pglite/signupEmailBounced.pglite.mjs
 *
 * pglite is loaded from ~/.lh-pglite (override with PGLITE_DIR). Applies the migration 3x (replay-safety).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = readFileSync(new URL("../../../supabase/migrations/20261228090329_a_new_sign_up_hears_its_email_bounced.sql", import.meta.url).pathname, "utf8");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, created_at timestamptz);
  CREATE TABLE public.suppressed_emails (id uuid DEFAULT gen_random_uuid(), email text UNIQUE, reason text, metadata jsonb, created_at timestamptz DEFAULT now());
  ALTER TABLE public.suppressed_emails ENABLE ROW LEVEL SECURITY;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  GRANT SELECT ON public.suppressed_emails TO anon, authenticated;
  INSERT INTO auth.users VALUES
    ('${id(1)}', 'bounced@example.com', NULL, now() - interval '10 seconds'),
    ('${id(2)}', 'arrived@example.com', NULL, now()),
    ('${id(3)}', 'confirmed@example.com', now(), now()),
    ('${id(4)}', 'old@example.com', NULL, now() - interval '2 days'),
    ('${id(5)}', 'complained@example.com', NULL, now());
  INSERT INTO public.suppressed_emails (email, reason) VALUES
    ('Bounced@Example.com', 'bounce'), ('confirmed@example.com', 'bounce'), ('old@example.com', 'bounce'), ('complained@example.com', 'complaint');
`);
for (let i = 0; i < 3; i++) await db.exec(MIG);
check("applies three times", true);

const ask = async (role, n) => {
  await db.exec(`SET ROLE ${role}`);
  try {
    return (await db.query(`SELECT public.signup_email_bounced('${id(n)}') AS b`)).rows[0].b;
  } catch (e) {
    return e.message;
  } finally {
    await db.exec("RESET ROLE");
  }
};
check("a new account whose email bounced: yes, whatever the capitals", (await ask("anon", 1)) === true);
check("a new account whose email arrived: no", (await ask("anon", 2)) === false);
check("a confirmed account: no", (await ask("anon", 3)) === false);
check("an account older than a day: no", (await ask("anon", 4)) === false);
check("a complaint is not a bounce: no", (await ask("anon", 5)) === false);
check("an id nobody has: no", (await ask("anon", 9)) === false);
check("a signed-in member may not ask", /permission denied/.test(String(await ask("authenticated", 1))));
await db.exec("SET ROLE anon");
check("the list itself stays shut to a guest", (await db.query("SELECT * FROM public.suppressed_emails")).rows.length === 0);
await db.exec("RESET ROLE");

console.log(failures === 0 ? "ALL PASS" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
