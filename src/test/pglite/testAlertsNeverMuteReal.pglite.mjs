#!/usr/bin/env node
/**
 * PGlite proof for 20261228121441_test_alerts_never_mute_a_real_one (BDQ-09).
 *
 *   node src/test/pglite/testAlertsNeverMuteReal.pglite.mjs
 *   OLD=1 node src/test/pglite/testAlertsNeverMuteReal.pglite.mjs   # RED: the body before this migration
 *
 * Plays payout_held_check's night: a test payout's row, then a real one's, same source, same severity, same run.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA net; CREATE SCHEMA vault;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
INSERT INTO vault.decrypted_secrets VALUES ('supabase_url', 'https://x'), ('service_role_key', 'k');
CREATE TABLE public.posted (body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO public.posted VALUES (body) RETURNING 1::bigint $$;
CREATE TABLE public.error_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), message text, severity text, tags jsonb, url text, context jsonb, created_at timestamptz DEFAULT now());
`);
await db.exec(newestFunction("error_log_is_seed").stmt);
await db.exec(newestFunction("error_log_is_record_only").stmt);
if (process.env.OLD) {
  const old = mig("20261103203658_connect_record_only_rows_never_page.sql");
  await db.exec(old.slice(old.indexOf("CREATE OR REPLACE FUNCTION public.notify_slack_on_error_log()")).split("$fn$;")[0] + "$fn$;");
} else for (let i = 0; i < 3; i++) await db.exec(mig("20261228121441_test_alerts_never_mute_a_real_one.sql"));
await db.exec(`CREATE TRIGGER t AFTER INSERT ON public.error_logs FOR EACH ROW EXECUTE FUNCTION public.notify_slack_on_error_log();`);

let failed = 0;
const check = (name, ok, extra = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${extra}`}`); };
const log = (message, tags) => db.query(`INSERT INTO public.error_logs (severity, message, tags) VALUES ('error', $1, $2)`, [message, JSON.stringify({ source: "payout-held-for-review", ...tags })]);
const posts = async () => (await db.query(`SELECT body ->> 'message' AS m FROM public.posted`)).rows.map((r) => r.m);

await log("test payout", { seed: "true" });
check("a test payout's row does not post", (await posts()).length === 0);
await log("real payout", {});
check("the real payout's row posts, although a test one came first", (await posts()).join() === "real payout", (await posts()).join());
await log("second real payout", {});
check("a second real row inside the hour is still quiet (one alert, not a stream)", (await posts()).length === 1);
await log("forged", { origin: "client" });
check("a browser's row still neither posts nor counts", (await posts()).length === 1);
process.exit(failed ? 1 : 0);
