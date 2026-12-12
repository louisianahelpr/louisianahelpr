#!/usr/bin/env node
/**
 * Q5-43 PGlite proof (migration 20261212000100_q5_43_overdue_alert_words_gift_paid_funnel):
 *   DEC-594: declutter_alert_overdue_checks tells every admin in plain words (no job names, points to Health).
 *   DEC-593: redeem_gift_card_for_declutter_order, when the gift covers the whole order, records the funnel 'paid' step
 *            once (stripe-webhook never sees a gift-only order); a gift that only part-pays records nothing.
 *   node src/test/pglite/q5_43.pglite.mjs                      # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/q5_43.pglite.mjs   # RED (old text, no funnel row)
 * Real, run verbatim: the two functions from the migration (or, with skip, from the migrations before it). Stubs: the tables they
 * read, declutter_mark_order_paid, declutter_funnel_server_event (records its calls), is_test_subject.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261212000100_q5_43_overdue_alert_words_gift_paid_funnel.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };

/** Newest CREATE of a function, before THIS when skipping. */
function fn(name) {
  const files = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort().filter((f) => (skip ? f < THIS : true));
  const head = new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${name}\\s*\\(`, "gi");
  for (let i = files.length - 1; i >= 0; i--) {
    const sql = readFileSync(MIG + files[i], "utf8");
    const all = [...sql.matchAll(head)];
    if (!all.length) continue;
    const at = all[all.length - 1].index;
    const tag = /\bas\s+(\$[A-Za-z_]*\$)/i.exec(sql.slice(at));
    const open = at + tag.index + tag[0].length;
    const close = sql.indexOf(tag[1], open);
    return sql.slice(at, sql.indexOf(";", close + tag[1].length) + 1);
  }
  throw new Error(`${name} not found`);
}

const db = new PGlite();
const q = async (sql, p) => (await db.query(sql, p)).rows;
await db.exec(`
CREATE ROLE service_role; CREATE ROLE authenticated; CREATE ROLE anon;
CREATE TABLE public.user_roles (user_id uuid, role text);
INSERT INTO public.user_roles VALUES ('33333333-3333-4333-8333-333333333333', 'admin');
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid DEFAULT gen_random_uuid(), title text DEFAULT 'Oak chair',
  status text DEFAULT 'live', live_at timestamptz, admin_approved_at timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, ai_checked_at timestamptz, ai_check_cleared_at timestamptz, ai_check_overdue_alerted_at timestamptz);
CREATE TABLE public.notifications (user_id uuid, title text, message text, type text, link text, read boolean DEFAULT false);
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE TABLE public.declutter_cart_items (order_id uuid, item_id uuid);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, status text, total_cents int, setup_fee_cents int, gift_cents int,
  gift_card_id uuid, stripe_checkout_session_id text);
CREATE TABLE public.gift_cards (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), donor_id uuid, recipient_id uuid, recipient_email text, amount numeric,
  status text, payment_status text, category text, message text, job_id uuid, declutter_order_id uuid, expires_at timestamptz, redeemed_at timestamptz,
  parent_credit_id uuid, split_for_declutter_order_id uuid);
CREATE TABLE public.funnel_calls (step text, order_id uuid);
CREATE FUNCTION public.declutter_mark_order_paid(a uuid, b text, c int, d timestamptz, e int) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"outcome":"paid"}'::jsonb $$;
CREATE FUNCTION public.declutter_funnel_server_event(p_step text, p_order_id uuid, p_error_code text DEFAULT NULL, p_decline_code text DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.funnel_calls VALUES (p_step, p_order_id) $$;
`);
await db.exec(fn("declutter_alert_overdue_checks"));
await db.exec(fn("redeem_gift_card_for_declutter_order"));

// DEC-594
const item = (await q(`INSERT INTO public.declutter_items (title, live_at) VALUES ('Oak chair', now() - interval '2 hours') RETURNING id`))[0].id;
await db.query(`INSERT INTO public.declutter_item_private (item_id) VALUES ($1)`, [item]);
const n = (await q(`SELECT public.declutter_alert_overdue_checks() AS n`))[0].n;
const msg = (await q(`SELECT message, link FROM public.notifications`))[0];
check(n === 1 && !!msg, "DEC-594: one listing alerted");
check(!/declutter-check-sweep|declutter-ai-draft|cron|sweep/i.test(msg?.message ?? ""), "DEC-594: the alert names no internal job", msg?.message);
check(/Open Health/.test(msg?.message ?? "") && msg?.link === "/admin?view=health", "DEC-594: it points the owner to Health");
check(/^1 listing has been for sale 45\+ minutes without their photo check \("Oak chair"\)/.test(msg?.message ?? ""), "DEC-594: reads as plain words", msg?.message);

// DEC-593
const buyer = "11111111-1111-4111-8111-111111111111";
async function order(giftAmount, total) {
  const o = (await q(`SELECT gen_random_uuid() AS id`))[0].id;
  const g = (await q(`INSERT INTO public.gift_cards (recipient_id, amount, status, payment_status) VALUES ($1, $2, 'sent', 'paid') RETURNING id`, [buyer, giftAmount]))[0].id;
  await db.query(`INSERT INTO public.declutter_orders VALUES ($1, $2, 'awaiting_payment', $3, 0, 0, NULL, NULL)`, [o, buyer, total]);
  return { o, g };
}
const full = await order(20, 1500);
const r1 = (await q(`SELECT public.redeem_gift_card_for_declutter_order($1, $2, $3) AS r`, [full.g, full.o, buyer]))[0].r;
check(r1.outcome === "settled", "DEC-593: the gift covers the order, so it settles");
const rows1 = await q(`SELECT step FROM public.funnel_calls WHERE order_id = $1`, [full.o]);
check(rows1.length === 1 && rows1[0].step === "paid", "DEC-593: a gift-only order records one 'paid' funnel step", JSON.stringify(rows1));
const part = await order(10, 5000);
const r2 = (await q(`SELECT public.redeem_gift_card_for_declutter_order($1, $2, $3) AS r`, [part.g, part.o, buyer]))[0].r;
const rows2 = await q(`SELECT step FROM public.funnel_calls WHERE order_id = $1`, [part.o]);
check(r2.outcome === "needs_payment" && rows2.length === 0, "DEC-593: a part-paid order records nothing (the card webhook records it)");

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
