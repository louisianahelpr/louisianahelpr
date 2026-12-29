/**
 * The Shops audit of 2026-12-27, server half, over the REAL functions: every migration is replayed into PGlite, then
 * this audit's own files are applied three times.
 *
 *   node src/test/pglite/shopsAudit1227.pglite.mjs                       GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/shopsAudit1227.pglite.mjs    RED: the rules as they were before
 *   ONLY=SMA-01 ...                                                      one section
 */
import { readdirSync, readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const FIRST = "20261228132711";
const SKIP = process.env.NEW_MIGRATION === "skip";
const ONLY = process.env.ONLY;

const db = await allMigrationsDb({ before: FIRST });
if (!SKIP) {
  const mine = readdirSync(MIGRATIONS_DIR).filter((f) => f.slice(0, 14) >= FIRST && /_shops?_/.test(f)).sort();
  if (mine.length < 2) throw new Error("this audit's migrations are missing");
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
const rpcAs = async (user, fn, id, ...args) => (await as(user, `SELECT public.${fn}($1${args.map((_, i) => `, $${i + 2}`).join("")}) AS r`, [id, ...args]))[0].r;

await seed(async () => {
  for (const [id, name, role] of [[SELLER, "Remy Baker", "customer"], [BUYER, "Dana Buyer", "customer"], [ADMIN, "Ada Admin", "admin"]]) {
    const email = `${name.split(" ")[0].toLowerCase()}@shop-proof.org`;
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [id, email]);
    await insert("profiles", { user_id: id, full_name: name, email });
    await insert("user_roles", { user_id: id, role });
  }
  await insert("shops", { id: SHOP, owner_id: SELLER, name: "Remy's Bench", category: "declutter_estate_sales", area_label: "Lafayette", pin_lat: 30.22, pin_lng: -92.02, delivers: true, delivery_fee_cents: 800 });
});

const day = async (n) => (await one("SELECT ((now() AT TIME ZONE 'America/Chicago')::date + $1::int)::text AS d", [n])).d;
/** The shop is open only on the weekdays of these days from today. */
const openOn = async (...offsets) => {
  await db.query("DELETE FROM public.shop_hours WHERE shop_id = $1", [SHOP]);
  for (const n of offsets) {
    await db.query(`INSERT INTO public.shop_hours (shop_id, weekday, opens_local, closes_local)
      VALUES ($1, extract(dow FROM $2::date)::int, '09:00', '17:00') ON CONFLICT DO NOTHING`, [SHOP, await day(n)]);
  }
};
const longAgo = (days) => new Date(Date.now() - days * 86400e3);

/** One charged order with its line, straight in the state under test. */
async function order({ status = "accepted", items = 2000, readyInDays = 3, kind = "made", item = null, ...over } = {}) {
  const id = uuid();
  const premium = Math.round(items * 0.05) + 70;
  await seed(async () => {
    await insert("shop_orders", {
      id, shop_id: SHOP, buyer_id: BUYER, seller_id: SELLER, status, ready_date: await day(readyInDays),
      cancel_policy: "until_24h_before_ready", items_cents: items, premium_cents: premium, total_cents: items + premium,
      stripe_payment_intent_id: `pi_${seq}`, held_at: longAgo(20), accept_by: longAgo(19),
      captured_at: longAgo(20), accepted_at: longAgo(20), ...over,
    });
    await insert("shop_order_lines", { order_id: id, title: "Oak spoon", kind, unit_cents: items, quantity: 1, line_cents: items, ...(item ? { item_id: item } : {}) });
  });
  return id;
}
const orderRow = (id) => one("SELECT * FROM public.shop_orders WHERE id = $1", [id]);
const handover = (id) => one("SELECT * FROM public.shop_handovers WHERE order_id = $1", [id]);
const payout = (id) => one("SELECT * FROM public.shop_payouts WHERE order_id = $1", [id]);
const section = async (name, fn) => {
  if (ONLY && !name.includes(ONLY)) return;
  console.log(`\n${name}`);
  try {
    await fn();
  } catch (e) {
    check(false, `${name} ran to the end`, e.message);
  }
};

await section("SMA-01: a buyer told late that it is ready first gets a full open day", async () => {
  await openOn(3);
  const late = await order({ readyInDays: -3 });
  await rpcAs(SELLER, "shops_mark_ready", late, null);
  const said = await refusal(() => rpcAs(SELLER, "shops_report_no_show", late));
  check(/no_show_needs_open_day/.test(said), "marked ready three days late: the same minute, a no-show is refused", said);
  check((await handover(late)).no_show_at === null, "and nothing was reported to the buyer");
  const from = await one("SELECT (no_show_from AT TIME ZONE 'America/Chicago')::text AS t FROM public.shop_handovers WHERE order_id = $1", [late]);
  check(from?.t === `${await day(4)} 00:00:00`, "it opens when the next open day (in 3 days) is over", from);
  await openOn(1, 2, 3);
  const kept = await one("SELECT (no_show_from AT TIME ZONE 'America/Chicago')::text AS t FROM public.shop_handovers WHERE order_id = $1", [late]);
  check(kept?.t === from?.t, "changing the hours later never moves it", kept);
  await seed(() => db.query("UPDATE public.shop_handovers SET ready_at = ready_at - interval '9 days', no_show_from = no_show_from - interval '9 days' WHERE order_id = $1", [late]));
  check((await rpcAs(SELLER, "shops_report_no_show", late)).result === "no_show", "once that day is over it can be reported");

  await openOn();
  const none = await order({ readyInDays: -3 });
  await rpcAs(SELLER, "shops_mark_ready", none, null);
  const next = await one("SELECT (no_show_from AT TIME ZONE 'America/Chicago')::text AS t FROM public.shop_handovers WHERE order_id = $1", [none]);
  check(next?.t === `${await day(2)} 00:00:00`, "a shop with no days listed: the whole next day", next);

  const inTime = await order({ readyInDays: -1 });
  await seed(() => insert("shop_handovers", { order_id: inTime, ready_at: longAgo(2) }));
  check((await rpcAs(SELLER, "shops_report_no_show", inTime)).result === "no_show", "ready in time: the day after, as before");
  const service = await order({ readyInDays: -1, kind: "service" });
  check((await rpcAs(SELLER, "shops_report_no_show", service)).result === "no_show", "a service: once its day is over, as before");

  // Ready on the ready day but after closing time is late too: at 11:50 PM nobody can come before midnight.
  await openOn(0, 2);
  const tapped = await order({ readyInDays: 0 });
  const fromTap = async (clock) => (await one(`SELECT (public.shop_no_show_from($1, ('${await day(0)} ${clock}'::timestamp AT TIME ZONE 'America/Chicago')) AT TIME ZONE 'America/Chicago')::text AS t`, [tapped])).t;
  for (const clock of ["17:00", "23:50"]) check((await fromTap(clock)) === `${await day(3)} 00:00:00`, `ready at ${clock}, after closing: the next open day (in 2 days) comes first`, await fromTap(clock));
  await openOn();
  check((await fromTap("21:00")) === `${await day(1)} 00:00:00`, "a shop with no hours that day has no closing time: the end of the day", await fromTap("21:00"));

  // 20261229035727: just before closing is too late to come. Fixed dates, so the answer never depends on when this runs.
  const hours = async (byWeekday) => {
    await db.query("DELETE FROM public.shop_hours WHERE shop_id = $1", [SHOP]);
    for (const [weekday, opens, closes] of byWeekday) await insert("shop_hours", { shop_id: SHOP, weekday, opens_local: opens, closes_local: closes });
  };
  const clockOrder = await order({ readyInDays: 0 });
  const tapAt = async (readyDate, at) => {
    await db.query("UPDATE public.shop_orders SET ready_date = $2 WHERE id = $1", [clockOrder, readyDate]);
    return (await one("SELECT (public.shop_no_show_from($1, $2::timestamp AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago')::text AS t", [clockOrder, at])).t;
  };
  const TUE = 2, WED = 3, FRI = 5, SAT = 6, SUN = 0;
  await hours([[TUE, "09:00", "17:00"], [FRI, "09:00", "17:00"]]);
  for (const [at, from, what] of [
    ["2027-03-01 12:00", "2027-03-03", "the day before"],
    ["2027-03-02 09:00", "2027-03-03", "as the shop opens"],
    ["2027-03-02 15:00", "2027-03-03", "two hours before it closes"],
    ["2027-03-02 15:01", "2027-03-06", "less than two hours before it closes"],
    ["2027-03-02 16:59", "2027-03-06", "a minute before it closes"],
    ["2027-03-02 17:00", "2027-03-06", "as it closes"],
  ]) {
    const got = await tapAt("2027-03-02", at);
    check(got === `${from} 00:00:00`, `ready Tuesday, open Tuesday and Friday 9 to 5, marked ready ${what}: a no-show from ${from}`, got);
  }
  await hours([[TUE, "09:00", "10:30"], [WED, "09:00", "17:00"]]);
  check((await tapAt("2027-03-02", "2027-03-02 08:30")) === "2027-03-03 00:00:00", "a shop open an hour and a half, marked ready before it opens: the buyer had all of it", await tapAt("2027-03-02", "2027-03-02 08:30"));
  check((await tapAt("2027-03-02", "2027-03-02 09:15")) === "2027-03-04 00:00:00", "...and marked ready once it is open: the next open day", await tapAt("2027-03-02", "2027-03-02 09:15"));
  await hours([[SAT, "09:00", "17:00"], [SUN, "09:00", "17:00"]]);
  check((await tapAt("2027-03-13", "2027-03-13 16:30")) === "2027-03-15 00:00:00", "the night the clocks change: the whole next open day still counts", await tapAt("2027-03-13", "2027-03-13 16:30"));
  // The buyer hears until when, the moment it is marked ready after closing. (The shop closed two minutes ago.)
  if ((await one("SELECT (now() AT TIME ZONE 'America/Chicago')::time > time '00:10' AS ok")).ok) {
    await openOn(0, 2);
    await db.query("UPDATE public.shop_hours SET opens_local = '00:00', closes_local = ((now() AT TIME ZONE 'America/Chicago') - interval '2 minutes')::time WHERE shop_id = $1 AND weekday = extract(dow FROM $2::date)::int", [SHOP, await day(0)]);
    await rpcAs(SELLER, "shops_mark_ready", tapped, null);
    const heard = (await rows("SELECT message FROM public.notifications WHERE user_id = $1 AND title = 'Your order is ready' AND link LIKE '%' || $2", [BUYER, tapped]))[0]?.message;
    check(/It was ready late, so you have until the end of /.test(heard ?? ""), "and the notice says until when", heard);
  }

  const { c: helprCents } = await one("SELECT public.declutter_delivery_price_cents(4, ARRAY['small']) AS c");
  const helpr = await order({ readyInDays: -1, fulfillment: "helpr_delivers", delivery_miles: 4, delivery_cents: helprCents, total_cents: 2170 + helprCents });
  await seed(() => insert("shop_handovers", { order_id: helpr, ready_at: longAgo(3) }));
  await db.query("UPDATE public.shop_orders SET helpr_unfilled_at = now() WHERE id = $1", [helpr]);
  const turned = await refusal(() => rpcAs(SELLER, "shops_report_no_show", helpr));
  check(/no_show_needs_open_day/.test(turned), "a Helpr delivery that became a pickup after its day: the buyer gets a day too", turned);

  const grant = await one(`SELECT has_column_privilege('authenticated', 'public.shop_handovers', 'no_show_from', 'SELECT') AS read,
    has_function_privilege('authenticated', 'public.shop_no_show_from(uuid, timestamptz)', 'EXECUTE') AS call`);
  check(grant.read === true && grant.call === false, "both sides read the moment; nobody calls the helper", grant);
});

/** A preorder item and one paid order of it, ready-by `readyInDays` from today. */
async function preorder(readyInDays, over = {}) {
  const item = uuid();
  await seed(async () => insert("shop_items", {
    id: item, shop_id: SHOP, owner_id: SELLER, kind: "made", subtype: "home_goods", description: "", status: "live", title: "King cake tin", price_cents: 2000,
    preorder_ready_by: await day(readyInDays), preorder_set_on: await day(readyInDays - 40),
  }));
  return order({ readyInDays, item, preorder_item_id: item, ...over });
}
const refunds = async (id) => (await rows("SELECT * FROM public.shop_refunds WHERE order_id = $1", [id])).length;

await section("SMA-02: a preorder the shop handed over is never refunded as late", async () => {
  const handed = await preorder(-8);
  const nothing = await preorder(-8);
  await rpcAs(SELLER, "shops_mark_handed_over", handed);
  const cancelled = await refusal(() => rpcAs(BUYER, "shops_cancel_preorder", handed));
  check(/shop_says_handed_over/.test(cancelled), "the buyer's old screen can't cancel it either", cancelled);
  await rows("SELECT public.shop_preorder_sweep()");
  await rows("SELECT public.shop_preorder_sweep()");
  check((await orderRow(handed)).status === "accepted" && (await refunds(handed)) === 0, "the night sweep leaves it alone", (await orderRow(handed)).close_reason);
  check((await orderRow(nothing)).close_reason === "preorder_shop_late" && (await refunds(nothing)) === 1, "one never made is still refunded once", await orderRow(nothing));
  await seed(() => db.query("UPDATE public.shop_handovers SET shop_confirmed_at = now() - interval '49 hours' WHERE order_id = $1", [handed]));
  await rows("SELECT public.shop_handover_sweep()");
  check((await orderRow(handed)).status === "handed_over" && (await payout(handed))?.items_cents === 2000, "48 hours later the shop is paid", (await orderRow(handed)).status);

  const warned = await preorder(-4);
  await rpcAs(SELLER, "shops_mark_handed_over", warned);
  await db.query("DELETE FROM public.notifications WHERE title = 'Preorder is late'");
  await rows("SELECT public.shop_preorder_sweep()");
  check((await rows("SELECT 1 FROM public.notifications WHERE title = 'Preorder is late'")).length === 0, "and no 'late' warning for one already handed over");

  const shopCancel = await order({ readyInDays: 0 });
  await rpcAs(SELLER, "shops_mark_handed_over", shopCancel);
  const no = await refusal(() => rpcAs(SELLER, "shops_shop_cancel_order", shopCancel, null));
  check(/handed_over_no_cancel/.test(no) && (await refunds(shopCancel)) === 0, "a shop can't cancel what it said it handed over", no);
});

await section("SSH-08: home food says it takes no orders before anyone fills one in", async () => {
  await db.query("UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'shops'");
  await seed(async () => {
    for (const u of [SELLER, BUYER]) await db.query("INSERT INTO public.test_accounts (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [u]);
    await db.query("UPDATE public.shops SET offers_selling = true WHERE id = $1", [SHOP]);
  });
  const pie = uuid();
  const spoon = uuid();
  await seed(async () => {
    await insert("shop_items", { id: pie, shop_id: SHOP, owner_id: SELLER, kind: "home_food", subtype: "baked_goods", description: "", status: "live", title: "Pecan pie", price_cents: 2500 });
    await insert("shop_items", { id: spoon, shop_id: SHOP, owner_id: SELLER, kind: "made", subtype: "home_goods", description: "", status: "live", title: "Oak spoon", price_cents: 2000 });
    await db.query("DELETE FROM public.shop_cottage_confirmations WHERE owner_id = $1", [SELLER]);
  });
  const listed = async () => Object.fromEntries((await as(BUYER, "SELECT public.shops_shop_items($1) AS r", [SHOP]))[0].r.map((i) => [i.title, i.orders_closed]));
  const before = await listed();
  check(before["Pecan pie"] === true && before["Oak spoon"] === false, "the new year not confirmed: the pie is closed, the spoon is not", before);
  await seed(() => db.query("INSERT INTO public.shop_cottage_confirmations (owner_id, limit_year) VALUES ($1, public.shop_cottage_year())", [SELLER]));
  const after = await listed();
  check(after["Pecan pie"] === false, "once the baker confirms, it opens again", after);
});

const notices = (user, order) => rows("SELECT title, message, type FROM public.notifications WHERE user_id = $1 AND link LIKE '%' || $2 ORDER BY created_at, id", [user, order]);
const lastNotice = async (user, order, title) => (await notices(user, order)).filter((n) => n.title === title).pop();

await section("SSH-13: the ready notice never says free, and midnight is the end of the day before", async () => {
  const words = async (over) => {
    const id = await order(over);
    await rpcAs(SELLER, "shops_mark_ready", id, null);
    return (await lastNotice(BUYER, id, "Your order is ready"))?.message ?? "";
  };
  const dayWords = async (n) => (await one("SELECT to_char(((now() AT TIME ZONE 'America/Chicago')::date + $1::int), 'FMDay, FMMonth FMDD') AS d", [n])).d;
  const inTime = await words({ readyInDays: 3 });
  check(inTime.endsWith(` You can still cancel for a refund until the end of ${await dayWords(1)}.`) && !/free|12:00 AM/.test(inTime), "in time: a refund, until the end of a day", inTime);
  const ended = await words({ readyInDays: 1, cancel_policy: "until_handover", ready_tap_cancel: "ends_at_tap" });
  check(/You can no longer cancel for a refund\.$/.test(ended), "the tap ended it: said without 'free'", ended);
  const late = await words({ readyInDays: -2 });
  check(/It was ready late, so you have until the end of /.test(late) && !/cancel/.test(late), "SMA-01: ready late, the buyer hears until when the shop waits", late);
});

await section("SSH-02: an order the buyer has but is wrong can be reported while the 48 hours run", async () => {
  const early = await order({ readyInDays: 0 });
  const no = await refusal(() => rpcAs(BUYER, "shops_report_wrong", early, "It is broken"));
  check(/order_not_open/.test(no), "not before the shop says it handed it over", no);
  const id = await order({ readyInDays: 0 });
  await rpcAs(SELLER, "shops_mark_handed_over", id);
  check(/If you don't have it, or something is wrong with it, report it on the order by /.test((await lastNotice(BUYER, id, "The shop says you have your order"))?.message ?? ""), "the notice names both", await notices(BUYER, id));
  const stranger = await refusal(() => rpcAs(ADMIN, "shops_report_wrong", id, "x"));
  check(/order_not_found/.test(stranger), "only its buyer", stranger);
  await rpcAs(BUYER, "shops_report_wrong", id, "The box was crushed");
  await rpcAs(BUYER, "shops_report_wrong", id, "The box was crushed");
  const seller = (await notices(SELLER, id)).filter((n) => n.title === "Problem reported");
  check(seller.length > 0 && /The buyer says something is wrong with the order/.test(seller[0].message), "the shop reads that something is wrong, not that it never came", await notices(SELLER, id));
  await seed(() => db.query("UPDATE public.shop_handovers SET shop_confirmed_at = now() - interval '50 hours' WHERE order_id = $1", [id]));
  await rows("SELECT public.shop_handover_sweep()");
  check((await orderRow(id)).status === "accepted" && !(await payout(id)), "and the 48 hours pay nobody while it is open");
});

await section("SSH-14: the pickup address stays while the paid order is open", async () => {
  await seed(() => db.query("INSERT INTO public.shop_pickup_addresses (shop_id, owner_id, line1, city, state_code, postal_code) VALUES ($1, $2, '101 Oak St', 'Lafayette', 'LA', '70501') ON CONFLICT DO NOTHING", [SHOP, SELLER]));
  const id = await order({ readyInDays: -20 });
  const read = (u, x) => as(u, "SELECT * FROM public.shops_order_pickup_address($1)", [x]);
  check((await read(BUYER, id))[0]?.line1 === "101 Oak St", "20 days after the ready day the buyer still sees where to go");
  check((await read(ADMIN, id)).length === 0, "nobody else does");
  const over = await order({ readyInDays: -20, status: "refunded", close_reason: "shop_cancelled", closed_at: new Date() });
  check((await read(BUYER, over)).length === 0, "nor the buyer once it is closed");
  // A home maker's address: gone once the buyer has no reason left to go there, though the order is still open.
  const handed = await order({ readyInDays: 0 });
  await rpcAs(SELLER, "shops_mark_handed_over", handed);
  check((await orderRow(handed)).status === "accepted" && (await read(BUYER, handed)).length === 0, "nor once the shop marked it handed over");
  check((await read(SELLER, handed)).length === 1, "the shop still reads its own");
  const wrong = await order({ readyInDays: -1 });
  await seed(() => insert("shop_handovers", { order_id: wrong, ready_at: longAgo(2) }));
  check((await read(BUYER, wrong)).length === 1, "marked ready: the buyer still needs it");
  await rpcAs(BUYER, "shops_report_not_received", wrong, "Nobody was there");
  check((await read(BUYER, wrong)).length === 0, "nor while a problem is with our team", await handover(wrong));
  const sixty = await order({ readyInDays: -61 });
  await seed(() => insert("shop_handovers", { order_id: sixty, ready_at: longAgo(62), held_admin_at: longAgo(1) }));
  check((await read(BUYER, sixty)).length === 0, "nor once day 60 sent it to our team");
  const porch = await order({ readyInDays: 0, handover_mode: "porch" });
  await seed(() => insert("shop_handovers", { order_id: porch, ready_at: new Date(), ready_photo_path: "x/y.jpg" }));
  check((await read(BUYER, porch)).length === 1, "left out for the buyer: they still need to know where");
});

await section("SSH-19: the shop answers by its closing time", async () => {
  const held = async (readyInDays) => {
    const id = await order({ status: "awaiting_hold", readyInDays, stripe_payment_intent_id: null, held_at: null, accept_by: null, captured_at: null, accepted_at: null, stripe_checkout_session_id: `cs_test_${seq}` });
    const o = await orderRow(id);
    const r = (await rows("SELECT public.shop_mark_order_held($1, $2, $3, 0, false) AS r", [o.stripe_checkout_session_id, `pi_h${seq}`, o.total_cents]))[0].r;
    return { id, r, o: await orderRow(id) };
  };
  await openOn(0, 1, 2, 3);
  // The shop closes five minutes from now, whatever the time (skipped in the last minutes of a Louisiana day).
  const near = await one("SELECT (now() AT TIME ZONE 'America/Chicago')::time < time '23:50' AND (now() AT TIME ZONE 'America/Chicago')::time > time '00:10' AS ok");
  if (!near.ok) { check(false, "run this section away from midnight"); return; }
  await db.query("UPDATE public.shop_hours SET opens_local = '00:00', closes_local = ((now() AT TIME ZONE 'America/Chicago') + interval '5 minutes')::time WHERE shop_id = $1", [SHOP]);
  const open = await held(0);
  const mins = (await one("SELECT extract(epoch FROM accept_by - now()) / 60 AS m FROM public.shop_orders WHERE id = $1", [open.id])).m;
  check(open.r.result === "held" && Number(mins) > 3 && Number(mins) < 6, "for today: until it closes, not midnight", [open.r, mins]);
  check(/has until \w+day, \w+ \d+ at \d+:\d\d [AP]M to accept/.test((await lastNotice(BUYER, open.id, "Order sent"))?.message ?? ""), "and the buyer reads that time", await notices(BUYER, open.id));
  const far = await held(3);
  const hours = (await one("SELECT extract(epoch FROM accept_by - now()) / 3600 AS h FROM public.shop_orders WHERE id = $1", [far.id])).h;
  check(Number(hours) > 23.9, "for a later day: 24 hours, as before", hours);
  await db.query("UPDATE public.shop_hours SET closes_local = ((now() AT TIME ZONE 'America/Chicago') - interval '2 minutes')::time WHERE shop_id = $1", [SHOP]);
  const shut = await held(0);
  check(shut.r.result === "cancel_hold" && shut.o.status === "expired", "paid after closing: the hold goes back at no cost", shut.r);
});

await section("SMA-17: a missing ready photo names the day the buyer is refunded", async () => {
  const id = await order({ readyInDays: -2, handover_mode: "porch" });
  // The nudge leaves test accounts out, so these two are not test accounts for this check.
  await seed(() => db.query("DELETE FROM public.test_accounts"));
  await rows("SELECT public.shop_handover_sweep()");
  const last = (await one("SELECT to_char(ready_date + 3, 'FMDay, FMMonth FMDD') AS d FROM public.shop_orders WHERE id = $1", [id])).d;
  const shop = await lastNotice(SELLER, id, "This order isn't marked ready");
  check(shop?.message.includes(`by the end of ${last}`) && /refunded in full.*Shops strike/.test(shop.message), "the shop: the last day, the refund and the strike", await notices(SELLER, id));
  const buyer = await lastNotice(BUYER, id, "Your order isn't ready yet");
  check(buyer?.message.includes(`by the end of ${last}`) && !/I got it/.test(buyer.message), "the buyer is not asked whether they have it", await notices(BUYER, id));
  const pre = await preorder(-2);
  await rows("SELECT public.shop_handover_sweep()");
  const preLast = (await one("SELECT to_char(ready_date + 7, 'FMDay, FMMonth FMDD') AS d FROM public.shop_orders WHERE id = $1", [pre])).d;
  check((await lastNotice(SELLER, pre, "This order isn't marked ready"))?.message.includes(`by the end of ${preLast}`), "a preorder reads its own seven days", await notices(SELLER, pre));

  const lastDay = await order({ readyInDays: -3, handover_mode: "porch" });
  const hour = Number((await one("SELECT extract(hour FROM now() AT TIME ZONE 'America/Chicago') AS h")).h);
  await rows("SELECT public.shop_handover_sweep()");
  await rows("SELECT public.shop_handover_sweep()");
  const calls = (await notices(SELLER, lastDay)).filter((n) => n.title === "Last day for the ready photo").length;
  check(calls === (hour >= 8 ? 1 : 0), "one last call on the last day, from 8 AM, once", [hour, calls]);
});

await section("SMA-17: the refund waits until the start of the fourth day in Louisiana, also when the clocks change", async () => {
  const src = (await one("SELECT prosrc FROM pg_proc WHERE oid = 'public.shop_refund_sweep()'::regprocedure")).prosrc;
  const clock = src.match(/AND (\(\(so\.ready_date.*?) <= now\(\)/)?.[1];
  check(!!clock, "the sweep's own clock is found", src.slice(0, 900));
  if (!clock) return;
  const off = await rows(`SELECT so.ready_date::text AS d, ((${clock}) AT TIME ZONE 'America/Chicago')::text AS runs
      FROM (SELECT d::date AS ready_date FROM generate_series(date '2026-01-01', date '2027-12-31', interval '1 day') d) so
     WHERE ((${clock}) AT TIME ZONE 'America/Chicago') <> (so.ready_date + 4)::timestamp`);
  check(off.length === 0, "every ready day of 2026 and 2027", off);
  const others = await rows(`SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc ~ 'shop_write_refund\\('
    AND prosrc ~ 'ready_date[^;]*AT TIME ZONE ''America/Chicago''\\)+ \\+ interval ''\\d+ days'''`);
  check(others.length === 0, "no Shops clock that refunds adds days after the time zone", others);
});

await section("SMA-19: both sides hear the evening before and that morning", async () => {
  await db.query("DELETE FROM public.notifications");
  await db.query("UPDATE public.shop_orders SET ready_date = ready_date - 200, status = 'handed_over', handed_over_at = now() WHERE status = 'accepted'").catch(() => null);
  await openOn(1);
  const at = async (d, h) => (await one(`SELECT ((('${await day(d)}'::date) + make_interval(hours => $1)) AT TIME ZONE 'America/Chicago') AS t`, [h])).t;
  const sweep = async (when) => (await rows("SELECT public.shop_ready_day_sweep($1) AS n", [when]))[0].n;
  const id = await order({ readyInDays: 1 });
  check((await sweep(await at(0, 14))) === 0, "nothing in the afternoon");
  await sweep(await at(0, 18));
  await sweep(await at(0, 19));
  const maker = (await notices(SELLER, id)).filter((n) => n.title === "Order due tomorrow");
  check(maker.length === 1 && /^Dana ordered "Oak spoon" for tomorrow, .*They pick it up from you\. Mark it ready/.test(maker[0].message), "the maker, once: who, what, how", maker);
  const buyer = (await notices(BUYER, id)).filter((n) => n.title === "Your order is for tomorrow");
  check(buyer.length === 1 && /Pick it up at the shop between 9:00 AM and 5:00 PM\. The address is on your order\.$/.test(buyer[0].message), "the buyer, once: where and when", buyer);
  await sweep(await at(1, 9));
  check((await notices(BUYER, id)).some((n) => n.title === "Your order is for today") && (await notices(SELLER, id)).some((n) => n.title === "Order due today"), "and that morning", await notices(BUYER, id));

  const two = [await order({ readyInDays: 2 }), await order({ readyInDays: 2, handover_mode: "porch" })];
  const fresh = await order({ readyInDays: 2, accepted_at: new Date(new Date(await at(1, 17)).getTime()) });
  await sweep(await at(1, 18));
  const many = await rows("SELECT message FROM public.notifications WHERE user_id = $1 AND title = 'Orders due tomorrow'", [SELLER]);
  check(many.length === 1 && /^You have 2 orders due tomorrow/.test(many[0].message), "two orders: one notice for the shop", many);
  check((await notices(BUYER, two[1])).some((n) => /leaves it out for you/.test(n.message)), "a left-out order reads so", await notices(BUYER, two[1]));
  check((await notices(BUYER, fresh)).length === 0, "one accepted just now is not told again");
  const ready = await preorder(3);
  await sweep(await at(2, 18));
  check((await notices(BUYER, ready)).length === 0 && (await notices(SELLER, ready)).some((n) => /due by tomorrow/.test(n.message)), "a preorder: the maker only, its buyer comes once it is ready", await notices(SELLER, ready));
});

await section("SMA-23: the shop hears that the item is not back in its stock", async () => {
  const item = uuid();
  await seed(() => insert("shop_items", { id: item, shop_id: SHOP, owner_id: SELLER, kind: "made", subtype: "home_goods", description: "", status: "live", title: "Cypress bowl", price_cents: 2000, stock_count: 9998 }));
  const late = await order({ readyInDays: 0, item });
  await rpcAs(BUYER, "shops_buyer_cancel_order", late, "late");
  check(/It is not back in your stock count\. Add it if you can still sell it\.$/.test((await lastNotice(SELLER, late, "Order cancelled late"))?.message ?? ""), "a late cancel says so", await notices(SELLER, late));
  const free = await order({ readyInDays: 5, item });
  await seed(() => db.query("UPDATE public.shop_items SET stock_count = 9999 WHERE id = $1", [item]));
  const r = await rpcAs(BUYER, "shops_buyer_cancel_order", free, "free");
  check(r.result === "cancelled_free", "a full count of 9999 no longer blocks a buyer's cancel", r);
  const plain = await order({ readyInDays: 0 });
  await rpcAs(BUYER, "shops_buyer_cancel_order", plain, "late");
  check(!/stock/.test((await lastNotice(SELLER, plain, "Order cancelled late"))?.message ?? "stock"), "nothing about stock for an item with no count");
});

await section("SMA-05: the word check lets ordinary Louisiana items through, and still holds the rest", async () => {
  const flag = async (kind, title, words = "") => (await one("SELECT public.shop_item_text_flag($1, $2, $3) AS f", [kind, title, words])).f;
  for (const [kind, title, words] of [
    ["home_food", "King cake", "Cinnamon, with the baby on the side"], ["made", "Cypress plant stand"], ["farm", "Creole tomatoes", "Picked from our plants this morning"],
    ["home_food", "Home-canned pickles"], ["home_food", "Sugar cookies", "In crawfish and fleur-de-lis shapes"], ["home_food", "Creole seasoning", "Great on chicken and shrimp"],
    ["home_food", "Pepper jelly", "Goes well with pork and chicken"], ["home_food", "Fig jam", "Pairs well with ham"], ["home_food", "Dry rub", "Sprinkle over grilled shrimp"],
    ["made", "Rope dog toy"], ["made", "Wood puzzle", "Great for kids and grown-ups"], ["home_food", "Cookie bouquet"], ["made", "Oak soap dish"], ["made", "Wall wine rack"], ["made", "Crochet flower bouquet"],
  ]) {
    const f = await flag(kind, title, words);
    check(f === null, `${title}: listed at once`, f);
  }
  for (const [kind, title, words, why] of [
    ["made", "King cake baby onesie", "", /children/], ["made", "Baby blanket", "", /children/], ["made", "Wooden toy truck", "", /children/], ["farm", "Tomato plants", "", /plants/],
    ["made", "Wedding bouquet", "", /plants/], ["home_food", "Shrimp dip", "", /meat or fish/], ["home_food", "Crawfish pies", "Great with rice", /meat or fish/],
    ["home_food", "Stuffed bread", "Delicious with shrimp and crab baked inside", /meat or fish/], ["home_food", "Hand pies", "Good with chicken and sausage", /meat or fish/], ["home_food", "Savory rolls", "Perfect for sausage lovers", /meat or fish/], ["home_food", "Home-canned green beans", "", /Home-canned/],
    ["made", "Goat milk soap", "", /skin product/], ["home_food", "Wine jelly", "", /alcohol/], ["farm", "Kitten", "", /live animals/],
  ]) {
    const f = await flag(kind, title, words);
    check(why.test(f ?? ""), `${title}: still held`, f);
  }
});

await section("SSH-15: a plural finds the singular and the other way round", async () => {
  await db.query("UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'shops'");
  await seed(async () => {
    for (const u of [SELLER, BUYER]) await db.query("INSERT INTO public.test_accounts (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [u]);
    for (const title of ["Lemon cookie", "Pralines candies", "Pâté board"]) {
      await insert("shop_items", { id: uuid(), shop_id: SHOP, owner_id: SELLER, kind: "made", subtype: "home_goods", description: "", status: "live", title, price_cents: 900 });
    }
  });
  const finds = async (q) => (await as(BUYER, "SELECT id FROM public.shops_browse(30.2, -92.0, NULL, NULL, 30, 0, $1)", [q])).length;
  for (const q of ["cookies", "cookie", "candy", "praline", "pate", "benches"]) check((await finds(q)) === 1, `"${q}" finds the shop`, await finds(q));
  check((await finds("candles")) === 0, "a word it does not sell finds nothing");
});

await section("SMA-09: a shop opened again takes no custom orders until its owner says so", async () => {
  const owner = "00000000-0000-4000-8000-0000000000e1";
  const shop = "00000000-0000-4000-8000-0000000000e2";
  await seed(async () => {
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, 'nell@shop-proof.org')", [owner]);
    await insert("profiles", { user_id: owner, full_name: "Nell Maker", email: "nell@shop-proof.org" });
    await db.query("INSERT INTO public.test_accounts (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [owner]);
    await insert("shops", { id: shop, owner_id: owner, name: "Nell's", category: "home_goods", area_label: "Houma", pin_lat: 29.6, pin_lng: -90.7, custom_orders: "full_hold" });
  });
  await as(owner, "SELECT public.shops_close_my_shop()");
  const s = await one("SELECT custom_orders, closed_at FROM public.shops WHERE id = $1", [shop]);
  check(s.closed_at !== null && s.custom_orders === "off", "closing turns custom orders off", s);
});

await section("SSH-07: Receipts and Spent know the gift card's part and the delivery money that came back", async () => {
  const mine = async (u, id) => (await as(u, "SELECT * FROM public.shops_my_card_extras()")).find((r) => r.order_id === id);
  const late = await order({ readyInDays: 0, fulfillment: "shop_delivers", delivery_cents: 800, total_cents: 2970 });
  const r = await rpcAs(BUYER, "shops_buyer_cancel_order", late, "late");
  const back = await mine(BUYER, late);
  check(r.delivery_refund_cents > 0 && back?.delivery_back_cents === r.delivery_refund_cents && back?.gift_cents === 0, "a late cancel: the delivery money it said is coming back", [r, back]);
  const gift = await order({ readyInDays: 5, gift_cents: 1000 });
  await seed(async () => {
    const card = (await one(`INSERT INTO public.gift_cards (donor_id, recipient_id, amount, status, payment_status, shop_order_id)
      VALUES ($1, $2, 10, 'redeemed', 'paid', $3) RETURNING id`, [ADMIN, BUYER, gift])).id;
    await db.query("UPDATE public.shop_orders SET gift_card_id = $2 WHERE id = $1", [gift, card]);
  });
  check((await mine(BUYER, gift))?.gift_cents === 1000 && (await mine(BUYER, gift)).gift_back_cents === 0, "a gift card's part of an open order", await mine(BUYER, gift));
  const free = await rpcAs(BUYER, "shops_buyer_cancel_order", gift, "free");
  const split = await one("SELECT refund_cents, gift_refund_cents FROM public.shop_refunds WHERE order_id = $1", [gift]);
  const after = await mine(BUYER, gift);
  check(free.result === "cancelled_free" && split.gift_refund_cents === 1000 && after.gift_back_cents === 1000 && after.delivery_back_cents === 0, "and what of it went back to the gift balance", [split, after]);
  const plain = await order({ readyInDays: 5 });
  check((await mine(BUYER, plain)) === undefined, "an order with neither has no row");
  const held = await order({ readyInDays: 5, gift_cents: 1000, status: "held", captured_at: null, accepted_at: null });
  check((await mine(BUYER, held)) === undefined, "nor one the card was only held for");
  for (const [who, u] of [["the shop", SELLER], ["another member", ADMIN], ["nobody signed in", null]]) {
    const seen = await as(u, "SELECT * FROM public.shops_my_card_extras()");
    check(seen.length === 0, `${who} reads none of it`, seen);
  }
  const grant = await one("SELECT has_function_privilege('anon', 'public.shops_my_card_extras()', 'EXECUTE') AS anon, has_function_privilege('authenticated', 'public.shops_my_card_extras()', 'EXECUTE') AS member");
  check(grant.anon === false && grant.member === true, "guests can't call it", grant);
});

// More sections of this audit go above this line.
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
