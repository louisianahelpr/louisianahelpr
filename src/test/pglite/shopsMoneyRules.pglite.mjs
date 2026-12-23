/**
 * The Shops money rules (owner, docs/OWNER-DECISIONS.md, 2026-12-22 "SHOPS MONEY"), proven over the REAL functions:
 * every migration is replayed into PGlite, then the 20261222200300-59 set is applied three times.
 *
 *   node src/test/pglite/shopsMoneyRules.pglite.mjs                       GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/shopsMoneyRules.pglite.mjs    RED: the rules as they were before
 *   ONLY=SHO-263 ...                                                      one section
 */
import { readdirSync, readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const FIRST = "20261222200300";
const LAST = "20261223110909"; // the round 4 gaps (SHO-301 repeats and the rest)
const SKIP = process.env.NEW_MIGRATION === "skip";
const ONLY = process.env.ONLY;

const db = await allMigrationsDb({ before: FIRST });
if (!SKIP) {
  const mine = readdirSync(MIGRATIONS_DIR).filter((f) => f.slice(0, 14) >= FIRST && f.slice(0, 14) <= LAST).sort();
  for (let pass = 1; pass <= 3; pass++) {
    for (const f of mine) {
      try {
        await db.exec(readFileSync(MIGRATIONS_DIR + f, "utf8"));
      } catch (e) {
        throw new Error(`pass ${pass}, ${f}: ${e.message}`);
      }
    }
  }
}

let failed = 0;
const check = (cond, name, got) => {
  if (!cond) failed++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : `  got ${JSON.stringify(got)}`}`);
};
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
const one = async (sql, args = []) => (await rows(sql, args))[0];
/** The error's message, or null when it went through. */
const refusal = async (fn) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.message;
  }
};

const SELLER = "00000000-0000-4000-8000-0000000000a1";
const BUYER = "00000000-0000-4000-8000-0000000000b1";
const ADMIN = "00000000-0000-4000-8000-0000000000c1";
const SHOP = "00000000-0000-4000-8000-0000000000d1";
let seq = 0;
const uuid = () => `00000000-0000-4000-9000-${String(++seq).padStart(12, "0")}`;

/** Fixture rows go in with triggers off; every call under test runs with them on. */
const seed = async (fn) => {
  await db.exec("SET session_replication_role = replica");
  try {
    await fn();
  } finally {
    await db.exec("SET session_replication_role = origin");
  }
};
const insert = async (table, row) => {
  const cols = Object.keys(row);
  await db.query(`INSERT INTO public.${table} (${cols.join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
};
const as = async (user, sql, args = []) => {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user ?? ""]);
  try {
    return await rows(sql, args);
  } finally {
    await db.query("SELECT set_config('request.jwt.claim.sub', '', false)");
  }
};

await seed(async () => {
  for (const [id, name, role] of [[SELLER, "Remy Baker", "customer"], [BUYER, "Dana Buyer", "customer"], [ADMIN, "Ada Admin", "admin"]]) {
    const email = `${name.split(" ")[0].toLowerCase()}@shop-proof.org`;
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [id, email]);
    await insert("profiles", { user_id: id, full_name: name, email });
    await insert("user_roles", { user_id: id, role });
  }
  await insert("shops", { id: SHOP, owner_id: SELLER, name: "Remy's Bench", category: "home_goods", area_label: "Lafayette", pin_lat: 30.22, pin_lng: -92.02, delivers: true, delivery_fee_cents: 800 });
});

/** One order with its line, straight in the state under test. Money adds up by the rule in force. */
async function order({ status = "accepted", items = 2000, delivery = 0, feeOnDelivery = !SKIP, readyInDays = 3, kind = "made", ...over } = {}) {
  const id = uuid();
  const premium = Math.round((items + (feeOnDelivery ? delivery : 0)) * 0.05) + 70;
  const held = status !== "awaiting_hold";
  await seed(async () => {
    const { d } = await one("SELECT ((now() AT TIME ZONE 'America/Chicago')::date + $1::int)::text AS d", [readyInDays]);
    await insert("shop_orders", {
      id, shop_id: SHOP, buyer_id: BUYER, seller_id: SELLER, status, ready_date: d, cancel_policy: "until_24h_before_ready",
      items_cents: items, premium_cents: premium, delivery_cents: delivery, total_cents: items + premium + delivery,
      ...(delivery ? { fulfillment: "shop_delivers", delivery_miles: 4 } : {}),
      ...(held ? { stripe_payment_intent_id: `pi_${seq}`, held_at: new Date(), accept_by: new Date() } : {}),
      ...(held && status !== "awaiting_accept" ? { captured_at: new Date(), accepted_at: new Date() } : {}),
      ...over,
    });
    await insert("shop_order_lines", { order_id: id, title: "Oak spoon", kind, unit_cents: items, quantity: 1, line_cents: items });
  });
  return id;
}
const orderRow = (id) => one("SELECT * FROM public.shop_orders WHERE id = $1", [id]);
const section = async (name, fn) => {
  if (ONLY && !name.includes(ONLY)) return;
  console.log(`\n${name}`);
  try {
    await fn();
  } catch (e) {
    check(false, `${name} ran to the end`, e.message);
  }
};

await section("SHO-201: the 5% is on the items plus the shop's own delivery fee", async () => {
  const id = await order({ status: "awaiting_hold" });
  const r = await rows("SELECT public.shop_set_order_delivery($1, $2, '101 Oak St', NULL, 'Lafayette', '70501', 30.25, -92.02) AS r", [id, BUYER]);
  const o = await orderRow(id);
  check(o.premium_cents === 210, "$20 of items and an $8 delivery: the fee is 5% of $28 plus 70 cents", o.premium_cents);
  check(o.total_cents === 2000 + 800 + 210, "the total adds up", o.total_cents);
  check(r[0].r?.premium_cents === 210, "the checkout is told the fee it must charge", r[0].r);
  const old = await refusal(() => order({ delivery: 800, feeOnDelivery: false }));
  check(old === null, "an order placed under the old rule still stands", old);
  // A deposit alone holds half of every part: 3199 - 1599 = 1600, less 95 tax, 400 delivery and 20 (half of the 40-cent
  // fee on the delivery) = 1085: half the item price plus half of that price's own fee.
  const tax = { delivery: 800, tax_cents: 189, total_cents: 3199 };
  const base = async (x) => (await one("SELECT taxed_base_cents AS b FROM public.shop_refund_amounts($1, 'buyer_cancelled')", [x])).b;
  const dep = await base(await order({ ...tax, payment_plan: "deposit_50", deposit_cents: 1600, balance_cents: 1599 }));
  check(dep === 1085, "a deposit's refund reads its tax on the deposit's own items and fee", dep);
  const full = await base(await order(tax));
  check(full === 2170, "a fully paid order's base is the items and their fee", full);
});

const HANDOVER_PHOTO = (id) => `${SELLER}/shops/handover/${id}/a.jpg`;
const lateCancel = async (id) => (await as(BUYER, "SELECT public.shops_buyer_cancel_order($1, 'late') AS r", [id]))[0].r;
const payout = (id) => one("SELECT * FROM public.shop_payouts WHERE order_id = $1", [id]);

await section("SHO-321: the shop's delivery fee goes back on a late cancel when no trip was made", async () => {
  const id = await order({ delivery: 800, readyInDays: 0 });
  const q = (await as(BUYER, "SELECT public.shops_order_cancel_quote($1) AS r", [id]))[0].r;
  check(q.free === false && q.refund_cents === 800, "the quote gives the $8 back", q);
  const r = await lateCancel(id);
  check(r.delivery_refund_cents === 800, "so does the cancel", r);
  check((await payout(id))?.items_cents === 2000, "the shop is paid for the items only", await payout(id));
  const due = await rows("SELECT * FROM public.shop_delivery_refunds WHERE order_id = $1", [id]);
  check(due.length === 1 && due[0].reason === "no_trip" && due[0].refund_cents === 800, "one refund row is waiting to be sent", due);
  check((await rows("SELECT * FROM public.shop_delivery_refunds_due(50) d WHERE d.order_id = $1", [id])).length === 1, "and the sender picks it up");
  const note = await one("SELECT message FROM public.notifications WHERE user_id = $1 AND title = 'Order cancelled' AND link LIKE '%' || $2", [BUYER, id]);
  check(/The \$8 you paid for delivery is coming back/.test(note?.message), "the buyer is told", note);

  const left = await order({ delivery: 800, readyInDays: 0, handover_mode: "porch" });
  await seed(() => insert("shop_handovers", { order_id: left, ready_photo_path: HANDOVER_PHOTO(left), ready_at: new Date() }));
  const r2 = await lateCancel(left);
  check(r2.delivery_refund_cents === 0 && (await payout(left))?.items_cents === 2800, "left at the door: the trip was made, so the shop keeps it", [r2, await payout(left)]);
});

const rpcAs = async (user, fn, id, ...args) => (await as(user, `SELECT public.${fn}($1${args.map((_, i) => `, $${i + 2}`).join("")}) AS r`, [id, ...args]))[0].r;
const strikes = async (id) => (await rows("SELECT * FROM public.shop_strikes WHERE order_id = $1", [id])).length;
const ageNoShow = (id) => seed(() => db.query("UPDATE public.shop_handovers SET no_show_at = no_show_at - interval '49 hours' WHERE order_id = $1", [id]));

await section("SHO-300/SHO-364: a reported no-show waits 48 hours for the buyer's answer", async () => {
  const longAgo = new Date(Date.now() - 4 * 86400e3); // a no-show needs an order accepted before its ready day
  for (const kind of ["made", "service"]) {
    const id = await order({ readyInDays: -1, accepted_at: longAgo, captured_at: longAgo, kind });
    await seed(() => insert("shop_handovers", { order_id: id, ready_at: new Date() }));
    await rpcAs(SELLER, "shops_report_no_show", id);
    check((await orderRow(id)).status === "accepted" && !(await payout(id)) && (await strikes(id)) === 0, `${kind}: nothing is paid and no strike is given yet`, (await orderRow(id)).status);
    const cancel = await refusal(() => rpcAs(BUYER, "shops_buyer_cancel_order", id, "late"));
    check(/no_show_reported/.test(cancel), "the buyer can't cancel around it", cancel);
    await rows("SELECT public.shop_handover_sweep()");
    check((await orderRow(id)).status === "accepted", "the hourly sweep leaves it alone inside 48 hours");
    await ageNoShow(id);
    await rows("SELECT public.shop_handover_sweep()");
    await rows("SELECT public.shop_handover_sweep()");
    const o = await orderRow(id);
    check(o.status === "cancelled" && o.close_reason === "buyer_no_show" && (await payout(id))?.items_cents === 2000 && (await strikes(id)) === 1, "unanswered: closed, the shop paid once, one strike", o.status);
  }
  const id = await order({ readyInDays: -1, accepted_at: longAgo, captured_at: longAgo });
  await seed(() => insert("shop_handovers", { order_id: id, ready_at: new Date() }));
  await rpcAs(SELLER, "shops_report_no_show", id);
  const stranger = await refusal(() => rpcAs(SELLER, "shops_contest_no_show", id));
  check(/order_not_found/.test(stranger), "only the buyer answers", stranger);
  await rpcAs(BUYER, "shops_contest_no_show", id, "I waited 20 minutes");
  await rpcAs(BUYER, "shops_contest_no_show", id);
  await ageNoShow(id);
  await rows("SELECT public.shop_handover_sweep()");
  check((await orderRow(id)).status === "accepted" && !(await payout(id)) && (await strikes(id)) === 0, "answered: the sweep never pays or strikes");
  await rpcAs(ADMIN, "shops_admin_pay_shop", id, "Camera shows no visit");
  check((await payout(id))?.items_cents === 2000 && (await strikes(id)) === 1, "an admin who sides with the shop pays it and the strike lands then", await strikes(id));
});

await section("SHO-263: the shop is paid 24 hours after the buyer's \"I got it\"", async () => {
  const id = await order({ readyInDays: 0 });
  await rpcAs(BUYER, "shops_confirm_pickup", id);
  const due = () => rows("SELECT * FROM public.shop_payouts_due(50) d WHERE d.order_id = $1", [id]);
  const hours = (await one("SELECT extract(epoch FROM next_attempt_at - now()) / 3600 AS h FROM public.shop_payouts WHERE order_id = $1", [id])).h;
  check(Number(hours) > 23 && (await due()).length === 0, "the payout waits a day", hours);
  await rpcAs(BUYER, "shops_report_problem_after_handover", id, "The handle is split");
  await rpcAs(BUYER, "shops_report_problem_after_handover", id, "The handle is split");
  const o = await orderRow(id);
  check(o.status === "accepted" && !(await payout(id)), "a problem in time takes the payout back and opens the order", o.status);
  await rpcAs(ADMIN, "shops_admin_pay_shop", id, "Looked fine in the photos");
  check((await payout(id))?.status === "pending" && (await due()).length === 1, "an admin can still pay the shop, right away");

  const late = await order({ readyInDays: 0 });
  await rpcAs(BUYER, "shops_confirm_pickup", late);
  await seed(() => db.query("UPDATE public.shop_orders SET handed_over_at = now() - interval '25 hours' WHERE id = $1", [late]));
  const no = await refusal(() => rpcAs(BUYER, "shops_report_problem_after_handover", late, "Too late"));
  check(/problem_window_closed/.test(no), "after 24 hours it is final", no);

  const sent = await order({ readyInDays: 0 });
  await rpcAs(BUYER, "shops_confirm_pickup", sent);
  const p = await payout(sent);
  await seed(() => insert("payout_send_marks", { payout_kind: "shop", payout_id: p.id }));
  const paid = await refusal(() => rpcAs(BUYER, "shops_report_problem_after_handover", sent, "Broken"));
  check(/problem_window_closed/.test(paid) && (await payout(sent))?.id === p.id, "money already on its way is never pulled back", paid);

  const debt = await order({ readyInDays: 0 });
  await seed(() => insert("declutter_seller_fee_debts", { source_kind: "ship_label", source_ref: crypto.randomUUID(), seller_id: SELLER, amount_cents: 150, remaining_cents: 150 }));
  await rpcAs(BUYER, "shops_confirm_pickup", debt);
  const took = await payout(debt);
  await rpcAs(BUYER, "shops_report_problem_after_handover", debt, "Wrong color");
  const left = await one("SELECT sum(remaining_cents)::int AS c FROM public.declutter_seller_fee_debts WHERE seller_id = $1", [SELLER]);
  check(took.debt_cents === 150 && left.c === 150, "a card cost the payout had paid down is owed again", [took.debt_cents, left]);
});

await section("SHO-273: Mark ready works once an order is accepted, and says what it does to the free cancel", async () => {
  const readyNote = async (id) => (await one("SELECT message FROM public.notifications WHERE user_id = $1 AND title = 'Your order is ready' AND link LIKE '%' || $2", [BUYER, id]))?.message ?? "";
  const ends = await order({ readyInDays: 5, cancel_policy: "until_handover", ready_tap_cancel: "ends_at_tap", captured_at: new Date(), accepted_at: new Date() });
  const no = await refusal(() => as(SELLER, "SELECT public.shops_mark_ready($1, NULL) AS r", [ends]));
  check(no === null, "a tap five days before the ready date is accepted", no);
  check(/You can no longer cancel for free\.$/.test(await readyNote(ends)), "ends_at_tap: the buyer is told free cancelling ended", await readyNote(ends));

  const runs = await order({ readyInDays: 5, cancel_policy: "until_handover", ready_tap_cancel: "from_day_before", captured_at: new Date(), accepted_at: new Date() });
  await as(SELLER, "SELECT public.shops_mark_ready($1, NULL) AS r", [runs]);
  check(/You can still cancel for free until \w+day, \w+ \d+ at 12:00 AM\.$/.test(await readyNote(runs)), "from_day_before: an early tap takes no free hour away, and the notice names the moment", await readyNote(runs));
  const q = (await as(BUYER, "SELECT public.shops_order_cancel_quote($1) AS r", [runs]))[0].r;
  check(q.free === true, "and the cancel really is still free", q);

  const other = await order({ readyInDays: 5, cancel_policy: "until_accept", captured_at: new Date(), accepted_at: new Date() });
  await as(SELLER, "SELECT public.shops_mark_ready($1, NULL) AS r", [other]);
  check(/after that the shop is paid\.$/.test(await readyNote(other)), "a rule the tap does not touch adds nothing", await readyNote(other));
});

await section("SHO-301: an admin gives part of an order back, and the shop keeps the rest", async () => {
  const part = (id, cents, req = crypto.randomUUID()) =>
    as(ADMIN, "SELECT public.shops_admin_refund_part($1, $2, 'damaged', 'One of two was broken', $3) AS r", [id, cents, req]).then((x) => x[0].r);
  const owed = (id) => one("SELECT amount_cents, source_kind FROM public.declutter_seller_fee_debts WHERE source_ref = $1", [id]);

  const early = await order({ readyInDays: 0 });
  const no = await refusal(() => part(early, 500));
  check(/part_refund_wait_for_handover/.test(no), "an order nobody reported is not split before the handover", no);

  const got = await order({ readyInDays: 0 });
  await rpcAs(BUYER, "shops_confirm_pickup", got);
  const before = await payout(got);
  const o = await orderRow(got);
  const req = crypto.randomUUID();
  const r = await part(got, 500, req);
  const fee = Math.round((500 * o.premium_cents) / o.items_cents);
  const tax = Math.round((o.tax_cents * (500 + fee)) / (o.items_cents + o.premium_cents));
  check(r.refund_cents === 500 + fee + tax, "the buyer gets the part with its fee and its tax", [r, fee, tax]);
  const after = await payout(got);
  check(after.amount_cents === before.amount_cents - 500 && after.status === "pending", "the unsent pay is smaller by the part, and still automatic", [before.amount_cents, after.amount_cents, after.status]);
  const again = await part(got, 500, req);
  check(again.refund_id === r.refund_id && (await payout(got)).amount_cents === after.amount_cents, "the same press twice is one refund", again);
  const due = await rows("SELECT * FROM public.shop_refund_parts_due(20) WHERE refund_id = $1", [r.refund_id]);
  check(due.length === 1 && due[0].refund_cents === r.refund_cents, "it is in the send queue", due);
  const all = await refusal(() => part(got, o.items_cents - 499));
  check(/part_refund_too_big/.test(all), "the parts never add up to more than the whole price", all);
  await one("SELECT public.shop_refund_part_executed($1, 're_part1', true, NULL)", [r.refund_id]);
  const rec = await one("SELECT public.shop_order_refunds_recorded_cents($1) AS c", [got]);
  check(rec.c === r.refund_cents, "a sent part counts as refunded, so the webhook sees no unknown money", rec);
  const back = await one("SELECT public.shop_refund_part_reversed($1, 're_part1', 'failed') AS s", [r.refund_id]);
  check(back.s === "reopened", "a refund Stripe later fails goes back in the queue", back);
  const mine = await as(SELLER, "SELECT * FROM public.shops_my_order_refund_parts($1)", [got]);
  check(mine.length === 1 && mine[0].items_cents === 500 && mine[0].refund_cents === null, "the shop reads its own share only", mine);
  const notes = await rows("SELECT user_id, title, message FROM public.notifications WHERE title IN ('Part of your order refunded', 'Part of an order refunded') AND link LIKE '%' || $1", [got]);
  check(notes.length === 2, "both sides are told once", notes);
  const buyerTry = await refusal(() => as(BUYER, "SELECT public.shops_admin_refund_part($1, 100, 'late', 'x', $2)", [got, crypto.randomUUID()]));
  check(/admin_only/.test(buyerTry), "only an admin", buyerTry);

  // A problem reported after the part puts the order back; the pay made again is still less the part, and no whole refund.
  await rpcAs(BUYER, "shops_report_problem_after_handover", got, "Also scratched");
  const whole = await refusal(() =>
    as(ADMIN, "SELECT public.shops_admin_refund_order($1, 'problem_shop_fault', 'All of it') AS r", [got]));
  check(/part_already_refunded/.test(whole), "a whole refund on top of a part would pay the buyer twice", whole);
  await as(ADMIN, "SELECT public.shops_admin_pay_shop($1, 'Looked into it') AS r", [got]);
  check((await payout(got)).items_cents === before.items_cents - 500, "the pay made again is still less the part", await payout(got));

  const paid = await order({ readyInDays: 0 });
  await rpcAs(BUYER, "shops_confirm_pickup", paid);
  const pp = await payout(paid);
  await seed(() => insert("payout_send_marks", { payout_kind: "shop", payout_id: pp.id }));
  const late = await part(paid, 300);
  check(late.shop_share_from === "next_pay" && (await payout(paid)).amount_cents === pp.amount_cents, "pay already on its way is not touched", late);
  const debt = await owed(late.refund_id);
  check(debt?.amount_cents === 300 && debt.source_kind === "shop_part_refund", "the shop's share comes out of its next pay", debt);

  const problem = await order({ readyInDays: 0 });
  await rpcAs(BUYER, "shops_report_not_received", problem, "One is broken");
  const settled = await part(problem, 400);
  const row = await orderRow(problem);
  const pay = await payout(problem);
  check(settled.shop_share_from === "payout" && row.status === "handed_over" && pay.items_cents === row.items_cents - 400, "on a reported problem it decides the case: the order finishes and the shop is paid the rest", [row.status, pay]);

  const hand = await order({ readyInDays: 0 });
  await rpcAs(BUYER, "shops_confirm_pickup", hand);
  await seed(() => db.query("UPDATE public.shop_payouts SET status = 'succeeded', stripe_transfer_id = 'tr_x' WHERE order_id = $1", [hand]));
  const h = await orderRow(hand);
  const out = await one("SELECT public.shop_record_hand_refund($1, 're_hand301', $2, false, 'webhook', NULL, NULL) AS s", [h.stripe_payment_intent_id, h.total_cents]);
  const hd = await one("SELECT amount_cents, source_kind FROM public.declutter_seller_fee_debts WHERE source_ref = md5('re_hand301')::uuid");
  check(out.s === "recorded_after_payout" && hd?.amount_cents === (await payout(hand)).items_cents, "a whole refund by hand after payout is owed back by the shop, up to what it was paid", [out, hd]);
  await one("SELECT public.shop_hand_refund_failed('re_hand301')");
  const w = await one("SELECT remaining_cents, waived_at FROM public.declutter_seller_fee_debts WHERE source_ref = md5('re_hand301')::uuid");
  check(w?.remaining_cents === 0 && w.waived_at, "and is not owed when that refund fails", w);
});

await section("SHO-301-GAPS: a repeat is one refund, and what is left can go back", async () => {
  const part = (id, cents, onTop = null) =>
    as(ADMIN, `SELECT public.shops_admin_refund_part($1, $2, 'damaged', 'One of two was broken', $3${onTop === null ? "" : ", $4"}) AS r`, [id, cents, crypto.randomUUID(), ...(onTop === null ? [] : [onTop])]).then((x) => x[0].r);
  const preview = (id, cents) => as(ADMIN, "SELECT public.shops_admin_refund_part_preview($1, $2) AS r", [id, cents]).then((x) => x[0].r);
  const sums = (id) => one("SELECT count(*)::int AS n, sum(items_cents)::int AS items, sum(premium_cents)::int AS fee, sum(tax_cents)::int AS tax, sum(refund_cents)::int AS refund FROM public.shop_refund_parts WHERE order_id = $1", [id]);
  const debt = (id) => one("SELECT amount_cents, remaining_cents FROM public.declutter_seller_fee_debts WHERE source_ref = $1", [id]);
  const confirmed = async () => {
    const id = await order({ readyInDays: 0 });
    await rpcAs(BUYER, "shops_confirm_pickup", id);
    return id;
  };

  // The dropped connection: the form was reopened, so the same refund comes with a new request id.
  const a = await confirmed();
  const first = await part(a, 333);
  const pay = await payout(a);
  const second = await part(a, 333);
  check(second.refund_id === first.refund_id && second.repeat === true && first.repeat === false, "a new request for the same amount gets the first refund back", [first, second]);
  check((await sums(a)).n === 1 && (await payout(a)).amount_cents === pay.amount_cents, "nothing more is refunded or taken from the shop", await sums(a));
  const told = await rows("SELECT 1 FROM public.notifications WHERE title = 'Part of your order refunded' AND link LIKE '%' || $1", [a]);
  check(told.length === 1, "and the buyer is told once", told.length);
  const shown = await preview(a, 333);
  check(shown.same_amount_count === 1 && shown.same_amount_at && shown.blocked === null, "the form is told about the earlier one", shown);
  const other = await part(a, 334);
  check(other.repeat === false && other.refund_id !== first.refund_id, "a different amount is a second refund", other);
  const meant = await part(a, 333, 1);
  check(meant.repeat === false && meant.refund_id !== first.refund_id && (await sums(a)).n === 3, "the same amount again, said to be on top, is a second refund", meant);
  const meantTwice = await part(a, 333, 1);
  check(meantTwice.repeat === true && meantTwice.refund_id === meant.refund_id && (await sums(a)).n === 3, "and that one repeated is still one", meantTwice);

  // What is left: the odd cents too, never more.
  const o = await orderRow(a);
  const left = o.items_cents - 1000;
  check(/part_refund_too_big/.test(await refusal(() => part(a, left + 1))), "one cent more than what is left is refused");
  const seen = await preview(a, left);
  check(seen.blocked === null && seen.items_left_cents === left, "the form may offer all that is left", seen);
  const rest = await part(a, left);
  const s = await sums(a);
  check(s.items === o.items_cents && s.fee === o.premium_cents && s.tax === o.tax_cents && s.refund === o.items_cents + o.premium_cents + o.tax_cents, "all parts together are the price, the fee and the tax to the cent", [s, o.items_cents, o.premium_cents, o.tax_cents]);
  check(rest.refund_cents === seen.refund_cents, "the preview showed that amount", [rest.refund_cents, seen.refund_cents]);
  const none = await payout(a);
  check(none.amount_cents === 0 && none.status === "nothing_due", "the unsent pay is stopped, not paid out and asked back", none);
  check((await debt(rest.refund_id))?.remaining_cents === 0, "so the shop owes nothing more", await debt(rest.refund_id));
  check(/part_refund_too_big/.test(await refusal(() => part(a, 1))), "nothing is left to give after that");
  check(/part_refund_too_big/.test(await refusal(async () => part(await confirmed(), o.items_cents))), "a first part is still never the whole price");

  // A problem reported after a part puts the order back; the rest can go back there as well.
  const b = await confirmed();
  await part(b, 500);
  await rpcAs(BUYER, "shops_report_problem_after_handover", b, "All of it is broken");
  const bo = await orderRow(b);
  const last = await part(b, bo.items_cents - 500);
  const bp = await payout(b);
  check((await orderRow(b)).status === "handed_over" && bp.amount_cents === 0 && bp.status === "nothing_due" && (await debt(last.refund_id)).remaining_cents === 0, "on a put-back order the shop is paid nothing and owes nothing", [bp, last]);

  // Pay already on its way: the shop's share of the rest comes out of its next pay.
  const c = await confirmed();
  await part(c, 500);
  await seed(async () => insert("payout_send_marks", { payout_kind: "shop", payout_id: (await payout(c)).id }));
  const sent = await payout(c);
  const late = await part(c, bo.items_cents - 500);
  check((await payout(c)).amount_cents === sent.amount_cents && (await debt(late.refund_id)).remaining_cents === bo.items_cents - 500, "pay already on its way is not touched", late);

  // A refund made by hand in Stripe that nobody has matched: an unfinished part may be that money, so a person decides.
  const d = await confirmed();
  const open = await part(d, 333);
  await seed(async () => insert("shop_hand_refunds", { stripe_refund_id: "re_handgap1", stripe_payment_intent_id: (await orderRow(d)).stripe_payment_intent_id ?? "pi_handgap1", order_id: d, amount_cents: 333, recorded_how: "webhook", outcome: "unmatched" }));
  check(/part_refund_decide_by_hand/.test(await refusal(() => part(d, 333))) && (await sums(d)).n === 1, "a repeat of an unfinished part waits for a person while a hand refund is unmatched", await sums(d));
  await seed(() => db.query("UPDATE public.shop_refund_parts SET status = 'succeeded', stripe_refund_id = 're_partgap1' WHERE order_id = $1", [d]));
  const done = await part(d, 333);
  check(done.repeat === true && done.refund_id === open.refund_id && (await sums(d)).n === 1, "a part that already went through is still answered", done);
});

await section("SHO-363 SHO-477 a buyer keeps the files they paid for", async () => {
  const mk = async () => {
    const item = uuid();
    const [f0, f1] = [uuid(), uuid()];
    const path = (f) => `${SELLER}/${item}/${f}.pdf`;
    await seed(async () => {
      await insert("shop_items", { id: item, shop_id: SHOP, owner_id: SELLER, kind: "digital", subtype: "digital_file", title: "Beignet recipe", price_cents: 500, stock_count: null, lead_time_days: 0, status: "live" });
      for (const [i, f] of [f0, f1].entries()) await insert("shop_item_files", { id: f, item_id: item, owner_id: SELLER, storage_path: path(f), file_name: `r${i}.pdf`, ext: "pdf", byte_size: 10, position: i, checked_at: new Date() });
      for (const f of [f0, f1]) await db.query("INSERT INTO storage.objects (bucket_id, name, created_at) VALUES ('shop-digital', $1, now() - interval '3 days')", [path(f)]);
    });
    const id = await order({ items: 500, kind: "digital", is_digital: true, captured_at: null });
    await seed(() => db.query("UPDATE public.shop_order_lines SET item_id = $1 WHERE order_id = $2", [item, id]));
    return { item, id, f0, f1, path };
  };
  const dl = async (f, user) => (await one("SELECT public.shop_digital_download_path($1, $2) AS p", [f, user])).p;
  const orphan = async (p) => (await rows("SELECT storage_path FROM public.shop_digital_orphans(1000)")).some((r) => r.storage_path === p);
  const a = await mk();
  check((await dl(a.f0, BUYER)) === null, "nothing before they pay");
  await db.query("UPDATE public.shop_orders SET captured_at = now() WHERE id = $1", [a.id]);
  const list = await as(BUYER, "SELECT * FROM public.shops_my_digital_files($1)", [a.id]);
  check(list.length === 2 && list[0].file_name === "r0.pdf", "both files are theirs at payment", list);
  const gone = await one("SELECT public.shop_digital_file_remove($1, $2) AS p", [a.f0, SELLER]);
  check(gone.p === null, "removing a sold file leaves the stored bytes", gone);
  check((await dl(a.f0, BUYER))?.storage_path === a.path(a.f0), "the buyer still downloads the removed file");
  check((await dl(a.f0, SELLER)) === null, "the shop's own removed file is gone for the shop");
  check((await dl(a.f0, ADMIN))?.file_name === "r0.pdf", "an admin can still check it");
  check(!(await orphan(a.path(a.f0))), "the sweep leaves it");
  const kept = (await one("SELECT public.shop_digital_sold_paths($1) AS p", [SELLER])).p;
  check(kept.includes(a.path(a.f0)) && kept.includes(a.path(a.f1)), "closing the shop's account keeps them", kept);
  await seed(async () => {
    await db.query("DELETE FROM public.shop_item_files WHERE item_id = $1", [a.item]);
    await db.query("UPDATE public.shop_orders SET status = 'handed_over', handed_over_at = now(), seller_id = NULL, shop_id = NULL WHERE id = $1", [a.id]);
    await db.query("UPDATE public.shop_order_lines SET item_id = NULL WHERE order_id = $1", [a.id]);
  });
  check((await dl(a.f1, BUYER))?.file_name === "r1.pdf", "and the buyer still downloads after the shop is gone");
  check((await as(SELLER, "SELECT * FROM public.shops_my_digital_files($1)", [a.id])).length === 0, "nobody else sees them");
  await seed(() => db.query("UPDATE public.shop_orders SET status = 'refunded' WHERE id = $1", [a.id]));
  check((await dl(a.f0, BUYER)) === null && (await orphan(a.path(a.f0))), "a refund ends it and the sweep takes the file");
  const b = await mk();
  const unsold = await one("SELECT public.shop_digital_file_remove($1, $2) AS p", [b.f0, SELLER]);
  check(unsold.p === b.path(b.f0), "an unsold file is deleted as before", unsold);
});


await section("SHO-070", async () => {
  // The clock moves to January 1: everything reads the year through shop_cottage_year().
  const year = Number((await one("SELECT public.shop_cottage_year() AS y")).y);
  const setYear = (y) => db.exec(`CREATE OR REPLACE FUNCTION public.shop_cottage_year() RETURNS smallint LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp' AS $$ SELECT ${y}::smallint $$;`);
  const pie = uuid(), spoon = uuid();
  // Earlier sections leave the shared test buyer with strikes, which would stop the ask before the year check.
  await seed(() => db.query("UPDATE public.shop_strikes SET expires_at = now() - interval '1 day' WHERE user_id = $1", [BUYER]));
  // Shops is a hidden section until it opens; open it for this proof only so the ask reaches the year check.
  const was = (await one("SELECT audience FROM public.feature_switches WHERE key = 'shops'")).audience;
  await seed(() => db.exec("UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'shops'"));
  await seed(async () => { for (let d = 0; d < 7; d++) await insert("shop_hours", { shop_id: SHOP, weekday: d, opens_local: "08:00", closes_local: "18:00" }); });
  await seed(async () => {
    await insert("shop_items", { id: pie, shop_id: SHOP, owner_id: SELLER, kind: "home_food", subtype: "baked_goods", title: "Fig pie", price_cents: 1500, stock_count: null, lead_time_days: 1, status: "live" });
    await insert("shop_items", { id: spoon, shop_id: SHOP, owner_id: SELLER, kind: "made", subtype: "handmade", title: "Oak spoon", price_cents: 1500, stock_count: null, lead_time_days: 1, status: "live" });
    await insert("shop_cottage_confirmations", { owner_id: SELLER, limit_year: year });
  });
  const day = (await one("SELECT ((now() AT TIME ZONE 'America/Chicago')::date + 5)::text AS d")).d;
  const ask = (item) => refusal(() => as(BUYER, "SELECT public.shops_request_order($1, $2::jsonb, $3::date, '')", [SHOP, JSON.stringify([{ item_id: item, quantity: 1 }]), day]));
  const told = async () => Number((await one("SELECT count(*)::int AS n FROM public.notifications WHERE user_id = $1 AND title = 'Confirm your home-kitchen sales'", [SELLER])).n);
  let got = await ask(pie);
  check(!/cottage_year_unconfirmed/.test(got ?? ""), "SHO-070: confirmed this year, a home-food order is not stopped by the year check", got);
  if (!SKIP) check(Number((await one("SELECT public.shops_cottage_year_notice_sweep() AS n")).n) === 0, "SHO-070: a confirmed kitchen is not asked");
  await setYear(year + 1);
  got = await ask(pie);
  check(/cottage_year_unconfirmed/.test(got ?? ""), "SHO-070: a December confirmation does not cover January, so the order is refused", got);
  got = await ask(spoon);
  check(!/cottage_year_unconfirmed/.test(got ?? ""), "SHO-070: the same shop's other items are not touched", got);
  if (!SKIP) {
    await one("SELECT public.shops_cottage_year_notice_sweep() AS n");
    await one("SELECT public.shops_cottage_year_notice_sweep() AS n");
    check((await told()) === 1, "SHO-070: the baker is told once, not every morning", await told());
    const m = (await one("SELECT message FROM public.notifications WHERE user_id = $1 AND title = 'Confirm your home-kitchen sales'", [SELLER])).message;
    check(m.includes(`your ${year + 1} sales`), "SHO-070: the notice names the year", m);
  }
  await seed(() => insert("shop_cottage_confirmations", { owner_id: SELLER, limit_year: year + 1 }));
  got = await ask(pie);
  check(!/cottage_year_unconfirmed/.test(got ?? ""), "SHO-070: once the baker confirms, orders open again", got);
  await setYear(year);
  await seed(() => db.query("UPDATE public.feature_switches SET audience = $1 WHERE key = 'shops'", [was]));
});

await section("SHO-284", async () => {
  // The mail sender is a recorder here: the real one posts to the email function, which reads the member's switches.
  const real = (await one("SELECT pg_get_functiondef('public.send_notice_email(uuid,text,text,text,text,uuid)'::regprocedure) AS d")).d;
  await db.exec(`CREATE TABLE IF NOT EXISTS public.proof_mail (user_id uuid, title text, message text);
    CREATE OR REPLACE FUNCTION public.send_notice_email(p_user_id uuid, p_title text, p_message text, p_type text, p_link text, p_job_id uuid)
    RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ INSERT INTO public.proof_mail VALUES (p_user_id, p_title, p_message) $$;`);
  const mail = (title, who) => rows("SELECT message FROM public.proof_mail WHERE title = $1 AND user_id = $2", [title, who]);
  const id = await order({ readyInDays: 0 });
  const err = await refusal(() => rpcAs(SELLER, "shops_mark_handed_over", id));
  check(!err, "SHO-284: the shop marks the order handed over", err);
  const got = await mail("The shop says you have your order", BUYER);
  check(got.length === 1, "SHO-284: the buyer is emailed once that the shop says they have it", got.length);
  check(/ by [A-Z][a-z]+day, [A-Z][a-z]+ \d+ at \d+:\d\d [AP]M; after that the shop is paid\.$/.test(got[0]?.message ?? ""), "SHO-284: the notice names the day and time to answer by", got[0]?.message);
  const say = (who, title, link) => db.query("SELECT public.declutter_notify($1, 'payment', $2, 'words', $3)", [who, title, link]);
  for (const t of ["The shop says the work is done", "Did you get your order?", "The shop says you missed your pickup", "The shop says you missed your delivery", "The shop says you missed your appointment", "Part of your order refunded"]) {
    await say(BUYER, t, "/shops/orders?order=" + id);
    check((await mail(t, BUYER)).length === 1, `SHO-284: buyer emailed once: ${t}`);
  }
  for (const t of ["Pickup problem reported", "Delivery problem reported", "Problem reported", "No-show reported", "Did the buyer get this order?", "Part of an order refunded", "An order was refunded"]) {
    await say(SELLER, t, "/shops/dashboard?tab=orders");
    check((await mail(t, SELLER)).length === 1, `SHO-284: shop emailed once: ${t}`);
  }
  await say(ADMIN, "Shops pickup problem reported", "/admin");
  check((await mail("Shops pickup problem reported", ADMIN)).length === 0, "SHO-284: an admin alert is not a buyer or shop email");
  await db.exec(real);
});

await section("SHO-517", async () => {
  const sw = async (key) => (await one("SELECT audience FROM public.feature_switches WHERE key = $1", [key]))?.audience;
  const set = (key, a) => seed(() => db.query("UPDATE public.feature_switches SET audience = $1 WHERE key = $2", [a, key]));
  const was = { shops: await sw("shops"), suggest_category: await sw("suggest_category") };
  check(was.shops !== "everyone", "SHO-517: the migration does not open Shops", was.shops);
  const ask = (area, words) => refusal(() => as(BUYER, "SELECT public.suggest_category($1, $2)", [area, words]));
  await set("suggest_category", "off"); await set("shops", "off");
  check(/feature_disabled/.test((await ask("shops", "Candle making")) ?? ""), "SHO-517: refused while Shops is closed");
  await set("shops", "everyone");
  const got = await ask("shops", "Candle making");
  check(!got, "SHO-517: anyone can suggest once Shops is open, whatever the testers switch says", got);
  check(/feature_disabled/.test((await ask("jobs", "Boat washing")) ?? ""), "SHO-517: Jobs still waits for its own switch");
  await set("shops", was.shops); await set("suggest_category", was.suggest_category);
});

console.log(failed ? `\n${failed} FAILED` : "\nall ok");
process.exit(failed ? 1 : 0);
