#!/usr/bin/env node
/**
 * DEC-140 (owner Q23 pick A, 2026-12-15): a Declutter refund back to gift balance folds into the buyer's spendable
 * card from the same donation, so the balance stays on ONE card (checkout takes one card).
 *   (1) $50 gift, $20 gift-only order: the redeem left a $30 leftover. A $20 refund adds to that card ($50), no new
 *       card; the order's gift net drops to 0; the ledger row is written once.
 *   (2) the same refund key again: already_restored, the card stays $50 (never a second credit).
 *   (3) a gift spent in full (no leftover): the give-back is a new child card, as before.
 *   (4) a spendable card from ANOTHER donation is never folded into (the revoke tree stays per donation).
 *   (5) a donation that was refunded: the give-back stays an unspendable child; the 'paid' leftover is untouched.
 *   (6) restores stay capped at the gift's net across both kinds of record; grants service_role only; replays 3x.
 *   (7)-(10) review MUST-FIX: two refunds on a gift spent in full: the second never folds into the card the first
 *       minted (gift net $35, not $30); a retry reports the cents restored, not the card's amount after spending; spending
 *       the minted card never raises the net. Two refunds into a leftover fold once each. A job-refund card is never
 *       folded into. A card minted before the ledger still counts once.
 *
 *   node src/test/pglite/declutterGiftRestoreFolds.pglite.mjs                     # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/declutterGiftRestoreFolds.pglite.mjs  # RED: (1) mints a second card
 *
 * Real: restore_gift_card_for_declutter_order and declutter_order_gift_net_cents, newest definitions (this file applied
 * 3x; skip = the 20261105030604 definitions). Stubbed, said so: the two tables reduced to the columns read, rows
 * written directly in the shape redeem_gift_card_for_declutter_order leaves them. pglite loads from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261215194701_declutter_gift_restore_folds_into_card.sql";
const skip = process.env.NEW_MIGRATION === "skip";

/** The newest definition of public.<name> in any migration sorting before `before` (any dollar-quote tag). */
function definitionBefore(name, before) {
  let last = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
    for (const m of sql.matchAll(head)) {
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
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `dec14000-0000-0000-0000-${String(n).padStart(12, "0")}`;

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, gift_card_id uuid,
  gift_cents integer NOT NULL DEFAULT 0, total_cents integer, setup_fee_cents integer NOT NULL DEFAULT 0, stripe_payment_intent_id text);
CREATE TABLE public.gift_cards (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), donor_id uuid, recipient_id uuid, recipient_email text,
  amount numeric NOT NULL, status text NOT NULL, payment_status text, category text, message text, occasion text, design_id text,
  parent_credit_id uuid, job_id uuid, declutter_order_id uuid, split_for_declutter_order_id uuid,
  restored_from_declutter_order_id uuid, restored_declutter_refund_key text UNIQUE, restored_from_job_id uuid, expires_at timestamptz, redeemed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp());
`);
if (skip) {
  for (const fn of ["declutter_order_gift_net_cents", "restore_gift_card_for_declutter_order"]) await db.exec(definitionBefore(fn, THIS));
} else {
  for (let k = 1; k <= 3; k++) await db.exec(readFileSync(MIG_DIR + THIS, "utf8"));
}
const q = async (s, p = []) => (await db.query(s, p)).rows;
const sq = async (sql, p) => { try { return (await q(sql, p))[0]; } catch (e) { return { error: e.message }; } };
const restore = async (o, k, c) => (await sq(`SELECT public.restore_gift_card_for_declutter_order($1, $2, $3) AS r`, [o, k, c]))?.r;
const net = async (o) => (await sq(`SELECT public.declutter_order_gift_net_cents($1) AS v`, [o]))?.v;
const cents = (n) => Math.round(Number(n) * 100);
const giftsOf = async (uid) => q(`SELECT * FROM public.gift_cards WHERE recipient_id = $1 ORDER BY created_at`, [uid]);
const spendable = async (uid) => (await giftsOf(uid)).filter((g) => ["sent", "available"].includes(g.status) && g.payment_status === "paid");

/** A gift-only order the way the redeem leaves it: the gift lowered to what it paid and redeemed, the leftover split off. */
async function giftOrder(buyer, donor, faceCents, orderCents, paid = "paid") {
  const g = (await q(`INSERT INTO public.gift_cards (donor_id, recipient_id, amount, status, payment_status)
    VALUES ($1, $2, $3, 'sent', $4) RETURNING id`, [donor, buyer, faceCents / 100, paid]))[0].id;
  const o = (await q(`INSERT INTO public.declutter_orders (buyer_id, gift_card_id, gift_cents, total_cents)
    VALUES ($1, $2, $3, $3) RETURNING id`, [buyer, g, orderCents]))[0].id;
  await q(`UPDATE public.gift_cards SET status = 'redeemed', redeemed_at = now(), declutter_order_id = $2, amount = $3 WHERE id = $1`,
    [g, o, orderCents / 100]);
  let leftover = null;
  if (faceCents > orderCents) {
    leftover = (await q(`INSERT INTO public.gift_cards (donor_id, recipient_id, amount, status, payment_status, parent_credit_id, split_for_declutter_order_id)
      VALUES ($1, $2, $3, 'sent', 'paid', $4, $5) RETURNING id`, [donor, buyer, (faceCents - orderCents) / 100, g, o]))[0].id;
  }
  return { g, o, leftover };
}

// (1) + (2)
const B1 = U(1), D1 = U(101);
const a = await giftOrder(B1, D1, 5000, 2000);
const r1 = await restore(a.o, "declutter_refund:a1", 2000);
const s1 = await spendable(B1);
check(r1?.outcome === "restored" && s1.length === 1 && s1[0].id === a.leftover && cents(s1[0].amount) === 5000,
  "(1) the refund folds into the leftover card: one card holds the whole $50", JSON.stringify({ r1, s1: s1.map((g) => [g.id, g.amount]) }));
check(await net(a.o) === 0, "(1) the order's gift net drops by what came back", String(await net(a.o)));
const r2 = await restore(a.o, "declutter_refund:a1", 2000);
const s2 = await spendable(B1);
check(r2?.outcome === "already_restored" && s2.length === 1 && cents(s2[0].amount) === 5000,
  "(2) the same refund key never credits twice", JSON.stringify(r2));
check((await restore(a.o, "declutter_refund:a2", 100))?.outcome === "nothing_to_restore" && cents((await spendable(B1))[0].amount) === 5000,
  "(6) a further refund past the gift's net restores nothing");

// (3) spent in full: a child, as before.
const B3 = U(3), D3 = U(103);
const c = await giftOrder(B3, D3, 2000, 2000);
const r3 = await restore(c.o, "declutter_refund:c1", 1500);
const s3 = await spendable(B3);
check(r3?.outcome === "restored" && s3.length === 1 && s3[0].parent_credit_id === c.g && s3[0].restored_from_declutter_order_id === c.o
  && cents(s3[0].amount) === 1500, "(3) a gift spent in full comes back as one new card", JSON.stringify(r3));
check(await net(c.o) === 500, "(3) the net counts the child record", String(await net(c.o)));

// (4) another donation's card is never folded into.
const B4 = U(4);
const other = (await q(`INSERT INTO public.gift_cards (donor_id, recipient_id, amount, status, payment_status) VALUES ($1, $2, 100, 'sent', 'paid') RETURNING id`, [U(204), B4]))[0].id;
const d = await giftOrder(B4, U(104), 2000, 2000);
const r4 = await restore(d.o, "declutter_refund:d1", 2000);
check(r4?.outcome === "restored" && r4?.credit_id !== other && cents((await q(`SELECT amount FROM public.gift_cards WHERE id = $1`, [other]))[0].amount) === 10000,
  "(4) a card from another donation keeps its amount; the give-back is its own card", JSON.stringify(r4));

// (5) a refunded donation: the give-back is unspendable and nothing folds.
const B5 = U(5);
const e = await giftOrder(B5, U(105), 5000, 2000, "refunded");
await q(`UPDATE public.gift_cards SET payment_status = 'paid' WHERE id = $1`, [e.leftover]);
const r5 = await restore(e.o, "declutter_refund:e1", 2000);
check(r5?.outcome === "restored" && r5?.payment_status === "refunded" && cents((await q(`SELECT amount FROM public.gift_cards WHERE id = $1`, [e.leftover]))[0].amount) === 3000,
  "(5) a refunded donation never folds; its give-back keeps the refunded status", JSON.stringify(r5));

// (7) review MUST-FIX: two refunds on a gift spent in full. The first mints a card; the second never folds into that
// minted card (it would be counted twice in the gift net), and a retry reports the cents restored, not what the card
// holds now.
const B7 = U(7);
const h = await giftOrder(B7, U(107), 5000, 5000);
const r7a = await restore(h.o, "declutter_refund:h1", 1000);
const r7b = await restore(h.o, "declutter_refund:h2", 500);
const minted7 = r7a?.credit_id;
check(r7a?.outcome === "restored" && r7b?.outcome === "restored" && r7b?.credit_id !== minted7
  && cents((await q(`SELECT amount FROM public.gift_cards WHERE id = $1`, [minted7]))[0]?.amount) === 1000,
  "(7) a second refund never adds into a card an earlier refund minted", JSON.stringify({ r7a, r7b }));
check(await net(h.o) === 3500, "(7) the gift net is $50 - $10 - $5 = $35 (each give-back subtracted once)", String(await net(h.o)));
// The buyer spends part of the minted card (a redeem lowers its amount); a retry still reports what was restored.
await q(`UPDATE public.gift_cards SET amount = 4 WHERE id = $1`, [minted7]);
const r7c = await restore(h.o, "declutter_refund:h1", 1000);
const r7d = await restore(h.o, "declutter_refund:h2", 500);
check(r7c?.outcome === "already_restored" && r7c?.restore_cents === 1000 && r7d?.outcome === "already_restored" && r7d?.restore_cents === 500,
  "(7) a retry reports the cents that key restored, not the card's amount now", JSON.stringify({ r7c, r7d }));
check(await net(h.o) === 3500, "(7) spending the minted card never raises the order's gift net", String(await net(h.o)));
const r7e = await restore(h.o, "declutter_refund:h3", 9999);
check(r7e?.outcome === "restored" && r7e?.restore_cents === 3500 && await net(h.o) === 0,
  "(7) the cap still holds: the rest of the gift, and not a cent more", JSON.stringify({ r7e, net: await net(h.o) }));

// (8) two refunds with a leftover: both fold into the redeem's leftover, each once.
const B8 = U(8);
const k8 = await giftOrder(B8, U(108), 5000, 2000);
await restore(k8.o, "declutter_refund:k1", 500);
await restore(k8.o, "declutter_refund:k2", 500);
const s8 = await spendable(B8);
check(s8.length === 1 && s8[0].id === k8.leftover && cents(s8[0].amount) === 4000 && await net(k8.o) === 1000,
  "(8) two refunds into the leftover: one card at $40, gift net $10", JSON.stringify({ s8: s8.map((g) => [g.id, g.amount]), net: await net(k8.o) }));

// (9) a card a JOB refund minted from the same donation is never folded into: restore_gift_card_for_job compares its
// cents on a retry (process-scheduled-payouts), so changing its amount would turn that retry into a manual alert.
const B9 = U(9), D9 = U(109);
const m = await giftOrder(B9, D9, 2000, 2000);
const jobCard = (await q(`INSERT INTO public.gift_cards (donor_id, recipient_id, amount, status, payment_status, parent_credit_id, restored_from_job_id)
  VALUES ($1, $2, 7, 'sent', 'paid', $3, $4) RETURNING id`, [D9, B9, m.g, U(909)]))[0].id;
const r9 = await restore(m.o, "declutter_refund:m1", 1200);
check(r9?.outcome === "restored" && r9?.credit_id !== jobCard && cents((await q(`SELECT amount FROM public.gift_cards WHERE id = $1`, [jobCard]))[0].amount) === 700
  && await net(m.o) === 800, "(9) a job-refund card keeps its $7; the Declutter give-back is its own card", JSON.stringify({ r9, net: await net(m.o) }));

// (10) a card minted before this change (no ledger row) still counts in the gift net, once.
const B10 = U(10);
const lg = await giftOrder(B10, U(110), 3000, 3000);
await q(`INSERT INTO public.gift_cards (donor_id, recipient_id, amount, status, payment_status, parent_credit_id, restored_from_declutter_order_id, restored_declutter_refund_key)
  VALUES ($1, $2, 10, 'sent', 'paid', $3, $4, 'declutter_refund:legacy')`, [U(110), B10, lg.g, lg.o]);
check(await net(lg.o) === 2000, "(10) a give-back minted before this change still counts in the gift net", String(await net(lg.o)));
const r10 = await restore(lg.o, "declutter_refund:legacy", 1000);
check(r10?.outcome === "already_restored", "(10) its key still answers already_restored", JSON.stringify(r10));

if (!skip) {
  for (const sig of ["public.restore_gift_card_for_declutter_order(uuid, text, integer)", "public.declutter_order_gift_net_cents(uuid)"]) {
    const acl = (await q(`SELECT has_function_privilege('anon', '${sig}', 'EXECUTE') a, has_function_privilege('authenticated', '${sig}', 'EXECUTE') u,
      has_function_privilege('service_role', '${sig}', 'EXECUTE') s`))[0];
    check(!acl.a && !acl.u && acl.s, `(6) grants on ${sig}: anon ${acl.a} authenticated ${acl.u} service_role ${acl.s}`);
  }
  const t = (await q(`SELECT has_table_privilege('authenticated', 'public.declutter_gift_restores', 'SELECT') u, has_table_privilege('anon', 'public.declutter_gift_restores', 'SELECT') a`))[0];
  check(!t.u && !t.a, "(6) the restore ledger is not readable by members");
}

console.log(failures ? `\n${failures} FAILED` : "\nall PASS");
process.exit(failures ? 1 : 0);
