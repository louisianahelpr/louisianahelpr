#!/usr/bin/env node
/**
 * PGlite proof for 20261211210000_q5_23_payout_sent_rings_the_bell (fix queue 12-5, DEC-298): recording a successful
 * seller (or manager) transfer writes one "Your payout is on its way" bell notice to the payee; a failure, a repeated
 * success and a payout with no payee write none; the payout result itself is unchanged.
 *
 *   node src/test/pglite/payoutSentRingsTheBell.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/payoutSentRingsTheBell.pglite.mjs # RED: the bodies before it
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261211210000_q5_23_payout_sent_rings_the_bell.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the bodies before it (expect FAILs)`);

function bodyBefore(name) {
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  return found;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `60000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const cols = `id uuid PRIMARY KEY, order_id uuid, status text NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'nothing_due', 'held_for_review', 'settled_by_hand')),
  amount_cents integer NOT NULL, stripe_transfer_id text, executed_at timestamptz, last_error text, attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz, review_reason text, review_held_at timestamptz`;
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.declutter_payouts (${cols}, seller_id uuid);
CREATE TABLE public.declutter_manager_payouts (${cols}, manager_id uuid);
CREATE TABLE public.sent (user_id uuid, type text, title text, message text, link text);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.sent VALUES (p_user, p_type, p_title, p_message, p_link) $$;
CREATE FUNCTION public.declutter_order_items_named(p_order_id uuid) RETURNS text LANGUAGE sql AS $$ SELECT '"Blue lamp"' $$;
INSERT INTO public.declutter_payouts (id, order_id, seller_id, status, amount_cents) VALUES
  ('${id(1)}', '${id(101)}', '${id(201)}', 'pending', 3800), ('${id(2)}', '${id(102)}', '${id(202)}', 'pending', 1000),
  ('${id(3)}', '${id(103)}', NULL, 'pending', 500);
INSERT INTO public.declutter_manager_payouts (id, order_id, manager_id, status, amount_cents) VALUES ('${id(11)}', '${id(101)}', '${id(301)}', 'pending', 400);
`);
if (MODE) {
  await db.exec(bodyBefore("declutter_payout_executed"));
  await db.exec(bodyBefore("declutter_manager_payout_executed"));
} else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

const run = async (fn, pid, ok, err = null, tr = null) => (await db.query(`SELECT public.${fn}($1, $2, $3, $4) AS s`, [pid, tr, ok, err])).rows[0].s;
const sent = async (u) => (await db.query(`SELECT * FROM public.sent WHERE user_id = $1`, [u])).rows;

check("a recorded transfer still returns 'succeeded'", (await run("declutter_payout_executed", id(1), true, null, "tr_1")) === "succeeded");
const n1 = await sent(id(201));
check("the seller gets exactly one 'Your payout is on its way' notice", n1.length === 1 && n1[0].title === "Your payout is on its way" && n1[0].type === "declutter_sales", String(n1.length));
check("it names the amount and the item and links to the sale", n1[0]?.message.includes("$38.00") && n1[0].message.includes('"Blue lamp"') && n1[0].link === `/declutter?tab=selling&order=${id(101)}`, n1[0]?.message);
await run("declutter_payout_executed", id(1), true, null, "tr_1");
check("the same result sent again rings nothing twice", (await sent(id(201))).length === 1);
await run("declutter_payout_executed", id(2), false, "no account");
check("a failed transfer rings nothing", (await sent(id(202))).length === 0);
check("a payout with no seller still records and rings nothing", (await run("declutter_payout_executed", id(3), true, null, "tr_3")) === "succeeded" && (await db.query("SELECT count(*)::int AS c FROM public.sent")).rows[0].c === 1);
await run("declutter_manager_payout_executed", id(11), true, null, "tr_11");
const m = await sent(id(301));
check("the manager's share sent rings the manager once", m.length === 1 && m[0].message.includes("$4.00"), String(m.length));

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
