#!/usr/bin/env node
/**
 * PGlite proof for 20261222200207_removing_crew_member_late_is_a_late_cancel.sql (JOB-503, owner 2026-12-22, money).
 *
 *   npx tsx src/test/pglite/removeCrewMemberLateCancel.pglite.mjs            # GREEN: applied 3x
 *   npx tsx src/test/pglite/removeCrewMemberLateCancel.pglite.mjs --before   # RED: free at any hour, no quote
 *
 * Taking an accepted Helpr off a crew is priced as a late cancel (25% under 24 hours, 50% under 2), the quote the
 * poster confirms is exactly what happens, and a changed amount stops everything.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261222200207_removing_crew_member_late_is_a_late_cancel.sql";
const BEFORE = process.argv.includes("--before");
const MIGRATION = readFileSync(DIR + THIS, "utf8");
const DEFS = effectiveDefs(DIR, { before: THIS });
function fnStmt(name) {
  const d = DEFS.get(name);
  if (!d) throw new Error(`no migration before ${THIS} defines ${name}`);
  const open = /\bAS\s+(\$\w*\$)/i.exec(d.stmt);
  const end = d.stmt.indexOf(open[1], open.index + open[0].length);
  return `${d.stmt.slice(0, end + open[1].length)};`;
}
// The schema of the JOB-415 proof, read from it, so the two proofs cannot drift.
const base = readFileSync(new URL("./job415HelprBlockReopens.pglite.mjs", import.meta.url), "utf8");
const ddl = base.slice(base.indexOf("await db.exec(`") + 15, base.indexOf("${FNS.map(fnStmt)"));
const crew = readFileSync(DIR + "20261007073145_crew_block_fee_ledger.sql", "utf8");
const ci = crew.indexOf("CREATE TABLE IF NOT EXISTS public.crew_block_fees");
const FNS = ["job_hours_until_start", "cancellation_fee_percent", "is_late_cancellation", "crew_fee_pays_unconfirmed",
  "crew_slot_share_cents", "rpc_poster_remove_crew_member"];

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && !ok ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POSTER = U(2), HELPR = U(3), MEMBER = U(4), ADMIN = U(9), CREW = U(102), SLOT = U(201), SLOT2 = U(202);
const db = new PGlite();
await db.exec(ddl.replace("${CREW_DDL}", crew.slice(ci, crew.indexOf("\n);", ci) + 3)) + FNS.map(fnStmt).join("\n\n"));
if (!BEFORE) for (let i = 1; i <= 3; i++) await db.exec(MIGRATION);

const one = async (sql) => (await db.query(sql)).rows[0];
const at = (iv) => `(now() AT TIME ZONE 'America/Chicago' + interval '${iv}')`;
const TABLES = ["notifications", "user_violations", "user_blocks", "user_roles", "applications", "crew_block_fees",
  "group_job_helpers", "jobs", "stub_unverified", "stub_frozen"];
async function seed({ start = "90 minutes", status = "open", confirmed = true, unverified = false, frozen = false, crewSize = 3, noSlot = false } = {}) {
  await db.exec("RESET ROLE;");
  for (const t of TABLES) await db.exec(`DELETE FROM public.${t};`);
  await db.exec(`INSERT INTO auth.users VALUES ('${POSTER}'), ('${HELPR}'), ('${MEMBER}'), ('${ADMIN}') ON CONFLICT DO NOTHING;
    INSERT INTO public.user_roles (user_id, role) VALUES ('${ADMIN}', 'admin');
    ${unverified ? `INSERT INTO public.stub_unverified VALUES ('${HELPR}');` : ""}
    ${frozen ? `INSERT INTO public.stub_frozen VALUES ('${HELPR}');` : ""}
    INSERT INTO public.jobs (id, customer_id, title, budget, status, is_group_job, helpers_needed, date_needed, start_time)
      VALUES ('${CREW}', '${POSTER}', 'Clear a yard', ${crewSize * 100}, '${status}', true, ${crewSize}, ${at(start)}::date, ${at(start)}::time);
    INSERT INTO public.group_job_helpers (id, job_id, helper_id, slot_no, share_cents, helper_confirmed_at)
      VALUES ('${SLOT}', '${CREW}', '${HELPR}', ${noSlot ? "NULL, NULL" : "1, 10000"}, ${confirmed ? "now() - interval '2 days'" : "NULL"}),
             ('${SLOT2}', '${CREW}', '${MEMBER}', 2, 10000, now() - interval '1 day');`);
}
async function run(sql, who = POSTER, role = "authenticated") {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${who}', false); SET ROLE ${role};`);
  try { return (await one(`SELECT ${sql} AS r`)).r; }
  catch (e) { return { error: e.message, hint: e.hint }; }
  finally { await db.exec("RESET ROLE"); }
}
const remove = (slot = SLOT, fee = undefined, who = POSTER) =>
  run(`public.rpc_poster_remove_crew_member('${CREW}', '${slot}'${fee === undefined ? "" : `, ${fee}`})`, who);
const quoteFor = (slot = SLOT, who = POSTER, role = "authenticated") =>
  run(`public.poster_remove_crew_member_quote('${CREW}', '${slot}')`, who, role);
const world = async () => JSON.stringify((await one(`SELECT
  (SELECT jsonb_agg(to_jsonb(j) ORDER BY j.id) FROM public.jobs j) AS jobs, (SELECT jsonb_agg(to_jsonb(g) ORDER BY g.id) FROM public.group_job_helpers g) AS crew,
  (SELECT count(*) FROM public.notifications) AS n, (SELECT count(*) FROM public.user_violations) AS v,
  (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.slot_no) FROM public.crew_block_fees f) AS f`)));
const strikes = async (u) => (await one(`SELECT count(*)::int AS n FROM public.user_violations WHERE user_id = '${u}'`)).n;
const notices = async (u) => (await db.query(`SELECT title, message, type, link FROM public.notifications WHERE user_id = '${u}'`)).rows;
const fees = async () => (await db.query("SELECT helper_id::text, slot_no, fee_percent, fee_cents, share_basis_cents, status FROM public.crew_block_fees")).rows;

for (const [name, opts, pct] of [
  ["accepted, 90 minutes out", {}, 50], ["accepted, 10 hours out", { start: "10 hours" }, 25],
  ["accepted, 23 hours 30 minutes out", { start: "23 hours 30 minutes" }, 25], ["accepted, 25 hours out", { start: "25 hours" }, 0],
  ["accepted, a week out", { start: "7 days" }, 0], ["never accepted, 90 minutes out", { confirmed: false }, 0],
  ["ID outstanding, 90 minutes out", { unverified: true }, 0], ["frozen Helpr, 90 minutes out", { frozen: true }, 0],
]) {
  const cents = pct * 100;
  await seed(opts);
  const before = await world();
  const q = await quoteFor();
  check(`${name}: the quote says $${pct} and leaves nothing behind`, q.fee_cents === cents && q.fee_percent === pct && (await world()) === before, JSON.stringify(q));
  if (!BEFORE) {
    const wrong = await remove(SLOT, cents + 1);
    check(`${name}: a different amount than the server's is refused, nothing changed`, wrong.error === "quote_changed" && wrong.hint === `The amount for your Helpr's time is now $${pct}.00.` && (await world()) === before, JSON.stringify(wrong));
  }
  const r = BEFORE ? await remove() : await remove(SLOT, cents);
  const { removed, member_told, ...same } = r;
  check(`${name}: the quote is what the removal does`, removed === true && member_told === true && JSON.stringify(same) === JSON.stringify(q), JSON.stringify({ r, q }));
  const f = await fees();
  check(`${name}: the fee ledger`, pct ? f.length === 1 && f[0].helper_id === HELPR && f[0].slot_no === 1 && f[0].fee_cents === cents && f[0].share_basis_cents === 10000 && f[0].status === "owed" : f.length === 0, JSON.stringify(f));
  check(`${name}: a strike exactly when late`, (await strikes(POSTER)) === (pct ? 1 : 0) && r.strike === pct > 0);
  const m = await notices(HELPR);
  check(`${name}: the member is told what is theirs`, m.length === 1 && m[0].link === `/jobs?job=${CREW}` &&
    (pct ? m[0].type === "payment" && m[0].message.includes("close to the start, so you still get paid part of your share for your time.") : m[0].type === "job_updates" && m[0].message.includes("nothing is owed")), JSON.stringify(m));
  const p = (await notices(POSTER)).filter((n) => n.title === "Crew spot closed");
  check(`${name}: the poster is told the spot is closed only when it is`, pct ? p.length === 1 && p[0].message.includes(`$${pct}.00 of that spot's $100.00 share`) : p.length === 0, JSON.stringify(p));
}

await seed();
const two = await remove();
check("an installed app (two arguments) still works and the rule applies", two.removed === true && (await fees()).length === 1, JSON.stringify(two));
await remove(SLOT2);
check("two late removals on one job: two fees, one strike", (await fees()).length === 2 && (await strikes(POSTER)) === 1);
check("one open spot is left, so no dead-end notice", !(await notices(POSTER)).some((n) => n.title === "No spots left on your job"));

await seed({ crewSize: 2 });
await remove(SLOT);
const last = await remove(SLOT2);
check("the last spot closed: the poster is told to cancel for the rest", last.no_spots_left === true && (await notices(POSTER)).filter((n) => n.title === "No spots left on your job").length === 1, JSON.stringify(last));

await seed();
await db.exec(`INSERT INTO public.crew_block_fees (job_id, helper_id, slot_no, share_basis_cents, fee_percent, fee_cents) VALUES ('${CREW}', '${MEMBER}', 1, 10000, 50, 5000)`);
const w0 = await world();
const dup = await remove();
check("a spot that already carries a fee is never paid twice, nothing changed", dup.error === "crew_spot_already_settled" && (await world()) === w0, JSON.stringify(dup));

await seed({ noSlot: true });
const byHand = await remove();
check("a roster row with no slot number: admins are told what is owed", byHand.removed === true && byHand.fee_cents === 5000 && (await fees()).length === 0 && (await notices(ADMIN)).some((n) => n.title === "Crew removal: fee owed by hand"), JSON.stringify(byHand));

await seed({ status: "accepted" });
check("a booked crew is still refused", (await remove()).error === "crew_already_booked" && (BEFORE || (await quoteFor()).error === "crew_already_booked"));
await seed();
check("someone else gets no quote and removes nobody", (await quoteFor(SLOT, MEMBER)).error === "not_the_poster" && (await remove(SLOT, undefined, MEMBER)).error === "not_the_poster");
check("anon cannot ask", /permission denied/.test((await quoteFor(SLOT, POSTER, "anon")).error ?? ""));

console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);
