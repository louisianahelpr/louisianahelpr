#!/usr/bin/env node
/**
 * PGlite proof for 20261206184543_shops_no_show_after_handover_refund_reversal_cap.sql (fix queue 12-03 Q2-02:
 * SHO-260, SHO-294).
 *
 *   node src/test/pglite/shopsNoShowAfterHandoverRefundCap.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsNoShowAfterHandoverRefundCap.pglite.mjs # RED: the newest CREATEs before it
 *
 * 1. SHO-260: a no-show is refused once the shop tapped "Handed over" (shop_confirmed_at): no strike, no close. The
 *    same order without that tap can still be reported.
 * 2. SHO-294: the first Stripe failure of a recorded refund reopens it (failed, attempts 0, reversals 1); the second
 *    holds it (held_for_review, review_reason 'refund_failed: ...') and tells the buyer; a card that can never take a
 *    refund is held on its first failure; a refund id the row never recorded changes nothing. The boolean
 *    shop_refund_reversed keeps its answer and the same cap. Neither is callable by authenticated.
 *
 * Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; is_caller_banned,
 * shop_order_is_service, shop_owe_shop and declutter_notify (records the notice) are stubs; shop_give_strike records
 * the strike; shop_lock_open_charged_order returns the row.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261206184543_shops_no_show_after_handover_refund_reversal_cap.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `9b0b9b0c-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), SHOP = U(3);
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid,
  status text, close_reason text, closed_at timestamptz, ready_date date, accepted_at timestamptz,
  fulfillment text DEFAULT 'pickup', helpr_unfilled_at timestamptz, handover_mode text DEFAULT 'in_person');
CREATE TABLE public.shop_handovers (order_id uuid, ready_at timestamptz, shop_confirmed_at timestamptz);
CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, refund_cents integer,
  status text, stripe_refund_id text UNIQUE, attempts integer DEFAULT 3, reversals integer DEFAULT 0,
  next_attempt_at timestamptz DEFAULT now(), last_error text, review_reason text, review_held_at timestamptz);
CREATE TABLE public.notices (user_id uuid, title text, message text, link text);
CREATE TABLE public.strikes (user_id uuid, why text);
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_order_is_service(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_owe_shop(uuid) RETURNS integer LANGUAGE sql AS 'SELECT 1000';
CREATE FUNCTION public.shop_give_strike(p_user uuid, p_side text, p_why text, p_order uuid) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.strikes VALUES (p_user, p_why) $f$;
CREATE FUNCTION public.shop_lock_open_charged_order(p uuid, b boolean) RETURNS public.shop_orders LANGUAGE sql AS
  $f$ SELECT * FROM public.shop_orders WHERE id = p $f$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notices VALUES (p_user, p_title, p_message, p_link) $f$;
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${SELLER}', 'Pie Shop');
`);
await db.exec(fnFrom("20261203155133_shops_ready_date_bounds_the_answer.sql", "shops_report_no_show"));
await db.exec(fnFrom("20261019071055_shops_refunds_cancels_strikes.sql", "shop_refund_reversed"));
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const q = async (s) => (await db.query(s)).rows;
const as = (u) => db.exec(`SELECT set_config('test.uid', '${u}', false)`);
const tryQ = async (s) => { try { return { rows: await q(s) }; } catch (e) { return { error: e.message }; } };
try {
  // 1. SHO-260: no-show after the shop's own "Handed over".
  const order = async (confirmed) => {
    const id = (await q(`INSERT INTO public.shop_orders (shop_id, buyer_id, seller_id, status, ready_date, accepted_at)
      VALUES ('${SHOP}', '${BUYER}', '${SELLER}', 'accepted', current_date - 3, now() - interval '4 days') RETURNING id`))[0].id;
    await q(`INSERT INTO public.shop_handovers VALUES ('${id}', now() - interval '3 days', ${confirmed ? "now() - interval '2 days'" : "NULL"})`);
    return id;
  };
  await as(SELLER);
  const handed = await order(true);
  const n1 = await tryQ(`SELECT public.shops_report_no_show('${handed}') AS r`);
  check(/already_marked_handed_over/.test(n1.error ?? ""), "a no-show is refused after the shop's own Handed over", n1.error ?? JSON.stringify(n1.rows));
  check((await q(`SELECT status FROM public.shop_orders WHERE id = '${handed}'`))[0].status === "accepted", "that order stays open (no late-cancel close)");
  check((await q(`SELECT count(*)::int AS n FROM public.strikes`))[0].n === 0, "and the buyer gets no strike");
  const plain = await order(false);
  const n2 = await tryQ(`SELECT public.shops_report_no_show('${plain}') AS r`);
  check(n2.rows?.[0]?.r?.result === "no_show", "the same order without Handed over can still be reported", n2.error);

  // 2. SHO-294: the reversal cap.
  await as("");
  const refund = async (stripeId, reversals = 0) => {
    const oid = (await q(`INSERT INTO public.shop_orders (shop_id, buyer_id, seller_id, status) VALUES ('${SHOP}', '${BUYER}', '${SELLER}', 'cancelled') RETURNING id`))[0].id;
    return (await q(`INSERT INTO public.shop_refunds (order_id, refund_cents, status, stripe_refund_id, reversals)
      VALUES ('${oid}', 2256, 'succeeded', '${stripeId}', ${reversals}) RETURNING id`))[0].id;
  };
  const row = async (id) => (await q(`SELECT status, attempts, reversals, stripe_refund_id, review_reason FROM public.shop_refunds WHERE id = '${id}'`))[0];
  const rid = await refund("re_a1");
  const r0 = await tryQ(`SELECT public.shop_refund_reopen_or_hold('${rid}', 're_other', 'failed: x') AS r`);
  check(r0.rows?.[0]?.r === "unchanged", "a refund id the row never recorded changes nothing", r0.error ?? JSON.stringify(r0.rows));
  const r1 = await tryQ(`SELECT public.shop_refund_reopen_or_hold('${rid}', 're_a1', 'failed: insufficient_funds') AS r`);
  const s1 = await row(rid);
  check(r1.rows?.[0]?.r === "reopened" && s1.status === "failed" && s1.attempts === 0 && s1.reversals === 1 && s1.stripe_refund_id === null,
    "the first failure reopens the row for a fresh run", r1.error ?? JSON.stringify(s1));
  // declutter-money re-sends it; Stripe takes it, then fails it again.
  await q(`UPDATE public.shop_refunds SET status = 'succeeded', stripe_refund_id = 're_a2' WHERE id = '${rid}'`);
  const r2 = await tryQ(`SELECT public.shop_refund_reopen_or_hold('${rid}', 're_a2', 'failed: insufficient_funds') AS r`);
  const s2 = await row(rid);
  check(r2.rows?.[0]?.r === "held" && s2.status === "held_for_review" && s2.reversals === 2 && /^refund_failed: failed: insufficient_funds$/.test(s2.review_reason ?? ""),
    "the second failure holds it for a person, with the reason", r2.error ?? JSON.stringify(s2));
  const told = await q(`SELECT title, message, link FROM public.notices WHERE user_id = '${BUYER}' AND title = 'Your refund did not go through'`);
  check(told.length === 1 && /\$22\.56 refund for your order from Pie Shop/.test(told[0].message) && told[0].link === "/shops/orders",
    "the buyer is told their refund did not go through", JSON.stringify(told));
  const card = await refund("re_c1");
  const r3 = await tryQ(`SELECT public.shop_refund_reopen_or_hold('${card}', 're_c1', 'failed: expired_or_canceled_card') AS r`);
  check(r3.rows?.[0]?.r === "held" && (await row(card)).status === "held_for_review", "a card that can never take a refund is held on its first failure", r3.error);
  const old = await refund("re_b1", 1);
  const r4 = await tryQ(`SELECT public.shop_refund_reversed('${old}', 're_b1') AS r`);
  check(r4.rows?.[0]?.r === true && (await row(old)).status === "held_for_review", "the boolean shop_refund_reversed keeps its answer and the same cap", r4.error ?? JSON.stringify(await row(old)));
  const r5 = await tryQ(`SELECT public.shop_refund_reversed(NULL, 're_b1') AS r`);
  check(r5.rows?.[0]?.r === false, "a NULL id answers false", r5.error ?? JSON.stringify(r5.rows));
  const acl = await q(`SELECT has_function_privilege('authenticated', 'public.shop_refund_reopen_or_hold(uuid, text, text)', 'EXECUTE') AS a,
    has_function_privilege('anon', 'public.shop_refund_reopen_or_hold(uuid, text, text)', 'EXECUTE') AS b`);
  check(acl[0].a === false && acl[0].b === false, "authenticated and anon cannot call it", JSON.stringify(acl));
} catch (e) { check(false, `threw: ${e.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
