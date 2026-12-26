/**
 * Q5-08 / DEC-103 PGlite proof: declutter_answer_reminders on a fixed clock (./lib/fixedClock.mjs, newest CREATE).
 * A bundle ask with 12 hours or less left tells the seller ONCE. A cash offer is not reminded here since 20261226052722
 * (audit 12-25, MSG-07): sweep_needs_you_reminders does that.
 *
 *   node src/test/pglite/declutterAnswerRemindersClock.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/declutterAnswerRemindersClock.pglite.mjs   # RED: no such function
 *   REMIND_WINDOW_24=1 node src/test/pglite/declutterAnswerRemindersClock.pglite.mjs   # RED: window widened to 24 h
 *   REMIND_EVERY_RUN=1 node src/test/pglite/declutterAnswerRemindersClock.pglite.mjs   # RED: no once-only claim
 *
 * Stubbed (said so): declutter_notify records each notice; log_cron_defect records. Tables carry only the columns the function reads.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); if (!ok) failures++; };

const db = new PGlite();
const q = async (sql, p) => (await db.query(sql, p)).rows;
await installClock(db);
await db.exec(`
SET TIME ZONE 'UTC';
CREATE ROLE service_role; CREATE ROLE authenticated; CREATE ROLE anon;
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text);
CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, item_id uuid,
  amount_cents int, awaiting text, status text DEFAULT 'open', respond_by timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_bundle_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid,
  status text DEFAULT 'open', respond_by timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_bundle_request_items (request_id uuid, item_id uuid);
CREATE TABLE public.notices (user_id uuid, title text, message text, link text);
CREATE TABLE public.defects (ref text);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_kind text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_title, p_message, p_link) $$;
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (b) $$;
`);

if (process.env.NEW_MIGRATION !== "skip") {
  const mig = readFileSync(new URL("../../../supabase/migrations/20261211200100_q5_08_declutter_answer_reminders.sql", import.meta.url), "utf8");
  // The two ALTERs, the function and its grants (the cron block needs the cron schema, which PGlite does not have: it is guarded).
  for (let k = 0; k < 3; k++) await db.exec(mig);
  check("the migration applies 3x", true);
} else {
  await db.exec(`ALTER TABLE public.declutter_offers ADD COLUMN reminded_at timestamptz; ALTER TABLE public.declutter_bundle_requests ADD COLUMN reminded_at timestamptz;`);
}
let { file, stmt } = process.env.NEW_MIGRATION === "skip" ? { file: "(none)", stmt: "now()" } : newestFunction("declutter_answer_reminders");
let fixed = onFixedClock(stmt);
check(`every clock read is on the fixed clock (${file})`, !/\bnow\s*\(\s*\)/i.test(fixed) && /_probe_now\(\)/.test(fixed));
if (process.env.REMIND_WINDOW_24) fixed = fixed.replaceAll("interval '12 hours'", "interval '24 hours'");
if (process.env.REMIND_EVERY_RUN) fixed = fixed.replaceAll("AND (b.reminded_at IS NULL OR b.reminded_at < b.respond_by - interval '12 hours')", "");
if (process.env.NEW_MIGRATION !== "skip") await db.exec(fixed);

const iso = (ms) => new Date(ms).toISOString();
const H = 3_600_000;
const N = Date.UTC(2026, 11, 11, 15, 0, 0);
const S = "11111111-0000-0000-0000-000000000001", B = "11111111-0000-0000-0000-000000000002";
const run = async (nowMs) => {
  await setClock(db, iso(nowMs));
  await db.exec(`DELETE FROM public.notices; DELETE FROM public.defects`);
  const [{ n }] = await q(`SELECT public.declutter_answer_reminders() n`);
  return { n, notices: await q(`SELECT user_id, title, message, link FROM public.notices`), defects: (await q(`SELECT * FROM public.defects`)).length };
};
const [{ id: item }] = await q(`INSERT INTO public.declutter_items (title) VALUES ('Oak chair') RETURNING id`);
const ask = async (respondBy) => {
  await db.exec(`DELETE FROM public.declutter_bundle_requests; DELETE FROM public.declutter_bundle_request_items`);
  const [{ id: req }] = await q(`INSERT INTO public.declutter_bundle_requests (buyer_id, seller_id, respond_by) VALUES ($1,$2,$3) RETURNING id`, [B, S, iso(respondBy)]);
  await db.exec(`INSERT INTO public.declutter_bundle_request_items VALUES ('${req}', '${item}')`);
};

await ask(N + 12 * H);
let r = await run(N);
check("exactly 12 h left: the seller is told once", r.n === 1 && r.notices.length === 1 && r.notices[0].user_id === S
  && r.notices[0].message === 'About 12 hours left to answer the bundle request for "Oak chair". If you don\'t answer, it closes.', JSON.stringify(r.notices));
r = await run(N + H);
check("an hour later: not told again", r.n === 0 && r.notices.length === 0, JSON.stringify(r.notices));
await ask(N + 12 * H + 1);
r = await run(N);
check("12 h + 1 ms left: not yet", r.n === 0, JSON.stringify(r.notices));
await ask(N);
r = await run(N);
check("ends exactly now: no reminder (the expiry sweep owns it)", r.n === 0, JSON.stringify(r.notices));
await ask(N + 5 * H);
await db.exec(`UPDATE public.declutter_bundle_requests SET is_seed = true`);
r = await run(N);
check("a seed request is never reminded", r.n === 0);
// MSG-07 (audit 12-25): a cash offer is sweep_needs_you_reminders' ("Answer the offer"), never both.
await db.exec(`DELETE FROM public.declutter_bundle_requests`);
await q(`INSERT INTO public.declutter_offers (buyer_id, seller_id, item_id, amount_cents, awaiting, respond_by) VALUES ($1,$2,$3,1250,'seller',$4)`, [B, S, item, iso(N + 6 * H)]);
r = await run(N);
check("a cash offer inside its last 12 h is not reminded here", r.n === 0 && r.notices.length === 0, JSON.stringify(r.notices));
check("no defects logged", r.defects === 0);
const acl = (await q(`SELECT has_function_privilege('anon','public.declutter_answer_reminders()','EXECUTE') a, has_function_privilege('authenticated','public.declutter_answer_reminders()','EXECUTE') u, has_function_privilege('service_role','public.declutter_answer_reminders()','EXECUTE') s`))[0];
check("grants: service_role only", !acl.a && !acl.u && acl.s, JSON.stringify(acl));
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
