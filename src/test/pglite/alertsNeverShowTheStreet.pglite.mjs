#!/usr/bin/env node
/**
 * PGlite proof for 20261228140800 (review N1): a new-job alert says the town, else the parish, never the street or the
 * unit. The real functions end to end: the notice row and the email request, for a priced job and for a quote request.
 *
 *   node src/test/pglite/alertsNeverShowTheStreet.pglite.mjs                     # GREEN: the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/alertsNeverShowTheStreet.pglite.mjs  # RED: as it is live
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const STAMP = "20261228140800";
const db = await allMigrationsDb({ before: STAMP });
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const FNS = ["deliver_parish_match_alert(uuid,uuid)", "deliver_quote_request_alert(uuid,uuid)", "declutter_order_buyer_town(uuid)"];
if (process.env.PRINT_BASE) for (const f of FNS) console.log("BASE", f, (await q(`SELECT md5(pg_get_functiondef('public.${f}'::regprocedure)) AS m`))[0].m);
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(`${MIGRATIONS_DIR}${STAMP}_alerts_say_the_town_never_the_street.sql`, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`); };

const ANN = "11111111-0000-4000-8000-000000000000", BEN = "22222222-0000-4000-8000-000000000000";
const quiet = async (work) => { await db.exec("SET session_replication_role = replica"); try { return await work(); } finally { await db.exec("SET session_replication_role = origin"); } };
await quiet(async () => {
  for (const [id, name] of [[ANN, "Ann Able"], [BEN, "Ben Bird"]]) {
    await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${name[0]}@example.test`]);
    await db.query("INSERT INTO public.profiles(user_id, full_name, parish, email_verified) VALUES ($1, $2, 'Lafayette', true) ON CONFLICT (user_id) DO UPDATE SET parish = 'Lafayette', email_verified = true", [id, name]);
  }
  // The alert's own rules (who hears, when) have their own proofs; here only the words are judged.
  await db.exec("CREATE OR REPLACE FUNCTION public.quote_request_announceable_to(p_request public.job_quote_requests, p_user_id uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$");
  await db.exec("CREATE OR REPLACE FUNCTION public.job_announceable_to(p_job public.jobs, p_user_id uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$");
});

// [address, parish, the place the alert says]
const CASES = [
  ["12 Main St, St. Martinville, LA 70582", "St. Martin", "St. Martinville"],
  ["12 Main St, La Place, LA 70068", "St. John the Baptist", "La Place"],
  ["955 Lee Dr, Rm 3, Baton Rouge, LA 70808", "East Baton Rouge", "Baton Rouge"],
  ["955 Lee Dr, Fl 2, Baton Rouge, LA 70808", "East Baton Rouge", "Baton Rouge"],
  ["955 Lee Dr, Apt 12, Baton Rouge, LA 70808", "East Baton Rouge", "Baton Rouge"],
  ["955 Lee Dr, Ste B, Baton Rouge, LA 70808", "East Baton Rouge", "Baton Rouge"],
  ["955 Lee Dr, Unit 4, Baton Rouge, LA 70808", "East Baton Rouge", "Baton Rouge"],
  ["4804 Dolphin St, New Iberia, LA 70560", "Iberia", "New Iberia"],
  // No state.
  ["12 Main St, St. Martinville", "St. Martin", "St. Martinville"],
  ["12 Main St, La Place", "St. John the Baptist", "La Place"],
  ["955 Lee Dr, Rm 3, Baton Rouge", "East Baton Rouge", "Baton Rouge"],
  ["955 Lee Dr, Fl 2, Baton Rouge", "East Baton Rouge", "Baton Rouge"],
  ["12 Main St, Baton Rouge LA 70808", "East Baton Rouge", "Baton Rouge"],
  ["12 Main St, Lafayette, LA, USA", "Lafayette", "Lafayette Parish"],
  // No town: the parish, never what is left of the address.
  ["12 Main St", "Iberia", "Iberia Parish"],
  ["12 Main St, LA 70560", "Iberia", "Iberia Parish"],
  ["12 Main St, Apt 4, LA 70560", "Iberia", "Iberia Parish"],
  ["12 Main St, Ste B, LA", "Iberia", "Iberia Parish"],
  ["Old River Road, LA", "Iberia", "Iberia Parish"],
  ["Old River Road South", "Iberia", "Iberia Parish"],
  ["Main St Apt B", "Iberia", "Iberia Parish"],
  ["12 Main St Baton Rouge LA 70808", "East Baton Rouge", "East Baton Rouge Parish"],
  // Only a parish, and nothing at all.
  [null, "Iberia", "Iberia Parish"],
  ["", "Iberia Parish", "Iberia Parish"],
  ["12 Main St", null, null],
  [null, null, null],
];
await db.exec("CREATE TABLE sent (body jsonb)");
await db.exec("DO $$ DECLARE r record; BEGIN FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'net' AND p.proname = 'http_post' LOOP EXECUTE 'DROP FUNCTION ' || r.f; END LOOP; END $$");
await db.exec("CREATE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds integer DEFAULT 5000) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO public.sent VALUES (body) RETURNING 1::bigint $$");
let n = 0;
for (const [address, parish, place] of CASES) {
  const id = `bbbbbbbb-0000-4000-8000-${String(++n).padStart(12, "0")}`, req = id.replace(/^b/, "c");
  await quiet(async () => {
    await db.query("INSERT INTO public.jobs(id, title, description, category, budget, customer_id, status, payment_status, location, parish, date_needed, start_time, created_at) VALUES ($1, 'Mow', 'Mow it', 'yard_work', 60, $2, 'open', 'escrow', $3, $4, current_date + 5, '09:00', now() - interval '2 days')", [id, ANN, address, parish]);
    await db.query("INSERT INTO public.job_quote_requests(id, poster_id, title, description, category, date_needed, location, parish, quotes_close_at) VALUES ($1, $2, 'Mow', 'Mow it all please', 'yard_work', current_date + 5, $3, $4, now() + interval '1 day')", [req, ANN, address, parish]);
  });
  await db.exec("DELETE FROM public.notifications; DELETE FROM public.sent");
  await q("SELECT public.deliver_parish_match_alert($1, $2)", [BEN, id]);
  await q("SELECT public.deliver_quote_request_alert($1, $2)", [BEN, req]);
  const notices = (await q("SELECT message FROM public.notifications WHERE type = 'job_match' ORDER BY length(message)")).map((r) => r.message);
  const emails = (await q("SELECT body->>'message' AS m FROM public.sent WHERE body->>'type' = 'job_match' ORDER BY length(body->>'message')")).map((r) => r.m);
  const base = `"Mow" was just posted${place ? ` in ${place}` : ""}.`;
  const want = [base, `${base} Send your price.`];
  check(`${JSON.stringify(address)} (${parish ?? "no parish"}) says ${place ?? "no place"}`, JSON.stringify(notices) === JSON.stringify(want) && JSON.stringify(emails) === JSON.stringify(want), { notices, emails });
}
if (process.env.NEW_MIGRATION !== "skip") {
  const [g] = await q("SELECT has_function_privilege('anon', 'public.job_place_label(text,text)', 'EXECUTE') AS a, has_function_privilege('authenticated', 'public.job_place_label(text,text)', 'EXECUTE') AS b, has_function_privilege('authenticated', 'public.deliver_parish_match_alert(uuid,uuid)', 'EXECUTE') AS c, has_function_privilege('authenticated', 'public.declutter_order_buyer_town(uuid)', 'EXECUTE') AS d");
  check("only the server may ask for a place; the buyer's town stays open to its seller", !g.a && !g.b && !g.c && g.d, g);
  const [t] = await q("SELECT public.job_place_label('Magnolia Street, Lafayette', NULL) AS a, public.job_place_label('Lafayette, LA', NULL) AS b, public.job_place_label('Baton Rouge', NULL) AS c");
  check("a member's own place gives the town, not its first line", t.a === "Lafayette" && t.b === "Lafayette" && t.c === "Baton Rouge", t);
}
console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
