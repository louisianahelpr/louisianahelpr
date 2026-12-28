#!/usr/bin/env node
/**
 * PGlite proof for the security audit of 12-27: SEQ-04 (fake place and photo messages), SEQ-08 (a deleted
 * account is queued for erasure at PostHog), SEQ-11 (chat rooms) and SEQ-12 (new profiles columns start closed). Each migration is applied verbatim, 3 times.
 *   npx tsx src/test/pglite/audit1227Security.pglite.mjs                      GREEN
 *   NEW_MIGRATION=skip npx tsx src/test/pglite/audit1227Security.pglite.mjs   RED: the state before them
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";
const { PGlite } = await import(`${process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`}/node_modules/@electric-sql/pglite/dist/index.js`);
const ROOT = new URL("../../../", import.meta.url).pathname;
const DIR = `${ROOT}supabase/migrations/`;
const mig = (f) => readFileSync(DIR + f, "utf8");
const FAKE = "20261228061000_refuse_fake_special_messages.sql", ROOMS = "20261228062000_chat_rooms_only_for_the_two_people.sql", ERASE = "20261228064000_analytics_erasures.sql", LINKS = "20261228065000_no_link_tokens_in_our_logs.sql", COLS = "20261228063000_profiles_new_columns_start_closed.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (label, ok, detail = "") => { if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`); };

const A = "0aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", ADMIN = "dddddddd-dddd-4ddd-8ddd-dddddddddddd", JOB = "11111111-1111-4111-8111-111111111111";
// Every column of profiles, from the generated types; the grants do not care about a column's type.
const types = readFileSync(`${ROOT}src/integrations/supabase/types.ts`, "utf8");
const columns = [...types.slice(types.search(/\n {6}profiles: \{/)).split("Row: {")[1].split("\n        }")[0].matchAll(/^ {10}(\w+):/gm)].map((m) => m[1]);
const before = effectiveDefs(DIR, { before: COLS });

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA auth; CREATE SCHEMA realtime; GRANT USAGE ON SCHEMA auth, realtime, public TO anon, authenticated;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
  CREATE TYPE public.app_role AS ENUM ('admin', 'customer', 'helper');
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid AND r = 'admin' $$;
  CREATE TABLE auth.users (id uuid PRIMARY KEY); CREATE TABLE public.error_logs (severity text, message text, stack text, url text, tags jsonb NOT NULL DEFAULT '{}', context jsonb NOT NULL DEFAULT '{}');
  CREATE TABLE public.analytics_events (event text, url text, referrer text, properties jsonb);
  INSERT INTO public.error_logs (severity, message, tags) VALUES ('old', 'x', '{"route":"/rentals/invite/TOKENold"}');
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  CREATE TABLE public.jobs (id uuid, customer_id uuid, helper_id uuid); GRANT SELECT ON public.jobs TO authenticated, anon;
  CREATE TABLE public.messages (id serial, content text);
  CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('realtime.topic', true), '')::text $$;
  CREATE TABLE realtime.messages (id serial, topic text, extension text); ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
  GRANT SELECT, INSERT ON realtime.messages TO anon, authenticated; GRANT USAGE ON SEQUENCE realtime.messages_id_seq TO anon, authenticated;
  CREATE POLICY "Users can subscribe to own channels" ON realtime.messages FOR SELECT TO authenticated USING (true);
  CREATE TABLE public.profiles (${columns.map((c) => `${c} text`).join(", ")});
  GRANT SELECT ON public.profiles TO authenticated;
`);
await db.exec(mig("20260506001000_wrap_auth_calls_in_realtime_messages_policy.sql"));
for (const fn of ["profiles_locked_update_columns", "sync_profiles_update_grants"]) await db.exec(before.get(fn).stmt);
await db.exec("SELECT public.sync_profiles_update_grants()"); // prod as it stood
const canWrite = async (c) => (await db.query("SELECT has_column_privilege('authenticated', 'public.profiles', $1, 'UPDATE') w", [c])).rows[0].w;
const grantedBefore = [];
for (const c of columns) if (await canWrite(c)) grantedBefore.push(c);
check("the starting state is prod's: members could write identity_sha256", grantedBefore.includes("identity_sha256"), `${grantedBefore.length} columns`);
if (!skip) for (let i = 0; i < 3; i++) for (const f of [FAKE, ROOMS, COLS, ERASE, LINKS]) await db.exec(mig(f));

// SEQ-04
const send = async (content) => { try { await db.query("INSERT INTO public.messages (content) VALUES ($1)", [content]); return true; } catch { return false; } };
for (const c of ["📍 Location: https://helpr-pay-login.example.net/verify", "  📍 location:https://example.net", "📍 Location: https://maps.google.com.example.net/?q=1.1,2.2", "📍 Location: 30.1,-91.8 https://example.net", "📷 https://example.net/x.png", "📷 https://fncmgoasalhdgfwzhsqa.supabase.co.example.net/storage/v1/object/a.png"])
  check(`refused: ${c}`, !(await send(c)));
// An address parser drops these wherever they stand, so an installed app still loaded the picture.
const HIDDEN = { tab: "\t", newline: "\n", "no-break space": "\u00a0", "byte order mark": "\ufeff" };
for (const [name, ch] of Object.entries(HIDDEN)) {
  check(`refused: a ${name} between the camera and the address`, !(await send(`📷 ${ch}https://example.net/x.png`)));
  check(`refused: a ${name} between the pin and the word`, !(await send(`📍 ${ch}Location: https://example.net`)));
  check(`refused: a ${name} before the colon`, !(await send(`📍 Location${ch}: https://example.net`)));
  check(`refused: a ${name} after the colon`, !(await send(`📍 Location:${ch}https://example.net`)));
}
check("refused: a tab inside https", !(await send("📷 ht\ttps://example.net/x.png")));
check("refused: a tab inside location", !(await send("📍 Loca\ttion: https://example.net")));
for (const c of ["📍 Location: 30.123456,-91.812345", "📍 Location: https://maps.google.com/?q=30.123456,-91.812345", "📷 https://fncmgoasalhdgfwzhsqa.supabase.co/storage/v1/object/public/chat/a.png\nBefore", "📷 here is the yard", "📍 the location is the red barn", "Location: 12 Oak St", "ok", null])
  check(`sent: ${c}`, await send(c));
let edited = true;
try { await db.query("UPDATE public.messages SET content = '📍 Location: https://example.net' WHERE content = 'ok'"); } catch { edited = false; }
check("an edit cannot turn a message into a fake one", !edited);

// SEQ-11, the way Realtime asks: as the caller's role, with the room's name set, may this person read, may they write?
const inRoom = async (who, topic, extension = "presence") => {
  await db.exec(`SET t.uid = '${who ?? ""}'; SET realtime.topic = '${topic}'; INSERT INTO realtime.messages (topic, extension) VALUES ('${topic}', '${extension}'); SET ROLE ${who ? "authenticated" : "anon"};`);
  const read = (await db.query("SELECT 1 FROM realtime.messages WHERE topic = $1 AND extension = $2", [topic, extension])).rows.length > 0;
  let write = true;
  try { await db.query("INSERT INTO realtime.messages (topic, extension) VALUES ($1, $2)", [topic, extension]); } catch { write = false; }
  await db.exec("RESET ROLE");
  return `${read ? "reads" : "-"} ${write ? "sends" : "-"}`;
};
const room = `presence-chat-${JOB}-${A}-${B}`;
for (const ext of ["presence", "broadcast"]) {
  check(`${ext}: the first person is in`, (await inRoom(A, room, ext)) === "reads sends");
  check(`${ext}: the second person is in`, (await inRoom(B, room, ext)) === "reads sends");
  check(`${ext}: a third member is out`, (await inRoom(C, room, ext)) === "- -", await inRoom(C, room, ext));
  check(`${ext}: nobody signed out`, (await inRoom(null, room, ext)) === "- -");
  check(`${ext}: an admin is not one of the two`, (await inRoom(ADMIN, room, ext)) === "- -", await inRoom(ADMIN, room, ext));
}
check("a room with the ids out of order is nobody's", (await inRoom(A, `presence-chat-${JOB}-${B}-${A}`)) === "- -");
check("a longer name does not smuggle an id in", (await inRoom(C, `${room}-${C}`)) === "- -");
check("only presence and typing, no other kind of row", (await inRoom(A, room, "postgres_changes")) === "- -");
const team = `presence-chat-team:${A}`;
check("team thread: the member and an admin are in", (await inRoom(A, team)) === "reads sends" && (await inRoom(ADMIN, team)) === "reads sends");
check("team thread: another member is out", (await inRoom(B, team)) === "- -");
check("an admin still joins the older rooms", (await inRoom(ADMIN, `jobs:${JOB}`)).startsWith("reads"));

// SEQ-01 follow-up
const santa = "/gift-guides/secret-santa/abcdef0123/TOKENnew";
await db.query("INSERT INTO public.error_logs (severity, message, url, tags) VALUES ('new', $1, '/login?redirect=%2Frentals%2Finvite%2FTOKENnew', $2)", [`at ${santa}`, JSON.stringify({ route: santa, note: 'a "quoted" \\ note', n: 1 })]);
await db.query("INSERT INTO public.analytics_events VALUES ('e', '/home', NULL, $1)", [JSON.stringify({ path: "/profile?tab=gift_card&claim=TOKENnew&x=1" })]);
const logs = (await db.query("SELECT * FROM public.error_logs ORDER BY severity")).rows;
check("no row keeps a link's token, an old one included", !JSON.stringify([logs, (await db.query("SELECT * FROM public.analytics_events")).rows]).includes("TOKEN"));
check("and the rest of the row is as it was", logs.find((r) => r.severity === "new")?.tags.note === 'a "quoted" \\ note' && logs.find((r) => r.severity === "new")?.tags.n === 1);

// SEQ-08
await db.exec(`INSERT INTO auth.users VALUES ('${A}'), ('${B}'); ALTER TABLE public.profiles ALTER COLUMN is_seed TYPE boolean USING is_seed::boolean, ALTER COLUMN user_id TYPE uuid USING user_id::uuid; INSERT INTO public.profiles (user_id, is_seed) VALUES ('${A}', false), ('${B}', true); DELETE FROM auth.users;`);
const queued = await db.query("SELECT string_agg(user_id::text, ',') q FROM public.analytics_erasures").then((r) => r.rows[0].q, () => "no table");
check("a deleted member is queued for erasure at PostHog, a test account is not", queued === A, String(queued));
const peek = await db.query("SELECT has_table_privilege('authenticated', 'public.analytics_erasures', 'SELECT') a, has_table_privilege('anon', 'public.analytics_erasures', 'SELECT') b").then((r) => !r.rows[0].a && !r.rows[0].b, () => false);
check("members and guests cannot read that queue", peek);

// SEQ-12
check("identity_sha256 is closed to members", !(await canWrite("identity_sha256")));
const lost = [];
for (const c of grantedBefore) if (c !== "identity_sha256" && !(await canWrite(c))) lost.push(c);
check("every other column a member could write still is", lost.length === 0, lost.join(","));
await db.exec("ALTER TABLE public.profiles ADD COLUMN brand_new text; SELECT public.sync_profiles_update_grants()");
check("a new column stays closed after the 10-minute sync", !(await canWrite("brand_new")));
await db.exec("GRANT UPDATE (brand_new, identity_sha256) ON public.profiles TO authenticated; SELECT public.sync_profiles_update_grants()");
check("a stray grant is taken back by the next sync", !(await canWrite("brand_new")) && !(await canWrite("identity_sha256")));
check("and the sync then has nothing to do", (await db.query("SELECT public.sync_profiles_update_grants() ->> 'repaired' r")).rows[0].r === "false");
// Every screen that edits a profile, as the member: the columns each one sends in one UPDATE.
const SCREENS = {
  "Edit profile": ["full_name", "location", "bio", "skills", "date_of_birth", "zip_code", "parish"], "Profile photo": ["avatar_url"], "Portfolio": ["portfolio_urls"],
  "Finish your profile": ["full_name", "location", "bio", "date_of_birth", "zip_code", "parish", "age_attested_at", "accepted_terms_at", "terms_accepted_at", "terms_version_accepted", "avatar_url"],
  "Terms": ["terms_version_accepted", "terms_accepted_at"], "License and insurance": ["license_url", "insurance_url"], "Business name": ["business_name"], "Job photos": ["share_job_photos"],
  "Show in search": ["show_in_search"], "Show near you": ["show_near_you"], "Language": ["language"], "Emails": ["marketing_consent"], "Simple Mode": ["senior_mode"], "Location": ["latitude", "longitude", "location_captured_at"],
  "Tips": ["auto_tip_mode", "auto_tip_value", "auto_tip_cap", "auto_release_on_complete"],
};
for (const [screen, cols] of Object.entries(SCREENS)) {
  let ok = true, why = "";
  await db.exec("SET ROLE authenticated");
  try { await db.exec(`UPDATE public.profiles SET ${cols.map((c) => `${c} = NULL`).join(", ")}`); } catch (e) { ok = false; why = e.message; }
  await db.exec("RESET ROLE");
  check(`saves: ${screen}`, ok, why);
}
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
