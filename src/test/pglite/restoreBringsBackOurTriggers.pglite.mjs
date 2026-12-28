#!/usr/bin/env node
/**
 * SEQ-05 (security audit 12-27): the nightly backup's own export step, run for real (bash, jq, its real queries) against
 * a database with our triggers on Supabase's tables, then loaded into an empty one the way the drill does.
 *   npx tsx src/test/pglite/restoreBringsBackOurTriggers.pglite.mjs                 GREEN
 *   PLANT=without npx tsx src/test/pglite/restoreBringsBackOurTriggers.pglite.mjs   RED: the restore without that file
 * Needs bash and jq. The full drill (Docker) runs weekly in db-restore-drill.yml.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
const { PGlite } = await import(`${process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`}/node_modules/@electric-sql/pglite/dist/index.js`);
const ROOT = new URL("../../../", import.meta.url).pathname;
let failures = 0;
const check = (label, ok, detail = "") => { if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`); };

// The step's script, cut from the workflow and un-indented.
const wf = readFileSync(`${ROOT}.github/workflows/db-backup.yml`, "utf8");
const step = wf.split("- name: Export the pg_cron schedules, storage policies and our triggers")[1].split("\n        run: |\n")[1].split(/\n {6}- name: /)[0].replace(/^ {10}/gm, "");

const BASE = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA realtime; CREATE SCHEMA cron;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, phone text, phone_confirmed_at timestamptz, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
  CREATE TABLE storage.objects (id uuid, name text); CREATE TABLE cron.job (jobid int, jobname text, schedule text, command text, active boolean);
  CREATE TABLE realtime.messages (topic text, extension text);
  CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('realtime.topic', true) $$;
  CREATE FUNCTION storage.platform_own() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
  CREATE TABLE public.profiles (user_id uuid, email text);
  CREATE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN INSERT INTO public.profiles VALUES (NEW.id, NEW.email); RETURN NEW; END $$;
  CREATE FUNCTION public.ours() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;`;
const prod = new PGlite();
await prod.exec(BASE);
await prod.exec(`
  CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
  ${[1, 2, 3, 4, 5, 6, 7].map((n) => `CREATE TRIGGER ours_${n} AFTER UPDATE OF email ON auth.users FOR EACH ROW EXECUTE FUNCTION public.ours();`).join("\n")}
  CREATE TRIGGER notify_when AFTER UPDATE OF email_confirmed_at ON auth.users FOR EACH ROW WHEN (old.email_confirmed_at IS NULL AND new.email_confirmed_at IS NOT NULL) EXECUTE FUNCTION public.ours();
  CREATE TRIGGER photo_clean_enqueue AFTER INSERT ON storage.objects FOR EACH ROW EXECUTE FUNCTION public.ours();
  CREATE TRIGGER photo_keep_owner BEFORE UPDATE ON storage.objects FOR EACH ROW EXECUTE FUNCTION public.ours();
  ALTER TABLE storage.objects DISABLE TRIGGER photo_keep_owner;
  CREATE TRIGGER platform_trigger BEFORE UPDATE ON storage.objects FOR EACH ROW EXECUTE FUNCTION storage.platform_own();
  ${Array.from({ length: 12 }, (_, n) => `CREATE POLICY "Files ${n}" ON storage.objects FOR SELECT TO authenticated USING (name = '${n}');`).join("\n")}
  CREATE POLICY "Chat rooms: read" ON realtime.messages FOR SELECT TO authenticated USING (realtime.topic() ~ '^presence-chat-');
  CREATE POLICY "Chat rooms: send" ON realtime.messages FOR INSERT TO authenticated WITH CHECK (extension IN ('presence', 'broadcast'));
  INSERT INTO cron.job SELECT n, 'job-' || n, '* * * * *', 'SELECT 1', true FROM generate_series(1, 25) n;`);

// A stand-in for the Management API: the step's curl goes here instead.
const srv = http.createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", async () => { try { r.end(JSON.stringify((await prod.query(JSON.parse(b).query)).rows)); } catch (e) { console.error("query failed:", e); r.statusCode = 400; r.end("query failed"); } }); });
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const dir = mkdtempSync(join(os.tmpdir(), "restore-"));
mkdirSync(join(dir, "out")); mkdirSync(join(dir, "bin"));
const curl = execFileSync("which", ["curl"], { encoding: "utf8" }).trim();
writeFileSync(join(dir, "bin/curl"), `#!/usr/bin/env bash\nargs=()\nfor a in "$@"; do case "$a" in https://api.supabase.com/*) a="http://127.0.0.1:${srv.address().port}/";; esac; args+=("$a"); done\nexec ${curl} "\${args[@]}"\n`);
chmodSync(join(dir, "bin/curl"), 0o755);
const run = await new Promise((ok) => { let out = ""; const p = spawn("bash", ["-c", step], { cwd: dir, env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, SUPABASE_ACCESS_TOKEN: "x", SUPABASE_PROJECT_REF: "x" } }); p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d)); p.on("close", (code) => ok({ code, out })); });
srv.close();
check("the backup's export step succeeds", run.code === 0, run.out.trim().split("\n").slice(-4).join(" | "));
const file = run.code === 0 ? readFileSync(join(dir, "out/platform-objects.sql"), "utf8") : "";
check("it leaves out Supabase's own triggers", !file.includes("platform_trigger"));

const restored = new PGlite();
await restored.exec(BASE);
if (process.env.PLANT !== "without") await restored.exec(file);
await restored.exec("INSERT INTO auth.users (id, email) VALUES ('00000000-0000-4000-8000-00000000d911', 'restore-drill@example.com')");
check("a sign-up on the restored copy gets a profile", (await restored.query("SELECT count(*)::int n FROM public.profiles")).rows[0].n === 1);
const names = async (db) => (await db.query("SELECT string_agg(tgname || ':' || tgenabled::text, ',' ORDER BY tgname) s FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE NOT tgisinternal AND p.pronamespace = 'public'::regnamespace")).rows[0].s;
check("every trigger of ours is back, switched on or off as it was", (await names(restored)) === (await names(prod)), await names(restored));
const pol = async (db) => JSON.stringify((await db.query("SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'realtime' ORDER BY 1")).rows);
check("and the live-update rules", (await pol(restored)) === (await pol(prod)));
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
