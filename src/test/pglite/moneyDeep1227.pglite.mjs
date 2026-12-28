#!/usr/bin/env node
/**
 * PGlite proof for the three money-deep migrations (audit 12-27): every migration replayed in order, the real triggers.
 *
 *   node src/test/pglite/moneyDeep1227.pglite.mjs            # GREEN (the three are then applied twice more)
 *   BEFORE=1 node src/test/pglite/moneyDeep1227.pglite.mjs   # RED: the chain without them
 *
 *  - 20261228054722 (MOQ-03): a later visit of a repeating job carries the pets of the first.
 *  - 20261228054723 (MOQ-05): a part refund the payment can't return, or on a gift card job, is refused before the
 *    Helpr is asked. The limit is checked against the split's OWN module (_shared/refundAmount.ts), for every fee
 *    Stripe takes on a job checkout: whatever is allowed here is never refused there.
 *  - 20261228054724 (MOQ-09): the earnings file counts a job on the day its pay was sent.
 *  - 20261228060009 (MOQ-11): a member's bumps, delivery raises, delivery tips and an order's gift part, theirs only.
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";
import { refundToPayerCents, cardCostFeeCents } from "../../../supabase/functions/_shared/refundAmount.ts";
import { agreedRushRefundCents } from "../../../supabase/functions/_shared/refundRush.ts";

const FILES = ["20261228054722_series_visits_keep_the_pets.sql", "20261228054723_part_refund_limit.sql", "20261228054724_earnings_export_by_pay_day.sql", "20261228060009_my_card_extras.sql"];
const before = process.env.BEFORE === "1";
const db = await allMigrationsDb(before ? { before: "20261228054722" } : {});
if (!before) for (let i = 0; i < 2; i++) for (const f of FILES) await db.exec(readFileSync(MIGRATIONS_DIR + f, "utf8"));

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const attempt = async (sql, params) => { try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { err: e.message }; } };
let seq = 0;
const uid = () => `${String(++seq).padStart(8, "0")}-0000-4000-8000-000000000000`;
const [POSTER, HELPER, MATE] = [uid(), uid(), uid()];
const replica = async (fn) => { await db.exec("SET session_replication_role = replica"); try { return await fn(); } finally { await db.exec("SET session_replication_role = origin"); } };
const asRole = async (role, id, sql, params) => {
  await db.exec(`SET ROLE ${role}; SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id ?? ""}'; SET request.jwt.claims = '${JSON.stringify({ role, ...(id ? { sub: id } : {}) })}'`);
  try { return await attempt(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; RESET request.jwt.claims; SET request.jwt.claim.sub = ''"); }
};
const insert = (table, row) => {
  const cols = Object.keys(row);
  return `INSERT INTO public.${table}(${cols.join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")})`;
};
const job = async (extra = {}) => {
  const row = { id: uid(), title: "Job", description: "A job to do", category: "cleaning", budget: 100, location: "1 Oak St", customer_id: POSTER, helper_id: HELPER, status: "in_progress",
    payment_status: "escrow", stripe_payment_intent_id: `pi_${seq}`, date_needed: "2026-12-20", start_time: "10:00", platform_fee_percent: 0, customer_fee_amount: 0, helper_confirmed_at: new Date().toISOString(), ...extra };
  await replica(() => db.query(insert("jobs", row), Object.values(row)));
  return row.id;
};
await replica(async () => {
  for (const id of [POSTER, HELPER, MATE]) {
    await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 8)}@pglite-proof.dev`]);
    await db.query("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, 'A B', $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 8)}@pglite-proof.dev`]);
  }
  await db.exec("UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'refund_requests'");
});

// ── MOQ-03 ────────────────────────────────────────────────────────────────
{
  const parent = await job({ category: "pet_care" });
  const [dog, cat] = [uid(), uid()];
  await replica(async () => {
    for (const p of [dog, cat]) await db.query("INSERT INTO public.pet_profiles(id, owner_id, name, species) VALUES ($1, $2, 'Pip', 'dog')", [p, POSTER]);
    for (const p of [dog, cat]) await db.query("INSERT INTO public.job_pets(job_id, pet_id) VALUES ($1, $2)", [parent, p]);
  });
  const visit = uid();
  // The trigger alone: the row lands as the cron's does, with every other insert trigger off (they are not under test).
  await db.exec("ALTER TABLE public.jobs DISABLE TRIGGER USER; ALTER TABLE public.jobs ENABLE TRIGGER trg_jobs_visit_inherits_access_notes");
  const made = await asRole("service_role", null, `INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, helper_id, status, payment_status, date_needed, start_time, helper_confirmed_at, parent_job_id)
    VALUES ('${visit}', 'Visit', 'x', 'pet_care', 100, '1 Oak St', '${POSTER}', '${HELPER}', 'accepted', 'escrow', '2026-12-27', '10:00', now(), '${parent}')`);
  await db.exec("ALTER TABLE public.jobs ENABLE TRIGGER USER");
  const pets = await asRole("authenticated", HELPER, `SELECT id FROM public.get_job_pets('${visit}')`);
  check("a later visit is booked with the first job's pets, and its Helpr reads the care sheet", !made.err && pets.rows?.length === 2, { made, pets });
}

// ── MOQ-05 ────────────────────────────────────────────────────────────────
const WHY = "Two shelves are still missing their back panel.";
const ask = (id, cents, who = POSTER) => asRole("authenticated", who, "SELECT public.rpc_open_refund_request($1, 'part', $2, $3) AS id", [id, cents, WHY]);
const limitOf = async (id, who = POSTER) => { const r = await asRole("authenticated", who, "SELECT public.refund_request_part_limit($1) AS v", [id]); return r.err ? { err: r.err } : r.rows[0].v; };
{
  const id = await job();
  check("$100 job: the most that can be asked for in part is $93.70", (await limitOf(id))?.most_cents === 9370, await limitOf(id));
  const over = await ask(id, 9371);
  check("a cent more is refused, and nobody is told", /refund_request_part_too_much/.test(over.err ?? "") && (await db.query("SELECT 1 FROM public.notifications WHERE user_id = $1", [HELPER])).rows.length === 0, over);
  const ok = await ask(id, 9370);
  check("exactly that is taken, and the Helpr is asked once", !ok.err && (await db.query("SELECT 1 FROM public.notifications WHERE user_id = $1 AND title = 'Refund request'", [HELPER])).rows.length === 1, ok);
  check("nobody but the poster reads the limit", (await limitOf(id, HELPER)) === null && (await limitOf(id, MATE)) === null);
  check("a visitor can't call it", /permission denied/.test((await asRole("anon", null, "SELECT public.refund_request_part_limit($1)", [id])).err ?? ""));

  const gift = await job();
  await replica(() => db.query("INSERT INTO public.gift_cards(amount, status, payment_status, job_id) VALUES (25, 'redeemed', 'paid', $1)", [gift]));
  check("a gift card job says so, takes no part, and still takes all of it", (await limitOf(gift))?.gift_card === true && /refund_request_part_on_gift_job/.test((await ask(gift, 2000)).err ?? "")
    && !(await asRole("authenticated", POSTER, "SELECT public.rpc_open_refund_request($1, 'all', NULL, $2)", [gift, WHY])).err);

  // The split's OWN rule on money another path moved (execute-dispute-split 6c), lifted from its source and run on the
  // job's real rows: any entry in `foreign` refuses the whole split. The function end to end, with a refund on the job:
  // src/test/edge/refundAgreementChain.test.ts.
  const splitSrc = readFileSync(new URL("../../../supabase/functions/execute-dispute-split/index.ts", import.meta.url), "utf8");
  const loop = /for \(const r of liveRefunds \?\? \[\]\) \{\n[\s\S]*?\n {6}\}/.exec(splitSrc)?.[0];
  if (!loop || !loop.includes("foreign.push(")) throw new Error("the split's foreign-refund rule moved: read it again before trusting this proof");
  const judge = new Function("liveRefunds", "isOwnRow", `const foreign = []; let ownRefundCents = 0; ${loop} return foreign;`);
  const splitRefuses = async (id) => judge((await db.query("SELECT id, stripe_refund_id, source, amount_cents, metadata FROM public.payment_refunds WHERE job_id = $1", [id])).rows,
    (r) => r.metadata?.dispute_id === "this-dispute").length > 0;
  const refund = (job_id, amount_cents, pi) => replica(() => { const r = { job_id, customer_id: POSTER, stripe_refund_id: `re_${uid()}`, stripe_payment_intent_id: pi, amount_cents, source: "admin_refund_general" }; return db.query(insert("payment_refunds", r), Object.values(r)); });
  const clean = await job({ stripe_payment_intent_id: "pi_clean" });
  check("nothing sent back before: the split has nothing to refuse, and a part is offered", !(await splitRefuses(clean)) && (await limitOf(clean))?.most_cents === 9370, await limitOf(clean));
  for (const [name, cents, tipOnly] of [["$50 of the job", 5000, false], ["a cent of the job", 1, false], ["only the job's tip", 300, true]]) {
    const pi = `pi_back_${cents}`, id = await job({ stripe_payment_intent_id: pi });
    await refund(id, cents, tipOnly ? "pi_tip" : pi);
    const [refuses, limit, asked] = [await splitRefuses(id), await limitOf(id), await ask(id, 100)];
    check(`${name} already went back: the split would refuse, so no part is offered or taken`, refuses && limit?.most_cents === 0 && limit?.gift_card === false && /refund_request_part_too_much/.test(asked.err ?? ""), { refuses, limit, asked });
  }

  // The split's own rule and arithmetic, over every fee Stripe takes on a job checkout, prices with cents, rush, tax,
  // setup fee, with nothing sent back before and with $7 already back.
  let n = 0, refused = [], tight = 0;
  for (const budget of [10, 20, 45.5, 50, 100, 199.99, 1000]) for (const urgent_fee of [0, 5, 25]) for (const rate of [0, 0.0945]) for (const onboarding_fee_amount of [0, 2]) for (const back of [0, 700]) {
    const tax = Math.round((budget + urgent_fee) * rate * 100) / 100;
    const j = { budget, urgent_fee, sales_tax_amount: tax, onboarding_fee_amount, customer_fee_amount: 0, platform_fee_percent: 0 };
    const pi = `pi_grid_${n}`;
    const id = await job({ ...j, stripe_payment_intent_id: pi });
    if (back) await refund(id, back, pi);
    const most = (await limitOf(id))?.most_cents;
    if (most == null) { refused.push("no limit"); break; }
    const blocked = await splitRefuses(id);
    if (blocked !== back > 0 || (blocked && most !== 0)) refused.push({ j, back, blocked, most });
    const price = Math.round(budget * 100), rush = urgent_fee * 100, setup = onboarding_fee_amount * 100;
    const capturedCents = price + rush + Math.round(tax * 100) + setup;
    for (const pct of [0.008, 0.029, 0.044, 0.054, 0.0599, 0.06]) {
      const { remainingCents } = refundToPayerCents({ alreadyRefundedCents: back, capturedCents, actualFeeCents: Math.round(capturedCents * pct) + 30, customerFeeCents: cardCostFeeCents(j), setupFeeCents: setup, taxCents: Math.round(tax * 100) });
      const total = (a) => a + agreedRushRefundCents(rush, a, price);
      n++;
      if (most > 0 && total(most) > remainingCents) refused.push({ j, back, pct, most, remainingCents });
      if (pct === 0.06 && (blocked || most === price - 1 || total(most + 1) > remainingCents)) tight++;
    }
  }
  check(`no amount it allows is refused by the split (${n} cases), and at the highest fee not one cent is held back`, refused.length === 0 && n > 1000 && tight === n / 6, { refused: refused.slice(0, 3), n, tight });
}

// ── MOQ-09 ────────────────────────────────────────────────────────────────
{
  const file = async (who, year) => (await asRole("authenticated", who, "SELECT job_id, date_completed::text AS day, gross_budget::float AS gross, parish_tax_collected::float AS tax, net_payout::float AS net FROM public.get_helper_earnings_export($1, $2, $3)", [who, `${year}-01-01`, `${year}-12-31`])).rows;
  const done = (approved, extra = {}) => job({ status: "completed", payment_status: "released", poster_completed_at: approved, helper_completed_at: approved, completed_at: approved, sales_tax_amount: 9, ...extra });
  const paid = (job_id, helper_id, amount_cents, paid_at, extra = {}) => replica(() => { const r = { job_id, helper_id, amount_cents, platform_fee_cents: 1070, status: "paid", initiated_by: "system", paid_at, metadata: {}, ...extra }; return db.query(insert("payout_transfers", r), Object.values(r)); });

  const nye = await done("2026-12-30T18:00:00Z");
  await paid(nye, HELPER, 8930, "2027-01-02T18:00:00Z");
  const late = await done("2026-12-28T18:00:00Z");
  await paid(late, HELPER, 8930, "2027-01-01T04:30:00Z"); // 10:30 PM on Dec 31 in Louisiana
  const [y26, y27] = [await file(HELPER, 2026), await file(HELPER, 2027)];
  check("approved Dec 30, paid Jan 2: in the 2027 file, not 2026", !y26.some((r) => r.job_id === nye) && y27.find((r) => r.job_id === nye)?.day === "2027-01-02", { y26, y27 });
  check("paid late on Dec 31 in Louisiana stays in 2026", y26.find((r) => r.job_id === late)?.day === "2026-12-31", y26);

  const twice = await done("2026-12-20T18:00:00Z");
  await paid(twice, HELPER, 8930, "2026-12-23T18:00:00Z", { status: "reversed", metadata: { amount_reversed_cents: 5000 } });
  await paid(twice, HELPER, 5000, "2027-02-01T18:00:00Z", { platform_fee_cents: 0, metadata: { source: "chargeback-repay" } });
  const a = (await file(HELPER, 2026)).find((r) => r.job_id === twice), b = (await file(HELPER, 2027)).find((r) => r.job_id === twice);
  check("part taken back and paid again next year: each year holds what it paid, the tax once", a?.net === 39.3 && b?.net === 50 && a?.tax === 9 && b?.tax === 0, { a, b });

  // All of it taken back, then sent again next year: the tax goes with the money, in the year that has it.
  const again = async (id, who) => {
    await paid(id, who, 8930, "2026-12-23T18:00:00Z", { status: "reversed", metadata: { amount_reversed_cents: 8930 } });
    await paid(id, who, 8930, "2027-02-01T18:00:00Z", { metadata: { source: "chargeback-repay" } });
  };
  const both = async (id, who) => [(await file(who, 2026)).find((r) => r.job_id === id), (await file(who, 2027)).find((r) => r.job_id === id)];
  const solo = await done("2026-12-20T18:00:00Z");
  await again(solo, HELPER);
  const s = await both(solo, HELPER);
  check("all taken back and sent again next year: nothing in the first year, the pay and the tax in the second", !s[0] && s[1]?.net === 89.3 && s[1]?.tax === 9, s);
  const FEE = uid();
  await replica(() => db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, 'fee@pglite-proof.dev', now())", [FEE]));
  const crewAgain = await done("2026-12-20T18:00:00Z", { helper_id: null, is_group_job: true, helpers_needed: 2 });
  await replica(() => db.query("INSERT INTO public.group_job_helpers(job_id, helper_id, slot_no, share_cents, helper_confirmed_at, helper_completed_at) VALUES ($1, $2, 1, 5000, now(), now())", [crewAgain, FEE]));
  await again(crewAgain, FEE);
  const c = await both(crewAgain, FEE);
  check("the same for a crew member: half the price, half the tax", !c[0] && c[1]?.net === 89.3 && c[1]?.tax === 4.5, c);
  // The first payout withheld the $2 setup fee, so that day still has a line: it carries the fee, never the tax.
  const kept = await done("2026-12-20T18:00:00Z");
  await paid(kept, HELPER, 8730, "2026-12-23T18:00:00Z", { status: "reversed", metadata: { amount_reversed_cents: 8730, onboarding_fee_cents: 200 } });
  await paid(kept, HELPER, 8730, "2027-02-01T18:00:00Z", { metadata: { source: "chargeback-repay" } });
  const k = await both(kept, HELPER);
  check("a day with only a withheld fee has no tax", k[0]?.net === 0 && k[0]?.gross === 2 && k[0]?.tax === 0 && k[1]?.tax === 9, k);

  const crew = await done("2026-12-30T18:00:00Z", { helper_id: null, is_group_job: true, helpers_needed: 2 });
  await replica(() => db.query("INSERT INTO public.group_job_helpers(job_id, helper_id, slot_no, share_cents, helper_confirmed_at, helper_completed_at) VALUES ($1, $2, 1, 5000, now(), now())", [crew, MATE]));
  await paid(crew, MATE, 4430, "2027-01-02T18:00:00Z", { platform_fee_cents: 570 });
  const m = await file(MATE, 2027);
  check("a crew member's share is counted the day it was sent", (await file(MATE, 2026)).length === 0 && m.length === 1 && m[0].net === 44.3 && m[0].gross === 50, m);

  const failed = await done("2026-12-10T18:00:00Z");
  await paid(failed, HELPER, 8930, null, { status: "failed" });
  const old = await done("2026-12-05T18:00:00Z", { payout_scheduled_at: "2026-12-08T18:00:00Z" });
  const now = await file(HELPER, 2026);
  check("a payout that failed is not pay; a job from before the ledger is still listed", !now.some((r) => r.job_id === failed) && now.find((r) => r.job_id === old)?.day === "2026-12-08", now);
  check("nobody else can read it", !!(await asRole("authenticated", MATE, "SELECT * FROM public.get_helper_earnings_export($1, '2026-01-01', '2026-12-31')", [HELPER])).err);
}

// ── MOQ-11 ────────────────────────────────────────────────────────────────
{
  const add = (table, row) => replica(() => db.query(insert(table, row), Object.values(row)));
  const [order, bump, unpaid, raise, tip] = [uid(), uid(), uid(), uid(), uid()];
  const at = "2026-12-20T18:00:00Z";
  await add("declutter_orders", { id: order, buyer_id: POSTER, seller_id: HELPER, status: "paid", handover: "porch", items_cents: 3000, premium_cents: 220, tax_cents: 0, total_cents: 3220, fee_rule: "f1", gift_cents: 2000, paid_at: at, stripe_payment_intent_id: "pi_order" });
  await add("declutter_gift_restores", { refund_key: "k", order_id: order, credit_id: uid(), restore_cents: 500 });
  await add("declutter_bumps", { id: bump, item_id: uid(), seller_id: POSTER, attempt_id: uid(), days: 7, amount_cents: 500, status: "paid", paid_at: at });
  await add("declutter_bumps", { id: unpaid, item_id: uid(), seller_id: POSTER, attempt_id: uid(), days: 1, amount_cents: 100, status: "pending" });
  await add("declutter_delivery_raises", { id: raise, order_id: order, task_id: uid(), raise_cents: 500, card_fee_cents: 46, total_cents: 546, status: "refunding", stripe_payment_intent_id: "pi_raise", paid_cents: 546, paid_at: at, refund_reason: "no_helpr", refund_cents: 546 });
  await add("helpr_task_tips", { id: tip, task_id: uid(), tipper_id: POSTER, helpr_id: HELPER, tip_cents: 300, attempt_id: uid(), charged_cents: 340, payment_status: "paid", paid_at: at });
  const mine = await asRole("authenticated", POSTER, "SELECT kind, id, charged_cents AS paid, refunded_cents AS back FROM public.my_card_extras() ORDER BY kind");
  check("the member's paid bump, raise, delivery tip and gift part, each with what came back; an unpaid bump is not one", JSON.stringify(mine.rows?.map((r) => [r.kind, r.id, r.paid, r.back]))
    === JSON.stringify([["bump", bump, 500, 0], ["delivery_raise", raise, 546, 546], ["delivery_tip", tip, 340, 0], ["order_gift", order, 2000, 500]]), mine);
  check("the seller and the Helpr of the same order see none of it", (await asRole("authenticated", HELPER, "SELECT * FROM public.my_card_extras()")).rows?.length === 0);
  check("a visitor can't call it", /permission denied/.test((await asRole("anon", null, "SELECT * FROM public.my_card_extras()")).err ?? ""));
}

console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
