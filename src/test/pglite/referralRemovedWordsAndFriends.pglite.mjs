/**
 * FTUD-193/194/195 (M12): two "removed" versions in the member's language, a paid-out $5 stands, a dated removal row,
 * and referral_my_friends(). Fixture of referralBonusReversedOnRefund.pglite.mjs plus profiles and auth.uid().
 *   node src/test/pglite/referralRemovedWordsAndFriends.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/referralRemovedWordsAndFriends.pglite.mjs   # RED
 *
 * (was) Q2838: a referral bonus earned by a Declutter sale is taken back when that sale is refunded in full after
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
  CREATE TABLE public.referrals (id serial, referrer_id uuid, referred_id uuid, referral_code_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
  CREATE TABLE public.referral_credits (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, amount numeric NOT NULL DEFAULT 5,
    reason text NOT NULL, referral_code_id uuid, referred_user_id uuid, redeemed boolean NOT NULL DEFAULT false, stripe_transfer_id text, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
  CREATE UNIQUE INDEX referral_credits_one_per_reason ON public.referral_credits (user_id, referral_code_id, referred_user_id, reason);
  CREATE TABLE public.notifications (user_id uuid, title text, message text, type text, link text, job_id uuid);
  CREATE TABLE public.error_logs (severity text, message text, tags jsonb, context jsonb);
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, language text);
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY); -- referral_credit_removals.user_id's FK target
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.uid', true), '')::uuid $$;
  CREATE FUNCTION public.check_referral_bonus() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
  CREATE TRIGGER check_referral_bonus_on_job AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.check_referral_bonus();
`);
await db.exec(mig("20261121233442_member_display_name_skips_suffixes.sql"));
await db.exec(mig("20261027201034_referral_bonus_needs_a_job_from_each.sql"));
await db.exec(mig("20261121035500_referral_bonus_counts_declutter.sql"));
await db.exec(mig("20261130030445_referral_bonus_reversed_on_refund.sql"));
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = mig("20261211235100_ftud_m12_referral_removed_words_friends_and_paid_out_stands.sql");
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
const user = (id) => db.query(`INSERT INTO auth.users (id) VALUES ($1) ON CONFLICT DO NOTHING`, [id]);
const pair = async (a, b, code) => { await user(a); await user(b); return db.query(`INSERT INTO public.referrals (referrer_id, referred_id, referral_code_id) VALUES ($1, $2, $3)`, [a, b, code]); };

const note = async (who) => (await db.query(`SELECT title, message FROM public.notifications WHERE user_id = $1 ORDER BY ctid DESC LIMIT 1`, [who])).rows[0] ?? null;
const prof = async (id, name, lang = "en") => { await user(id); return db.query(`INSERT INTO public.profiles (user_id, full_name, language) VALUES ($1, $2, $3)`, [id, name, lang]); };

// FTUD-193: the buyer's own purchase vs a friend's order, in the member's language.
const REF = U(1), FRIEND = U(2), STRANGER = U(3);
await prof(REF, "Rita Ref", "es"); await prof(FRIEND, "Fran Friend"); await prof(STRANGER, "Sam Seller");
await pair(REF, FRIEND, U(90));
await job(REF, U(50)); // the referrer qualified with a job
const buy = await order(FRIEND, STRANGER, 500); // the friend buys from a stranger: the pair is earned
check("the friend's purchase pays the pair", (await credits([REF, FRIEND])).length === 2);
await refund(buy, "refund_request_full");
let n = await note(FRIEND);
check("the buyer is told it was THEIR purchase", n?.message?.startsWith("Your Declutter purchase was refunded"), JSON.stringify(n));
n = await note(REF);
check("the referrer is told it was the friend's order, on hold, in Spanish", n?.title === "Su bono por referido está en espera" && n.message.startsWith("El pedido de Declutter de Fran F. fue reembolsado"), JSON.stringify(n));

// FTUD-194: a dated removal row, and the friends list says 'removed'.
const rem = (await db.query(`SELECT count(*)::int n FROM public.referral_credit_removals WHERE user_id = ANY($1::uuid[])`, [[REF, FRIEND]])).rows[0]?.n;
check("each credit taken back leaves a dated removal row", rem === 2, String(rem));
const PEND = U(4);
await prof(PEND, "Pat Pending");
await pair(REF, PEND, U(91));
await db.query(`SELECT set_config('request.uid', $1, false)`, [REF]);
const friends = (await db.query(`SELECT friend_first_name, status FROM public.referral_my_friends() ORDER BY friend_first_name`)).rows;
check("friends list: Fran removed, Pat waiting on them", JSON.stringify(friends) === JSON.stringify([{ friend_first_name: "Fran", status: "removed" }, { friend_first_name: "Pat", status: "waiting_them" }]), JSON.stringify(friends));
await db.query(`SELECT set_config('request.uid', $1, false)`, [STRANGER]);
const none = (await db.query(`SELECT count(*)::int n FROM public.referral_my_friends()`)).rows[0].n;
check("the list answers only for the caller", none === 0, String(none));

// FTUD-195: a paid-out $5 stands, and staff are not asked to settle it.
const E = U(8), F = U(9);
await prof(E, "Eve"); await prof(F, "Finn");
await pair(E, F, U(93));
const cashed = await order(F, E, 100);
await db.query(`UPDATE public.referral_credits SET redeemed = true, stripe_transfer_id = 'tr_x' WHERE user_id = $1`, [E]);
await refund(cashed, "not_as_described");
const staff = (await db.query(`SELECT count(*)::int n FROM public.error_logs WHERE severity = 'error'`)).rows[0].n;
check("no staff error for a paid-out bonus", staff === 0, String(staff));
const stands = (await db.query(`SELECT count(*)::int n FROM public.error_logs WHERE tags->>'source' = 'referral_bonus_paid_out_stands' AND severity = 'info'`)).rows[0].n;
check("an info record says the paid-out $5 stands", stands === 1, String(stands));
const c = await credits([E]);
check("the cashed-out credit stays", c.length === 1 && c[0].redeemed === true, JSON.stringify(c));

console.log(fail ? `\n${fail} FAILED` : "\nALL PASS");
process.exit(fail ? 1 : 0);
