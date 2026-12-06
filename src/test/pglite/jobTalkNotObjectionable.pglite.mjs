#!/usr/bin/env node
/**
 * PGlite proof for *_job_talk_not_objectionable (JOB-603, fix queue 12-03 Q1-22): everyday job talk is not hidden as
 * objectionable, real threats and slurs still are, and a message hidden for a threat or a slur files its own evidence,
 * tells the sender it was not delivered, and never runs the off-platform contact strike ladder.
 *
 *   node src/test/pglite/jobTalkNotObjectionable.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/jobTalkNotObjectionable.pglite.mjs # RED: the definitions before it
 *   MUTANT=<name> node src/test/pglite/jobTalkNotObjectionable.pglite.mjs      # each must FAIL
 *
 * The real chain, read from the migrations (never retyped): scan_message_content (newest), objectionable_reason and
 * apply_message_scan_consequence (newest before this migration, then this migration), on the real trigger shapes
 * (BEFORE INSERT scan; AFTER INSERT WHEN (NEW.flagged_hidden) consequence, as 20260903014624 creates them). Stubbed,
 * and said so: auth.uid() (reads the request.jwt.claim.sub setting), contact_leak_reason (its phone rule only),
 * message_violation_ladder (records each call: the ladder itself is not under test).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_job_talk_not_objectionable.sql"));
if (!FILE) throw new Error("migration *_job_talk_not_objectionable.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // raccoons are a slur again
  coons: ["beaners?|gooks?)\\M'", "beaners?|gooks?|coons?)\\M'"],
  // the threat rule takes any subject and "your" again
  threat: ["(i(''| wi)ll|i''m gonna|im gonna|i''m going to|im going to|i am going to|i am gonna) (kill|shoot|stab|rape|murder) (you|u|ya)\\M'",
    "(i(''| wi)ll|gonna|going to) (kill|shoot|stab|rape|murder) (you|u|ya|your)\\M'"],
  // an objectionable hit still runs the contact ladder
  ladder: ["  IF NEW.flag_reason = 'objectionable' THEN\n    INSERT INTO public.fraud_flags", "  IF false THEN\n    INSERT INTO public.fraud_flags"],
  // the sender is told the contact-info story (or anything but the real reason)
  wording: ["    VALUES (NEW.sender_id, 'Message not delivered',", "    VALUES (NEW.sender_id, 'Message hidden',"],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: the definitions before the fix (expect FAILs)`);
const { check, failures } = checker();

const POSTER = "a0000000-0000-4000-8000-000000000001";
const HELPR = "a0000000-0000-4000-8000-000000000002";
const JOB = "b0000000-0000-4000-8000-000000000001";

const scan = newestFunctionSql("scan_message_content");
const objBefore = newestFunctionSql("objectionable_reason", VERSION);
const conBefore = newestFunctionSql("apply_message_scan_consequence", VERSION);
// The notice names the reader by the first word of member_display_name (Q2292), the real helper.
const displayName = newestFunctionSql("member_display_name");

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
  INSERT INTO public.profiles VALUES ('${POSTER}', 'Lexi Lombas'), ('${HELPR}', 'Hank Hebert');
  ${displayName.sql}
  CREATE TABLE public.messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, sender_id uuid, receiver_id uuid,
    content text, team_thread_user_id uuid, flagged_hidden boolean, flag_reason text, created_at timestamptz DEFAULT now());
  CREATE TABLE public.fraud_flags (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, flag_type text, details text, job_id uuid);
  CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid, title text, message text, type text, link text, job_id uuid);
  CREATE TABLE public.ladder_calls (reason text, content text);
  CREATE FUNCTION public.contact_leak_reason(t text) RETURNS text LANGUAGE sql AS $f$
    SELECT CASE WHEN t ~ '\\d{3}[-. ]?\\d{3}[-. ]?\\d{4}' THEN 'phone' END $f$;
  CREATE FUNCTION public.message_violation_ladder(p_reason text, p_content text, p_hidden boolean) RETURNS jsonb LANGUAGE plpgsql AS $f$
  BEGIN INSERT INTO public.ladder_calls VALUES (p_reason, p_content); RETURN jsonb_build_object('action', 'warning'); END $f$;
  ${objBefore.sql}
  ${scan.sql}
  ${conBefore.sql}
  CREATE TRIGGER messages_scan_content BEFORE INSERT OR UPDATE OF content ON public.messages FOR EACH ROW EXECUTE FUNCTION public.scan_message_content();
  CREATE TRIGGER messages_scan_consequence AFTER INSERT ON public.messages FOR EACH ROW WHEN (NEW.flagged_hidden) EXECUTE FUNCTION public.apply_message_scan_consequence();
`);
console.log(`real chain: member_display_name from ${displayName.file}; scan_message_content from ${scan.file}; objectionable_reason from ${objBefore.file}; apply_message_scan_consequence from ${conBefore.file}`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

const send = async (content, from = POSTER, to = HELPR) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${from}', false)`);
  return (await q(`INSERT INTO public.messages (job_id, sender_id, receiver_id, content) VALUES ($1, $2, $3, $4) RETURNING flagged_hidden, flag_reason`, [JOB, from, to, content]))[0];
};
const reason = async (t) => (await q(`SELECT public.objectionable_reason($1) AS r`, [t]))[0].r;

// The four phrases measured on prod (JOB-603).
for (const t of ["this heat is gonna kill you out there, bring water", "we have coons getting in the attic",
  "there are chinks in the mortar by the chimney", "lifting that couch alone is going to kill your back"]) {
  check(`JOB-603: job talk is not objectionable: "${t}"`, (await reason(t)) === null, String(await reason(t)));
}
// Real threats and slurs still are.
for (const t of ["I'm gonna kill you", "I will kill you", "i'll kill you", "I'm going to shoot you", "I am going to kill u", "kill yourself", "you are a retard"]) {
  check(`JOB-603: still objectionable: "${t}"`, (await reason(t)) === "objectionable", String(await reason(t)));
}

// The consequence of a real threat.
const before = (await q(`SELECT count(*)::int n FROM public.ladder_calls`))[0].n;
const r = await send("I'm gonna kill you if you are late again");
check("JOB-603: a threat is still hidden from the reader", r.flagged_hidden === true && r.flag_reason === "objectionable", JSON.stringify(r));
const ladder = (await q(`SELECT count(*)::int n FROM public.ladder_calls`))[0].n - before;
check("JOB-603: it never runs the off-platform contact strike ladder", ladder === 0, `ladder calls=${ladder}`);
const flags = await q(`SELECT flag_type FROM public.fraud_flags WHERE user_id = '${POSTER}'`);
check("JOB-603: its evidence is filed as objectionable_language, not off_platform_contact",
  flags.length === 1 && flags[0].flag_type === "objectionable_language", JSON.stringify(flags));
const notes = await q(`SELECT title, message, type, link FROM public.notifications WHERE user_id = '${POSTER}'`);
check("JOB-603: the sender is told 'Message not delivered', naming the reader and the real reason",
  notes.length === 1 && notes[0].title === "Message not delivered"
    && notes[0].message === "Your message to Hank was hidden because it read like a threat or a slur. If we got that wrong, use Help on the job to tell us."
    && notes[0].type === "warning" && notes[0].link === `/messages?jobId=${JOB}&userId=${HELPR}`, JSON.stringify(notes));

// A contact leak is unchanged: the ladder runs, the flag says off_platform_contact.
const p = await send("call me 337-555-1212", HELPR, POSTER);
const ladder2 = (await q(`SELECT count(*)::int n FROM public.ladder_calls`))[0].n - before;
const flags2 = await q(`SELECT flag_type FROM public.fraud_flags WHERE user_id = '${HELPR}'`);
check("a phone number still hides and still runs the contact ladder as off_platform_contact",
  p.flagged_hidden === true && ladder2 === 1 && flags2.length === 1 && flags2[0].flag_type === "off_platform_contact",
  JSON.stringify({ p, ladder2, flags2 }));

const acl = await q(`SELECT proname, proacl::text a FROM pg_proc WHERE proname IN ('objectionable_reason', 'apply_message_scan_consequence')`);
check("no EXECUTE for PUBLIC, anon or authenticated on either function",
  acl.every((x) => !/(^|[{,])=X|anon=X|authenticated=X/.test(x.a ?? "")), JSON.stringify(acl));

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
