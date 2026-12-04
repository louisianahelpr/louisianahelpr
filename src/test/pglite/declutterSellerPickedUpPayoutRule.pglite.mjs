#!/usr/bin/env node
/**
 * PGlite proof for 20261203215320_declutter_seller_picked_up_notice_payout_rule.sql (DEC-212, fix queue Q4-11): the
 * seller's 'Picked up' notice and the overdue "This delivery hasn't arrived yet" nudge say the Helpr-delivery payout
 * rule (src/lib/declutter/sellerPayoutRule.ts, "delivery"), the same as the delivery card and the 'Delivered' notice,
 * instead of "You're paid when (once) the buyer has it." Every other notice is unchanged.
 *
 *   node src/test/pglite/declutterSellerPickedUpPayoutRule.pglite.mjs                  # BEFORE then AFTER (3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterSellerPickedUpPayoutRule.pglite.mjs # RED: the old words
 *   MUTANT=<name> node src/test/pglite/declutterSellerPickedUpPayoutRule.pglite.mjs    # a planted defect: must FAIL
 *
 * World and stubs: as declutterNoHelprNoticeOffersRefund.pglite.mjs (its world, copied), plus notification_preferences
 * and a declutter_pickup_remind stub that records like declutter_notify. BEFORE is the newest body of each function
 * before this migration, read with newestBefore.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261203215320_declutter_seller_picked_up_notice_payout_rule.sql";
const RULE = `You're paid 24 hours after the buyer taps "I got it", unless they ask for a refund. If the Helpr leaves it and the buyer says nothing, you're paid about 48 hours after the drop-off.`;
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // The 'Picked up' notice drops the refund exception.
  refund: [`I got it", unless they ask for a refund. If the Helpr leaves it and the buyer says nothing, you''re paid about 48 hours after the drop-off.', public`,
    `I got it". If the Helpr leaves it and the buyer says nothing, you''re paid about 48 hours after the drop-off.', public`],
  // The nudge goes to the buyer instead of the seller.
  who: ["np.user_id = o.seller_id AND np.declutter_pickups IS FALSE) THEN\n    PERFORM public.declutter_pickup_remind(o.seller_id,",
    "np.user_id = o.seller_id AND np.declutter_pickups IS FALSE) THEN\n    PERFORM public.declutter_pickup_remind(o.buyer_id,"],
};
const skip = process.env.NEW_MIGRATION === "skip";
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replaceAll(m[0], m[1]);
}

/** The newest CREATE FUNCTION text for `name` in migrations strictly before `before` (any dollar tag). */
function newestBefore(name, before) {
  let found = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const re = new RegExp(String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.${name}\s*\(`, "gi");
    let m;
    while ((m = re.exec(sql))) {
      const as = /\bAS\s+(\$\w*\$)/g;
      as.lastIndex = m.index;
      const t = as.exec(sql);
      const end = sql.indexOf(t[1], t.index + t[0].length);
      found = `${sql.slice(m.index, end + t[1].length)};`;
    }
  }
  if (!found) throw new Error(`no definition of ${name}`);
  return found;
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), HELPR = U(3);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table public.notes (user_id uuid, kind text, title text, message text, link text, actor uuid, at timestamptz default clock_timestamp());
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_actor uuid)
    returns void language sql as $f$ insert into public.notes (user_id, kind, title, message, link, actor) values (p_user, p_type, p_title, p_message, p_link, p_actor) $f$;
  create function public.declutter_pickup_remind(p_user uuid, p_title text, p_message text, p_link text, p_actor uuid)
    returns void language sql as $f$ insert into public.notes (user_id, kind, title, message, link, actor) values (p_user, 'remind', p_title, p_message, p_link, p_actor) $f$;
  create table public.notification_preferences (user_id uuid primary key, declutter_pickups boolean);
  create table public.declutter_items (id uuid primary key, title text not null);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, order_id uuid, created_at timestamptz default now());
  create table public.declutter_orders (id uuid primary key, buyer_id uuid, seller_id uuid, status text, handover text,
    delivery_cents integer default 1800, paid_at timestamptz default now(), is_seed boolean default false);
  create table public.helpr_tasks (id uuid primary key, status text not null, helpr_id uuid, customer_id uuid, title text,
    source_kind text default 'declutter_delivery', source_id uuid, pickup_slot_start timestamptz, picked_up_at timestamptz);
  create table public.declutter_problems (id uuid primary key default gen_random_uuid(), order_id uuid, reporter_id uuid, reporter_side text,
    reason text, note text, photo_paths text[], is_seed boolean default false);
  create function public.declutter_complete_handover(p_order uuid, p_by text) returns jsonb language sql as $f$ select '{}'::jsonb $f$;
  create function public.declutter_delivery_refund(p_order uuid, p_reason text) returns uuid language sql as $f$ select null::uuid $f$;
  create function public.declutter_close_paid_order(p_order uuid, p_reason text, a text, b text, c text) returns jsonb language sql as $f$ select '{}'::jsonb $f$;
`);
for (const fn of ["declutter_order_items_named", "declutter_delivery_on_task_event", "declutter_delivery_still_in_hand"]) {
  await db.exec(newestBefore(fn, THIS));
}

const O1 = "22222222-0000-0000-0000-000000000001", T1 = "33333333-0000-0000-0000-000000000001";
async function reset() {
  await db.exec(`
    truncate public.notes, public.declutter_items, public.declutter_cart_items, public.declutter_orders, public.helpr_tasks,
      public.declutter_problems, public.notification_preferences;
    insert into public.declutter_items values ('44444444-0000-0000-0000-000000000001', 'Blue mug');
    insert into public.declutter_orders (id, buyer_id, seller_id, status, handover) values ('${O1}', '${BUYER}', '${SELLER}', 'paid', 'delivery');
    insert into public.declutter_cart_items (item_id, order_id) values ('44444444-0000-0000-0000-000000000001', '${O1}');
    insert into public.helpr_tasks (id, status, helpr_id, customer_id, title, source_id, pickup_slot_start, picked_up_at) values
      ('${T1}', 'picked_up', '${HELPR}', '${BUYER}', 'Blue mug', '${O1}', '2026-12-01T15:00:00Z', '2026-12-01T15:10:00Z');`);
}
const ev = (e, by = "helpr") => db.query(`select public.declutter_delivery_on_task_event($1, $2, $3, $4)`, [O1, T1, e, by]);

/** Every notice each step sends, then the overdue nudge; and the nudge again with the seller's Pickups switch off. */
async function scenarios() {
  await reset();
  for (const e of ["accepted", "released", "picked_up", "delivered", "unfilled"]) await ev(e);
  await db.query(`select public.declutter_delivery_still_in_hand($1, $2)`, [O1, T1]);
  await db.query(`insert into public.notification_preferences values ($1, false)`, [SELLER]);
  await db.query(`select public.declutter_delivery_still_in_hand($1, $2)`, [O1, T1]);
  const rows = (await db.query(`select user_id, title, message, link from public.notes order by at`)).rows;
  return rows.map((r) => ({ who: r.user_id === BUYER ? "buyer" : r.user_id === SELLER ? "seller" : "helpr", ...r }));
}
const picked = (rows) => rows.find((n) => n.who === "seller" && n.title === "Picked up");
const nudges = (rows) => rows.filter((n) => n.title === "This delivery hasn't arrived yet");
const changed = (n) => n.who === "seller" && (n.title === "Picked up" || n.title === "This delivery hasn't arrived yet");

const before = await scenarios();
check(picked(before)?.message === `The Helpr picked up "Blue mug". You're paid when the buyer has it.`, `[before] the old 'Picked up' words: ${picked(before)?.message}`);
check(/You're paid once the buyer has it\./.test(nudges(before)[0]?.message ?? ""), `[before] the old nudge words: ${nudges(before)[0]?.message}`);
for (let i = 0; i < (skip ? 0 : 3); i++) {
  try { await db.exec(mig); check(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `the migration applies (run ${i + 1} of 3): ${e.message}`); }
}
const after = await scenarios();
const p = picked(after);
check(p?.message === `The Helpr picked up "Blue mug". ${RULE}` && p?.link === "/declutter?tab=selling" && p?.user_id === SELLER,
  `[Picked up] the seller is told the delivery payout rule: ${JSON.stringify(p)}`);
const n = nudges(after);
check(n.length === 1 && n[0].who === "seller" && n[0].link === "/declutter?tab=selling"
  && /^The Helpr picked up "Blue mug" on \w{3} Dec 1 and hasn't marked it delivered\. /.test(n[0].message)
  && n[0].message.endsWith(`${RULE} If you didn't hand it over, report a problem in Selling.`),
  `[nudge] the seller once (the Pickups switch off stops the second), with the delivery payout rule: ${JSON.stringify(n)}`);
check(!after.some((x) => /paid (when|once) the buyer has it/.test(x.message)), "[none] no notice still says the old payout time");
const strip = (rows) => rows.filter((x) => !changed(x));
check(before.length > 10 && after.length === before.length && JSON.stringify(strip(after)) === JSON.stringify(strip(before)),
  `[same] every other notice is unchanged (${before.length})`);
for (const fn of ["declutter_delivery_on_task_event", "declutter_delivery_still_in_hand"]) {
  const acl = (await db.query(`select proacl::text a from pg_proc where proname = $1`, [fn])).rows[0]?.a ?? "";
  check(skip || (!/(^|[{,])(anon|authenticated)?=X/.test(acl) && /service_role=X/.test(acl)), `[grants] ${fn} service_role only: ${acl}`);
}
console.log(failures ? `\n${failures} FAILED${MUTANT ? ` (mutant ${MUTANT})` : ""}` : `\nALL PASS${MUTANT ? ` (mutant ${MUTANT} was NOT caught)` : ""}`);
process.exit(failures ? 1 : 0);
