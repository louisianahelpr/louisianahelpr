// DEC-579 (migration 20261213074134_dec579_declutter_removed_listing_photos_held): a taken-down Declutter listing's
// photos move out of the PUBLIC job-photos bucket into the PRIVATE declutter-photos-held bucket at the same path, and
// back if the listing ever leaves 'removed'. declutter_item_photos_to_move lists every object in the wrong bucket right
// now (stateless), so a failed move is simply listed again on the next cron run. Run by declutter-money in its own
// try. The same mover as Q1957's shop photos (shopPhotoHolds.ts).

/**
 * The part of the service-role client the mover uses. Structural and dependency-free (no npm: import), so the app's
 * type check and vitest can load this module (src/test/decOrders1213/dec579MoverKeepsOnlyCopy.test.ts), as
 * purgeBuckets.ts does; declutter-money passes its real client.
 */
export interface PhotoMoverClient {
  // deno-lint-ignore no-explicit-any
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: { message: string; code?: string } | null }>;
  // deno-lint-ignore no-explicit-any
  storage: { from(bucket: string): any };
}

interface DeclutterPhotoMove { storage_path: string; from_bucket: string; to_bucket: string }

const BUCKETS = new Set(["job-photos", "declutter-photos-held"]);

/** Whether the object is in that bucket right now. A failed or unclear answer is "no", so nothing is removed on a guess. */
async function sourceStillThere(admin: PhotoMoverClient, bucket: string, path: string): Promise<boolean> {
  const cut = path.lastIndexOf("/");
  const dir = cut >= 0 ? path.slice(0, cut) : "";
  const name = cut >= 0 ? path.slice(cut + 1) : path;
  const { data, error } = await admin.storage.from(bucket).list(dir, { search: name, limit: 100 });
  if (error) return false;
  return (data ?? []).some((f: { name?: string }) => f.name === name);
}

/** Moves each listed object; returns how many moved and the failures (path: message), never throws on one failure. */
export async function moveDeclutterPhotoHolds(admin: PhotoMoverClient, limit = 200): Promise<{ moved: number; failures: string[] }> {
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
      // the listed one once more. lh-authz-rls review (PR #5291): ONLY once the listed source is confirmed still there.
      // A move can fail because another run (a manual dispatch overlapping the cron) already moved it; then the copy at
      // the destination is the ONLY one, and removing it would delete a live listing's photo for good.
      if (await sourceStillThere(admin, row.from_bucket, row.storage_path)) {
        const stray = await admin.storage.from(row.to_bucket).remove([row.storage_path]);
        if (!stray.error) res = await move();
      }
    }
    if (res.error) failures.push(`${row.storage_path}: ${res.error.message}`.slice(0, 200));
    else moved++;
  }
  return { moved, failures };
}
