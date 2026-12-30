#!/usr/bin/env node
/**
 * PGlite proof for 20261230003210 (BDQ-05): a text Twilio did not take is tried again, three times in all, each time past
 * every check in sms_claim_due; a confirmation text is never put back. Every migration replayed.
 *
 *   node src/test/pglite/smsSecondTry.pglite.mjs         # GREEN
 *   OLD=1 node src/test/pglite/smsSecondTry.pglite.mjs   # RED: 'retry' is refused and the text is lost
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const STAMP = "20261230003210";
const old = process.env.OLD === "1";
const db = await allMigrationsDb(old ? { before: STAMP } : {});
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const rows = async (sql, p) => (await db.query(sql, p)).rows;
const attempt = async (sql, p) => { try { return { rows: await rows(sql, p) }; } catch (e) { return { err: e.message }; } };
const quiet = async (sql, p) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, p); } finally { await db.exec("SET session_replication_role = origin"); } };
if (!old) {
  const sql = readFileSync(`${MIGRATIONS_DIR}${STAMP}_texts_get_a_second_and_third_try.sql`, "utf8");
  for (let i = 0; i < 2; i++) await db.exec(sql);
}
const ANA = "11111111-0000-4000-8000-000000000000";
await quiet("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, 'ana@pglite-proof.dev', now())", [ANA]);
await quiet("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, 'Ana P', 'ana@pglite-proof.dev', true) ON CONFLICT (user_id) DO NOTHING", [ANA]);
await quiet("INSERT INTO public.sms_consent(user_id, sms_opt_in, phone_e164, opted_in_at) VALUES ($1, true, '+12255550123', now() - interval '9 days')", [ANA]);
await quiet("INSERT INTO public.feature_switches(key, audience, description) VALUES ('sms_alerts', 'everyone', 'x') ON CONFLICT (key) DO UPDATE SET audience = 'everyone'");
const NOTE = "22222222-0000-4000-8000-000000000000", SMS = "33333333-0000-4000-8000-000000000000", CONFIRM = "44444444-0000-4000-8000-000000000000";
await quiet("INSERT INTO public.notifications(id, user_id, title, message, type) VALUES ($1, $2, 'You got a direct job offer!', 'x', 'new_offers')", [NOTE, ANA]);
await quiet("INSERT INTO public.sms_messages(id, notification_id, user_id, category, kind, status, due_at) VALUES ($1, $2, $3, 'jobs', 'job_offer', 'pending', now() - interval '1 minute')", [SMS, NOTE, ANA]);
const claim = async (min = 0) => (await rows("SELECT public.sms_claim_due(25, true, now() + make_interval(mins => $1)) AS c", [min])).map((r) => r.c.sms_id);
const record = (id, status, code = null) => attempt("SELECT public.sms_record_result($1, $2, NULL, $3) AS ok", [id, status, code]);
const sms = async (id = SMS) => (await rows("SELECT status, reason, provider_error_code AS code, round(extract(epoch FROM due_at - now()) / 60)::int AS mins FROM public.sms_messages WHERE id = $1", [id]))[0];

check("the text is claimed", (await claim())[0] === SMS);
const first = await record(SMS, "retry", "http_503");
let row = await sms();
check("Twilio down: it waits 5 minutes, not lost", !first.err && row.status === "pending" && row.mins === 5 && row.code === "http_503", { first, row });
check("nothing is claimed before then", (await claim(3)).length === 0);
check("then it is claimed again", (await claim(6))[0] === SMS);
await record(SMS, "retry", "http_503");
row = await sms();
check("down again: 10 minutes more", row.status === "pending" && row.mins === 10, row);
check("claimed a third time", (await claim(11))[0] === SMS);
const third = await record(SMS, "retry", "http_503");
row = await sms();
check("the third failure is final and on record", !third.err && row.status === "failed" && row.code === "http_503", { third, row });
check("a finished text can't be put back", (await record(SMS, "retry")).rows?.[0]?.ok === false);

await quiet("UPDATE public.sms_messages SET status = 'queued' WHERE id = $1", [SMS]);
if (!old) await quiet("UPDATE public.sms_messages SET tries = 0 WHERE id = $1", [SMS]);
await record(SMS, "retry", "20429");
await quiet("UPDATE public.notifications SET read = true WHERE id = $1", [NOTE]);
check("read in the app while it waited: not texted", (await claim(6)).length === 0 && (await sms()).reason === "seen_in_app", await sms());

await quiet("INSERT INTO public.sms_messages(id, user_id, kind, status) VALUES ($1, $2, 'confirm', 'queued')", [CONFIRM, ANA]);
await record(CONFIRM, "retry", "http_503");
check("a confirmation text is never put back", (await sms(CONFIRM)).status === "failed", await sms(CONFIRM));
check("members can't call it", (await rows("SELECT has_function_privilege('authenticated', 'public.sms_record_result(uuid,text,text,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.sms_record_result(uuid,text,text,text)', 'EXECUTE') AS y"))[0].y === false);
console.log(`${checks - fails} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
