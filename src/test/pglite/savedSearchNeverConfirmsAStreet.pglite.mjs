#!/usr/bin/env node
/**
 * PGlite proof for 20261228144647. A saved job search matches the town a member may see, never the street of the full
 * address; and job_place_label refuses a street whose kind comes first, while every Louisiana town still reads as itself.
 *
 *   node src/test/pglite/savedSearchNeverConfirmsAStreet.pglite.mjs                     # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/savedSearchNeverConfirmsAStreet.pglite.mjs  # RED
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const db = await allMigrationsDb({ before: "20261228144647" });
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(`${MIGRATIONS_DIR}20261228144647_saved_searches_match_the_town_not_the_street.sql`, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`); };

// 1. The place in an alert.
const say = async (address, parish = "Iberia") => (await q("SELECT public.job_place_label($1, $2) AS p", [address, parish]))[0].p;
for (const street of ["Rue Beauregard, LA", "Calle Principal, LA", "Avenida Uno, LA 70560", "Avenue A, LA", "Highway North, LA", "Rue Beauregard", "Main St", "Main St, LA", "Main St. South, LA", "Main Street, LA", "Main St Apt B, LA"]) {
  check(`"${street}" says the parish`, (await say(street)) === "Iberia Parish", await say(street));
}
const towns = [...readFileSync(new URL("../../lib/louisianaTowns.ts", import.meta.url), "utf8").matchAll(/([A-Z][^|;"]*)\|-?\d/g)].map((m) => m[1]);
const lost = [];
for (const t of towns) if ((await say(`12 Main St, ${t}, LA 70560`)) !== t) lost.push([t, await say(`12 Main St, ${t}, LA 70560`)]);
check(`each of the ${towns.length} Louisiana towns reads as itself`, towns.length > 500 && lost.length === 0, lost);

// 2. Saved searches.
const ANN = "11111111-0000-4000-8000-000000000000", BEN = "22222222-0000-4000-8000-000000000000";
const quiet = async (work) => { await db.exec("SET session_replication_role = replica"); try { return await work(); } finally { await db.exec("SET session_replication_role = origin"); } };
const words = ["Dolphin", "4804", "New Iberia"];
const JOB = "bbbbbbbb-0000-4000-8000-000000000001";
await quiet(async () => {
  for (const [id, name] of [[ANN, "Ann Able"], [BEN, "Ben Bird"]]) {
    await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${name[0]}@example.test`]);
    await db.query("INSERT INTO public.profiles(user_id, full_name, email, parish, email_verified) VALUES ($1, $2, $3, 'Iberia', true) ON CONFLICT (user_id) DO UPDATE SET parish = 'Iberia', email_verified = true", [id, name, `${name[0]}@example.test`]);
  }
  for (const w of words) await db.query("INSERT INTO public.saved_searches(user_id, name, section, location_keyword, created_at) VALUES ($1, $2, 'jobs', $2, now() - interval '1 day')", [BEN, w]);
  await db.query("INSERT INTO public.jobs(id, title, description, category, budget, customer_id, status, payment_status, location, parish, date_needed, start_time) VALUES ($1, 'Mow', 'Mow the yard', 'yard_work', 60, $2, 'open', 'unpaid', '4804 Dolphin St, New Iberia, LA 70560', 'Iberia', current_date + 5, '09:00')", [JOB, ANN]);
});
await db.query("UPDATE public.jobs SET payment_status = 'escrow' WHERE id = $1", [JOB]);
const hit = (await q("SELECT s.name FROM public.saved_search_alert_queue a JOIN public.saved_searches s ON s.id = ANY (a.matched_search_ids) WHERE a.job_id = $1 ORDER BY 1", [JOB])).map((r) => r.name);
check("a new job alerts the search for its town, not the ones for its street or number", JSON.stringify(hit) === '["New Iberia"]', hit);
const defs = await q("SELECT proname, pg_get_functiondef(oid) AS d FROM pg_proc WHERE proname IN ('notify_saved_searches_on_new_job', 'saved_search_new_counts')");
check("neither function compares the typed place with an unmasked address", defs.length === 2 && defs.every((r) => /mask_job_location\((NEW|j)\.location\), ''\)\), lower\(s\.location_keyword\)/.test(r.d) && !/COALESCE\((NEW|j)\.location, ''\)/.test(r.d)), defs.map((r) => r.proname));
console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
