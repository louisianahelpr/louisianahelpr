#!/usr/bin/env node
/**
 * PGlite proof for 20261215194600_shops_payout_notice_needs_payouts_on.sql (Shops audit 12-03, SHO-071).
 *
 *   node src/test/pglite/shopsPayoutNoticeNeedsPayoutsOn.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsPayoutNoticeNeedsPayoutsOn.pglite.mjs  # RED: the shipped body
 *   MIGRATION_PATH=<planted copy> node ...                                              # RED on a planted defect
 *
 * World: cut-down tables; shop_complete_handover cut VERBATIM from its newest CREATE (20261203155644) and then this
 * migration applied 3x. Stubs, said so: the notice writer records (user, message, link); fee debt 0; setup fee 0;
 * shop_order_is_service false. A plain pickup order finished by the buyer.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? `${DIR}20261215194600_shops_payout_notice_needs_payouts_on.sql`;
const skip = process.env.NEW_MIGRATION === "skip";

function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

let failures = 0;
const check = (ok, name, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), NO_ACCT = U(2), HALF = U(3), READY = U(4);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, stripe_account_id text, stripe_payouts_enabled boolean NOT NULL DEFAULT false,
    onboarding_fee_paid boolean DEFAULT false);
  CREATE TABLE public.notices (user_id uuid, message text, link text);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_message, p_link) $$;
  CREATE FUNCTION public.declutter_consume_fee_debt(uuid, text, integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
  CREATE FUNCTION public.declutter_setup_fee_from_payout_cents(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
  CREATE FUNCTION public.setup_fee_other_payout_first(uuid, uuid, integer) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.setup_fee_later_words(integer) RETURNS text LANGUAGE sql AS $$ SELECT '' $$;
  CREATE FUNCTION public.shop_order_is_service(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text NOT NULL, close_reason text,
    ready_date date NOT NULL DEFAULT (current_date - 1), items_cents int NOT NULL DEFAULT 2500, delivery_cents int NOT NULL DEFAULT 0,
    fulfillment text NOT NULL DEFAULT 'pickup', helpr_unfilled_at timestamptz, is_digital boolean NOT NULL DEFAULT false,
    captured_at timestamptz DEFAULT now(), handed_over_at timestamptz, closed_at timestamptz, handover_mode text NOT NULL DEFAULT 'in_person');
  CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, confirmed_at timestamptz, confirmed_how text, problem_at timestamptz,
    ready_at timestamptz, ready_photo_path text, shop_confirmed_at timestamptz);
  CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL UNIQUE, items_cents int NOT NULL,
    debt_cents int NOT NULL, amount_cents int NOT NULL, status text NOT NULL, next_attempt_at timestamptz);
  CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_kind text, source_id uuid, status text);
  INSERT INTO public.profiles (user_id, stripe_account_id, stripe_payouts_enabled) VALUES
    ('${BUYER}', NULL, false), ('${NO_ACCT}', NULL, false), ('${HALF}', 'acct_half', false), ('${READY}', 'acct_ready', true);
`);
await db.exec(cutFn("20261203155644_shops_helpr_delivery_pays_the_helpr.sql", "shop_complete_handover"));
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}

let n = 100;
async function finish(seller) {
  const o = U(++n);
  await db.query(`INSERT INTO public.shop_orders (id, buyer_id, seller_id, status) VALUES ($1, $2, $3, 'accepted')`, [o, BUYER, seller]);
  await db.query(`SELECT public.shop_complete_handover($1, 'buyer')`, [o]);
  const pay = (await db.query(`SELECT amount_cents, status FROM public.shop_payouts WHERE order_id = $1`, [o])).rows[0];
  const note = (await db.query(`SELECT message, link FROM public.notices WHERE user_id = $1 ORDER BY ctid DESC LIMIT 1`, [seller])).rows[0];
  return { pay, note };
}

try {
  // 1. Started-but-unfinished account (id set, payouts off): told to set up, never "on its way".
  const half = await finish(HALF);
  check(half.note?.message === "Set up payouts in You › Money to get your $25.00. We send it as soon as you do.",
    "an account with an id but payouts off is told to set up payouts", JSON.stringify(half.note));
  check(half.note?.link === "/profile?tab=payment", "its notice opens the payout screen", half.note?.link ?? "");
  // 2. No account at all: same words and link.
  const none = await finish(NO_ACCT);
  check(none.note?.message === "Set up payouts in You › Money to get your $25.00. We send it as soon as you do." && none.note?.link === "/profile?tab=payment",
    "no account: set-up words, payout screen link", JSON.stringify(none.note));
  // 3. Payouts on: "on its way", Shop tab link (control, unchanged).
  const ok = await finish(READY);
  check(ok.note?.message === "$25.00 is on its way to your payout account." && ok.note?.link === "/shops/dashboard",
    "payouts on: on its way, Shop dashboard link (control)", JSON.stringify(ok.note));
  // 4. Money unchanged: every finish wrote one pending $25.00 payout row.
  check([half, none, ok].every((r) => r.pay?.amount_cents === 2500 && r.pay?.status === "pending"),
    "each finish still writes one pending $25.00 payout (no money change)", JSON.stringify([half.pay, none.pay, ok.pay]));
  // 5. Grants unchanged: service_role only.
  const g = (await db.query(`SELECT has_function_privilege('authenticated', 'public.shop_complete_handover(uuid, text)', 'EXECUTE') AS a,
    has_function_privilege('anon', 'public.shop_complete_handover(uuid, text)', 'EXECUTE') AS b`)).rows[0];
  check(skip || (g.a === false && g.b === false), "authenticated and anon cannot run it", JSON.stringify(g));
} catch (e) {
  check(false, "the proof ran", e.message);
}
console.log(failures === 0 ? "ALL PASS" : `${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
