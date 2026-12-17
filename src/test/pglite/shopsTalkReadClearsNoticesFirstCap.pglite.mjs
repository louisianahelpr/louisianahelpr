#!/usr/bin/env node
/**
 * PGlite proof for 20261216121400_shops_talk_read_clears_notices_and_first_message_cap.sql (deep audit Shops 12-03).
 *
 * SHO-387: shops_mark_talk_read marks the caller's unread notices for THAT chat read (?talk=<id> and &talk=<id>),
 * never another chat's, never another member's, never a Declutter ?order_talk= row.
 * SHO-397: the shop's first message tells the buyer '<Shop> sent you a message.', never 'answered you'.
 * SHO-402: a member's first message is refused (message_rate_limited) once they started 20 unanswered chats in 24 h;
 * a later message in a started chat, and a chat the shop answered, are not counted.
 *
 *   node src/test/pglite/shopsTalkReadClearsNoticesFirstCap.pglite.mjs                    # ALL OK (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsTalkReadClearsNoticesFirstCap.pglite.mjs # RED (the old bodies)
 *
 * World: cut-down prod-shaped tables; the two functions are first created VERBATIM from their newest CREATE before
 * this file (cutFn), so NEW_MIGRATION=skip runs the shipped bodies. Real: shop_talk_side. Stubs: require_feature,
 * is_caller_banned, are_users_blocked, shop_state_ok_for (true), declutter_notify (one bell row).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261216121400_shops_talk_read_clears_notices_and_first_message_cap.sql`, "utf8");

function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), OTHER = U(2), OWNER = U(3), SHOP = U(10), TALK = U(20), TALK2 = U(21);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE FUNCTION public.shop_state_ok_for(p_shop uuid, p_viewer uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid NOT NULL, name text NOT NULL, hidden_at timestamptz);
  CREATE TABLE public.shop_talks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid NOT NULL REFERENCES public.shops(id),
    buyer_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), buyer_notified_at timestamptz,
    shop_notified_at timestamptz, buyer_read_at timestamptz, shop_read_at timestamptz, CONSTRAINT shop_talks_one_per_pair UNIQUE (shop_id, buyer_id));
  CREATE TABLE public.shop_talk_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), talk_id uuid NOT NULL REFERENCES public.shop_talks(id),
    sender_id uuid, sender_side text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, title text NOT NULL,
    message text NOT NULL, type text NOT NULL DEFAULT 'info', link text, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, title, message, type, link)
      VALUES (p_user, p_title, p_message, 'shops_messages', p_link) $$;
`);
await db.exec([
  cutFn("20261105185006_shops_talk.sql", "shop_talk_side"),
  cutFn("20261105185006_shops_talk.sql", "shops_mark_talk_read"),
  cutFn("20261203154420_shops_talk_test_accounts_and_read_aware_notices.sql", "shops_send_talk_message"),
].join("\n"));
await db.exec(`
  INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Mae''s Bakery', NULL);
  INSERT INTO public.shop_talks (id, shop_id, buyer_id) VALUES ('${TALK}', '${SHOP}', '${BUYER}');
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);

let failed = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`OK   ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
const as = async (uid, sql, params = []) => {
  await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false)`);
  try { return { rows: (await db.query(sql, params)).rows, err: null }; } catch (e) { return { rows: [], err: e.message }; }
  finally { await db.exec(`SELECT set_config('test.uid', '', false)`); }
};
const send = (uid, talk, body) => as(uid, `SELECT public.shops_send_talk_message($1, $2) AS id`, [talk, body]);

// SHO-397: the shop writes first.
await send(OWNER, TALK, "Your pralines are ready");
const first = (await db.query(`SELECT title, message, link FROM public.notifications WHERE user_id = $1`, [BUYER])).rows;
ok("SHO-397 the shop's first message notifies the buyer once", first.length === 1, JSON.stringify(first));
ok("SHO-397 it says 'sent you a message', never 'answered you'", first[0]?.message === "Mae's Bakery sent you a message.", first[0]?.message);

// SHO-387: reading the chat marks its notices read; others stay.
await db.exec(`
  INSERT INTO public.notifications (user_id, title, message, link) VALUES
    ('${BUYER}', 'Reminder', 'Unread', '/messages?section=shops&talk=${TALK}'),
    ('${BUYER}', 'Other chat', 'x', '/shops/${SHOP}?talk=${TALK2}'),
    ('${BUYER}', 'Order chat', 'x', '/declutter?order_talk=${TALK}'),
    ('${OTHER}', 'Not mine', 'x', '/shops/${SHOP}?talk=${TALK}');
`);
const r = await as(BUYER, `SELECT public.shops_mark_talk_read($1)`, [TALK]);
ok("SHO-387 mark read runs", !r.err, r.err ?? "");
const unread = async (uid) => (await db.query(`SELECT title FROM public.notifications WHERE user_id = $1 AND NOT read ORDER BY title`, [uid])).rows.map((x) => x.title);
const left = await unread(BUYER);
ok("SHO-387 the chat's own notices (?talk= and &talk=) are read", !left.includes("New message from a shop") && !left.includes("Reminder"), JSON.stringify(left));
ok("SHO-387 another chat's and a Declutter order chat's notices stay unread", left.includes("Other chat") && left.includes("Order chat"), JSON.stringify(left));
ok("SHO-387 another member's notice stays unread", (await unread(OTHER)).length === 1);

// SHO-402: 20 unanswered first messages in 24 h, then the 21st first message is refused.
for (let i = 0; i < 20; i++) {
  const shop = U(100 + i), talk = U(200 + i);
  await db.exec(`INSERT INTO public.shops VALUES ('${shop}', '${U(300 + i)}', 'Shop ${i}', NULL);
    INSERT INTO public.shop_talks (id, shop_id, buyer_id) VALUES ('${talk}', '${shop}', '${OTHER}');`);
  const s = await send(OTHER, talk, `Hello shop ${i}`);
  if (s.err) { ok(`SHO-402 first message ${i + 1} of 20 goes`, false, s.err); break; }
}
await db.exec(`INSERT INTO public.shops VALUES ('${U(150)}', '${U(350)}', 'Shop 21', NULL);
  INSERT INTO public.shop_talks (id, shop_id, buyer_id) VALUES ('${U(250)}', '${U(150)}', '${OTHER}');`);
const over = await send(OTHER, U(250), "Hello shop 21");
ok("SHO-402 the 21st unanswered first message in 24 h is refused", /message_rate_limited/.test(over.err ?? ""), over.err ?? "sent");
const later = await send(OTHER, U(200), "One more thing");
ok("SHO-402 a later message in a started chat still sends", !later.err, later.err ?? "");
await as(U(300), `SELECT public.shops_send_talk_message($1, 'Hi back') AS id`, [U(200)]);
const afterAnswer = await send(OTHER, U(250), "Hello shop 21");
ok("SHO-402 once a shop answers one of them, the next first message goes", !afterAnswer.err, afterAnswer.err ?? "");
await db.exec(`UPDATE public.shop_talk_messages SET created_at = now() - interval '25 hours' WHERE sender_id = '${OTHER}'`);
await db.exec(`INSERT INTO public.shops VALUES ('${U(151)}', '${U(351)}', 'Shop 22', NULL);
  INSERT INTO public.shop_talks (id, shop_id, buyer_id) VALUES ('${U(251)}', '${U(151)}', '${OTHER}');`);
const nextDay = await send(OTHER, U(251), "Hello shop 22");
ok("SHO-402 chats started over 24 h ago are not counted", !nextDay.err, nextDay.err ?? "");

console.log(failed ? `\n${failed} FAILED` : "\nALL OK");
process.exit(failed ? 1 : 0);
