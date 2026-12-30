#!/usr/bin/env node
/**
 * PGlite proof for 20261230150342_part_refund_cap_covers_the_card.sql (MOQ-06, owner question 25): every migration
 * replayed in order, the real functions and triggers.
 *
 *   node src/test/pglite/partRefundCap1230.pglite.mjs            # GREEN (the migration is then applied twice more)
 *   BEFORE=1 node src/test/pglite/partRefundCap1230.pglite.mjs   # RED: the chain without it
 *
 * The cap is checked against the split's OWN fee modules (_shared/helperFees.ts, stripeFees.ts, refundRush.ts): at the
 * most that can be asked for our fee pays the card cost, and one cent more it does not.
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";
import { jobHelprCommissionDollars, DEFAULT_TIER_FEE_PERCENT } from "../../../supabase/functions/_shared/helperFees.ts";
import { stripeProcessingCostCents } from "../../../supabase/functions/_shared/stripeFees.ts";
import { agreedRushRefundCents } from "../../../supabase/functions/_shared/refundRush.ts";

const FILE = "20261230150342_part_refund_cap_covers_the_card.sql";
const before = process.env.BEFORE === "1";
const db = await allMigrationsDb(before ? { before: "20261230150342" } : {});
const capFrom = async () => (await db.query("SELECT to_jsonb(s) ->> 'part_refund_cap_from' AS f FROM public.platform_settings s")).rows.map((r) => r.f);
const firstFrom = await capFrom();
if (!before) for (let i = 0; i < 2; i++) await db.exec(readFileSync(MIGRATIONS_DIR + FILE, "utf8"));

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const attempt = async (sql, params) => { try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { err: e.message }; } };
let seq = 0;
const uid = () => `${String(++seq).padStart(8, "0")}-0000-4000-8000-000000000000`;
const [POSTER, HELPER, STRANGER] = [uid(), uid(), uid()];
const replica = async (fn) => { await db.exec("SET session_replication_role = replica"); try { return await fn(); } finally { await db.exec("SET session_replication_role = origin"); } };
const asRole = async (role, id, sql, params) => {
  await db.exec(`SET ROLE ${role}; SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id ?? ""}'; SET request.jwt.claims = '${JSON.stringify({ role, ...(id ? { sub: id } : {}) })}'`);
  try { return await attempt(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; RESET request.jwt.claims; SET request.jwt.claim.sub = ''"); }
};
const job = async (extra = {}) => {
  const row = { id: uid(), title: "Job", description: "A job to do", category: "cleaning", budget: 100, location: "1 Oak St", customer_id: POSTER, helper_id: HELPER, status: "in_progress", payment_status: "escrow",
    stripe_payment_intent_id: `pi_${seq}`, date_needed: "2026-12-20", start_time: "10:00", platform_fee_percent: 0, customer_fee_amount: 0, helper_fee_flat_cents: 70, helper_fee_percent: 10, helper_confirmed_at: new Date().toISOString(), ...extra };
  const cols = Object.keys(row);
  await replica(() => db.query(`INSERT INTO public.jobs(${cols.join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row)));
  return row.id;
};
await replica(async () => {
  for (const id of [POSTER, HELPER, STRANGER]) {
    await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 8)}@pglite-proof.dev`]);
    await db.query("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, 'A B', $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 8)}@pglite-proof.dev`]);
  }
  await db.exec("UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'refund_requests'");
});
const WHY = "Two shelves are still missing their back panel.";
const ask = (id, cents, who = POSTER, scope = "part") => asRole("authenticated", who, "SELECT public.rpc_open_refund_request($1, $2, $3, $4) AS id", [id, scope, cents, WHY]);
const limitOf = async (id, who = POSTER) => { const r = await asRole("authenticated", who, "SELECT public.refund_request_part_limit($1) AS v", [id]); return r.err ? { err: r.err } : r.rows[0].v; };
const requests = async (id) => (await db.query("SELECT amount_cents, refund_scope FROM public.refund_requests WHERE job_id = $1", [id])).rows;

check("the moment is written once and a replay never moves it", firstFrom.length === 1 && !!firstFrom[0] && JSON.stringify(await capFrom()) === JSON.stringify(firstFrom), firstFrom);
{
  const id = await job();
  const l = await limitOf(id);
  check("$100 job: at most $75.05 in part, and it says the card cost is why", l?.most_cents === 7505 && l?.covers_card === true, l);
  check("$75.06 is refused and nothing is written", /refund_request_part_too_much/.test((await ask(id, 7506)).err ?? "") && (await requests(id)).length === 0);
  check("$96 (the audit's case) is refused", /refund_request_part_too_much/.test((await ask(id, 9600)).err ?? ""));
  check("no amount is refused", /refund_request_amount_invalid/.test((await ask(id, null)).err ?? ""));
  check("a stranger and the Helpr can't ask, and read no limit", /not_poster/.test((await ask(id, 2000, STRANGER)).err ?? "") && /not_poster/.test((await ask(id, 2000, HELPER)).err ?? "")
    && (await limitOf(id, STRANGER)) === null && (await limitOf(id, HELPER)) === null && (await limitOf(null)) === null);
  check("a visitor can't call it, and no member can call the fee sum", /permission denied/.test((await asRole("anon", null, "SELECT public.refund_request_part_limit($1)", [id])).err ?? "")
    && /permission denied/.test((await asRole("authenticated", POSTER, "SELECT public.refund_request_kept_fee_cents(1, 0, 0, 70, 10, NULL)")).err ?? ""));
  check("exactly $75.05 is taken", !(await ask(id, 7505)).err && (await requests(id))[0]?.amount_cents === 7505);
  check("a second tap is refused, one request stays", /refund_request_already_open/.test((await ask(id, 7505)).err ?? "") && (await requests(id)).length === 1);
  const all = await job();
  const r = await ask(all, null, POSTER, "all");
  check("All of it still goes through", !r.err && (await requests(all))[0]?.amount_cents === 10000, r);
}
{
  const old = await job({ created_at: "2026-12-29T18:00:00Z" });
  const l = await limitOf(old);
  check("a job posted before the rule keeps its limit, $93.70", l?.most_cents === 9370 && !l?.covers_card && !(await ask(old, 9370)).err, l);
  const unstamped = await job({ helper_fee_flat_cents: null, helper_fee_percent: null });
  check("a job paid under an older fee keeps its limit too", (await limitOf(unstamped))?.most_cents === 9370 && !(await limitOf(unstamped))?.covers_card, await limitOf(unstamped));
  const posterFee = await job({ helper_fee_flat_cents: 0, helper_fee_percent: 0, poster_fee_flat_cents: 70, customer_fee_amount: 5.7 });
  check("a poster who paid the card cost up front is not capped by it", (await limitOf(posterFee))?.covers_card === false, await limitOf(posterFee));
}
{
  let n = 0, capped = 0;
  const bad = [];
  for (const budget of [10, 14, 20, 45.5, 50, 100, 199.99, 200, 555, 1000]) for (const urgent_fee of [0, 5, 25]) for (const rate of [0, 0.0945]) for (const onboarding_fee_amount of [0, 2])
    for (const [helper_fee_flat_cents, helper_fee_percent] of [[70, 10], [70, 5]]) {
      const tax = Math.round((budget + urgent_fee) * rate * 100) / 100;
      const j = { budget, urgent_fee, sales_tax_amount: tax, onboarding_fee_amount, helper_fee_flat_cents, helper_fee_percent };
      const l = await limitOf(await job(j));
      const price = Math.round(budget * 100), rush = urgent_fee * 100;
      const cost = stripeProcessingCostCents(price + rush + Math.round(tax * 100) + onboarding_fee_amount * 100);
      const fee = (back) => Math.round(100 * jobHelprCommissionDollars(j, (price - back) / 100, DEFAULT_TIER_FEE_PERCENT, (rush - agreedRushRefundCents(rush, back, price)) / 100));
      n++;
      if (l?.covers_card) {
        capped++;
        if (fee(l.most_cents) < cost || fee(l.most_cents + 1) >= cost) bad.push({ j, l, cost });
      } else if (l?.most_cents > 0 && fee(l.most_cents) < cost) bad.push({ j, l, cost });
      if (!(l?.most_cents >= 100)) bad.push({ j, l });
    }
  check(`our fee pays the card cost at every limit, and one cent more it does not (${capped} of ${n} capped)`, bad.length === 0 && capped > 100, bad.slice(0, 3));
}
console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
