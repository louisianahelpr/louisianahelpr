/**
 * Q2838: a referral bonus earned by a Declutter sale is taken back when that sale is refunded in full after
 * handover. Fixture of referralCountsDeclutter.pglite.mjs plus declutter_refunds, error_logs and the redeemed /
 * stripe_transfer_id columns; applies 20261027201034, 20261121035500, then 20261130030445 (three times).
 *   node src/test/pglite/referralBonusReversedOnRefund.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/referralBonusReversedOnRefund.pglite.mjs   # RED: the credits stay
 */
import os from "node:os";
import { readFileSync } from "node:fs";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const db = new PGlite();
let fail = 0;
const check = (n, ok, got = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : `  (${got})`}`); if (!ok) fail++; };
await db.exec(`
  DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, helper_id uuid, customer_id uuid);
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, buyer_id uuid, seller_id uuid,
    items_cents int NOT NULL DEFAULT 0, is_seed boolean NOT NULL DEFAULT false, stripe_payment_intent_id text);
  CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text NOT NULL,
    stripe_payment_intent_id text);
  CREATE TABLE public.referrals (id serial, referrer_id uuid, referred_id uuid, referral_code_id uuid);
  CREATE TABLE public.referral_credits (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, amount numeric NOT NULL DEFAULT 5,
    reason text NOT NULL, referral_code_id uuid, referred_user_id uuid, redeemed boolean NOT NULL DEFAULT false, stripe_transfer_id text);
  CREATE UNIQUE INDEX referral_credits_one_per_reason ON public.referral_credits (user_id, referral_code_id, referred_user_id, reason);
  CREATE TABLE public.notifications (user_id uuid, title text, message text, type text, link text, job_id uuid);
  CREATE TABLE public.error_logs (severity text, message text, tags jsonb, context jsonb);
  CREATE FUNCTION public.check_referral_bonus() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
  CREATE TRIGGER check_referral_bonus_on_job AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.check_referral_bonus();
`);
await db.exec(mig("20261027201034_referral_bonus_needs_a_job_from_each.sql"));
await db.exec(mig("20261121035500_referral_bonus_counts_declutter.sql"));
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = mig("20261130030445_referral_bonus_reversed_on_refund.sql");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  check("migration applies 3x", true);
}
const U = (n) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const credits = async (who) => (await db.query(`SELECT user_id, reason, redeemed FROM public.referral_credits WHERE user_id = ANY($1::uuid[]) ORDER BY reason`, [who])).rows;
const order = async (buyer, seller, cents) => {
  const [{ id }] = (await db.query(`INSERT INTO public.declutter_orders (status, buyer_id, seller_id, items_cents, stripe_payment_intent_id)
    VALUES ('paid', $1, $2, $3, 'pi_' || md5(random()::text)) RETURNING id`, [buyer, seller, cents])).rows;
  await db.query(`UPDATE public.declutter_orders SET status = 'handed_over' WHERE id = $1`, [id]);
  return id;
};
/** A refund of the order's own payment (pi = null), or of another PaymentIntent (a duplicate payment). */
const refund = (orderId, reason, pi = null) => db.query(`INSERT INTO public.declutter_refunds (order_id, reason, stripe_payment_intent_id)
  VALUES ($1, $2, COALESCE($3, (SELECT stripe_payment_intent_id FROM public.declutter_orders WHERE id = $1)))`, [orderId, reason, pi]);
const job = async (helper, customer) => {
  const [{ id }] = (await db.query(`INSERT INTO public.jobs (status, helper_id, customer_id) VALUES ('open', $1, $2) RETURNING id`, [helper, customer])).rows;
  await db.query(`UPDATE public.jobs SET status = 'completed' WHERE id = $1`, [id]);
};
const pair = (a, b, code) => db.query(`INSERT INTO public.referrals (referrer_id, referred_id, referral_code_id) VALUES ($1, $2, $3)`, [a, b, code]);

// 1. The $1 trade between friends: credited, then refunded in full -> both credits gone, both told.
const REF = U(1), FRIEND = U(2);
await pair(REF, FRIEND, U(90));
const trade = await order(FRIEND, REF, 100);
check("the trade pays $5 + $5 at handover (unchanged)", (await credits([REF, FRIEND])).length === 2);
await refund(trade, "refund_request_full");
let c = await credits([REF, FRIEND]);
check("a full refund after handover takes both unredeemed credits back", c.length === 0, JSON.stringify(c));
const told = (await db.query(`SELECT count(*)::int n FROM public.notifications WHERE title = 'Referral bonus removed' AND user_id = ANY($1::uuid[])`, [[REF, FRIEND]])).rows[0].n;
check("each member is told their credit was removed", told === 2, String(told));
await order(FRIEND, REF, 300);
check("a later real sale earns the bonus again", (await credits([REF, FRIEND])).length === 2);

// 2. A part refund (the buyer keeps the item) is still a sale: the credits stay.
const A = U(3), B = U(4);
await pair(A, B, U(91));
const kept = await order(B, A, 2000);
await refund(kept, "refund_request_part");
check("a part refund keeps both credits", (await credits([A, B])).length === 2);

// 3. Still earned another way (the referrer and friend each have a completed job): the refund takes nothing back.
const C = U(5), D = U(6), X = U(7);
await pair(C, D, U(92));
await job(C, X);
await job(X, D);
check("jobs pay the pair first", (await credits([C, D])).length === 2);
const extra = await order(D, C, 500);
await refund(extra, "admin_no_fault");
check("a refunded sale that did not earn the bonus takes nothing back", (await credits([C, D])).length === 2);

// 4. Already cashed out: the row stays (the money is in a bank) and staff are told in error_logs.
const E = U(8), F = U(9);
await pair(E, F, U(93));
const cashed = await order(F, E, 100);
await db.query(`UPDATE public.referral_credits SET redeemed = true, stripe_transfer_id = 'tr_x' WHERE user_id = $1`, [E]);
await refund(cashed, "not_as_described");
c = await credits([E, F]);
check("the unredeemed credit goes, the cashed-out one stays", c.length === 1 && c[0].user_id === E && c[0].redeemed === true, JSON.stringify(c));
const logged = (await db.query(`SELECT count(*)::int n FROM public.error_logs WHERE tags->>'source' = 'referral_bonus_refunded_after_cashout'`)).rows[0].n;
check("the cashed-out bonus is written to error_logs for staff", logged === 1, String(logged));

// 5. A refund of an order never handed over (closed before pickup) does nothing here.
const G = U(10), H = U(11);
await pair(G, H, U(94));
await job(G, X);
await job(X, H);
const [{ id: open }] = (await db.query(`INSERT INTO public.declutter_orders (status, buyer_id, seller_id, items_cents, stripe_payment_intent_id) VALUES ('paid', $1, $2, 500, 'pi_open') RETURNING id`, [H, G])).rows;
await refund(open, "seller_backed_out");
check("a refund before handover leaves earned credits alone", (await credits([G, H])).length === 2);

// 7. A refunded DUPLICATE payment (another PaymentIntent under the same order) leaves the sale and the credits (review #1).
const K = U(14), L = U(15);
await pair(K, L, U(96));
const dup = await order(L, K, 100);
await refund(dup, "duplicate_payment", "pi_duplicate");
check("a refunded duplicate payment takes nothing back", (await credits([K, L])).length === 2);

// 8. A pair the refunded order never earned is left alone, even if it no longer qualifies (review #2).
const M = U(16), N = U(17), Q = U(18);
await pair(M, N, U(97));
await db.query(`INSERT INTO public.referral_credits (user_id, reason, referral_code_id, referred_user_id) VALUES ($1, 'first_job_bonus', $3, $2), ($2, 'referrer_bonus', $3, $1)`, [N, M, U(97)]);
const unrelated = await order(Q, M, 400); // M sells to a stranger; N never qualified (credits from an older rule)
await refund(unrelated, "refund_request_full");
check("a refund the pair's bonus did not depend on takes nothing back", (await credits([M, N])).length === 2);

// 9. A claim still in flight (redeemed, no transfer id yet) is logged to re-check, not as paid out (review #3).
const R = U(19), S = U(20);
await pair(R, S, U(98));
const inflight = await order(S, R, 100);
await db.query(`UPDATE public.referral_credits SET redeemed = true WHERE user_id = $1`, [R]);
await refund(inflight, "refund_request_full");
const recheck = (await db.query(`SELECT count(*)::int n FROM public.error_logs WHERE message LIKE '%being cashed out right now%'`)).rows[0].n;
check("a cash-out in flight is logged to re-check", recheck === 1, String(recheck));

// 6. A failing reversal never undoes the refund: it is written to error_logs.
if (process.env.NEW_MIGRATION !== "skip") {
  const I = U(12), J = U(13);
  await pair(I, J, U(95));
  const o6 = await order(J, I, 100);
  await db.exec(`CREATE FUNCTION pg_temp.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'notice store down'; END $$;
    CREATE TRIGGER boom BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION pg_temp.boom();`);
  let refused = null;
  try { await refund(o6, "refund_request_full"); } catch (e) { refused = String(e.message ?? e); }
  await db.exec(`DROP TRIGGER boom ON public.notifications`);
  const stood = (await db.query(`SELECT count(*)::int n FROM public.declutter_refunds WHERE order_id = $1`, [o6])).rows[0].n;
  check("the refund stands when taking the bonus back fails", refused === null && stood === 1, refused ?? `rows=${stood}`);
  const caught = (await db.query(`SELECT count(*)::int n FROM public.error_logs WHERE tags->>'source' = 'referral_bonus_reverse_on_declutter_refund'`)).rows[0].n;
  check("and the failure is written to error_logs", caught === 1, String(caught));
}
console.log(fail ? `\n${fail} FAILED` : "\nALL PASS");
process.exit(fail ? 1 : 0);
