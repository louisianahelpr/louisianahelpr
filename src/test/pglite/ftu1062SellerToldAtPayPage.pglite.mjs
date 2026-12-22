#!/usr/bin/env node
/**
 * PGlite proof for FTU-1062: a Buy now tells the seller when the payment page opens, not when the button is tapped.
 *
 *   node src/test/pglite/ftu1062SellerToldAtPayPage.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/ftu1062SellerToldAtPayPage.pglite.mjs  # RED: the definitions before it
 *
 *   - Buy now, then backing out before the payment page: no notice to anybody, taken out by hand or by the sweep;
 *   - the payment page opens: the seller is told once, however many times the page opens;
 *   - backing out after that: the seller is told it is back on sale;
 *   - an accepted offer still tells both sides when it is accepted, and a missed one still gives a strike.
 *
 * Real: the four functions of the migration and its helper. Stubbed: notify (a row that keeps the line, as the real one
 * does through declutter_notice_ref), strikes, blocks, talks, swaps, reviews.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
const NEW_FILE = readdirSync(MIGDIR).find((f) => f.endsWith("_ftu1062_seller_told_when_payment_page_opens.sql"));
if (!NEW_FILE) throw new Error("the FTU-1062 migration is missing");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

/** The newest definition of public.<name> in migrations sorting before `before` (any dollar-quote tag). */
function definitionBefore(name, before) {
  let last = null;
  for (const f of readdirSync(MIGDIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = read(f);
    for (const m of sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))) {
      const rest = sql.slice(m.index);
      const tag = /\bAS\s+(\$\w*\$)/i.exec(rest);
      const end = rest.indexOf(tag[1], tag.index + tag[0].length);
      last = rest.slice(0, end + tag[1].length) + ";";
    }
  }
  if (!last) throw new Error(`no definition of ${name} before ${before}`);
  return last;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const SELLER = "c1062000-0000-4000-8000-000000000001";
const BUYER = "c1062000-0000-4000-8000-000000000002";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, is_seed boolean DEFAULT false);
INSERT INTO public.profiles VALUES ('${SELLER}', 'Sam S.'), ('${BUYER}', 'Ann B.');
CREATE TABLE public.test_accounts (user_id uuid);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text,
  status text DEFAULT 'live', updated_at timestamptz DEFAULT now(), is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text DEFAULT 'awaiting_payment', close_reason text,
  closed_at timestamptz, created_at timestamptz DEFAULT now(), stripe_checkout_session_id text, checkout_page_open_until timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, buyer_id uuid,
  seller_id uuid, status text DEFAULT 'in_cart', closed_at timestamptz, price_cents int, source text,
  offer_id uuid, swap_id uuid, checkout_by timestamptz, created_at timestamptz DEFAULT now(),
  reminded_24h_at timestamptz, reminded_2h_at timestamptz);
CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, item_id uuid,
  status text DEFAULT 'open', respond_by timestamptz DEFAULT now() + interval '48 hours', awaiting text, closed_at timestamptz,
  updated_at timestamptz DEFAULT now(), wanted_id uuid, amount_cents int DEFAULT 400, counter_count int DEFAULT 0,
  voided_by_line uuid, close_reason text, saver_offer_id uuid, auto_liker boolean NOT NULL DEFAULT false);
CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_swap_offers (id uuid, item_id uuid, offered_item_id uuid);
CREATE TABLE public.declutter_handover_talks (buyer_id uuid, seller_id uuid, opened_at timestamptz, closed_at timestamptz, expires_at timestamptz);
CREATE TABLE public.declutter_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, reason text, item_id uuid,
  cart_line_id uuid, why text, removed_at timestamptz);
CREATE TABLE public.notifications (user_id uuid, title text, message text, link text, declutter_ref uuid);
CREATE TABLE public.stub_defects (job text, ref text, err text);
CREATE FUNCTION public.declutter_notice_ref(l uuid) RETURNS void LANGUAGE sql AS $$ SELECT set_config('declutter.notice_ref', coalesce(l::text, ''), true) $$;
CREATE FUNCTION public.declutter_notice_about(l uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notifications VALUES (u, ti, m, l, nullif(current_setting('declutter.notice_ref', true), '')::uuid) $$;
CREATE FUNCTION public.declutter_notify_strict(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ SELECT public.declutter_notify(u, ty, ti, m, l, oth) $$;
CREATE FUNCTION public.declutter_give_strike(u uuid, s text, r text, i uuid, why text, line uuid DEFAULT NULL) RETURNS integer LANGUAGE sql
  AS $$ INSERT INTO public.declutter_strikes (user_id, reason, item_id, cart_line_id, why) VALUES (u, r, i, line, why); SELECT 1 $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.seed_hidden_for(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_buyer_fee_cents(p integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_free_hold_charge_words(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT ''::text $$;
CREATE FUNCTION public.continue_day_label(d date, t time) RETURNS text LANGUAGE sql AS $$ SELECT d::text $$;
CREATE FUNCTION public.declutter_hold_length(p integer, s text) RETURNS interval LANGUAGE sql
  AS $$ SELECT CASE WHEN s = 'buy' AND p > 0 THEN interval '30 minutes' ELSE interval '24 hours' END $$;
CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.log_cron_defect(j text, r text, e text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.stub_defects VALUES (j, r, e) $$;
CREATE FUNCTION public.declutter_pair_talking(b uuid, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_pair_needs_talk(b uuid, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_end_swap(s uuid, u uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_end_line_across_block(l uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_review_reminders() RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_reopen_voided_offers(l uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.member_display_name(n text, x text DEFAULT 'A neighbor') RETURNS text LANGUAGE sql AS $$ SELECT coalesce(nullif(btrim(n), ''), x) $$;
CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_price_text(c integer) RETURNS text LANGUAGE sql AS $$ SELECT '$' || (c / 100)::text $$;
`);
if (skip) {
  for (const f of ["declutter_take_item", "declutter_attach_checkout_session", "declutter_deadline_sweep", "declutter_remove_cart_item"])
    await db.exec(definitionBefore(f, NEW_FILE));
} else {
  for (let i = 0; i < 3; i++) await db.exec(read(NEW_FILE));
  check("the migration applies three times", true);
}

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const take = async (title, source = "buy", cents = 4000) => {
  const item = (await q(`INSERT INTO public.declutter_items (seller_id, title) VALUES ($1, $2) RETURNING id`, [SELLER, title]))[0].id;
  const line = (await q(`SELECT public.declutter_take_item($1, $2, $3, $4, NULL) AS id`, [item, BUYER, cents, source]))[0].id;
  return { item, line, title };
};
const order = async (t, session) => {
  const id = (await q(`INSERT INTO public.declutter_orders DEFAULT VALUES RETURNING id`))[0].id;
  await q(`UPDATE public.declutter_cart_items SET order_id = $1 WHERE id = $2`, [id, t.line]);
  await q(`SELECT public.declutter_attach_checkout_session($1, $2)`, [id, session]);
  return id;
};
const told = async (user, t) => (await q(`SELECT title, message, link, declutter_ref FROM public.notifications WHERE user_id = $1 AND message LIKE '%"' || $2 || '"%'`, [user, t.title]));
const list = (r) => JSON.stringify(r.map((x) => x.title));
const status = async (t) => (await q(`SELECT status FROM public.declutter_items WHERE id = $1`, [t.item]))[0].status;
const remove = async (t) => {
  await q(`SELECT set_config('test.uid', $1, false)`, [BUYER]);
  await q(`UPDATE public.declutter_orders SET checkout_page_open_until = now() - interval '1 minute' WHERE id = (SELECT order_id FROM public.declutter_cart_items WHERE id = $1)`, [t.line]);
  await q(`SELECT public.declutter_remove_cart_item($1)`, [t.line]);
  await q(`SELECT set_config('test.uid', '', false)`);
};
const runOut = async (t) => {
  await q(`UPDATE public.declutter_cart_items SET checkout_by = now() - interval '2 hours' WHERE id = $1`, [t.line]);
  await q(`UPDATE public.declutter_orders SET created_at = now() - interval '3 hours', checkout_page_open_until = now() - interval '2 hours' WHERE id = (SELECT order_id FROM public.declutter_cart_items WHERE id = $1)`, [t.line]);
  await q(`SELECT public.declutter_deadline_sweep()`);
};

const lamp = await take("Lamp");
check("a Buy now tap tells nobody", (await told(SELLER, lamp)).length === 0 && (await told(BUYER, lamp)).length === 0, `${list(await told(SELLER, lamp))} ${list(await told(BUYER, lamp))}`);
check("and still holds the item", (await status(lamp)) === "reserved");
await remove(lamp);
check("taking it out before the payment page tells the seller nothing", (await told(SELLER, lamp)).length === 0, list(await told(SELLER, lamp)));
check("and puts it back on sale", (await status(lamp)) === "live");

const rug = await take("Rug");
await runOut(rug);
check("letting it run out before the payment page tells the seller nothing", (await told(SELLER, rug)).length === 0, list(await told(SELLER, rug)));
check("and puts it back on sale with no strike", (await status(rug)) === "live" && (await q(`SELECT 1 FROM public.declutter_strikes WHERE cart_line_id = $1`, [rug.line])).length === 0);

const vase = await take("Vase");
const vaseOrder = await order(vase, "cs_test_vase1");
let t = await told(SELLER, vase);
check("the payment page opening tells the seller once, with the buyer's name and price",
  t.length === 1 && t[0].title === "Someone's buying your item" && /^Ann B\. is checking out "Vase" for \$40\./.test(t[0].message) && t[0].declutter_ref === vase.line, JSON.stringify(t));
await q(`SELECT public.declutter_attach_checkout_session($1, 'cs_test_vase1')`, [vaseOrder]);
await order(vase, "cs_test_vase2");
check("the same page or a new one for the same item says nothing more", (await told(SELLER, vase)).length === 1, list(await told(SELLER, vase)));
await remove(vase);
check("backing out after that tells the seller it is back on sale", (await told(SELLER, vase)).some((n) => n.title === "Back on sale"), list(await told(SELLER, vase)));

const chair = await take("Chair");
await order(chair, "cs_test_chair");
await runOut(chair);
check("a payment page left unpaid tells the seller it is back up for sale", (await told(SELLER, chair)).length === 2 && (await status(chair)) === "live", list(await told(SELLER, chair)));

const desk = await take("Desk", "offer");
check("an accepted offer still tells both sides at once", (await told(SELLER, desk)).length === 1 && (await told(BUYER, desk)).length === 1, `${list(await told(SELLER, desk))} ${list(await told(BUYER, desk))}`);
await order(desk, "cs_test_desk");
check("and its payment page tells the seller nothing more", (await told(SELLER, desk)).length === 1, list(await told(SELLER, desk)));
await runOut(desk);
check("a missed one still tells the seller and gives a strike",
  (await told(SELLER, desk)).length === 2 && (await q(`SELECT 1 FROM public.declutter_strikes WHERE cart_line_id = $1`, [desk.line])).length === 1, list(await told(SELLER, desk)));
check("no run filed a defect", (await q(`SELECT * FROM public.stub_defects`)).length === 0, JSON.stringify(await q(`SELECT * FROM public.stub_defects`)));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
