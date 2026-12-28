#!/usr/bin/env node
/**
 * PGlite proof for 20261212044505_declutter_listing_bump.sql (VD-10, owner OK 2026-12-11: "$1 a day or $5 for 7
 * days"). Only the seller opens a bump, only on a live listing, only for 1 or 7 days, at the price SQL decides
 * (100 / 500 cents); nobody else reads or writes the rows; a member can neither mark a bump paid nor write
 * bumped_until; the webhook's paid call extends the listing once (a replay is 'already'), stacks on a running bump,
 * and refuses a page or an amount that is not the row's.
 *
 *   node src/test/pglite/declutterListingBump.pglite.mjs                     # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/declutterListingBump.pglite.mjs  # RED: the migration absent
 *   BUMP_ON_HOLD=skip node src/test/pglite/declutterListingBump.pglite.mjs   # RED: a listing on hold is not bumped
 *
 * And 20261228045504_paid_bump_starts_on_hold.sql: a bump paid while the listing is on hold starts, once; one paid
 * after it sold, was withdrawn, ended or was removed does not.
 */
import { readFileSync } from "node:fs";
import { buildHandoverWorld, MIG_DIR } from "../../../scripts/declutter/handoverPhotoWorld.mjs";

const NEW_FILE = "20261212044505_declutter_listing_bump.sql";
const ON_HOLD_FILE = "20261228045504_paid_bump_starts_on_hold.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");
const { svc, run, one, me, refused, liveItemSql, USERS } = await buildHandoverWorld();
const { SELLER, SELLER2, BUYER } = USERS;

let pass = 0;
let fail = 0;
const ok = (cond, label) => { if (cond) pass++; else fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };

// Prod-shaped: declutter_items.seller_hidden exists on prod (its triggers trg_declutter_items_seller_hidden and
// declutter_items_close_bundle_asks read it, checked 2026-12-11); the handover world predates it.
await run(`ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS seller_hidden boolean NOT NULL DEFAULT false`);

if (!skip) {
  const sql = readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}${NEW_FILE}`, "utf8")
    + (process.env.BUMP_ON_HOLD === "skip" ? "" : readFileSync(`${MIG_DIR}${ON_HOLD_FILE}`, "utf8"));
  for (let i = 0; i < 3; i++) {
    const r = await run(sql);
    ok(!r?.error, `the migration applies (run ${i + 1} of 3)${r?.error ? `: ${r.error}` : ""}`);
  }
}

const I = (n) => `b0b0b0b0-0000-0000-0000-${String(n).padStart(12, "0")}`;
const A = (n) => `a77e0000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const LIVE = I(1), PAUSED = I(2), OTHER = I(3);
await run(liveItemSql({ id: LIVE, seller: SELLER, title: "Mug", price: 1500, floor: 500 }));
await run(liveItemSql({ id: PAUSED, seller: SELLER, title: "Chair", price: 4000, floor: 2000 }));
await run(liveItemSql({ id: OTHER, seller: SELLER2, title: "Lamp", price: 1200, floor: 500 }));
await run(`UPDATE public.declutter_items SET status = 'paused' WHERE id = '${PAUSED}'`);

const start = (uid, item, days, attempt) => me(uid, `SELECT * FROM public.declutter_bump_start('${item}', ${days}, '${attempt}')`);
const until = async (item) => one(await svc(`SELECT bumped_until FROM public.declutter_items WHERE id = '${item}'`));

// Who may open one, and what it costs.
const s1 = await start(SELLER, LIVE, 1, A(1));
ok(Array.isArray(s1) && s1[0]?.amount_cents === 100 && s1[0]?.days === 1, `1 day costs 100 cents${Array.isArray(s1) ? "" : `: ${s1?.error}`}`);
const s7 = await start(SELLER, LIVE, 7, A(7));
ok(Array.isArray(s7) && s7[0]?.amount_cents === 500, "7 days costs 500 cents");
const again = await start(SELLER, LIVE, 1, A(1));
ok(Array.isArray(again) && again[0]?.bump_id === s1[0]?.bump_id, "the same attempt id answers the same row (a retry is one page)");
ok(refused(await start(SELLER, LIVE, 7, A(1)), /invalid_bump_attempt/), "an attempt id reused with other days is refused");
ok(refused(await start(SELLER, LIVE, 3, A(3)), /invalid_bump_days/), "3 days is refused (only 1 or 7)");
ok(refused(await start(SELLER2, LIVE, 1, A(4)), /item_not_found/), "another member cannot bump the seller's listing");
ok(refused(await start(SELLER2, LIVE, 1, A(1)), /item_not_found/), "nor take over the seller's attempt id");
ok(refused(await start(SELLER, PAUSED, 1, A(5)), /bump_not_live/), "a listing that is not live cannot be bumped");
await run(`UPDATE public.declutter_items SET seller_hidden = true WHERE id = '${OTHER}'`);
ok(refused(await start(SELLER2, OTHER, 1, A(8)), /bump_not_live/), "a listing hidden from buyers cannot be bumped");
await run(`UPDATE public.declutter_items SET seller_hidden = false WHERE id = '${OTHER}'`);
ok(refused(await me(null, `SELECT * FROM public.declutter_bump_start('${LIVE}', 1, '${A(6)}')`), /permission denied|not_authenticated/), "a guest cannot open one");

// Row visibility and direct writes.
const mine = await me(SELLER, `SELECT count(*)::int AS n FROM public.declutter_bumps`);
ok(Array.isArray(mine) && mine[0].n === 2, `the seller reads their own 2 rows: ${JSON.stringify(mine)}`);
const theirs = await me(BUYER, `SELECT count(*)::int AS n FROM public.declutter_bumps`);
ok(Array.isArray(theirs) && theirs[0].n === 0, `another member reads none: ${JSON.stringify(theirs)}`);
ok(refused(await me(SELLER, `UPDATE public.declutter_bumps SET status = 'paid' WHERE attempt_id = '${A(1)}'`), /permission denied/), "the seller cannot mark a row paid by a direct write");
ok(refused(await me(SELLER, `INSERT INTO public.declutter_bumps (item_id, seller_id, attempt_id, days, amount_cents) VALUES ('${LIVE}', '${SELLER}', '${A(9)}', 7, 500)`), /permission denied/), "nor insert one");
ok(refused(await me(SELLER, `UPDATE public.declutter_items SET bumped_until = now() + interval '30 days' WHERE id = '${LIVE}'`), /permission denied/), "the seller cannot write bumped_until directly");
ok(refused(await me(SELLER, `SELECT public.declutter_bump_paid('${s1[0]?.bump_id}', 'cs_test_x', 100)`), /permission denied/), "a member cannot call the paid step");
ok(refused(await me(SELLER, `SELECT public.declutter_bump_attach('${s1[0]?.bump_id}', 'cs_test_x')`), /permission denied/), "a member cannot call the attach step");
// Prod grants anon column by column (23 columns, read 2026-12-11); the world grants none, so the column grant itself is checked.
ok(one(await svc(`SELECT has_column_privilege('anon', 'public.declutter_items', 'bumped_until', 'SELECT')`)) === true,
  "a guest can read bumped_until for browse (column grant)");

// The webhook path (service role; here the superuser).
const b1 = s1[0]?.bump_id, b7 = s7[0]?.bump_id;
ok(one(await svc(`SELECT public.declutter_bump_attach('${b1}', 'cs_test_one')`)) === true, "attach records the page");
ok(one(await svc(`SELECT public.declutter_bump_attach('${b1}', 'cs_test_other')`)) === false, "a second page is not recorded over it");
const paidRes = async (id, sess, cents) => one(await svc(`SELECT public.declutter_bump_paid('${id}', '${sess}', ${cents})`));
ok((await paidRes(b1, "cs_test_wrong", 100))?.result === "session_mismatch", "a page that is not the row's is refused");
ok((await paidRes(b1, "cs_test_one", 500))?.result === "amount_mismatch", "an amount that is not the row's is refused");
ok((await until(LIVE)) === null, "nothing bumped by the refusals");
const p1 = await paidRes(b1, "cs_test_one", 100);
ok(p1?.result === "paid", `paid: ${JSON.stringify(p1)}`);
const u1 = new Date(await until(LIVE)).getTime();
const day = 24 * 3600 * 1000;
ok(Math.abs(u1 - Date.now() - day) < 60_000, `bumped for 1 day: ${String(await until(LIVE))}`);
const p1b = await paidRes(b1, "cs_test_one", 100);
ok(p1b?.result === "already" && new Date(await until(LIVE)).getTime() === u1, "a replay is 'already' and adds nothing");
await svc(`SELECT public.declutter_bump_attach('${b7}', 'cs_test_seven')`);
ok((await paidRes(b7, "cs_test_seven", 500))?.result === "paid", "the 7-day bump is paid");
const u7 = new Date(await until(LIVE)).getTime();
ok(Math.abs(u7 - u1 - 7 * day) < 60_000, "it stacks on the running bump (1 + 7 days)");
ok((await paidRes(A(99), "cs_test_x", 100))?.result === "unknown", "an unknown bump id answers unknown");
// A listing sold or taken down while its page was open: not applied (the webhook pages a refund).
const s3 = await start(SELLER, LIVE, 1, A(11));
await svc(`SELECT public.declutter_bump_attach('${s3[0]?.bump_id}', 'cs_test_late')`);
await run(`UPDATE public.declutter_items SET status = 'paused' WHERE id = '${LIVE}'`);
const before = await until(LIVE);
ok((await paidRes(s3[0]?.bump_id, "cs_test_late", 100))?.result === "item_gone", "a bump paid after the listing came down answers item_gone");
ok(String(await until(LIVE)) === String(before), "and adds no time");

// MON-02: the listing's state when the payment lands decides. On hold: the bump starts. Sold or down: it does not.
const paidWhile = async (n, status) => {
  const id = I(n);
  await run(liveItemSql({ id, seller: SELLER, title: `Item ${n}`, price: 1500, floor: 500 }));
  const opened = await start(SELLER, id, 1, A(n));
  await svc(`SELECT public.declutter_bump_attach('${opened[0]?.bump_id}', 'cs_test_${n}')`);
  await run(`SET session_replication_role = replica`);
  const moved = await run(`UPDATE public.declutter_items SET status = '${status}' WHERE id = '${id}'`);
  await run(`SET session_replication_role = origin`);
  const is = one(await svc(`SELECT status FROM public.declutter_items WHERE id = '${id}'`));
  if (is !== status) console.log(`  could not set ${status}: ${JSON.stringify(moved)}`);
  const pay = () => paidRes(opened[0]?.bump_id, `cs_test_${n}`, 100);
  return { id, set: is === status, first: await pay(), after: await until(id), pay };
};
const hold = await paidWhile(50, "reserved");
ok(hold.set && hold.first?.result === "paid" && Math.abs(new Date(hold.after).getTime() - Date.now() - day) < 60_000,
  `paid while on hold: the bump starts and its day runs (${JSON.stringify(hold.first)})`);
const replay = await hold.pay();
ok(replay?.result === "already" && String(await until(hold.id)) === String(hold.after), `the same payment told twice starts it once (${JSON.stringify(replay)})`);
for (const [n, status] of [[51, "sold"], [52, "completed"], [53, "withdrawn"], [54, "ended"], [55, "removed"], [56, "paused"]]) {
  const r = await paidWhile(n, status);
  ok(r.set && r.first?.result === "item_gone" && r.after === null, `paid after it was ${status}: refused, no time added (${JSON.stringify(r.first)})`);
}

// Grants, as prod reads them.
const acl = await svc(`SELECT proname, proacl::text AS acl FROM pg_proc WHERE proname IN ('declutter_bump_start','declutter_bump_attach','declutter_bump_paid') ORDER BY proname`);
const aclOf = (n) => (Array.isArray(acl) ? acl.find((r) => r.proname === n)?.acl ?? "" : "");
ok(!/(^|[{,])anon=/.test(aclOf("declutter_bump_start")) && !/(^|[{,])=X/.test(aclOf("declutter_bump_start")), `start: no anon or PUBLIC execute (${aclOf("declutter_bump_start")})`);
for (const n of ["declutter_bump_attach", "declutter_bump_paid"]) {
  ok(!/authenticated=|anon=|(^|[{,])=X/.test(aclOf(n)), `${n}: service role only (${aclOf(n)})`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
