/**
 * DEC-438 (Declutter deep audit 12-03): a taken-down Wanted post's photos stayed at their public URLs, because the
 * take-down kept photo_paths and nobody could delete the objects. The take-down now clears the paths, queues the
 * post's own-folder photos for the declutter-photo-purge cron (Storage API, service role), and keeps the paths in the
 * audit row. Database proof: src/test/pglite/dec438WantedTakedownPhotosPurged.pglite.mjs (11 PASS; 3 FAIL with
 * NEW_MIGRATION=skip). This guard reads the NEWEST definitions.
 *
 * @mutate supabase/migrations/20261212194402_dec438_wanted_takedown_photos_purged.sql |          photo_paths = '{}', photos_held = '{}' |          photos_held = '{}'
 * @mutate supabase/migrations/20261212194402_dec438_wanted_takedown_photos_purged.sql |   INSERT INTO public.declutter_photo_purge_queue (storage_path, item_id, seller_id)\n  SELECT p.path, p_wanted_id, w.user_id | CREATE TEMP TABLE _q AS\n  SELECT p.path, p_wanted_id, w.user_id
 * @mutate supabase/migrations/20261212194402_dec438_wanted_takedown_photos_purged.sql |   CHECK (storage_path ~ '^[0-9a-f-]{36}/(declutter\|wanted)/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'); |   CHECK (storage_path ~ '^[0-9a-f-]{36}/declutter/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$');
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const DIR = join(process.cwd(), "supabase/migrations");
const body = blankSqlComments(effectiveDefs(DIR).get("declutter_admin_take_down_wanted")?.stmt ?? "");

/** The newest ADD CONSTRAINT declutter_photo_purge_queue_storage_path_check, comments blanked. */
function newestPathCheck(): string {
  let last = "";
  for (const f of readdirSync(DIR).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = blankSqlComments(readFileSync(join(DIR, f), "utf8"));
    const m = [...sql.matchAll(/ADD CONSTRAINT declutter_photo_purge_queue_storage_path_check\s+CHECK \(([^;]*)\);/g)];
    if (m.length) last = m[m.length - 1][1];
  }
  return last;
}

describe("DEC-438: a taken-down Wanted post's photos are removed", () => {
  it("reads the real take-down body", () => {
    expect(body.length).toBeGreaterThan(1500);
  });

  it("the take-down clears the post's photo paths", () => {
    expect(body).toMatch(/photo_paths = '\{\}', photos_held = '\{\}'/);
  });

  it("the post's own-folder photos go to the purge queue the cron empties, and the audit keeps them", () => {
    expect(body).toMatch(/INSERT INTO public\.declutter_photo_purge_queue \(storage_path, item_id, seller_id\)\s+SELECT p\.path, p_wanted_id, w\.user_id/);
    expect(body).toMatch(/w\.user_id::text \|\| '\/wanted\/' \|\| p_wanted_id::text/);
    expect(body).toMatch(/'photo_paths', to_jsonb\(v_paths\)/);
  });

  it("the purge queue accepts a Wanted photo path", () => {
    const check = newestPathCheck();
    expect(check.length).toBeGreaterThan(20);
    expect(new RegExp(check.match(/'([^']+)'/)?.[1] ?? "^$").test(
      "00000000-0000-4000-8000-0000000000b1/wanted/00000000-0000-4000-8000-000000000002/n1.jpg")).toBe(true);
  });
});
