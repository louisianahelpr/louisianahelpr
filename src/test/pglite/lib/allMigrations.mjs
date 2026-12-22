/**
 * A PGlite database with EVERY migration replayed, in order, over small stubs of what Supabase owns (auth, storage,
 * cron, net, vault). For proofs that must run the real functions end to end: orders, payouts, refunds, notices and
 * their triggers together, not a hand-cut stub schema.
 *
 *   const db = await allMigrationsDb({ before: "20261222200300" });   // every migration older than that stamp
 *
 * A handful of old statements need extensions PGlite does not have (pgmq and friends); those are skipped, and
 * `db.skippedStatements` lists them so a proof can refuse to run over a hole it cares about. Takes about 15 seconds.
 * Imported only by the hand-run proofs in this folder's parent, never by vitest.
 */
import { readdirSync, readFileSync } from "node:fs";
import os from "node:os";

const DIST = `${process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`}/node_modules/@electric-sql/pglite/dist/`;
const { PGlite } = await import(`${DIST}index.js`);
export const MIGRATIONS_DIR = new URL("../../../../supabase/migrations/", import.meta.url).pathname;

const STUBS = `DO $$ BEGIN CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE ROLE authenticator; CREATE ROLE supabase_admin; CREATE ROLE supabase_auth_admin; CREATE ROLE dashboard_user; CREATE ROLE supabase_storage_admin; END $$;
CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA extensions; CREATE SCHEMA cron; CREATE SCHEMA vault; CREATE SCHEMA net; CREATE SCHEMA realtime; CREATE SCHEMA graphql_public;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions; CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions; CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
ALTER DATABASE postgres SET search_path=public,extensions; SET search_path=public,extensions;
GRANT USAGE ON SCHEMA auth,public,storage,extensions TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;
CREATE TABLE auth.users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), instance_id uuid, aud text, role text, email text, encrypted_password text, email_confirmed_at timestamptz, phone text, phone_confirmed_at timestamptz, confirmed_at timestamptz, last_sign_in_at timestamptz, raw_app_meta_data jsonb DEFAULT '{}', raw_user_meta_data jsonb DEFAULT '{}', is_super_admin boolean, banned_until timestamptz, deleted_at timestamptz, is_anonymous boolean DEFAULT false, is_sso_user boolean default false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), confirmation_token text, recovery_token text, email_change text, email_change_token_new text);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz, not_after timestamptz, ip inet, user_agent text, refreshed_at timestamp, aal text);
CREATE TABLE auth.identities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, provider text, identity_data jsonb, provider_id text, created_at timestamptz DEFAULT now());
CREATE TABLE auth.mfa_factors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, status text, factor_type text);
CREATE TABLE auth.refresh_tokens(id bigserial, user_id text, token text, revoked boolean, session_id uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.role', true),'') $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true),'')::jsonb,'{}'::jsonb) $$;
CREATE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS $$ SELECT null::text $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon,authenticated,service_role;
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,owner uuid,public boolean,avif_autodetection boolean,file_size_limit bigint,allowed_mime_types text[],created_at timestamptz DEFAULT now(),updated_at timestamptz default now());
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,owner uuid,owner_id text,metadata jsonb,created_at timestamptz DEFAULT now(),updated_at timestamptz,last_accessed_at timestamptz,path_tokens text[]);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; GRANT ALL ON storage.objects, storage.buckets TO authenticated,service_role;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
CREATE FUNCTION storage.filename(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT split_part(name,'/',-1) $$;
CREATE FUNCTION storage.extension(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT split_part(name,'.',-1) $$;
CREATE TABLE cron.job(jobid bigserial PRIMARY KEY,schedule text,command text,nodename text default '',nodeport int default 0,database text default 'postgres',username text default 'postgres',active boolean DEFAULT true,jobname text);
CREATE TABLE cron.job_run_details(jobid bigint,runid bigserial,job_pid int,database text,username text,command text,status text,return_message text,start_time timestamptz,end_time timestamptz);
CREATE FUNCTION cron.schedule(a text,b text,c text) RETURNS bigint LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobname=a; INSERT INTO cron.job(jobname,schedule,command) VALUES(a,b,c) RETURNING jobid $$;
CREATE FUNCTION cron.unschedule(a text) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobname=a; SELECT true $$;
CREATE FUNCTION cron.unschedule(a bigint) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobid=a; SELECT true $$;
CREATE FUNCTION cron.alter_job(job_id bigint, schedule text default null, command text default null, database text default null, username text default null, active boolean default null) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE TABLE vault.secrets(id uuid default gen_random_uuid(),name text,secret text,description text); CREATE VIEW vault.decrypted_secrets AS SELECT *,secret decrypted_secret FROM vault.secrets;
CREATE TABLE net.http_request_queue(id bigserial primary key,method text,url text,headers jsonb,body jsonb); CREATE TABLE net._http_response(id bigint,status_code int,content text,created timestamptz,error_msg text,timed_out boolean);
CREATE FUNCTION net.http_post(url text,body jsonb default '{}',params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds int default 5000) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.http_request_queue(method,url,headers,body) VALUES('POST',url,headers,body) RETURNING id $$;
CREATE FUNCTION net.http_get(url text,params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds int default 5000) RETURNS bigint LANGUAGE sql AS $$ SELECT 1::bigint $$;
CREATE PUBLICATION supabase_realtime;
`;

/** One migration file into its statements (quotes, dollar quotes and comments respected). */
function splitStatements(sql){
  const out=[]; let i=0,s=0,n=sql.length;
  while(i<n){const c=sql[i];
    if(c==='-'&&sql[i+1]==='-'){const e=sql.indexOf("\n",i);i=e<0?n:e+1;continue;}
    if(c==='/'&&sql[i+1]==='*'){let d=1;i+=2;while(i<n&&d){if(sql.startsWith("/*",i)){d++;i+=2}else if(sql.startsWith("*/",i)){d--;i+=2}else i++;}continue;}
    if(c==="'"){const esc=/[eE]/.test(sql[i-1]||"")&&!/\w/.test(sql[i-2]||"");i++;while(i<n){if(esc&&sql[i]==="\\"){i+=2;continue}if(sql[i]==="'"){if(sql[i+1]==="'"){i+=2;continue}break}i++}i++;continue;}
    if(c==='"'){i=sql.indexOf('"',i+1)+1;continue;}
    if(c==='$'&&!/\w/.test(sql[i-1]||"")){const m=/^\$\w*\$/.exec(sql.slice(i,i+64));if(m){const e=sql.indexOf(m[0],i+m[0].length);i=e<0?n:e+m[0].length;continue;}}
    if(c===';'){out.push(sql.slice(s,i+1));s=i+1;}
    i++;}
  if(sql.slice(s).trim())out.push(sql.slice(s)); return out;}

export async function allMigrationsDb({ before = "99999999999999" } = {}) {
  const extensions = {};
  for (const name of ["pgcrypto", "pg_trgm", "uuid_ossp", "unaccent", "btree_gist", "citext"]) {
    extensions[name] = (await import(`${DIST}contrib/${name}.js`))[name];
  }
  const db = new PGlite({ extensions });
  await db.exec(STUBS);
  const skipped = [];
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql") && f.slice(0, 14) < before).sort()) {
    const sql = readFileSync(MIGRATIONS_DIR + file, "utf8");
    try {
      await db.exec(`BEGIN;${sql}\n;COMMIT;`);
    } catch {
      // The whole file did not go in: run it statement by statement and keep what does.
      await db.exec("ROLLBACK");
      for (const statement of splitStatements(sql)) {
        if (/^\s*(begin|commit)\s*;?\s*$/i.test(statement.replace(/--.*$/gm, ""))) continue;
        try {
          await db.exec(statement);
        } catch (e) {
          skipped.push(`${file}: ${e.message}`);
          // Leave any transaction the failed statement opened; with none open this is a harmless warning.
          await db.exec("ROLLBACK");
        }
      }
    }
  }
  db.skippedStatements = skipped;
  return db;
}
