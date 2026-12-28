#!/usr/bin/env node
/**
 * PGlite proof for 20261228100813. JPO-10: moving the first visit of a repeating job never adds a paid visit, and its end
 * date follows. JPO-25: every visit's own Helpr reads the pet's care sheet, once they accepted and until that visit is
 * over. Every migration replayed.
 *
 *   node src/test/pglite/seriesKeepsVisitsAndPets.pglite.mjs                     # GREEN (the migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/seriesKeepsVisitsAndPets.pglite.mjs  # RED
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const MIG = "20261228100813_series_keeps_its_visits_and_pets.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const db = await allMigrationsDb({ before: "20261228100813" });
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIGRATIONS_DIR + MIG, "utf8"));

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 300)}`}`); };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [ANN, BEN, CAT] = [1, 2, 3].map(uid);
const PET = "cccccccc-0000-4000-8000-000000000001";
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
async function as(sub, sql, params = []) {
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', $2, true)", [sub, JSON.stringify({ sub, role: "authenticated", aal: "aal1" })]);
    await db.exec("SET LOCAL ROLE authenticated");
    const { rows } = await db.query(sql, params);
    await db.exec("COMMIT");
    return { rows };
  } catch (e) {
    await db.exec("ROLLBACK");
    return { err: e.message };
  }
}

await db.exec("SET session_replication_role = replica");
for (const [id, name, i] of [[ANN, "Ann Arceneaux", 1], [BEN, "Ben Breaux", 2], [CAT, "Cat Comeaux", 3]]) {
  await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `u${i}@example.test`]);
  await db.query("INSERT INTO public.profiles(user_id, full_name, email, email_verified, parish) VALUES ($1, $2, $3, true, 'Lafayette') ON CONFLICT (user_id) DO UPDATE SET full_name = excluded.full_name, email_verified = true", [id, name, `u${i}@example.test`]);
}
await db.query("UPDATE public.profiles SET terms_version_accepted = public.current_terms_version(), terms_accepted_at = now()");
await db.query("INSERT INTO public.pet_profiles(id, owner_id, name, species, feeding_schedule, vet_name) VALUES ($1, $2, 'Biscuit', 'dog', '1 cup at 7 AM', 'Dr. Vet')", [PET, ANN]);
await db.exec("SET session_replication_role = origin");

let n = 0;
async function job(over = {}, live = false) {
  const row = {
    id: `dddddddd-0000-4000-8000-${String(++n).padStart(12, "0")}`, title: `Walk my dog ${n}`, description: "x", category: "pet_care", budget: 40,
    location: "1 Oak St, Lafayette, LA 70501", parish: "Lafayette", customer_id: ANN, status: "open", payment_status: "escrow", start_time: "09:00", ...over,
  };
  const keys = Object.keys(row);
  if (!live) await db.exec("SET session_replication_role = replica");
  await db.query(`INSERT INTO public.jobs(${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
  if (!live) await db.exec("SET session_replication_role = origin");
  return row.id;
}
// Mon Jan 3 2028 is a Monday: Mon + Thu for 2 weeks is Jan 3, 6, 10 and 13.
const SERIES = { is_recurring: true, recurrence_days: [1, 4], recurrence_weeks: 2, date_needed: "2028-01-03", recurrence_end_date: "2028-01-13" };
const shape = async (id) => (await q(`SELECT j.date_needed::text AS first, j.recurrence_end_date::text AS last,
  1 + (SELECT count(*)::int FROM public.series_visit_dates(j.date_needed, j.recurrence_days, j.recurrence_weeks) d WHERE d > j.date_needed) AS paid
  FROM public.jobs j WHERE j.id = $1`, [id]))[0];

// JPO-10 -------------------------------------------------------------------------------------------------------------
const s = await job(SERIES);
check("as posted: 4 paid visits, Jan 3 to 13", JSON.stringify(await shape(s)) === JSON.stringify({ first: "2028-01-03", last: "2028-01-13", paid: 4 }), await shape(s));
let r = await as(ANN, "UPDATE public.jobs SET date_needed = '2028-01-04' WHERE id = $1", [s]);
check("a Tuesday is refused, in a code the app has words for", /series_first_visit_not_a_repeat_day/.test(r.err ?? ""), r);
check("and it is still the 4 visits she agreed to", (await shape(s)).paid === 4 && (await shape(s)).first === "2028-01-03", await shape(s));
r = await as(ANN, "UPDATE public.jobs SET date_needed = '2028-01-06' WHERE id = $1", [s]);
check("moved to a Thursday: still 4, and the end date follows", !r.err && JSON.stringify(await shape(s)) === JSON.stringify({ first: "2028-01-06", last: "2028-01-17", paid: 4 }), r.err ?? await shape(s));
r = await as(ANN, "UPDATE public.jobs SET title = 'Walk Biscuit', date_needed = '2028-01-06' WHERE id = $1", [s]);
check("a wording edit that sends the same date saves", !r.err, r);
r = await as(ANN, "UPDATE public.jobs SET recurrence_weeks = 3 WHERE id = $1", [s]);
check("more weeks: the end date follows too", !r.err && (await shape(s)).paid === 6 && (await shape(s)).last === "2028-01-24", r.err ?? await shape(s));
const one = await job({ date_needed: "2028-01-03" });
r = await as(ANN, "UPDATE public.jobs SET date_needed = '2028-01-04' WHERE id = $1", [one]);
check("a one-time job moves to any day", !r.err, r);

// JPO-25 -------------------------------------------------------------------------------------------------------------
const parent = await job({ ...SERIES, status: "accepted", helper_id: BEN, helper_confirmed_at: "2027-12-01T00:00:00Z" });
await db.exec("SET session_replication_role = replica");
await db.query("INSERT INTO public.job_pets(job_id, pet_id) VALUES ($1, $2)", [parent, PET]);
await db.query("INSERT INTO public.job_access_notes(job_id, notes) VALUES ($1, 'Key under the mat')", [parent]);
await db.query("INSERT INTO public.series_visit_holds(parent_job_id, helper_id, visit_date) VALUES ($1, $2, '2028-01-06')", [parent, CAT]);
await db.exec("SET session_replication_role = origin");
// charge-recurring-visits' insert: the server, one row for the next visit. Cat took this date.
const visit = await job({ parent_job_id: parent, date_needed: "2028-01-06", status: "accepted", helper_id: CAT, helper_confirmed_at: null }, true);
const sheet = (who, id) => as(who, "SELECT name, feeding_schedule, vet_name FROM public.get_job_pets($1)", [id]);
check("the new visit has the pet and the access note", (await q("SELECT 1 FROM public.job_pets WHERE job_id = $1", [visit])).length === 1 && (await q("SELECT 1 FROM public.job_access_notes WHERE job_id = $1", [visit])).length === 1);
check("its Helpr reads nothing before accepting it", ((await sheet(CAT, visit)).rows ?? []).length === 0, await sheet(CAT, visit));
await db.exec("SET session_replication_role = replica");
await db.query("UPDATE public.jobs SET helper_confirmed_at = now() WHERE id = $1", [visit]);
await db.exec("SET session_replication_role = origin");
r = await sheet(CAT, visit);
check("after accepting, the feeding times and the vet are there", r.rows?.[0]?.name === "Biscuit" && r.rows[0].feeding_schedule === "1 cup at 7 AM" && r.rows[0].vet_name === "Dr. Vet", r);
check("the other visit's Helpr cannot read this one", /not_authorized/.test((await sheet(BEN, visit)).err ?? ""), await sheet(BEN, visit));
await db.exec("SET session_replication_role = replica");
await db.query("UPDATE public.jobs SET status = 'completed' WHERE id = $1", [visit]);
await db.exec("SET session_replication_role = origin");
check("once the visit is over the sheet closes", ((await sheet(CAT, visit)).rows ?? []).length === 0, await sheet(CAT, visit));
check("the poster still reads it", (await sheet(ANN, visit)).rows?.length === 1, await sheet(ANN, visit));

console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
