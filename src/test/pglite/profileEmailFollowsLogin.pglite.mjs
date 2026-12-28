#!/usr/bin/env node
/**
 * PGlite proof for 20261228060000_profile_email_follows_login_email (SEQ-06).
 *   npx tsx src/test/pglite/profileEmailFollowsLogin.pglite.mjs                      GREEN, applied 3x
 *   NEW_MIGRATION=skip npx tsx src/test/pglite/profileEmailFollowsLogin.pglite.mjs   RED: the state before it
 */
import { readFileSync } from "node:fs";
import os from "node:os";
const { PGlite } = await import(`${process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`}/node_modules/@electric-sql/pglite/dist/index.js`);
const SQL = readFileSync(new URL("../../../supabase/migrations/20261228060000_profile_email_follows_login_email.sql", import.meta.url), "utf8");
let failures = 0;
const check = (label, ok, detail = "") => { if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`); };

const db = new PGlite();
const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b", C = "00000000-0000-0000-0000-00000000000c", D = "00000000-0000-0000-0000-00000000000d";
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_change text, email_confirmed_at timestamptz);
  CREATE TABLE public.profiles (user_id uuid UNIQUE, email text, anonymized_at timestamptz, stripe_customer_id text);
  CREATE TABLE public.stripe_customers (user_id uuid, stripe_customer_id text);
  CREATE UNIQUE INDEX ON public.profiles (lower(email)) WHERE email IS NOT NULL;
  CREATE TABLE public.error_logs (id uuid DEFAULT gen_random_uuid(), severity text NOT NULL, message text NOT NULL, tags jsonb NOT NULL, context jsonb NOT NULL);
  INSERT INTO auth.users (id, email) VALUES ('${A}', 'a@old.test'), ('${B}', 'b@now.test'), ('${C}', 'c@x.test'), ('${D}', 'd@x.test');
  INSERT INTO public.profiles (user_id, email, anonymized_at) VALUES ('${A}', 'a@old.test', NULL), ('${B}', 'b@stale.test', NULL), ('${C}', NULL, now()), ('${D}', 'taken@x.test', NULL);
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);
const email = async (id) => (await db.query("SELECT email FROM public.profiles WHERE user_id = $1", [id])).rows[0].email;

check("a profile already out of step is brought back", (await email(B)) === "b@now.test", String(await email(B)));
await db.exec(`UPDATE auth.users SET email_change = 'a@new.test' WHERE id = '${A}'`);
check("a change that is only asked for moves nothing", (await email(A)) === "a@old.test");
await db.exec(`UPDATE auth.users SET email = 'a@new.test', email_change = '' WHERE id = '${A}'`);
check("a confirmed change reaches the profile", (await email(A)) === "a@new.test", String(await email(A)));
await db.exec(`UPDATE auth.users SET email = 'c@y.test' WHERE id = '${C}'`);
check("a deleted member's profile stays without an email", (await email(C)) === null);
// D's profile was stale and its real address is free again; A now confirms an address D's profile still holds.
await db.exec(`UPDATE public.profiles SET email = 'held@x.test' WHERE user_id = '${D}'; UPDATE auth.users SET email = 'held@x.test' WHERE id = '${A}'`);
check("an address another profile still holds does not break the confirmed change", (await db.query("SELECT email FROM auth.users WHERE id = $1", [A])).rows[0].email === "held@x.test");
const logged = (await db.query("SELECT context FROM public.error_logs")).rows;
check("and it is reported once, without the address", logged.length === 1 && !JSON.stringify(logged).includes("held@"), JSON.stringify(logged));
const acl = (await db.query("SELECT has_function_privilege('authenticated', to_regprocedure('public.sync_profile_email()'), 'EXECUTE') a, has_function_privilege('anon', to_regprocedure('public.sync_profile_email()'), 'EXECUTE') b")).rows[0];
check("nobody can call it directly", acl.a === false && acl.b === false, JSON.stringify(acl));
// Receipts: Stripe's copy of the address.
const listed = async () => (await db.query("SELECT string_agg(user_id::text, ',' ORDER BY user_id) q FROM public.stripe_email_updates").then((r) => r.rows[0].q, () => "no table")) ?? "";
check("a member Stripe does not know is not listed", (await listed()) === "", await listed());
await db.exec(`INSERT INTO public.stripe_customers VALUES ('${A}', 'cus_a'); UPDATE public.profiles SET stripe_customer_id = 'cus_b' WHERE user_id = '${B}';
  UPDATE auth.users SET email = 'a2@new.test' WHERE id = '${A}'; UPDATE auth.users SET email = 'b2@new.test' WHERE id = '${B}'`);
check("a wallet customer and a membership customer are both listed for Stripe", (await listed()) === `${A},${B}`, await listed());
const at = () => db.query("SELECT asked_at::text t FROM public.stripe_email_updates WHERE user_id = $1", [A]).then((r) => r.rows[0]?.t, () => "no table");
const first = await at();
await db.exec(`UPDATE auth.users SET email = 'a3@new.test' WHERE id = '${A}'`);
check("a second change moves the time, so the first answer cannot clear it", (await at()) !== first);
const peek = await db.query("SELECT has_table_privilege('authenticated', 'public.stripe_email_updates', 'SELECT') a, has_table_privilege('anon', 'public.stripe_email_updates', 'SELECT') b, has_table_privilege('service_role', 'public.stripe_email_updates', 'UPDATE') c").then((r) => JSON.stringify(r.rows[0]), () => "no table");
check("only the server reads the list", peek === '{"a":false,"b":false,"c":false}', peek);
await db.exec("DROP TABLE public.stripe_customers");
await db.exec(`UPDATE auth.users SET email = 'a4@new.test' WHERE id = '${A}'`);
check("a failure on the Stripe side never stops the change", (await db.query("SELECT email FROM auth.users WHERE id = $1", [A])).rows[0].email === "a4@new.test" && (await email(A)) === "a4@new.test");
check("and it is reported", (await db.query("SELECT 1 FROM public.error_logs WHERE message LIKE '%queued for Stripe%'")).rows.length === 1);
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
