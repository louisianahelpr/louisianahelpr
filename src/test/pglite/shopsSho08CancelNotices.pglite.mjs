#!/usr/bin/env node
/**
 * PGlite proof for 20261215233000_shops_sho08_cancel_notices.sql (Shops deep audit 12-03, lane ml-sho-08):
 *   SHO-311 a restricted buyer can still cancel for the refund; SHO-309 a late cancel of a Helpr delivery says the
 *   delivery money comes back and returns it; SHO-314/318 notice words; SHO-310 the buyer hears of a hand refund;
 *   SHO-315 strike notice says "paused"; SHO-306 the shop's cancel notices are emailed.
 *
 *   node src/test/pglite/shopsSho08CancelNotices.pglite.mjs                    # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsSho08CancelNotices.pglite.mjs # RED
 *   MIGRATION_PATH=<planted copy> node ...                                      # RED on a planted defect
 *
 * Stubbed, and said so: the tables cut to the columns these bodies read; the window (shop_order_free_cancel_until),
 * the refund writer, the payout clock, stock, the reserved-delivery read and the order lock are stubs driven by the
 * rows; declutter_notify and email_shop_order_notice record what they were given.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261215233000_shops_sho08_cancel_notices.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5b0b5a0e-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), OWNER = U(2), SHOP = U(10), FREE = U(20), LATE_HELPR = U(21), LATE_PICKUP = U(22), HAND = U(23);
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, shop_id uuid, status text, close_reason text,
  closed_at timestamptz, ready_date date, fulfillment text, delivery_cents integer DEFAULT 0, total_cents integer, captured_at timestamptz,
  setup_fee_state text, setup_fee_cents integer, stripe_payment_intent_id text, balance_payment_intent_id text, payment_plan text,
  is_seed boolean DEFAULT false, free_until timestamptz);
CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, refund_cents integer, tax_kept_cents integer,
  status text, stripe_refund_id text);
CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text);
CREATE TABLE public.shop_hand_refunds (stripe_refund_id text, stripe_payment_intent_id text, order_id uuid, shop_refund_id uuid,
  amount_cents integer, livemode boolean, recorded_how text, recorded_by uuid, outcome text, note text, failed_at timestamptz);
CREATE TABLE public.shop_cottage_sales (source_ref uuid);
CREATE TABLE public.shop_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, offender_side text, reason text, order_id uuid,
  expires_at timestamptz, is_seed boolean, removed_at timestamptz);
CREATE UNIQUE INDEX ON public.shop_strikes (order_id, user_id, reason) WHERE order_id IS NOT NULL;
CREATE TABLE public.notices (user_id uuid, title text, message text, link text);
CREATE TABLE public.notifications (type text, title text, link text, message text);
CREATE TABLE public.emails (title text, link text);
CREATE FUNCTION public.email_shop_order_notice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO public.emails VALUES (NEW.title, NEW.link); RETURN NEW; END $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.shop_lock_open_charged_order(p uuid, x boolean) RETURNS public.shop_orders LANGUAGE sql AS
  $$ SELECT * FROM public.shop_orders WHERE id = p $$;
CREATE FUNCTION public.shop_order_free_cancel_until(p uuid) RETURNS timestamptz LANGUAGE sql AS $$ SELECT free_until FROM public.shop_orders WHERE id = p $$;
CREATE FUNCTION public.shop_write_refund(p uuid, reason text, note text) RETURNS public.shop_refunds LANGUAGE sql AS
  $$ INSERT INTO public.shop_refunds (order_id, refund_cents, tax_kept_cents, status) VALUES (p, 2012, 7, 'pending') RETURNING * $$;
CREATE FUNCTION public.shop_return_stock(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.shop_owe_shop(p uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 2000 $$;
CREATE FUNCTION public.shop_delivery_reserved_cents(p uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.shop_hold_order_for_hand_refund(p uuid, why text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.shop_active_strike_count(p uuid) RETURNS integer LANGUAGE sql AS
  $$ SELECT count(*)::integer FROM public.shop_strikes WHERE user_id = p AND removed_at IS NULL AND expires_at > now() $$;
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.notices VALUES (u, ti, m, l) $$;
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Bayou Bakes');
INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, status, ready_date, fulfillment, delivery_cents, total_cents, captured_at, free_until, stripe_payment_intent_id) VALUES
  ('${FREE}', '${BUYER}', '${OWNER}', '${SHOP}', 'accepted', '2026-12-05', 'pickup', 0, 2339, now(), now() + interval '1 day', 'pi_free'),
  ('${LATE_HELPR}', '${BUYER}', '${OWNER}', '${SHOP}', 'accepted', '2026-12-05', 'helpr_delivers', 850, 3189, now(), now() - interval '1 hour', 'pi_lh'),
  ('${LATE_PICKUP}', '${BUYER}', '${OWNER}', '${SHOP}', 'accepted', '2026-12-05', 'pickup', 0, 2339, now(), now() - interval '1 hour', 'pi_lp'),
  ('${HAND}', '${BUYER}', '${OWNER}', '${SHOP}', 'accepted', '2026-12-05', 'pickup', 0, 2339, now(), now() + interval '1 day', 'pi_hand');
`);
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const q = async (s) => (await db.query(s)).rows;
const asBuyer = async (sql) => {
  try {
    await q(`SELECT set_config('request.jwt.claim.sub', '${BUYER}', false)`);
    return (await q(sql))[0];
  } catch (e) { return { err: e.message }; }
};
const notices = async (user, like = "%") => q(`SELECT title, message, link FROM public.notices WHERE user_id = '${user}' AND message LIKE '${like.replace(/'/g, "''")}'`);

// SHO-311 + SHO-314 + SHO-318: a restricted buyer cancels inside the window.
const free = await asBuyer(`SELECT public.shops_buyer_cancel_order('${FREE}', 'free') AS r`);
check(!free.err && free.r?.result === "cancelled_free", "a restricted buyer still cancels for the refund (SHO-311)", JSON.stringify(free));
const buyerFree = (await notices(BUYER, "$20.12%"))[0]?.message ?? "";
check(/A small card processing cost isn't refunded\./.test(buyerFree) && !/sales tax/.test(buyerFree), "the buyer's refund notice names a small card processing cost, no sales tax (SHO-314)", buyerFree);
const shopFree = (await notices(OWNER, "%inside your refund time%"))[0]?.message ?? "";
check(/Do not make it; the items went back into your stock\./.test(shopFree), "the shop's free-cancel notice says the stock went back (SHO-318)", shopFree);

// SHO-309: a late cancel of an unpicked Helpr delivery.
const lh = await asBuyer(`SELECT public.shops_buyer_cancel_order('${LATE_HELPR}', 'late') AS r`);
check(!lh.err && lh.r?.delivery_refund_cents === 850 && lh.r?.refund_cents === 0, "the late cancel returns the delivery coming back (SHO-309)", JSON.stringify(lh));
const lhNote = (await q(`SELECT message FROM public.notices WHERE user_id = '${BUYER}' AND message LIKE '%$8.50%'`))[0]?.message ?? "";
check(/coming back to your card/.test(lhNote) && !/nothing is refunded/.test(lhNote), "the buyer's late notice says the delivery comes back, never nothing", lhNote);
const lp = await asBuyer(`SELECT public.shops_buyer_cancel_order('${LATE_PICKUP}', 'late') AS r`);
check(!lp.err && lp.r?.delivery_refund_cents === 0, "a late pickup cancel returns no delivery", JSON.stringify(lp));
check((await notices(BUYER, "%nothing is refunded and the shop is paid%")).length === 1, "a late pickup cancel still says nothing is refunded");
check((await notices(OWNER, "%You don't need to hand it over.%")).length === 2, "the shop's late notices say it need not hand it over (SHO-318)");

// SHO-310: a hand refund tells the buyer.
const hand = (await q(`SELECT public.shop_record_hand_refund('pi_hand', 're_abc123', 2339, true, 'webhook', NULL, NULL) AS r`).catch((e) => [{ r: e.message }]))[0]?.r;
check(hand === "closed_refunded", "the hand refund closes the order", String(hand));
const handNote = (await q(`SELECT message, link FROM public.notices WHERE user_id = '${BUYER}' AND title = 'Order refunded'`))[0];
check(/refunded \$23\.39 of your order from Bayou Bakes/.test(handNote?.message ?? "") && handNote?.link === "/shops/orders", "the buyer hears of the hand refund (SHO-310)", JSON.stringify(handNote));

// SHO-315: the strike notice says paused.
const st = await q(`SELECT public.shop_give_strike('${OWNER}', 'shop', 'shop_cancelled', '${FREE}') AS r`).catch((e) => [{ r: e.message }]);
const strike = (await q(`SELECT message FROM public.notices WHERE user_id = '${OWNER}' AND title = 'Shops strike'`))[0]?.message ?? "";
check(/^[0-9a-f-]{36}$/.test(String(st[0]?.r)), "the strike is given", String(st[0]?.r));
check(/Shops is paused for you until one ends/.test(strike) && !/closes|closed/.test(strike) && /ends a year after/.test(strike), "the strike notice says paused and when it ends (SHO-315)", strike);

// SHO-306: the shop's cancel notices are emailed; the buyer branch is as before.
await q(`INSERT INTO public.notifications VALUES
  ('shops_orders', 'Order cancelled', '/shops/dashboard', 'x'), ('shops_orders', 'Order cancelled late', '/shops/dashboard', 'x'),
  ('shops_orders', 'No-show recorded', '/shops/dashboard', 'x'), ('shops_orders', 'Order refunded', '/shops/dashboard', 'x'),
  ('shops_orders', 'Preorder cancelled', '/shops/dashboard', 'x'), ('shops_orders', 'Handover done', '/shops/dashboard', 'x'),
  ('shops_orders', 'Order accepted', '/shops/orders', 'x')`).catch(() => null);
const mailed = (await q(`SELECT title FROM public.emails ORDER BY title`)).map((r) => r.title);
check(["No-show recorded", "Order accepted", "Order cancelled", "Order cancelled late", "Order refunded", "Preorder cancelled"].every((t) => mailed.includes(t)),
  "the shop's cancel, late, no-show, refund and preorder notices are emailed (SHO-306)", JSON.stringify(mailed));
check(!mailed.includes("Handover done"), "other shop notices are not emailed", JSON.stringify(mailed));

const acl = (n) => q(`SELECT proacl::text a FROM pg_proc WHERE proname = '${n}'`).then((r) => r[0]?.a ?? "");
check(/authenticated=X/.test(await acl("shops_buyer_cancel_order")) && !/anon=/.test(await acl("shops_buyer_cancel_order")), "buyer cancel: members only");
check(!/authenticated=|anon=/.test(await acl("shop_record_hand_refund")) && /service_role=X/.test(await acl("shop_record_hand_refund")), "hand refund: service_role only");
check(!/authenticated=|anon=/.test(await acl("shop_give_strike")) && /service_role=X/.test(await acl("shop_give_strike")), "strike: service_role only");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
