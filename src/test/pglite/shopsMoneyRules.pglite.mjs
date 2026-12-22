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
const LAST = "20261222200359";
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
  check(/Its \$8 delivery fee is coming back/.test(note?.message), "the buyer is told", note);

  const left = await order({ delivery: 800, readyInDays: 0, handover_mode: "porch" });
  await seed(() => insert("shop_handovers", { order_id: left, ready_photo_path: HANDOVER_PHOTO(left), ready_at: new Date() }));
  const r2 = await lateCancel(left);
  check(r2.delivery_refund_cents === 0 && (await payout(left))?.items_cents === 2800, "left at the door: the trip was made, so the shop keeps it", [r2, await payout(left)]);
});

console.log(failed ? `\n${failed} FAILED` : "\nall ok");
process.exit(failed ? 1 : 0);
