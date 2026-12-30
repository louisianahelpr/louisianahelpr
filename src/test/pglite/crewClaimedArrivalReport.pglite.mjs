#!/usr/bin/env node
/**
 * PGlite proof for JWO-05 (2026-12-29): a crew member who taps "I've arrived" with no location can't be reported as a
 * no-show and the crew can't be cancelled, but the poster CAN report it (rpc_report_crew_member_problem), with no strike,
 * nothing deleted, the member able to answer, and an admin deciding the share. Every migration replayed. No migration of
 * its own: this holds the server half that the "They're not here" button (CrewProblem notHere) leans on.
 *
 *   node src/test/pglite/crewClaimedArrivalReport.pglite.mjs
 */
import { allMigrationsDb } from "./lib/allMigrations.mjs";

const db = await allMigrationsDb({});
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 600)}`}`); };
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const quiet = async (sql, params) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, params); } finally { await db.exec("SET session_replication_role = origin"); } };
const as = async (id, sql, params) => {
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.role = 'authenticated'; SET request.jwt.claim.sub = '${id}'; SET request.jwt.claims = '{"sub":"${id}","role":"authenticated","aal":"aal1"}'`);
  try { return { rows: await rows(sql, params) }; } catch (e) { return { err: e.message }; } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; SET request.jwt.claim.sub = ''; SET request.jwt.claims = ''"); }
};
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [POSTER, ELI, SAM, ADMIN] = [1, 2, 3, 5].map(uid);
const CREW = uid(6);
for (const [id, name] of [[POSTER, "Pat Poster"], [ELI, "Eli Rowe"], [SAM, "Sam Usher"], [ADMIN, "Ada Min"]]) {
  await quiet("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await quiet("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, $3, $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`, name]);
}
await quiet("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin')", [ADMIN]);
await quiet(`INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, is_group_job, helpers_needed, status, payment_status, date_needed, start_time, latitude, longitude, created_at)
  VALUES ($1, 'Clean gutters', 'x', 'assembly', 100, '1 Oak St', $2, true, 2, 'accepted', 'escrow', ((now() - interval '30 hours') AT TIME ZONE 'America/Chicago')::date, '09:00', 30.2, -92.0, now())`, [CREW, POSTER]);
for (const [h, n] of [[ELI, 1], [SAM, 2]])
  await quiet("INSERT INTO public.group_job_helpers(job_id, helper_id, status, slot_no, share_cents, helper_confirmed_at, helper_on_the_way_at) VALUES ($1, $2, 'accepted', $3, 5000, now() - interval '48 hours', now() - interval '30 hours')", [CREW, h, n]);
const job = async () => (await rows("SELECT status::text, payment_status FROM public.jobs WHERE id = $1", [CREW]))[0];

const claim = await as(ELI, "SELECT public.rpc_group_member_mark_arrival($1) AS r", [CREW]);
check("Eli taps I've arrived with Location off: recorded, not verified, and the job is under way", claim.rows?.[0]?.r?.verified === false && (await job()).status === "in_progress", claim);
check("the no-show report (a strike) still refuses him", /helper_already_arrived/.test((await as(POSTER, "SELECT public.rpc_poster_report_member_no_show($1, $2)", [CREW, ELI])).err ?? ""));
check("the cancel still refuses the crew", /work_started/.test((await as(POSTER, "SELECT public.poster_cancel_job($1)", [CREW])).err ?? ""));

const filed = await as(POSTER, "SELECT public.rpc_report_crew_member_problem($1, $2, $3) AS id", [CREW, ELI, "Helpr didn't show up: Nobody is at the house."]);
const id = filed.rows?.[0]?.id;
check("the poster can report it", !!id && (await job()).status === "disputed" && (await job()).payment_status === "escrow", { filed, job: await job() });
check("no strike", (await rows("SELECT 1 FROM public.user_violations WHERE user_id = $1", [ELI])).length === 0);
const slot = (await rows("SELECT helper_arrived_at IS NOT NULL AS claim, share_cents FROM public.group_job_helpers WHERE job_id = $1 AND helper_id = $2", [CREW, ELI]))[0];
check("his row, check-in and share are still there", slot?.claim === true && slot?.share_cents === 5000, slot);
check("he is told", (await rows("SELECT 1 FROM public.notifications WHERE user_id = $1 AND created_at > now() - interval '1 minute'", [ELI])).length > 0);
check("he can answer", !(await as(ELI, "SELECT public.rpc_answer_dispute($1, $2)", [CREW, "I'm in the back yard."])).err);
const samThere = await as(SAM, "SELECT public.rpc_group_member_mark_arrival($1, 30.2, -92.0) AS r", [CREW]);
check("Sam still checks in", samThere.rows?.[0]?.r?.verified === true, samThere);
const ruled = await as(ADMIN, "SELECT public.rpc_decide_crew_dispute($1, 'Eli never came.', ARRAY[$2]::uuid[], ARRAY[$3]::uuid[]) AS r", [id, ELI, SAM]);
check("an admin pays Sam and sends Eli's share back", ruled.rows?.[0]?.r?.pay_cents === 5000 && ruled.rows?.[0]?.r?.refund_share_cents === 5000, ruled);
console.log(`${checks - fails} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
