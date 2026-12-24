/**
 * JOB-263 (Jobs deep audit 12-03): a client may only add a proof path that is this job's own photo of the right kind
 * and is in the proof-photos bucket. Behaviour proof: src/test/pglite/proofPathsMustBeUploaded.pglite.mjs.
 * @mutate supabase/migrations/20261217110350_proof_paths_must_be_uploaded_photos.sql | RAISE EXCEPTION 'proof_photo_not_uploaded' | RAISE NOTICE 'proof_photo_not_uploaded'
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs("supabase/migrations");
const fn = blankSqlComments(defs.get("enforce_jobs_proof_paths_uploaded")?.stmt ?? "");

describe("JOB-263: proof paths must be uploaded photos", () => {
  it("the trigger checks shape, kind and the storage object, for client writes only", () => {
    expect(fn).toContain("IF current_user::text NOT IN ('authenticated', 'anon') THEN");
    expect(fn).toContain("v_path ~ ('^' || OLD.id::text || '/' || v_kind || '-[A-Za-z0-9._-]+$')");
    expect(fn).toContain("EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'proof-photos' AND o.name = v_path)");
    expect(fn).toContain("RAISE EXCEPTION 'proof_photo_not_uploaded'");
    expect(fn).not.toMatch(/SECURITY DEFINER/);
  });

  it("is attached to both proof columns, and PhotoProof writes the shape it accepts", () => {
    const sql = readFileSync("supabase/migrations/20261217110350_proof_paths_must_be_uploaded_photos.sql", "utf8");
    expect(sql).toContain("BEFORE UPDATE OF proof_before_urls, proof_after_urls ON public.jobs");
    const client = readFileSync("src/components/PhotoProof.tsx", "utf8");
    expect(client).toContain("const path = `${jobId}/${type}-${Date.now()}-${Math.random().toString(36).slice(2)}.${storageExtFor(file, \"jpg\")}`;");
  });
});
