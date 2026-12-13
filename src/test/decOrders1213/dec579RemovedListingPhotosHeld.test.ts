/**
 * DEC-579 (Declutter deep audit 12-03): a taken-down listing's photos stayed at their public job-photos URLs. While a
 * listing is 'removed' its photo objects now sit in the PRIVATE declutter-photos-held bucket at the same path, moved
 * by the declutter-money cron from a stateless list (Q1957's shop pattern). Behaviour on a real database:
 * src/test/pglite/dec579RemovedListingPhotosHeld.pglite.mjs (3x; NEW_MIGRATION=skip red).
 *
 * @mutate supabase/migrations/20261213074134_dec579_declutter_removed_listing_photos_held.sql |            CASE WHEN i.status = 'removed' THEN 'declutter-photos-held' ELSE 'job-photos' END AS to_bucket |            'job-photos' AS to_bucket
 * @mutate supabase/migrations/20261213074134_dec579_declutter_removed_listing_photos_held.sql |      AND o.bucket_id <> w.to_bucket\n |
 * @mutate supabase/functions/_shared/declutterPhotoHolds.ts | .move(row.storage_path, row.storage_path, { destinationBucket: row.to_bucket }) | .move(row.storage_path, row.storage_path)
 * @mutate supabase/functions/declutter-money/index.ts |     const held = await moveDeclutterPhotoHolds(admin);\n |     const held = { moved: 0, failures: [] as string[] };\n
 * @mutate supabase/functions/declutter-photo-purge/index.ts |       const { error: heldError } = await admin.storage.from(HELD_BUCKET).remove(batch); |       const heldError = null as { message: string } \| null;
 * @mutate supabase/functions/_shared/purgeBuckets.ts |   { bucket: "declutter-photos-held", folder: "declutter" },\n |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { IDENTITY_SUBFOLDERS } from "../../../supabase/functions/_shared/purgeBuckets";

const ROOT = resolve(process.cwd());
const MIG = resolve(ROOT, "supabase/migrations");
const FILE = "20261213074134_dec579_declutter_removed_listing_photos_held.sql";
const DEFS = effectiveDefs(MIG);
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const src = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8")).replace(/\s+/g, " ");

describe("DEC-579: a taken-down listing's photos leave the public bucket", () => {
  it("the list is every listing photo object in the wrong bucket for its status right now, server-only", () => {
    expect(DEFS.get("declutter_item_photos_to_move")?.file).toBe(FILE);
    const body = flat("declutter_item_photos_to_move");
    expect(body).toContain("CASE WHEN i.status = 'removed' THEN 'declutter-photos-held' ELSE 'job-photos' END AS to_bucket");
    expect(body).toContain("AND o.bucket_id IN ('job-photos', 'declutter-photos-held') AND o.bucket_id <> w.to_bucket");
    const file = blankSqlComments(readFileSync(resolve(MIG, FILE), "utf8")).replace(/\s+/g, " ");
    expect(file).toContain("VALUES ('declutter-photos-held', 'declutter-photos-held', false,");
    expect(file).not.toMatch(/CREATE POLICY/);
    expect(file).toContain("REVOKE ALL ON FUNCTION public.declutter_item_photos_to_move(integer) FROM PUBLIC, anon, authenticated;");
    expect(file).toContain("GRANT EXECUTE ON FUNCTION public.declutter_item_photos_to_move(integer) TO service_role;");
  });

  it("the money cron moves them across buckets, in its own try", () => {
    const helper = src("supabase/functions/_shared/declutterPhotoHolds.ts");
    expect(helper).toContain('admin.rpc("declutter_item_photos_to_move", { p_limit: limit })');
    expect(helper).toContain(".move(row.storage_path, row.storage_path, { destinationBucket: row.to_bucket })");
    expect(helper).toContain('new Set(["job-photos", "declutter-photos-held"])');
    const cron = src("supabase/functions/declutter-money/index.ts");
    expect(cron).toMatch(/try \{ const held = await moveDeclutterPhotoHolds\(admin\); out\.declutter_photos_moved = held\.moved;/);
  });

  it("a held photo whose row is deleted is removed from the held bucket too, and held photos go with the account", () => {
    const purge = src("supabase/functions/declutter-photo-purge/index.ts");
    expect(purge).toContain('const HELD_BUCKET = "declutter-photos-held";');
    expect(purge).toMatch(/const \{ error: heldError \} = await admin\.storage\.from\(HELD_BUCKET\)\.remove\(batch\); if \(heldError\) \{/);
    // The held remove comes before the queue entries are marked done.
    expect(purge.indexOf("from(HELD_BUCKET).remove(batch)")).toBeLessThan(purge.indexOf('admin.rpc("declutter_photo_purge_done"'));
    expect(IDENTITY_SUBFOLDERS.filter((s) => s.bucket === "declutter-photos-held").map((s) => s.folder)).toEqual(["declutter"]);
  });
});
