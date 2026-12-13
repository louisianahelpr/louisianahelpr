// DEC-579 (migration 20261213074134_dec579_declutter_removed_listing_photos_held): a taken-down Declutter listing's
// photos move out of the PUBLIC job-photos bucket into the PRIVATE declutter-photos-held bucket at the same path, and
// back if the listing ever leaves 'removed'. declutter_item_photos_to_move lists every object in the wrong bucket right
// now (stateless), so a failed move is simply listed again on the next cron run. Run by declutter-money in its own
// try. The same mover as Q1957's shop photos (shopPhotoHolds.ts).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

interface DeclutterPhotoMove { storage_path: string; from_bucket: string; to_bucket: string }

const BUCKETS = new Set(["job-photos", "declutter-photos-held"]);

/** Moves each listed object; returns how many moved and the failures (path: message), never throws on one failure. */
export async function moveDeclutterPhotoHolds(admin: SupabaseClient, limit = 200): Promise<{ moved: number; failures: string[] }> {
  const { data, error } = await admin.rpc("declutter_item_photos_to_move", { p_limit: limit });
  if (error) {
    // Not deployed yet (PGRST202): nothing to move.
    if ((error as { code?: string }).code === "PGRST202") return { moved: 0, failures: [] };
    throw new Error(`declutter_item_photos_to_move failed: ${error.message}`);
  }
  let moved = 0;
  const failures: string[] = [];
  for (const row of (data ?? []) as DeclutterPhotoMove[]) {
    if (!BUCKETS.has(row.from_bucket) || !BUCKETS.has(row.to_bucket) || row.from_bucket === row.to_bucket) continue;
    const move = () => admin.storage.from(row.from_bucket).move(row.storage_path, row.storage_path, { destinationBucket: row.to_bucket });
    let res = await move();
    if (res.error) {
      // The list names the copy in the WRONG bucket, so one already at the destination is a stray: remove it and move
      // the listed one once more.
      const stray = await admin.storage.from(row.to_bucket).remove([row.storage_path]);
      if (!stray.error) res = await move();
    }
    if (res.error) failures.push(`${row.storage_path}: ${res.error.message}`.slice(0, 200));
    else moved++;
  }
  return { moved, failures };
}
