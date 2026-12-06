#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q2-04, SHO-226: 20261206193852_shops_order_reminders_before_quiet_hours.sql.
 * The sweep runs every 10 minutes (at :02, :12, ...) for two days with the REAL needs_you_reminder_quiet (8:50 PM to
 * 8:00 AM Louisiana time), for orders held at 2 AM, 9:30 AM and 11 PM (the finding's cases) and at 2 PM (a control
 * whose reminders must not change).
 *   - Every order gets both rungs before it drops: "Answer the new order" with more than 2 hours left, then
 *     "Order drops soon"; no send in quiet hours; at most 2 per order per Louisiana day; each rung once.
 *   - 2 AM: rung 2 goes in the last half hour before quiet hours ("by 2:00 AM tomorrow"). 11 PM: same ("by 11:00 PM
 *     today"). 9:30 AM: rung 1 goes the evening before ("by 9:30 AM tomorrow"), rung 2 at 8:02 AM.
 *   - 2 PM: rung 1 at 8:02 AM next morning and rung 2 at 12:02 PM, exactly as before.
 *
 *   node src/test/pglite/fixQueueQ204Reminders.pglite.mjs                     # ALL PASS (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ204Reminders.pglite.mjs  # RED: 20261112075428's sweep
 *
 * Stubbed, and said so: tables cut to the columns read (Declutter's empty); declutter_notify_strict and
 * log_cron_defect record. The real sends table and its CHECK (20261102002011 + 20261112075428).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261206193852_shops_order_reminders_before_quiet_hours.sql";
const OLD = "20261112075428_shops_accept_reminders.sql";
const BASE = "20261102002011_needs_you_deadline_reminders.sql";
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${typeof got === "string" ? got : JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, head) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const U = (n) => `6a0b6a0c-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SHOP = U(2);
const base = readFileSync(DIR + BASE, "utf8");
const tblAt = base.indexOf("CREATE TABLE IF NOT EXISTS public.needs_you_reminder_sends");
const sendsTable = base.slice(tblAt, base.indexOf(");", tblAt) + 2);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY);
  INSERT INTO auth.users SELECT ('6a0b6a0c-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid FROM generate_series(1, 20) g;
  ${sendsTable}
  ALTER TABLE public.needs_you_reminder_sends DROP CONSTRAINT IF EXISTS needs_you_reminder_sends_step_check;
  ALTER TABLE public.needs_you_reminder_sends ADD CONSTRAINT needs_you_reminder_sends_step_check
    CHECK (step IN ('offer', 'refund_answer', 'refund_offer', 'shop_order'));
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, item_id uuid, buyer_id uuid, seller_id uuid, status text,
    awaiting text, respond_by timestamptz, is_seed boolean DEFAULT false);
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid);
  CREATE TABLE public.declutter_cart_items (order_id uuid, item_id uuid, created_at timestamptz, id uuid);
  CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY, order_id uuid, status text, answer_by timestamptz,
    offer_answer_by timestamptz, is_seed boolean DEFAULT false);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, name text);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, seller_id uuid, status text,
    accept_by timestamptz, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.sent (user_id uuid, title text, message text, at timestamptz);
  CREATE TABLE public.clock (now timestamptz);
  INSERT INTO public.clock VALUES (now());
  CREATE FUNCTION public.declutter_notify_strict(u uuid, ty text, ti text, m text, l text, a uuid DEFAULT NULL) RETURNS void
    LANGUAGE sql AS $f$ INSERT INTO public.sent SELECT u, ti, m, c.now FROM public.clock c $f$;
  CREATE TABLE public.defects (what text);
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb) RETURNS void LANGUAGE sql AS
    $f$ INSERT INTO public.defects VALUES (c) $f$;
  INSERT INTO public.shops VALUES ('${SHOP}', 'Mimi''s Kitchen');
`);
await db.exec(fnFrom(BASE, "CREATE OR REPLACE FUNCTION public.needs_you_reminder_quiet("));
if (skip) {
  await db.exec(fnFrom(OLD, "CREATE OR REPLACE FUNCTION public.sweep_needs_you_reminders("));
} else {
  const sql = readFileSync(DIR + FIX, "utf8");
  let ok = true;
  for (let n = 0; n < 3; n++) {
    try { await db.exec(sql); } catch (e) { ok = false; console.log(String(e.message)); }
  }
  check(ok, `applied ${FIX} x3`);
}

const q = async (s, p) => (await db.query(s, p)).rows;
// Holds on Tue Dec 8 2026, Louisiana time (CST, UTC-6); accept_by is 24 hours after the hold. One shop owner each.
const CASES = [
  { name: "2 AM", seller: U(10), held: "2026-12-08 02:00:00-06" },
  { name: "9:30 AM", seller: U(11), held: "2026-12-08 09:30:00-06" },
  { name: "11 PM", seller: U(12), held: "2026-12-08 23:00:00-06" },
  { name: "2 PM (control)", seller: U(13), held: "2026-12-08 14:00:00-06" },
  // Q2-04 review: drops just after quiet hours end, before (8:01) and after (8:25) the first daytime sweep at 8:02.
  { name: "8:01 AM", seller: U(14), held: "2026-12-08 08:01:00-06" },
  { name: "8:25 AM", seller: U(15), held: "2026-12-08 08:25:00-06" },
];
for (const [i, c] of CASES.entries()) {
  await q(`INSERT INTO public.shop_orders VALUES ($1, $2, $3, $4, 'held', $5::timestamptz + interval '24 hours', false)`,
    [U(30 + i), SHOP, BUYER, c.seller, c.held]);
}
// Every 10 minutes at :02 from Dec 8 00:02 to Dec 10 02:02 Louisiana time.
const start = Date.parse("2026-12-08T00:02:00-06:00");
for (let t = start; t <= start + 50 * 3600_000; t += 600_000) {
  const iso = new Date(t).toISOString();
  await q(`UPDATE public.clock SET now = $1`, [iso]);
  await q(`SELECT public.sweep_needs_you_reminders($1::timestamptz)`, [iso]);
}
check((await q(`SELECT * FROM public.defects`)).length === 0, "no sweep defects");

const local = (ts) => new Date(ts).toLocaleString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", hour12: true });
const quietAt = (ts) => {
  const [h, m] = new Date(ts).toLocaleString("en-GB", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit", hour12: false }).split(":").map(Number);
  const mins = h * 60 + m;
  return mins >= 20 * 60 + 50 || mins < 8 * 60;
};
for (const c of CASES) {
  const rows = await q(`SELECT title, message, at FROM public.sent WHERE user_id = $1 ORDER BY at`, [c.seller]);
  const dropAt = Date.parse(c.held) + 24 * 3600_000;
  const r1 = rows.filter((r) => r.title === "Answer the new order");
  const r2 = rows.filter((r) => r.title === "Order drops soon");
  const seen = rows.map((r) => `${r.title} @ ${local(r.at)}`);
  check(r1.length === 1 && dropAt - new Date(r1[0].at).getTime() > 2 * 3600_000,
    `SHO-226 ${c.name}: "Answer the new order" once, with more than 2 hours left`, seen);
  check(r2.length === 1 && new Date(r2[0].at).getTime() < dropAt, `SHO-226 ${c.name}: "Order drops soon" once, before the order drops`, seen);
  check(rows.every((r) => !quietAt(r.at)), `SHO-226 ${c.name}: nothing is sent in quiet hours`, seen);
  const perDay = new Map();
  for (const r of rows) {
    const d = new Date(r.at).toLocaleDateString("en-US", { timeZone: "America/Chicago" });
    perDay.set(d, (perDay.get(d) ?? 0) + 1);
  }
  check([...perDay.values()].every((n) => n <= 2), `SHO-226 ${c.name}: at most 2 per Louisiana day`, [...perDay]);
  c.rows = rows;
}
const by = (name, title) => CASES.find((c) => c.name === name).rows.find((r) => r.title === title);
check(/by 2:00 AM tomorrow/.test(by("2 AM", "Order drops soon")?.message ?? "") && local(by("2 AM", "Order drops soon").at) === "8:22 PM",
  "SHO-226 2 AM: the last call at 8:22 PM says it drops by 2:00 AM tomorrow", by("2 AM", "Order drops soon"));
check(/by 11:00 PM today/.test(by("11 PM", "Order drops soon")?.message ?? "") && local(by("11 PM", "Order drops soon").at) === "8:22 PM",
  "SHO-226 11 PM: the last call at 8:22 PM says it drops by 11:00 PM today", by("11 PM", "Order drops soon"));
check(/by 9:30 AM tomorrow/.test(by("9:30 AM", "Answer the new order")?.message ?? "") && local(by("9:30 AM", "Answer the new order").at) === "8:22 PM"
  && local(by("9:30 AM", "Order drops soon")?.at) === "8:02 AM",
  "SHO-226 9:30 AM: \"Answer the new order\" the evening before, \"Order drops soon\" at 8:02 AM",
  CASES.find((c) => c.name === "9:30 AM").rows);
check(local(by("2 PM (control)", "Answer the new order")?.at) === "8:02 AM" && local(by("2 PM (control)", "Order drops soon")?.at) === "12:02 PM",
  "a 2 PM order is reminded exactly as before (8:02 AM, then 12:02 PM)", CASES.find((c) => c.name === "2 PM (control)").rows);

check(/by 8:01 AM tomorrow/.test(by("8:01 AM", "Order drops soon")?.message ?? "") && local(by("8:01 AM", "Order drops soon").at) === "8:22 PM"
  && local(by("8:01 AM", "Answer the new order")?.at) === "8:02 PM",
  "Q2-04 review 8:01 AM: \"Answer the new order\" at 8:02 PM, \"Order drops soon\" at the 8:22 PM last call",
  CASES.find((c) => c.name === "8:01 AM").rows);
check(local(by("8:25 AM", "Answer the new order")?.at) === "8:22 PM"
  && /by 8:25 AM tomorrow/.test(by("8:25 AM", "Order drops soon")?.message ?? "") && local(by("8:25 AM", "Order drops soon").at) === "8:32 PM",
  "Q2-04 review 8:25 AM: both reminders the evening before (8:22 PM, then 8:32 PM), not one with minutes left at 8:02 AM",
  CASES.find((c) => c.name === "8:25 AM").rows);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
