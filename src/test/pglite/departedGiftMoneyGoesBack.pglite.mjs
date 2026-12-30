#!/usr/bin/env node
/**
 * PGlite proof for *_departed_gift_money_goes_back.sql (owner 2026-12-30, question 1): a deleted account's unspent gift
 * card money is queued by the real purge_user_data and claimed once, for the unspent part, on the payment that bought it.
 *
 *   node src/test/pglite/departedGiftMoneyGoesBack.pglite.mjs                # GREEN, applied 3x
 *   MUTANT=<name> node src/test/pglite/departedGiftMoneyGoesBack.pglite.mjs  # each must FAIL
 *
 * Real: purge_user_data (its newest full text; every step but the gift one sits behind a table check or runs on the small
 * tables below). Stubbed: only tables.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_departed_gift_money_goes_back.sql"));
let FIX = readMigration(FILE);
const MUTANTS = {
  anyone: ["WHERE g.recipient_id = p_user_id\n", "WHERE true\n"],
  spentToo: ["     AND g.status IN ('sent', 'available', 'reserved')\n  ON", "\n  ON"],
  accountStillThere: ["q.status = 'waiting' AND g.recipient_id IS NULL AND", "q.status = 'waiting' AND", " OR v_gift.recipient_id IS NOT NULL OR", " OR"],
  leaveOpen: ["      UPDATE public.gift_cards g SET payment_status = 'refunded' WHERE g.id = v_gift.id;\n", ""],
  twice: ["q.status = 'sending' AND q.claimed_at < now() - interval '10 minutes'", "q.status = 'sending'"],
  noWalk: ["ORDER BY up.hop DESC LIMIT 1", "ORDER BY up.hop LIMIT 1"],
  keepsRefunded: ["UPDATE public.gift_cards g SET payment_status = 'paid' WHERE g.id = d.gift_card_id AND g.payment_status = 'refunded';", "NULL;"],
  anyRefund: ["AND d.stripe_refund_id IS NOT DISTINCT FROM p_stripe_refund_id", ""],
  open: ["REVOKE ALL ON FUNCTION public.claim_departed_gift_refunds(integer) FROM PUBLIC, anon, authenticated;", ""],
};
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const pairs = MUTANTS[m] ?? [];
  for (let i = 0; i < pairs.length || i === 0; i += 2) {
    if (!pairs[i] || !FIX.includes(pairs[i])) throw new Error(`mutant ${m}: anchor not found`);
    FIX = FIX.replace(pairs[i], pairs[i + 1]);
  }
}
const { check, failures } = checker();
const U = (n) => `a0000000-0000-4000-8000-00000000000${n}`;
const G = (n) => `b0000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const [GONE, OTHER, BUYER] = [U(1), U(2), U(3)];

const db = new PGlite();
const q = async (s, a) => (await db.query(s, a)).rows;
const err = async (s, a) => { try { await db.query(s, a); return ""; } catch (e) { return `${e.code} ${e.message}`; } };
await db.exec(`
SET check_function_bodies = off;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
INSERT INTO auth.users VALUES ('${GONE}', 'gone@example.test'), ('${OTHER}', 'other@example.test'), ('${BUYER}', 'buyer@example.test');
CREATE TABLE public.profiles (id uuid DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE, full_name text, phone text, avatar_url text, insurance_url text, license_url text,
  date_of_birth date, location text, latitude numeric, longitude numeric, zip_code text, bio text, business_name text, emergency_contact_name text,
  emergency_contact_phone text, portfolio_urls text[], extra_comments text, hear_about_us text, tools_equipment text[], email text, anonymized_at timestamptz,
  license_reviewed_by uuid, insurance_reviewed_by uuid);
INSERT INTO public.profiles (user_id, email) VALUES ('${GONE}', 'gone@example.test');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, payment_status text, location text, latitude numeric, longitude numeric,
  description text, special_requirements text, materials_note text, cancelled_by uuid, disputed_by uuid, offered_to_helper_id uuid);
CREATE TABLE public.job_access_notes (job_id uuid);
CREATE TABLE public.reviews (id uuid, job_id uuid);
CREATE TABLE public.applications (id uuid, job_id uuid);
CREATE TABLE public.messages (id uuid, sender_id uuid);
CREATE TABLE public.notifications (id uuid, user_id uuid);
CREATE TABLE public.push_tokens (id uuid, user_id uuid);
CREATE TABLE public.notification_preferences (id uuid, user_id uuid);
CREATE TABLE public.payout_transfers (id uuid, job_id uuid, helper_id uuid, helper_redacted_at timestamptz);
CREATE TABLE public.gift_cards (id uuid PRIMARY KEY, donor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, recipient_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recipient_email text, amount numeric NOT NULL CHECK (amount > 0), status text NOT NULL, payment_status text NOT NULL CHECK (payment_status IN ('pending','paid','refunded','abandoned')),
  stripe_payment_intent_id text, stripe_session_id text, parent_credit_id uuid REFERENCES public.gift_cards(id) ON DELETE SET NULL, job_id uuid);
CREATE UNIQUE INDEX ON public.gift_cards (stripe_payment_intent_id) WHERE stripe_payment_intent_id IS NOT NULL;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
`);
await db.exec(newestFunctionSql("purge_user_data").sql);

const card = (n, o) => q(`INSERT INTO public.gift_cards (id, donor_id, recipient_id, recipient_email, amount, status, payment_status, stripe_payment_intent_id, stripe_session_id, parent_credit_id)
  VALUES ($1, '${BUYER}', $2, 'x@example.test', $3, $4, $5, $6, $7, $8)`,
  [G(n), o.to === undefined ? GONE : o.to, o.amount, o.status ?? "sent", o.pay ?? "paid", o.pi ?? null, o.pi ? `cs_test_${n}` : null, o.parent ? G(o.parent) : null]);
await card(1, { amount: 50, pi: "pi_whole" });                               // never used
await card(2, { amount: 100, pi: "pi_part", status: "redeemed" });           // spent $80 on a job
await card(3, { amount: 20, parent: 2 });                                    // its leftover
await card(4, { amount: 12.34, parent: 3, status: "available" });            // a leftover of the leftover
await card(5, { amount: 30, pi: "pi_open", status: "reserved" });            // on an open checkout
await card(6, { amount: 40, pi: "pi_back", pay: "refunded" });               // the buyer already got it back
await card(7, { amount: 25, pi: "pi_other", to: OTHER });                    // someone else's
await card(8, { amount: 15, pi: "pi_unclaimed", to: null });                 // emailed, never claimed by anyone
await card(9, { amount: 10, pi: "pi_pending", pay: "pending" });             // never paid for
await card(10, { amount: 9 });                                               // an old row with no payment on it
await card(11, { amount: 33, pi: "pi_openspent", status: "reserved" });      // on a checkout that will go through

for (let i = 0; i < 3; i++) await db.exec(FIX);
check("applies 3x (replay-safe)", true);
const def = (await q(`SELECT pg_get_functiondef('public.purge_user_data(uuid)'::regprocedure) AS d`))[0].d;
check("purge_user_data calls it once, before the card loses its email", def.split("PERFORM public.queue_departed_gift_refunds(p_user_id);").length === 2
  && def.indexOf("queue_departed_gift_refunds") < def.indexOf("SET recipient_email = NULL"));

// Refusals.
check("NULL person refused", /22023/.test(await err(`SELECT public.queue_departed_gift_refunds(NULL)`)));
check("NULL and silly limits refused", /22023/.test(await err(`SELECT * FROM public.claim_departed_gift_refunds(NULL)`)) && /22023/.test(await err(`SELECT * FROM public.claim_departed_gift_refunds(0)`)));
check("NULL id, NULL outcome, unknown outcome refused", /22023/.test(await err(`SELECT public.finish_departed_gift_refund(NULL, 'sent', 're_1')`))
  && /22023/.test(await err(`SELECT public.finish_departed_gift_refund('${G(1)}', NULL, 're_1')`)) && /22023/.test(await err(`SELECT public.finish_departed_gift_refund('${G(1)}', 'paid', 're_1')`)));
check("sent with no Stripe id refused", /22023/.test(await err(`SELECT public.finish_departed_gift_refund('${G(1)}', 'sent', NULL)`)));
check("an id nobody has", (await q(`SELECT public.finish_departed_gift_refund('${G(1)}', 'sent', 're_1') AS r`))[0].r === "not_found");
for (const role of ["anon", "authenticated"]) {
  await db.exec(`SET ROLE ${role}`);
  const no = [await err(`SELECT public.queue_departed_gift_refunds('${OTHER}')`), await err(`SELECT * FROM public.claim_departed_gift_refunds(5)`),
    await err(`SELECT public.finish_departed_gift_refund('${G(1)}', 'sent', 're_1')`), await err(`SELECT * FROM public.departed_gift_refunds`)];
  await db.exec(`RESET ROLE`);
  check(`${role} can run none of it and read none of it`, no.every((e) => /^42501/.test(e)), JSON.stringify(no));
}

// Before anyone is deleted nothing goes anywhere.
const claim = async () => (await q(`SELECT * FROM public.claim_departed_gift_refunds(100)`));
check("nobody deleted: nothing is claimed", (await claim()).length === 0 && (await q(`SELECT count(*)::int n FROM public.departed_gift_refunds`))[0].n === 0);

await q(`SELECT public.purge_user_data($1)`, [GONE]);
const queued = (await q(`SELECT gift_card_id FROM public.departed_gift_refunds ORDER BY 1`)).map((r) => r.gift_card_id);
check("the purge queues every paid, unspent card of that person and no other", JSON.stringify(queued) === JSON.stringify([1, 3, 4, 5, 10, 11].map(G)), JSON.stringify(queued));
await q(`SELECT public.purge_user_data($1)`, [GONE]);
check("a purge run again queues nothing twice", (await q(`SELECT count(*)::int n FROM public.departed_gift_refunds`))[0].n === 6);
check("the account is still there (its sign-in was not deleted): nothing is claimed", (await claim()).length === 0);

await db.exec(`DELETE FROM auth.users WHERE id = '${GONE}'`);
const c1 = await claim();
const by = Object.fromEntries(c1.map((r) => [r.gift_card_id, r]));
check("claimed: the whole card, both leftovers, and the row with no payment", c1.length === 4, JSON.stringify(c1));
check("the whole card: $50 on its own payment", by[G(1)]?.amount_cents === 5000 && by[G(1)]?.payment_intent_id === "pi_whole" && by[G(1)]?.checkout_session_id === "cs_test_1" && by[G(1)]?.buyer_id === BUYER);
check("part spent: only the $20 left, on the payment that bought the $100 card", by[G(3)]?.amount_cents === 2000 && by[G(3)]?.payment_intent_id === "pi_part");
check("a leftover two steps down finds the same payment, to the cent", by[G(4)]?.amount_cents === 1234 && by[G(4)]?.payment_intent_id === "pi_part");
check("no payment anywhere up the tree is said so, never guessed", by[G(10)]?.payment_intent_id === null && by[G(10)]?.checkout_session_id === null);
const pay = async (n) => (await q(`SELECT payment_status p FROM public.gift_cards WHERE id = $1`, [G(n)]))[0].p;
check("a claimed card is closed before Stripe is asked", (await pay(1)) === "refunded" && (await pay(3)) === "refunded");
check("the spent card, the other person's and the unclaimed one are untouched", (await pay(2)) === "paid" && (await pay(7)) === "paid" && (await pay(8)) === "paid");
check("a second claim a moment later finds none", (await claim()).length === 0);

const fin = async (n, ...a) => (await q(`SELECT public.finish_departed_gift_refund($1, $2, $3, $4) r`, [by[G(n)].id, a[0], a[1] ?? null, a[2] ?? null]))[0].r;
check("sent, then a second report of it", (await fin(1, "sent", "re_whole")) === "sent" && (await fin(1, "sent", "re_whole")) === "already");
await db.exec(`UPDATE public.departed_gift_refunds SET claimed_at = now() - interval '11 minutes' WHERE status IN ('sending', 'sent')`);
const c2 = await claim();
check("11 minutes later only the ones with no answer come back, same id and amount", JSON.stringify(c2.map((r) => r.gift_card_id).sort()) === JSON.stringify([3, 4, 10].map(G))
  && c2.find((r) => r.gift_card_id === G(3)).id === by[G(3)].id && c2.find((r) => r.gift_card_id === G(3)).amount_cents === 2000 && c2.every((r) => r.tries === 2), JSON.stringify(c2));
check("the bank said no: the team's, and the card reads paid (the money is still here)", (await fin(3, "needs_team", null, "too old")) === "needs_team" && (await pay(3)) === "paid");
check("a refused one is never claimed again, and nobody can hold the card", !(await claim()).some((r) => r.gift_card_id === G(3))
  && (await q(`SELECT recipient_id, recipient_email FROM public.gift_cards WHERE id = $1`, [G(3)]))[0].recipient_email === null);
check("a refused one cannot be reported sent", (await fin(3, "sent", "re_x")) === "not_sending");
check("a refund the bank refuses later: another refund's failure changes nothing", (await fin(1, "needs_team", "re_else", "failed")) === "not_sending" && (await pay(1)) === "refunded");
check("...and its own does", (await fin(1, "needs_team", "re_whole", "failed")) === "needs_team" && (await pay(1)) === "paid");

// The two on a checkout.
check("on an open checkout: waits", (await q(`SELECT count(*)::int n FROM public.departed_gift_refunds WHERE gift_card_id IN ('${G(5)}', '${G(11)}') AND status = 'waiting'`))[0].n === 2);
await db.exec(`UPDATE public.gift_cards SET status = 'sent' WHERE id = '${G(5)}'; UPDATE public.gift_cards SET status = 'redeemed' WHERE id = '${G(11)}'`);
const c3 = await claim();
check("let go: goes back; spent: closed, never sent back", c3.length === 1 && c3[0].gift_card_id === G(5) && c3[0].amount_cents === 3000
  && (await q(`SELECT status FROM public.departed_gift_refunds WHERE gift_card_id = '${G(11)}'`))[0].status === "used" && (await pay(11)) === "paid", JSON.stringify(c3));

// The migration refuses to ship half when the step moved.
await db.exec(`CREATE OR REPLACE FUNCTION public.purge_user_data(p_user_id uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$`);
check("a purge_user_data without the gift step stops the migration", /exactly once/.test(await (async () => { try { await db.exec(FIX); return ""; } catch (e) { return e.message; } })()));
await db.close();
if (failures()) { console.log(`${failures()} FAIL`); process.exit(1); }
console.log("ALL CHECKS PASSED");
