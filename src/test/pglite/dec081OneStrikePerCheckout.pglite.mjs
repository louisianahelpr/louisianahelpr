#!/usr/bin/env node
/**
 * PGlite proof for DEC-081 (owner 2026-12-15 Q3 "A"): a missed checkout is ONE strike, never one per item.
 * 20261215194349_dec081_one_strike_per_missed_checkout.sql applied 3x for replay-safety.
 *
 *   node src/test/pglite/dec081OneStrikePerCheckout.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/dec081OneStrikePerCheckout.pglite.mjs  # RED: the sweep before it
 *
 *   - a 3-item bundle (three accepted-offer lines, one seller, one deadline) missed gives the buyer ONE strike that
 *     names the 2 other items; all three go back up for sale and the two others are told they add no strike;
 *   - the same buyer's line from ANOTHER seller in the same run is its own checkout: its own strike;
 *   - a line retried in a later run whose checkout already gave a strike (an error the first time) adds none;
 *   - the run counts the lines that added no strike (same_checkout_without_strike).
 *
 * Real: declutter_deadline_sweep (this migration's, or the one before), declutter_reopen_voided_offers.
 * Stubbed: notify (writes a row), give_strike (writes a declutter_strikes row), member/seller-out and the talk,
 * block, swap and review helpers. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
const NEW_FILE = readdirSync(MIGDIR).find((f) => f.endsWith("_dec081_one_strike_per_missed_checkout.sql"));
if (!NEW_FILE) throw new Error("the DEC-081 migration is missing");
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

const SELLER = "c0810000-0000-4000-8000-000000000001";
const SELLER2 = "c0810000-0000-4000-8000-000000000002";
const BUYER = "c0810000-0000-4000-8000-000000000003";
const RETRY = "c0810000-0000-4000-8000-000000000004";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, is_seed boolean DEFAULT false);
CREATE TABLE public.test_accounts (user_id uuid);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text,
  status text DEFAULT 'reserved', updated_at timestamptz DEFAULT now(), is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, close_reason text, closed_at timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, buyer_id uuid,
  seller_id uuid, status text DEFAULT 'in_cart', closed_at timestamptz, price_cents int DEFAULT 500, source text DEFAULT 'offer',
  offer_id uuid, swap_id uuid, checkout_by timestamptz, created_at timestamptz DEFAULT now() - interval '2 days',
  reminded_24h_at timestamptz, reminded_2h_at timestamptz);
CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, item_id uuid,
  status text DEFAULT 'open', respond_by timestamptz DEFAULT now() + interval '48 hours', awaiting text, closed_at timestamptz,
  updated_at timestamptz DEFAULT now(), wanted_id uuid, amount_cents int DEFAULT 400, counter_count int DEFAULT 0,
  voided_by_line uuid, close_reason text, saver_offer_id uuid, auto_liker boolean NOT NULL DEFAULT false);
CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_handover_talks (buyer_id uuid, seller_id uuid, opened_at timestamptz, closed_at timestamptz, expires_at timestamptz);
CREATE TABLE public.declutter_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, reason text, item_id uuid,
  cart_line_id uuid, why text, removed_at timestamptz);
CREATE TABLE public.notifications (user_id uuid, title text, message text);
CREATE TABLE public.stub_defects (job text, ref text, err text);
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notifications VALUES (u, ti, m) $$;
CREATE FUNCTION public.declutter_notify_strict(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ SELECT public.declutter_notify(u, ty, ti, m, l, oth) $$;
CREATE FUNCTION public.declutter_give_strike(u uuid, s text, r text, i uuid, why text, line uuid DEFAULT NULL) RETURNS integer LANGUAGE sql
  AS $$ INSERT INTO public.declutter_strikes (user_id, reason, item_id, cart_line_id, why) VALUES (u, r, i, line, why); SELECT 1 $$;
CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.log_cron_defect(j text, r text, e text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.stub_defects VALUES (j, r, e) $$;
CREATE FUNCTION public.declutter_pair_talking(b uuid, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_pair_needs_talk(b uuid, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_end_swap(s uuid, u uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_end_line_across_block(l uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_review_reminders() RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_notice_ref(l uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_notice_about(l uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_reopen_voided_offers(l uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.member_display_name(n text, x text DEFAULT 'A neighbor') RETURNS text LANGUAGE sql AS $$ SELECT coalesce(nullif(btrim(n), ''), x) $$;
CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_price_text(c integer) RETURNS text LANGUAGE sql AS $$ SELECT '$' || (c / 100)::text $$;
`);
if (skip) {
  await db.exec(definitionBefore("declutter_deadline_sweep", NEW_FILE));
} else {
  // Only the sweep: declutter_answer_bundle's other tables are not in this fixture (its words are guarded statically).
  const sql = read(NEW_FILE);
  const sweep = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.declutter_deadline_sweep()"), sql.indexOf("CREATE OR REPLACE FUNCTION public.declutter_answer_bundle("));
  for (let i = 0; i < 3; i++) await db.exec(sweep);
  check("the sweep applies three times", true);
}

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const line = async (title, buyer, seller, due) => {
  const item = (await q(`INSERT INTO public.declutter_items (seller_id, title) VALUES ($1, $2) RETURNING id`, [seller, title]))[0].id;
  const id = (await q(`INSERT INTO public.declutter_cart_items (item_id, buyer_id, seller_id, checkout_by) VALUES ($1, $2, $3, $4) RETURNING id`, [item, buyer, seller, due]))[0].id;
  return { item, id };
};
const due = (await q(`SELECT now() - interval '5 minutes' AS t`))[0].t;
const bundle = [await line("Lamp", BUYER, SELLER, due), await line("Rug", BUYER, SELLER, due), await line("Vase", BUYER, SELLER, due)];
const other = await line("Chair", BUYER, SELLER2, due);
// A line whose checkout already gave a strike in an earlier run (its sibling line was struck; this one errored then).
const retryDue = (await q(`SELECT now() - interval '3 hours' AS t`))[0].t;
const struck = await line("Mirror", RETRY, SELLER, retryDue);
await q(`UPDATE public.declutter_cart_items SET status = 'missed' WHERE id = $1`, [struck.id]);
await q(`INSERT INTO public.declutter_strikes (user_id, reason, item_id, cart_line_id) VALUES ($1, 'missed_checkout', $2, $3)`, [RETRY, struck.item, struck.id]);
const retried = await line("Shelf", RETRY, SELLER, retryDue);

const ran = (await q(`SELECT public.declutter_deadline_sweep() AS r`))[0].r;
check("the run filed no defect", (await q(`SELECT count(*)::int n FROM public.stub_defects`))[0].n === 0, JSON.stringify(await q(`SELECT * FROM public.stub_defects`)));

const buyerStrikes = await q(`SELECT s.why, c.seller_id FROM public.declutter_strikes s JOIN public.declutter_cart_items c ON c.id = s.cart_line_id WHERE s.user_id = $1`, [BUYER]);
const fromBundle = buyerStrikes.filter((s) => s.seller_id === SELLER);
check("a missed 3-item bundle gives ONE strike", fromBundle.length === 1, JSON.stringify(buyerStrikes));
check("that strike names the 2 other items of the checkout", /and 2 more from the same seller/.test(fromBundle[0]?.why ?? "") && /one strike/.test(fromBundle[0]?.why ?? ""), fromBundle[0]?.why);
check("another seller's missed line is its own checkout: its own strike", buyerStrikes.filter((s) => s.seller_id === SELLER2).length === 1, JSON.stringify(buyerStrikes));
const lines = await q(`SELECT status FROM public.declutter_cart_items WHERE id = ANY($1)`, [bundle.map((b) => b.id)]);
check("every bundle line closes as missed", lines.length === 3 && lines.every((l) => l.status === "missed"), JSON.stringify(lines));
const items = await q(`SELECT status FROM public.declutter_items WHERE id = ANY($1)`, [bundle.map((b) => b.item)]);
check("every bundle item goes back up for sale", items.every((i) => i.status === "live"), JSON.stringify(items));
const told = await q(`SELECT message FROM public.notifications WHERE user_id = $1 AND message LIKE '%adds no other strike%'`, [BUYER]);
check("the 2 other bundle items each tell the buyer they add no other strike", told.length === 2, JSON.stringify(told));
check("the retried line adds no strike to a checkout already struck",
  (await q(`SELECT count(*)::int n FROM public.declutter_strikes WHERE user_id = $1`, [RETRY]))[0].n === 1
  && (await q(`SELECT status FROM public.declutter_cart_items WHERE id = $1`, [retried.id]))[0].status === "missed");
check("the run counts the 3 lines that added no strike", ran?.same_checkout_without_strike === 3 && ran?.checkouts_missed === 5, JSON.stringify(ran));
check("the seller of each item is still told it is back up for sale",
  (await q(`SELECT count(*)::int n FROM public.notifications WHERE user_id = $1 AND title = 'Buyer did not check out'`, [SELLER]))[0].n === 4);

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
