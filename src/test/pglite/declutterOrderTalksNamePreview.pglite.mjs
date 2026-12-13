#!/usr/bin/env node
/**
 * PGlite proof for <ts>_declutter_order_talks_name_and_preview (owner 2026-12-12, DEC-490): declutter_my_order_talks()
 * also returns `other_name` (the OTHER side's member_display_name, "Eli H."; NULL once they deleted their account),
 * hidden as "The seller" / "The buyer" across a block or a ban (declutter_names_hidden, via declutter_talk_who),
 * `last_text` (the last message's first 60 characters, whitespace folded) and `last_photo` (a photo message), still for
 * the caller's own orders only, still with no person's id and never the full name.
 *
 *   node src/test/pglite/declutterOrderTalksNamePreview.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterOrderTalksNamePreview.pglite.mjs  # RED (previous body)
 *
 * World: the columns the function reads, cut down. Stubbed, and said so: auth.uid() from a setting,
 * declutter_order_talk_until = now() + 1 day, are_users_blocked = false. declutter_order_side, member_display_name,
 * declutter_names_hidden and declutter_talk_who are read from their newest migration files.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = readdirSync(MIG_DIR).find((f) => f.endsWith("_declutter_order_talks_name_and_preview.sql"));
if (!THIS) throw new Error("migration not found");
const PREV = readFileSync(MIG_DIR + "20261124192812_declutter_order_talks_unread_stage.sql", "utf8");
const prevBody = PREV.slice(PREV.indexOf("CREATE OR REPLACE FUNCTION public.declutter_my_order_talks()"));
/** The newest CREATE OR REPLACE FUNCTION public.<name>( in the migrations, any dollar tag, cut at its closing tag. */
function newestFn(name) {
  const head = `CREATE OR REPLACE FUNCTION public.${name}(`;
  const file = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql") && f !== THIS && readFileSync(MIG_DIR + f, "utf8").includes(head)).sort().pop();
  const src = readFileSync(MIG_DIR + file, "utf8");
  const s0 = src.lastIndexOf(head);
  const tag = src.slice(s0).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = src.indexOf(`\nAS ${tag}`, s0) + tag.length + 4;
  return src.slice(s0, src.indexOf(`${tag};`, open) + tag.length + 1);
}

const db = new PGlite();
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("PASS", m); } else { fail++; console.log("FAIL", m); } };
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text, auto_suspended_until timestamptz);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text NOT NULL);
CREATE TABLE public.declutter_order_talks (id uuid PRIMARY KEY, order_id uuid UNIQUE, buyer_read_at timestamptz, seller_read_at timestamptz);
CREATE TABLE public.declutter_order_talk_messages (id uuid PRIMARY KEY, talk_id uuid, sender_side text, sender_id uuid, body text, created_at timestamptz, photo_path text);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY, order_id uuid, item_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY, item_id uuid, storage_path text, position int);
CREATE FUNCTION public.declutter_order_talk_until(uuid) RETURNS timestamptz LANGUAGE sql AS $$ SELECT now() + interval '1 day' $$;
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
`);
await db.exec(newestFn("declutter_order_side"));
await db.exec(newestFn("member_display_name"));
await db.exec(newestFn("declutter_names_hidden"));
await db.exec(newestFn("declutter_talk_who"));
await db.exec(prevBody);
const migration = readFileSync(MIG_DIR + THIS, "utf8");
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(migration);

const B = "00000000-0000-0000-0000-0000000000b1", S = "00000000-0000-0000-0000-0000000000a1", X = "00000000-0000-0000-0000-0000000000c1";
const O1 = "10000000-0000-0000-0000-000000000001", O2 = "10000000-0000-0000-0000-000000000002", O3 = "10000000-0000-0000-0000-000000000003", O4 = "10000000-0000-0000-0000-000000000004";
const LONG = "Can you meet at the church lot on Saturday morning around nine, or is later better for you?";
await db.exec(`
INSERT INTO public.profiles (user_id, full_name) VALUES ('${B}','Eli   Hebert Jr.'), ('${S}','Marie Claire Landry'), ('${X}','  ');
INSERT INTO public.declutter_orders VALUES ('${O1}','${B}','${S}','paid'), ('${O2}','${B}','${S}','handed_over'), ('${O3}','${X}','${S}','paid'), ('${O4}',NULL,'${S}','refunded');
INSERT INTO public.declutter_order_talks VALUES
  ('20000000-0000-0000-0000-000000000001','${O1}', NULL, NULL),
  ('20000000-0000-0000-0000-000000000002','${O2}', NULL, NULL),
  ('20000000-0000-0000-0000-000000000003','${O3}', NULL, NULL),
  ('20000000-0000-0000-0000-000000000004','${O4}', NULL, NULL);
INSERT INTO public.declutter_order_talk_messages VALUES
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','buyer','${B}','${LONG}', now() - interval '10 minutes', NULL),
  ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','seller','${S}','', now() - interval '1 day', '${S}/declutter/talk/20000000-0000-0000-0000-000000000002/a.jpg'),
  ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003','buyer','${X}', E'On\\n\\n my   way', now(), NULL),
  ('30000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000004','seller','${S}','Refund sent', now() - interval '2 days', NULL);
`);
async function asUser(uid) {
  await db.exec(`SELECT set_config('t.uid', '${uid}', false)`);
  const r = await db.query("SELECT public.declutter_my_order_talks() AS j");
  return r.rows[0].j;
}
const seller = await asUser(S);
const sRow = (o) => seller.find((r) => r.order_id === o);
ok(seller.length === 4, "the seller sees their four order chats");
ok(sRow(O1)?.other_name === "Eli H.", `seller: the buyer's name is first name + last initial, suffix skipped (${sRow(O1)?.other_name})`);
ok(sRow(O1)?.last_text === LONG.slice(0, 60) && sRow(O1)?.last_text.length === 60, "a long last message is cut to its first 60 characters");
ok(sRow(O1)?.last_photo === false, "a text message is not a photo");
ok(sRow(O2)?.last_text === null && sRow(O2)?.last_photo === true, "a photo message has no words and last_photo true");
ok(sRow(O3)?.other_name === "The buyer", "a buyer with no name on their profile reads 'The buyer'");
ok(sRow(O3)?.last_text === "On my way", `whitespace in the preview is folded to one space (${JSON.stringify(sRow(O3)?.last_text)})`);
ok(sRow(O4)?.other_name === null, "a buyer who deleted their account (buyer_id NULL) has no name: the app says Former member");
const buyer = await asUser(B);
const bRow = (o) => buyer.find((r) => r.order_id === o);
ok(buyer.length === 2 && !bRow(O3) && !bRow(O4), "the buyer sees only their own two orders, never another buyer's");
ok(bRow(O1)?.other_name === "Marie L.", `buyer: the seller's name is first name + last initial (${bRow(O1)?.other_name})`);
ok(bRow(O1)?.last_mine === true && bRow(O1)?.stage === "paid" && bRow(O2)?.unread === true, "the earlier columns are unchanged");
// Money/authz review: a block either way, or a ban on either side, hides the name (as every Declutter card and notice).
await db.exec(`INSERT INTO public.user_blocks VALUES ('${S}','${B}')`);
ok((await asUser(B)).find((r) => r.order_id === O1)?.other_name === "The seller", "blocked: the buyer reads 'The seller', never the name");
ok((await asUser(S)).find((r) => r.order_id === O1)?.other_name === "The buyer", "blocker: the seller reads 'The buyer', never the name");
await db.exec(`DELETE FROM public.user_blocks; UPDATE public.profiles SET ban_status = 'banned' WHERE user_id = '${S}'`);
ok((await asUser(B)).find((r) => r.order_id === O1)?.other_name === "The seller", "a banned seller's name is hidden");
await db.exec(`UPDATE public.profiles SET ban_status = 'temp_banned', auto_suspended_until = now() - interval '1 day' WHERE user_id = '${S}'`);
ok((await asUser(B)).find((r) => r.order_id === O1)?.other_name === "Marie L.", "an ended suspension shows the name again");
const stranger = await asUser("00000000-0000-0000-0000-0000000000ff");
ok(Array.isArray(stranger) && stranger.length === 0, "a stranger sees none");
const text = JSON.stringify([...seller, ...buyer]);
ok(!text.includes(B) && !text.includes(X) && !text.includes(S) && !text.includes("Hebert") && !text.includes("Landry"),
  "no person's id and never a full name in the rows");
ok(!text.includes("declutter/talk/"), "a photo message's storage path is never returned");
const acl = (await db.query("SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_my_order_talks'")).rows[0].a;
ok(!/anon=/.test(acl) && !/(^|[{,])=X/.test(acl) && /authenticated=X/.test(acl), `grants: authenticated only (${acl})`);
console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
