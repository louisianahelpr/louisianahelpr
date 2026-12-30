#!/usr/bin/env node
/**
 * PGlite proof for 20261230181838_export_my_data_job_boosts.sql: Download My Data lists the job boosts the caller paid for, and only
 * those, without Stripe's ids. Every older migration replayed, then this one applied 3 times.
 *
 *   node src/test/pglite/exportJobBoosts1230.pglite.mjs            # GREEN
 *   BEFORE=1 node src/test/pglite/exportJobBoosts1230.pglite.mjs   # RED: the chain without it
 *   FIRST=<files> or LAST=<files> (comma-separated paths): other migrations to run before or after it, to prove that
 *   another change to export_my_data fits beside it in both orders. Each is run twice.
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const STAMP = "20261230181838";
const FILE = "20261230181838_export_my_data_job_boosts.sql";
const before = process.env.BEFORE === "1";
const db = await allMigrationsDb({ before: STAMP });
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 500)}`}`); };
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const attempt = async (sql, params) => { try { return { rows: await rows(sql, params) }; } catch (e) { return { err: e.message }; } };
const def = async () => (await rows("SELECT pg_get_functiondef('public.export_my_data(uuid)'::regprocedure) AS d"))[0].d;
const acl = async () => (await rows("SELECT proacl::text AS a FROM pg_proc WHERE oid = 'public.export_my_data(uuid)'::regprocedure"))[0].a;
const names = (d) => [...d.matchAll(/v_t := jsonb_build_object\('(\w+)'/g)].map((m) => m[1]);
const others = async (list) => { for (const f of (list ?? "").split(",").filter(Boolean)) for (let i = 0; i < 2; i++) await db.exec(readFileSync(f, "utf8")); };

const start = await def(), startAcl = await acl();
await others(process.env.FIRST);
const base = await def();
const after = [];
if (!before) for (let i = 0; i < 3; i++) { await db.exec(readFileSync(MIGRATIONS_DIR + FILE, "utf8")); after.push(await def()); }
await others(process.env.LAST);
const end = await def();
if (!before && process.env.LAST) { await db.exec(readFileSync(MIGRATIONS_DIR + FILE, "utf8")); check("run again after the other change, it alters nothing", (await def()) === end); }

check("run 3 times, the section is in once", after.length === 3 && after[0] !== base && after[1] === after[0] && after[2] === after[0]
  && names(end).filter((n) => n === "job_boost_payments").length === 1, names(end).filter((n) => /boost/.test(n)));
check("every section there before is still there, once", names(start).length > 100 && names(start).every((n) => names(end).filter((x) => x === n).length === 1), names(start).length);
check("the grants did not move", (await acl()) === startAcl, await acl());
console.log(`sections: ${names(start).length} before, ${names(end).length} after; added: ${names(end).filter((n) => !names(start).includes(n)).join(", ") || "none"}`);

const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [PAYER, OTHER, STRANGER, JOB, GONE] = [1, 2, 3, 4, 5].map(uid);
await db.exec("SET session_replication_role = replica");
for (const id of [PAYER, OTHER, STRANGER]) {
  await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await db.query("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, 'Pat', $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
}
// The job is the payer's and OTHER is its Helpr: being on the job gives nobody the payment.
await db.query("INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, helper_id, status, date_needed, start_time) VALUES ($1, 'Mow the yard', 'A job', 'cleaning', 50, '1 Oak St', $2, $3, 'in_progress', '2027-01-20', '10:00')", [JOB, PAYER, OTHER]);
await db.exec("SET session_replication_role = origin");
await db.query(`INSERT INTO public.job_boost_payments(payer_id, job_id, amount_cents, returned_cents, stripe_session_id, stripe_payment_intent_id, paid_at) VALUES
  ($1, $3, 300, 100, 'cs_mine_1', 'pi_mine_1', '2026-12-01'), ($1, $4, 500, 0, 'cs_mine_2', 'pi_mine_2', '2026-12-02'), ($2, NULL, 700, 0, 'cs_other', 'pi_other', '2026-12-03'), (NULL, $3, 900, 0, 'cs_gone', 'pi_gone', '2026-12-04')`, [PAYER, OTHER, JOB, GONE]);

const as = async (role, id, sql, params) => {
  await db.exec(`SET ROLE ${role}; SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id}'`);
  try { return await attempt(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; SET request.jwt.claim.sub = ''"); }
};
const exported = async (who) => { const r = await as("service_role", "", "SELECT public.export_my_data($1) AS d", [who]); if (r.err) console.log(r.err); return r.rows?.[0]?.d; };
const mine = await exported(PAYER);
check("the payer's own boosts, in order: what was paid, what came back, and the job", JSON.stringify(mine?.job_boost_payments?.map((x) => [x.payer_id, x.job_id, x.amount_cents, x.returned_cents]))
  === JSON.stringify([[PAYER, JOB, 300, 100], [PAYER, GONE, 500, 0]]), mine?.job_boost_payments);
check("no Stripe id of a boost anywhere in the file", !!mine?.job_boost_payments && !/(cs|pi)_(mine|other|gone)/.test(JSON.stringify(mine)));
check("the job's Helpr gets only the boost they paid for themselves", JSON.stringify((await exported(OTHER))?.job_boost_payments?.map((x) => x.amount_cents)) === "[700]");
check("a stranger gets an empty list", JSON.stringify((await exported(STRANGER))?.job_boost_payments) === "[]");
const direct = [await as("authenticated", STRANGER, "SELECT public.export_my_data($1)", [PAYER]), await as("anon", "", "SELECT public.export_my_data($1)", [PAYER])];
check("a member or a visitor can't ask for it with someone's id", direct.every((r) => /permission denied/.test(r.err ?? "")), direct);
const gone = [await attempt("DELETE FROM auth.users WHERE id = $1", [PAYER]), await rows("SELECT payer_id, amount_cents FROM public.job_boost_payments WHERE stripe_session_id LIKE 'cs_mine%' ORDER BY paid_at")];
check("the account deleted: both money records stay, with no name on them", JSON.stringify(gone[1]) === JSON.stringify([{ payer_id: null, amount_cents: 300 }, { payer_id: null, amount_cents: 500 }]), gone);
console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
