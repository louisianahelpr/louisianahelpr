#!/usr/bin/env node
/**
 * PGlite proof for 20261209122721_hire_target_by_handle_guests (FTU-0201, fix queue 12-03 packet Q4-29):
 * a guest on /u/<handle> gets the Helpr's id like Find a Helpr already gives it, so Hire me opens the offer form
 * without a sign-up screen first. A signed-in caller keeps every refusal (own page, block either way, banned caller,
 * no public page). Helper bodies are the ones Builder 113 read live from prod 2026-11-04 (pg_get_functiondef).
 *
 *   node src/test/pglite/hireTargetGuests.pglite.mjs                     # GREEN: old + new migration, 3x each
 *   NEW_MIGRATION=skip node src/test/pglite/hireTargetGuests.pglite.mjs  # RED: the guest is refused (not_signed_in)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const OLD = mig("20261104143437_hire_target_by_handle.sql");
const NEW = process.env.NEW_MIGRATION === "skip" ? "" : mig("20261209122721_hire_target_by_handle_guests.sql");
const db = new PGlite();
const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b",
      C = "00000000-0000-0000-0000-00000000000c", D = "00000000-0000-0000-0000-00000000000d";
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
CREATE TABLE public.whoami (uid uuid); INSERT INTO public.whoami VALUES (NULL); GRANT SELECT ON public.whoami TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM public.whoami $$;
-- profiles: NO subscription / tier / membership column at all, so nothing here can gate on a plan.
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, handle text UNIQUE, full_name text, ban_status text,
  auto_suspended_until timestamptz, under_13_blocked_at timestamptz);
INSERT INTO public.profiles VALUES ('${A}','amy-a','Amy A',NULL,NULL,NULL), ('${B}','bob-b','Bob B',NULL,NULL,NULL),
  ('${C}','cal-c','Cal C',NULL,NULL,NULL), ('${D}','dee-d','Dee D',NULL,NULL,NULL);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE FUNCTION public.is_server_context() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
-- live (prod pg_get_functiondef 2026-11-04)
CREATE OR REPLACE FUNCTION public.are_users_blocked(_user_a uuid, _user_b uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT CASE WHEN COALESCE(auth.uid() IN (_user_a, _user_b), false) OR public.is_server_context() OR pg_trigger_depth() > 0
    THEN EXISTS (SELECT 1 FROM public.user_blocks WHERE (blocker_id = _user_a AND blocked_id = _user_b) OR (blocker_id = _user_b AND blocked_id = _user_a)) END; $f$;
CREATE OR REPLACE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = auth.uid() AND ((ban_status IN ('banned','temp_banned','permanently_banned')
    AND (ban_status <> 'temp_banned' OR auto_suspended_until IS NULL OR auto_suspended_until > now())) OR under_13_blocked_at IS NOT NULL)); $f$;
-- stand-in for public_profile_by_handle's NULL rules (its banned branch; the rest is that function's own proof)
CREATE FUNCTION public.public_profile_by_handle(p_handle text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $f$
  SELECT jsonb_build_object('handle', p.handle, 'name', p.full_name) FROM public.profiles p
   WHERE p.handle = lower(btrim(p_handle)) AND p.ban_status IS DISTINCT FROM 'banned' AND p.ban_status IS DISTINCT FROM 'temp_banned'
     AND p.ban_status IS DISTINCT FROM 'permanently_banned' $f$;
-- jobs + the live insert policy + the live ban gate
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid, business_id uuid, title text,
  offered_to_helper_id uuid, direct_offer_status text, status text DEFAULT 'open');
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
GRANT INSERT, SELECT ON public.jobs TO authenticated;
CREATE POLICY "Customers can create jobs" ON public.jobs FOR INSERT TO authenticated WITH CHECK (((( SELECT auth.uid() AS uid) = customer_id) AND (business_id IS NULL) AND ((offered_to_helper_id IS NULL) OR (NOT are_users_blocked(customer_id, offered_to_helper_id)))));
CREATE POLICY sel ON public.jobs FOR SELECT TO authenticated USING (true);
CREATE OR REPLACE FUNCTION public.enforce_ban_gate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF auth.uid() IS NOT NULL AND public.is_caller_banned()
     AND current_setting('app.ban_started_in_txn', true) IS DISTINCT FROM auth.uid()::text
     AND current_setting('app.series_end_rpc', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END; $f$;
CREATE TRIGGER trg_ban_gate_jobs_insert BEFORE INSERT ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.enforce_ban_gate();`);
for (let i = 1; i <= 3; i++) await db.exec(OLD);
for (let i = 1; i <= 3; i++) if (NEW) await db.exec(NEW);
let bad = 0;
const pass = (ok, what) => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"} ${what}`); };
const as = async (uid) => { await db.exec(`RESET ROLE; UPDATE public.whoami SET uid = ${uid ? `'${uid}'` : "NULL"}; SET ROLE authenticated;`); };
const hire = async (h) => { try { return { id: (await db.query(`SELECT public.rpc_hire_target_by_handle($1) r`, [h])).rows[0].r }; } catch (e) { return { err: e.message, code: e.code }; } };
const offer = async (me, to) => { try { await db.query(`INSERT INTO public.jobs (customer_id, title, offered_to_helper_id, direct_offer_status) VALUES ($1, 'yard', $2, 'pending')`, [me, to]); return "ok"; } catch (e) { return e.message; } };

await as(A);
let r = await hire("bob-b");
pass(r.id === B, `free member A -> Bob's page resolves to his id (${JSON.stringify(r)})`);
pass(await offer(A, r.id) === "ok", "free member A can post a job offered directly to Bob (no plan involved)");
r = await hire("  BOB-B "); pass(r.id === B, "handle is trimmed and case-insensitive like the page");
r = await hire("amy-a"); pass(r.err === "hire_self", `own page refused: ${r.err}`);
r = await hire("nobody"); pass(r.err === "hire_unavailable", `unknown handle refused: ${r.err}`);

await db.exec(`RESET ROLE; INSERT INTO public.user_blocks VALUES ('${C}', '${A}');`);  // Cal blocked Amy
await as(A);
r = await hire("cal-c"); pass(r.err === "hire_unavailable", `blocked pair (they blocked me) -> same generic refusal: ${r.err}`);
pass(/row-level security/.test(await offer(A, C)), "blocked pair: the job insert offered to Cal is refused by the live policy");
await as(C);
r = await hire("amy-a"); pass(r.err === "hire_unavailable", `blocked pair (I blocked them) refused: ${r.err}`);

await db.exec(`RESET ROLE; UPDATE public.profiles SET ban_status = 'banned' WHERE user_id = '${D}';`);
await as(A);
r = await hire("dee-d"); pass(r.err === "hire_unavailable", `banned Helpr has no page -> refused: ${r.err}`);
await as(D);
r = await hire("bob-b"); pass(r.err === "account_restricted" && r.code === "42501", `banned poster refused: ${r.err} ${r.code}`);
pass(/account_restricted/.test(await offer(D, B)), "banned poster: the job insert itself is refused by the ban gate");
await db.exec(`RESET ROLE; UPDATE public.profiles SET ban_status = 'temp_banned', auto_suspended_until = now() - interval '1 day' WHERE user_id = '${D}';`);
await as(D);
r = await hire("bob-b"); pass(r.id === B, "a lapsed suspension does not block (is_caller_banned's clock)");

await as(null);
r = await hire("bob-b"); pass(r.id === B, `a guest gets the Helpr's id like Find a Helpr gives it (${JSON.stringify(r)})`);
r = await hire("  BOB-B "); pass(r.id === B, "guest: the handle is trimmed and case-insensitive like the page");
await db.exec(`RESET ROLE; UPDATE public.profiles SET ban_status = 'banned' WHERE user_id = '${D}';`);
await as(null);
r = await hire("dee-d"); pass(r.err === "hire_unavailable", `guest: a banned Helpr has no page -> refused: ${r.err}`);
r = await hire("nobody"); pass(r.err === "hire_unavailable", `guest: unknown handle refused: ${r.err}`);
pass(/permission denied|row-level security/.test(await offer(null, B)), "guest: still cannot insert a job (sign-up comes first at submit)");
// The real anon role, not a NULL uid under authenticated.
await db.exec("RESET ROLE; SET ROLE anon;");
r = await hire("bob-b"); pass(r.id === B, `the anon role may call it: ${JSON.stringify(r)}`);
await db.exec("RESET ROLE");
const meta = (await db.query(`SELECT prosecdef, provolatile, proacl::text acl, count(*) OVER () n FROM pg_proc WHERE proname = 'rpc_hire_target_by_handle'`)).rows[0];
pass(Number(meta.n) === 1 && meta.prosecdef && /authenticated=X/.test(meta.acl) && /anon=X/.test(meta.acl) && !/(^|[{,])=X\//.test(meta.acl),
  `one overload, DEFINER, anon + authenticated, not PUBLIC: ${meta.acl}`);
console.log(bad ? `${bad} FAIL` : "ALL PASS");
process.exit(bad ? 1 : 0);
