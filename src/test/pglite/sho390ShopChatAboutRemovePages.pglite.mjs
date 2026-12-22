#!/usr/bin/env node
/**
 * PGlite proof for 20261221210820_sho390_sho391_sho400_shop_chat_about_remove_pages.sql.
 *
 * SHO-390: a message carries the order or request it is about, only when that belongs to the chat; the notice names it.
 * SHO-391: an admin reads the messages around a reported one and takes it down; the words are gone for both sides.
 * SHO-400: a side with more chats than one page holds gets the rest on the next page, and the summary counts them all.
 *
 *   node src/test/pglite/sho390ShopChatAboutRemovePages.pglite.mjs                    # ALL OK (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sho390ShopChatAboutRemovePages.pglite.mjs # RED (the old bodies)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261221210820_sho390_sho391_sho400_shop_chat_about_remove_pages.sql`, "utf8");
function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  return `${s.slice(at, s.indexOf(tag[1], bodyStart) + tag[1].length)};`;
}
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), BUYER = U(2), OTHER = U(3), ADMIN = U(4), OWNER2 = U(5);
const SHOP = U(10), SHOP2 = U(11), ORDER = U(30), OTHER_ORDER = U(31), REQUEST = U(40), REPORT = U(50);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TABLE auth.users (id uuid PRIMARY KEY);
  CREATE FUNCTION public.feature_enabled_for(p text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
  CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${ADMIN}' $$;
  CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_names_hidden(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE FUNCTION public.shop_state_ok_for(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid NOT NULL, name text NOT NULL, is_seed boolean DEFAULT false);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, seller_id uuid, status text, ready_date date);
  CREATE TABLE public.shop_order_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, title text, quantity smallint, created_at timestamptz DEFAULT now());
  CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, description text, wanted_date date, status text);
  CREATE TABLE public.shop_talks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid NOT NULL, buyer_id uuid NOT NULL,
    buyer_notified_at timestamptz, shop_notified_at timestamptz, buyer_read_at timestamptz, shop_read_at timestamptz);
  CREATE TABLE public.shop_talk_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), talk_id uuid NOT NULL REFERENCES public.shop_talks(id),
    sender_id uuid, sender_side text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
  CREATE TABLE public.reports (id uuid PRIMARY KEY, reported_type text, reported_id uuid, status text);
  CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
  CREATE TABLE public.notes (user_id uuid, title text, message text);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notes VALUES (p_user, p_title, p_message) $$;
`);
const OLD = "20261217022619_shops_talk_open_order_while_off.sql";
await db.exec([
  cutFn("20261105185006_shops_talk.sql", "shop_talk_side"),
  ...["shop_talk_has_open_order", "shops_talk_view", "shops_send_talk_message", "shops_my_talks"].map((f) => cutFn(OLD, f)),
].join("\n"));
await db.exec(`
  INSERT INTO public.profiles VALUES ('${OWNER}', 'Ruth Owner'), ('${BUYER}', 'Ann Buyer'), ('${OTHER}', 'Rae Other');
  INSERT INTO auth.users VALUES ('${ADMIN}');
  INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Ruth''s Bakery'), ('${SHOP2}', '${OWNER2}', 'Second Shop');
  INSERT INTO public.shop_orders VALUES ('${ORDER}', '${SHOP}', '${BUYER}', '${OWNER}', 'accepted', '2026-12-25'),
    ('${OTHER_ORDER}', '${SHOP}', '${OTHER}', '${OWNER}', 'accepted', '2026-12-26');
  INSERT INTO public.shop_order_lines (order_id, title, quantity) VALUES ('${ORDER}', 'Lemon pie', 2), ('${OTHER_ORDER}', 'Secret cake', 1);
  INSERT INTO public.shop_custom_requests VALUES ('${REQUEST}', '${SHOP}', '${BUYER}', 'A three tier cake with blue flowers and a name written on the top in white icing', '2027-01-02', 'requested');
  INSERT INTO public.shop_talks (id, shop_id, buyer_id) VALUES ('${U(100)}', '${SHOP}', '${BUYER}');
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);

let bad = 0;
const ok = (name, pass, got) => { if (!pass) bad++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${pass ? "" : ` got ${got}`}`); };
async function as(uid, sql) {
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  try { return { v: Object.values((await db.query(sql)).rows[0] ?? {})[0] }; } catch (e) { return { err: e.message }; }
}
const T = U(100);
const send = (uid, body, o = "NULL", r = "NULL") => as(uid, `SELECT public.shops_send_talk_message('${T}', '${body}', ${o}, ${r})`);
const old = await as(BUYER, `SELECT public.shops_send_talk_message('${T}', 'two inputs still work')`);
ok("an older app's two-input send still works", !!old.v, old.err);
await db.exec("UPDATE public.shop_talks SET shop_notified_at = NULL");
const a = await send(BUYER, "can it have less sugar?", `'${ORDER}'`);
const notes = (await db.query("SELECT message FROM public.notes")).rows.map((r) => r.message);
ok("the notice names the item", notes.includes("A shopper sent Ruth's Bakery a message about Lemon pie."), JSON.stringify(notes));
const view = await as(OWNER, `SELECT public.shops_talk_view('${T}')`);
ok("the message says what it is about", view.v?.messages?.[1]?.about === "Lemon pie", JSON.stringify(view));
const b = await send(BUYER, "another buyer order", `'${OTHER_ORDER}'`);
const kept = (await db.query("SELECT about_order_id FROM public.shop_talk_messages WHERE body = 'another buyer order'").catch(() => ({ rows: [{ about_order_id: "none" }] }))).rows[0];
ok("someone else's order is never attached", !!b.v && kept?.about_order_id === null, JSON.stringify([b, kept]));
const ctx = await as(BUYER, `SELECT public.shops_talk_context('${T}', '${ORDER}')`);
ok("the pinned line's facts", ctx.v?.title === "Lemon pie" && ctx.v?.quantity === 2 && ctx.v?.ready_date === "2026-12-25", JSON.stringify(ctx));
const leak = await as(BUYER, `SELECT public.shops_talk_context('${T}', '${OTHER_ORDER}')`);
ok("another buyer's order reads as nothing", !leak.err && leak.v === null, JSON.stringify(leak));
const stranger = await as(OTHER, `SELECT public.shops_talk_context('${T}', '${ORDER}')`);
ok("a stranger is refused", /talk_not_found/.test(stranger.err ?? ""), JSON.stringify(stranger));
await db.exec("UPDATE public.shop_talks SET buyer_notified_at = NULL; DELETE FROM public.notes");
await send(OWNER, "yes I can", "NULL", `'${REQUEST}'`);
const rn = (await db.query("SELECT message FROM public.notes")).rows[0]?.message;
ok("a request's notice keeps the buyer's words out", rn === "Ruth's Bakery sent you a message about a custom request.", rn);

const MSG = a.v;
const no = await as(ADMIN, `SELECT public.shops_admin_talk_context('${MSG}')`);
ok("an unreported message is not readable by an admin", /message_not_reported/.test(no.err ?? ""), JSON.stringify(no));
if (MSG) await db.exec(`INSERT INTO public.reports VALUES ('${REPORT}', 'shop_talk_message', '${MSG}', 'pending')`);
const around = await as(ADMIN, `SELECT public.shops_admin_talk_context('${MSG}')`);
ok("the messages around it, sides only", around.v?.length === 4 && around.v[1].reported === true && !JSON.stringify(around.v).includes(BUYER), JSON.stringify(around));
const member = await as(BUYER, `SELECT public.shops_admin_remove_talk_message('${MSG}', '${REPORT}')`);
ok("a member cannot remove", /not_admin/.test(member.err ?? ""), JSON.stringify(member));
const wrong = await as(ADMIN, `SELECT public.shops_admin_remove_talk_message('${b.v}', '${REPORT}')`);
ok("only the reported message", /message_not_reported/.test(wrong.err ?? ""), JSON.stringify(wrong));
const gone = await as(ADMIN, `SELECT public.shops_admin_remove_talk_message('${MSG}', '${REPORT}')`);
const after = await as(OWNER, `SELECT public.shops_talk_view('${T}')`);
const m = after.v?.messages?.find((x) => x.id === MSG);
ok("removed for both sides, and logged", gone.v === true && m?.removed === true && m?.body === "Removed by Louisiana Helpr"
  && (await db.query("SELECT count(*)::int n FROM public.admin_audit_log")).rows[0].n === 1, JSON.stringify([gone, m]));
const again = await as(ADMIN, `SELECT public.shops_admin_remove_talk_message('${MSG}', '${REPORT}')`);
ok("removing twice is a no-op", again.v === false, JSON.stringify(again));

// 400: 60 shoppers wrote to SHOP2 (two share one time), and its owner is a shopper in one other chat.
await db.exec(`
  INSERT INTO public.shop_talks (id, shop_id, buyer_id) SELECT ('00000000-0000-4000-8000-' || lpad((1000 + g)::text, 12, '0'))::uuid, '${SHOP2}',
    ('00000000-0000-4000-9000-' || lpad(g::text, 12, '0'))::uuid FROM generate_series(1, 60) g;
  INSERT INTO public.shop_talk_messages (talk_id, sender_side, body, created_at)
    SELECT id, 'buyer', 'hi', timestamptz '2026-12-01' + (right(id::text, 3)::int / 2) * interval '1 minute' FROM public.shop_talks WHERE shop_id = '${SHOP2}';
  INSERT INTO public.shop_talks (id, shop_id, buyer_id) VALUES ('${U(2000)}', '${SHOP}', '${OWNER2}');
  INSERT INTO public.shop_talk_messages (talk_id, sender_side, body) VALUES ('${U(2000)}', 'buyer', 'my own question');
`);
const p1 = (await as(OWNER2, "SELECT public.shops_my_talks(p_side => 'shop')")).v ?? [];
const last = p1[p1.length - 1];
const p2 = last ? (await as(OWNER2, `SELECT public.shops_my_talks('${last.last_at}', '${last.talk_id}', 'shop')`)).v ?? [] : [];
ok("two pages hold all 60 chats once", p1.length === 50 && p2.length === 10 && new Set([...p1, ...p2].map((r) => r.talk_id)).size === 60, `${p1.length}+${p2.length}`);
ok("one side only", p1.every((r) => r.side === "shop") && p1.length > 0, "a buyer row");
const both = (await as(OWNER2, "SELECT public.shops_my_talks()")).v ?? [];
ok("no inputs is the old list", both.length === 50 && both[0]?.side === "buyer", both.length);
const sum = (await as(OWNER2, "SELECT public.shops_my_talks_summary()")).v;
ok("the count has no ceiling", JSON.stringify(sum && [sum.total, sum.unread, sum.shop_total, sum.shop_unread]) === "[61,60,60,60]", JSON.stringify(sum));
const grants = (await db.query(`SELECT p.proname FROM pg_proc p WHERE p.proname IN ('shop_talk_about') AND has_function_privilege('authenticated', p.oid, 'EXECUTE')`)).rows;
ok("the helper is not callable from a phone", grants.length === 0 && process.env.NEW_MIGRATION !== "skip", JSON.stringify(grants));
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
