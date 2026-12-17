#!/usr/bin/env node
/**
 * PGlite proof for 20261217110350_proof_paths_must_be_uploaded_photos (JOB-263).
 *
 *   node src/test/pglite/proofPathsMustBeUploaded.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/proofPathsMustBeUploaded.pglite.mjs   # RED: prod today
 *
 * The Helpr (authenticated) cannot add a made-up path, a path for another job, a before path to the after array, or
 * a well-formed path with no uploaded object; a real upload still attaches; paths already on the row are kept; the
 * service role is untouched. pglite is not a dependency (CLAUDE.md): ~/.lh-pglite (override with PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const NEW = readFileSync(new URL("../../../supabase/migrations/20261217110350_proof_paths_must_be_uploaded_photos.sql", import.meta.url).pathname, "utf8");
const MODE = process.env.NEW_MIGRATION ?? "";

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const HELPR = "11111111-0000-0000-0000-000000000002";
const JOB = "22222222-0000-0000-0000-000000000001";
const OTHER = "22222222-0000-0000-0000-000000000009";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE SCHEMA storage;
CREATE TABLE storage.objects (bucket_id text, name text);
GRANT USAGE ON SCHEMA storage TO authenticated, service_role;
GRANT SELECT ON storage.objects TO authenticated, service_role;
INSERT INTO storage.objects VALUES ('proof-photos', '${JOB}/before-1.jpg'), ('proof-photos', '${JOB}/after-1.jpg'),
  ('proof-photos', '${OTHER}/before-1.jpg'), ('avatars', '${JOB}/before-2.jpg');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, helper_id uuid, title text, proof_before_urls text[], proof_after_urls text[]);
GRANT SELECT, UPDATE ON public.jobs TO authenticated, service_role;
INSERT INTO public.jobs VALUES ('${JOB}', '${HELPR}', 't', '{https://legacy/x.jpg}', '{}');
`);
if (MODE !== "skip") { await db.exec(NEW); await db.exec(NEW); }

async function asHelpr(sql) {
  try {
    await db.exec(`SET request.jwt.claim.sub = '${HELPR}'; SET ROLE authenticated; ${sql}; RESET ROLE;`);
    return null;
  } catch (e) {
    await db.exec("RESET ROLE;");
    return String(e.message ?? e);
  }
}
const refused = (e) => e != null && /proof_photo_not_uploaded/.test(e);

check("a made-up string is refused", refused(await asHelpr(`UPDATE public.jobs SET proof_before_urls = proof_before_urls || '{x}'::text[] WHERE id = '${JOB}'`)));
check("another job's uploaded photo is refused", refused(await asHelpr(`UPDATE public.jobs SET proof_before_urls = proof_before_urls || '{${OTHER}/before-1.jpg}'::text[] WHERE id = '${JOB}'`)));
check("a before photo in the after array is refused", refused(await asHelpr(`UPDATE public.jobs SET proof_after_urls = '{${JOB}/before-1.jpg}' WHERE id = '${JOB}'`)));
check("a well-formed path never uploaded (or in another bucket) is refused", refused(await asHelpr(`UPDATE public.jobs SET proof_before_urls = proof_before_urls || '{${JOB}/before-2.jpg}'::text[] WHERE id = '${JOB}'`)));
const ok1 = await asHelpr(`UPDATE public.jobs SET proof_before_urls = proof_before_urls || '{${JOB}/before-1.jpg}'::text[], proof_after_urls = '{${JOB}/after-1.jpg}' WHERE id = '${JOB}'`);
check("a real upload attaches, and the legacy URL already on the row is kept", ok1 == null, ok1 ?? "");
const ok2 = await asHelpr(`UPDATE public.jobs SET title = 'renamed' WHERE id = '${JOB}'`);
check("other columns still update", ok2 == null, ok2 ?? "");
await db.exec(`SET ROLE service_role; UPDATE public.jobs SET proof_after_urls = proof_after_urls || '{server-made}'::text[] WHERE id = '${JOB}'; RESET ROLE;`);
const row = (await db.query(`SELECT proof_before_urls, proof_after_urls FROM public.jobs WHERE id = '${JOB}'`)).rows[0];
check("the service role is untouched", row.proof_after_urls.includes("server-made"), JSON.stringify(row));

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
