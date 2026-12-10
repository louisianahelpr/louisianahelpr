#!/usr/bin/env node
/**
 * PGlite proof for 20261209231500_dec250_declutter_refund_ask_admin (DEC-250, fix queue Q4-63): after the seller says
 * no, the buyer asks Louisiana Helpr to decide in one tap. The request goes to_admin with its own reason, words and
 * photos (declutter_refund_request_to_admin, the offered path's carrier), plus the buyer's optional note; nobody else
 * can, nothing outside the problem window can, and nothing the seller never declined can.
 *
 *   node src/test/pglite/declutterRefundAskAdmin.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/declutterRefundAskAdmin.pglite.mjs  # RED: the function is absent
 *
 * World: scripts/declutter/handoverPhotoWorld.mjs (slices 1-4 and the refund requests 20261026155251), then the
 * newest declutter_refund_request_to_admin (20261103173728, its statement only), then this migration 3x.
 */
import { readFileSync } from "node:fs";
import { buildHandoverWorld, MIG_DIR } from "../../../scripts/declutter/handoverPhotoWorld.mjs";

const NEW_FILE = "20261209231500_dec250_declutter_refund_ask_admin.sql";
// Q4-63 review: the "[Refund request: ...]" tag stays whole (no ']' from the buyer's note, never cut by left(..., 1000)).
const TAG_FILE = "20261210231500_q4_63_dec250_refund_note_tag_stays_whole.sql";
const TO_ADMIN_FILE = "20261103173728_q2390_haul_price_withdraw_guarantee_raise_refund_admin_delivery_cart_shops_rent_not_found_is_404.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");
const { svc, run, one, me, liveItemSql, USERS } = await buildHandoverWorld();
const { SELLER, BUYER, BUYER2, BUYER3 } = USERS;

let pass = 0;
let fail = 0;
const ok = (cond, label) => { if (cond) pass++; else fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };

// Callees the world may lack (each is on prod).
await run(`DO $$ BEGIN
  IF to_regprocedure('public.is_test_subject(uuid)') IS NULL THEN
    CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT false $f$;
  END IF;
END $$;
-- Prod's request photos (20261030 D2-3), which the world's refund-requests table predates.
ALTER TABLE public.declutter_refund_requests ADD COLUMN IF NOT EXISTS photo_paths text[] NOT NULL DEFAULT '{}';`);
{
  const s = readFileSync(`${MIG_DIR}${TO_ADMIN_FILE}`, "utf8");
  const at = s.indexOf("CREATE OR REPLACE FUNCTION public.declutter_refund_request_to_admin(");
  const end = s.indexOf("GRANT EXECUTE ON FUNCTION public.declutter_refund_request_to_admin(uuid, text) TO service_role;", at);
  const r = await run(s.slice(at, end) + "GRANT EXECUTE ON FUNCTION public.declutter_refund_request_to_admin(uuid, text) TO service_role;");
  ok(at > 0 && end > at && !r?.error, `newest declutter_refund_request_to_admin applies${r?.error ? `: ${r.error}` : ""}`);
}
if (!skip) {
  const sql = readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}${NEW_FILE}`, "utf8");
  for (let i = 0; i < 3; i++) {
    const r = await run(sql);
    ok(!r?.error, `the migration applies (run ${i + 1} of 3)${r?.error ? `: ${r.error}` : ""}`);
  }
}
if (process.env.TAG_MIGRATION !== "skip") {
  const sql = readFileSync(`${MIG_DIR}${TAG_FILE}`, "utf8");
  for (let i = 0; i < 3; i++) {
    const r = await run(sql);
    ok(!r?.error, `the Q4-63 tag migration applies (run ${i + 1} of 3)${r?.error ? `: ${r.error}` : ""}`);
  }
} else console.log("TAG_MIGRATION=skip: running WITHOUT the Q4-63 tag migration (expect FAILs in 5)");

const I = (n) => `25025025-0000-0000-0000-${String(n).padStart(12, "0")}`;
async function handedOver(n, buyer, price) {
  await run(liveItemSql({ id: I(n), seller: SELLER, title: `Ask item ${n}`, price, floor: Math.min(price, 100) }));
  await me(buyer, `SELECT public.declutter_buy_now('${I(n)}', ${price})`);
  const o = (await me(buyer, `SELECT * FROM public.declutter_start_checkout('${SELLER}', 'pickup_home')`))?.[0] ?? {};
  await svc(`SELECT public.declutter_mark_order_paid('${o.order_id}', 'pi_d250_${n}', ${o.total_cents}, now(), 150)`);
  const h = one(await me(buyer, `SELECT public.declutter_confirm_handover('${o.order_id}', 'buyer', NULL) AS r`));
  ok(h?.result === "handed_over", `fixture ${n}: a paid sale, handed over`);
  return o;
}
const req = async (id) => (await svc(`SELECT * FROM public.declutter_refund_requests WHERE order_id = '${id}'`))?.[0] ?? {};
const ask = (uid, id, note) => me(uid, `SELECT public.declutter_refund_ask_admin('${id}', ${note == null ? "NULL" : `'${note}'`}) AS r`);
const errOf = (x) => (Array.isArray(x) ? "" : String(x?.error ?? ""));

// 1. Never got it, declined: one tap sends it to us with the request's own reason and words, plus the note.
{
  const o = await handedOver(1, BUYER, 1200);
  await me(BUYER, `SELECT public.declutter_ask_refund('${o.order_id}', 'not_received', 'Nothing was on the porch.')`);
  const r0 = await req(o.order_id);
  // Before the seller answers, it can't be sent this way.
  ok(/refund_already_answered/.test(errOf(await ask(BUYER, r0.id, null))), "an open (not declined) request is refused");
  await me(SELLER, `SELECT public.declutter_answer_refund('${r0.id}', 'decline', NULL)`);
  ok((await req(o.order_id)).status === "declined", "fixture: the seller said no");
  ok(/refund_not_found/.test(errOf(await ask(SELLER, r0.id, null))), "the seller can't send it");
  { const e = errOf(await ask(BUYER2, r0.id, null)); ok(/refund_not_found|item_not_found/.test(e), `another member can't send it (${e})`); }
  ok(/note_too_long/.test(errOf(await ask(BUYER, r0.id, "x".repeat(201)))), "a note over 200 characters is refused");
  const out = await ask(BUYER, r0.id, "I checked the porch twice.");
  ok(one(out)?.result === "to_admin", `the buyer sends it to us${Array.isArray(out) ? "" : `: ${out?.error}`}`);
  const r1 = await req(o.order_id);
  ok(r1.status === "to_admin" && !!r1.problem_id, "  the request is with Louisiana Helpr, with a problem");
  const p = (await svc(`SELECT * FROM public.declutter_problems WHERE id = '${r1.problem_id}'`))?.[0] ?? {};
  ok(p.reason === "not_received", "  the problem keeps the request's reason (I didn't get it)");
  ok(p.note?.startsWith("Nothing was on the porch.") && /seller said no/.test(p.note) && /I checked the porch twice\./.test(p.note),
    "  and the request's words, why, and the buyer's added note");
  ok(String(p.reporter_id) === BUYER && p.status === "open", "  reported by the buyer, open");
  ok(/refund_already_answered/.test(errOf(await ask(BUYER, r0.id, null))), "  a second tap is refused (already with us)");
}

// 2. No note: still one tap.
{
  const o = await handedOver(2, BUYER2, 900);
  await me(BUYER2, `SELECT public.declutter_ask_refund('${o.order_id}', 'damaged', 'A leg is cracked.')`);
  const r0 = await req(o.order_id);
  await me(SELLER, `SELECT public.declutter_answer_refund('${r0.id}', 'decline', NULL)`);
  const out = await ask(BUYER2, r0.id, "   ");
  ok(one(out)?.result === "to_admin", `a blank note is fine${Array.isArray(out) ? "" : `: ${out?.error}`}`);
  const p = (await svc(`SELECT note, reason FROM public.declutter_problems WHERE order_id = '${o.order_id}'`))?.[0] ?? {};
  ok(p.reason === "damaged" && !/buyer adds/.test(p.note ?? ""), "  the problem carries the request's reason, no empty add-on");
}

// 3. The window is over: the sale is final, so it is refused.
{
  const o = await handedOver(3, BUYER3, 800);
  await me(BUYER3, `SELECT public.declutter_ask_refund('${o.order_id}', 'damaged', 'Scratched top.')`);
  const r0 = await req(o.order_id);
  await me(SELLER, `SELECT public.declutter_answer_refund('${r0.id}', 'decline', NULL)`);
  const moved = await run(`UPDATE public.declutter_refund_requests SET declined_at = now() - interval '2 days' WHERE id = '${r0.id}';
             UPDATE public.declutter_orders SET handed_over_at = now() - interval '3 days' WHERE id = '${o.order_id}';`);
  ok(!moved?.error, `fixture: the clocks moved back${moved?.error ? `: ${moved.error}` : ""}`);
  ok(/sale_final/.test(errOf(await ask(BUYER3, r0.id, null))), "after the 24 hours the sale is final and it is refused");
  ok((await req(o.order_id)).status === "declined", "  the request stays declined");
}

// 5. Q4-63 review: the tag the app splits off stays whole. A ']' in the buyer's note can't end it early, and the
//    request's own long words (up to 1,000 characters) give way to it instead of cutting its closing bracket.
{
  const TAG = /\[Refund request: ([^\]]*)\]\s*$/;
  const o = await handedOver(5, BUYER, 1100);
  await me(BUYER, `SELECT public.declutter_ask_refund('${o.order_id}', 'not_received', '${"w".repeat(1000)}')`);
  const r0 = await req(o.order_id);
  ok(r0.note?.length === 1000, "fixture: the request's own words are 1,000 characters");
  await me(SELLER, `SELECT public.declutter_answer_refund('${r0.id}', 'decline', NULL)`);
  const out = await ask(BUYER, r0.id, "It was [not] there. I checked twice.");
  ok(one(out)?.result === "to_admin", `sent to us${Array.isArray(out) ? "" : `: ${out?.error}`}`);
  const p = (await svc(`SELECT note FROM public.declutter_problems WHERE order_id = '${o.order_id}'`))?.[0] ?? {};
  const m = TAG.exec(p.note ?? "");
  ok(!!m && m[1] === "the seller said no and the buyer asked Louisiana Helpr to decide. The buyer adds: It was [not) there. I checked twice.",
    `  the tag is whole and the note's ']' is ')' (${JSON.stringify((p.note ?? "").slice(-130))})`);
  ok((p.note ?? "").length <= 1000 && (p.note ?? "").startsWith("www"), "  the problem note fits 1,000 and keeps the start of the buyer's words");
}

// 4. Grants.
{
  const acl = async (role) => one(await svc(`SELECT has_function_privilege('${role}', 'public.declutter_refund_ask_admin(uuid, text)', 'EXECUTE')`));
  ok(await acl("anon") === false && await acl("authenticated") === true, "anon can't call it; members can");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
