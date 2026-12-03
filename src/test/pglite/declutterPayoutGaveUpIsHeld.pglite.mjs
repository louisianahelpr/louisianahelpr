#!/usr/bin/env node
/**
 * PGlite proof for 20261203155413_declutter_payout_gave_up_is_held (fix queue 12-03, DEC-274): the failure that uses
 * a seller (or manager) payout's 12th try moves the row to held_for_review with review_reason 'gave_up: <error>', so
 * it shows in Held for review and can be released or settled by hand. Earlier failures stay 'failed' with back-off;
 * a success is unchanged; rows already stuck at 12 tries are held once by the migration.
 *
 *   node src/test/pglite/declutterPayoutGaveUpIsHeld.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterPayoutGaveUpIsHeld.pglite.mjs # RED: the bodies before it
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261203155413_declutter_payout_gave_up_is_held.sql";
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
const id = (n) => `50000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const cols = `id uuid PRIMARY KEY, status text NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'nothing_due', 'held_for_review', 'settled_by_hand')),
  stripe_transfer_id text, executed_at timestamptz, last_error text, attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz,
  review_reason text, review_held_at timestamptz`;
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.declutter_payouts (${cols});
CREATE TABLE public.declutter_manager_payouts (${cols});
INSERT INTO public.declutter_payouts (id, status, attempts) VALUES ('${id(1)}', 'pending', 0), ('${id(2)}', 'failed', 11), ('${id(3)}', 'pending', 0), ('${id(4)}', 'failed', 11);
INSERT INTO public.declutter_payouts (id, status, attempts, last_error) VALUES ('${id(5)}', 'failed', 12, 'card expired');
INSERT INTO public.declutter_manager_payouts (id, status, attempts) VALUES ('${id(11)}', 'failed', 11), ('${id(12)}', 'pending', 3);
INSERT INTO public.declutter_manager_payouts (id, status, attempts, last_error) VALUES ('${id(13)}', 'failed', 14, 'account closed');
`);
if (MODE) {
  await db.exec(bodyBefore("declutter_payout_executed"));
  await db.exec(bodyBefore("declutter_manager_payout_executed"));
} else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

const run = async (fn, pid, ok, err = null, tr = null) => (await db.query(`SELECT public.${fn}($1, $2, $3, $4) AS s`, [pid, tr, ok, err])).rows[0].s;
const row = async (table, pid) => (await db.query(`SELECT * FROM public.${table} WHERE id = $1`, [pid])).rows[0];

check("an early failure stays 'failed' with one more try counted", (await run("declutter_payout_executed", id(1), false, "network")) === "failed" && (await row("declutter_payouts", id(1))).attempts === 1);
const s12 = await run("declutter_payout_executed", id(2), false, "insufficient balance");
const r12 = await row("declutter_payouts", id(2));
check("the 12th failure holds the seller payout for review", s12 === "held_for_review" && r12.status === "held_for_review", s12);
check("with review_reason 'gave_up: <last error>' and a held time", r12.review_reason === "gave_up: insufficient balance" && r12.review_held_at !== null, String(r12.review_reason));
check("a success still records the transfer", (await run("declutter_payout_executed", id(3), true, null, "tr_123")) === "succeeded");
const sNotWhole = await run("declutter_payout_executed", id(4), false, "charge is not whole (refunded)");
check("a 'charge is not whole' last error is kept in the reason, for the admin words", sNotWhole === "held_for_review" && (await row("declutter_payouts", id(4))).review_reason === "gave_up: charge is not whole (refunded)");
check("a held row is not touched by a late result (only pending/failed rows are written)", (await run("declutter_payout_executed", id(2), true, null, "tr_late")) === "held_for_review");
const m12 = await run("declutter_manager_payout_executed", id(11), false, "no account");
check("the manager payout's 12th failure is held the same way", m12 === "held_for_review" && (await row("declutter_manager_payouts", id(11))).review_reason === "gave_up: no account", m12);
check("an early manager failure stays 'failed'", (await run("declutter_manager_payout_executed", id(12), false, "x")) === "failed");
const old = await row("declutter_payouts", id(5));
check("a seller row already stuck at 12 tries is held once by the migration", old.status === "held_for_review" && old.review_reason === "gave_up: card expired", old.status);
const oldM = await row("declutter_manager_payouts", id(13));
check("a manager row already stuck past 12 tries is held once by the migration", oldM.status === "held_for_review" && oldM.review_reason === "gave_up: account closed", oldM.status);
if (!MODE) {
  for (const fn of ["declutter_payout_executed", "declutter_manager_payout_executed"]) {
    const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = $1`, [fn])).rows[0].a;
    check(`${fn}: only service_role may run it`, /service_role=X/.test(acl) && !/authenticated=X/.test(acl) && !/anon=X/.test(acl) && !/[{,]=X/.test(acl), acl);
  }
}
console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
