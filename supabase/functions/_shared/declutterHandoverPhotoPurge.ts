// DEC-176 (migration 20261215194308_dec176_declutter_handover_photo_purge): the PRIVATE declutter-handover bucket
// (porch photos of a seller's home, pickup, return, problem and order-chat photos) is cleaned up on a schedule.
// declutter_handover_photos_due lists, statelessly, every object that may go now: one no row names after 24 hours,
// and the photos of a sale settled 90+ days ago with nothing still open on it. This removes them through the Storage
// API, re-asking for each batch right before the remove so a path attached since the first read is kept. A failed
// remove is simply listed again on the next run. Run by the declutter-photo-purge cron (service-role run only).

/**
 * The part of the service-role client the purge uses. Structural and dependency-free (no npm: import), so the app's
 * type check and vitest can load this module; declutter-photo-purge passes its real client.
 */
export interface HandoverPurgeClient {
  // deno-lint-ignore no-explicit-any
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: { message: string; code?: string } | null }>;
  // deno-lint-ignore no-explicit-any
  storage: { from(bucket: string): any };
}

const HANDOVER_BUCKET = "declutter-handover";
const BATCH = 100;
type PurgeResult = { due: number; removed: number; failures: string[] };

/** Removes the due handover photos; returns how many were due and removed and the failures. Never throws on one failure. */
export async function purgeDeclutterHandoverPhotos(admin: HandoverPurgeClient, limit = 500): Promise<PurgeResult> {
  return purgeDueFiles(admin, HANDOVER_BUCKET, limit, (args) => admin.rpc("declutter_handover_photos_due", args), "declutter_handover_photos_due");
}

/**
 * SHO-422 (20261221210903_shops_permit_renewal_keeps_the_badge): permit copies a renewal left behind, that no permit
 * row names any more. They are a shop owner's personal papers in the private user-documents bucket.
 */
export async function purgeShopPermitFiles(admin: HandoverPurgeClient, limit = 500): Promise<PurgeResult> {
  return purgeDueFiles(admin, "user-documents", limit, (args) => admin.rpc("shops_permit_files_due", args), "shops_permit_files_due");
}

/** SHO-327: custom request photos 90 days after the request ended, and uploads that never finished (a day old). */
export async function purgeShopRequestPhotos(admin: HandoverPurgeClient, limit = 500): Promise<PurgeResult> {
  return purgeDueFiles(admin, "shop-request-photos", limit, (args) => admin.rpc("shop_request_photos_due", args), "shop_request_photos_due");
}

async function purgeDueFiles(
  admin: HandoverPurgeClient,
  bucket: string,
  limit: number,
  dueFiles: (args: Record<string, unknown>) => ReturnType<HandoverPurgeClient["rpc"]>,
  name: string,
): Promise<PurgeResult> {
  const { data, error } = await dueFiles({ p_limit: limit });
  if (error) {
    // Not deployed yet (PGRST202): nothing is due.
    if (error.code === "PGRST202") return { due: 0, removed: 0, failures: [] };
    throw new Error(`${name} failed: ${error.message}`);
  }
  const paths = ((data ?? []) as { storage_path: string }[]).map((r) => r.storage_path);
  let removed = 0;
  const failures: string[] = [];
  for (let i = 0; i < paths.length; i += BATCH) {
    const listed = paths.slice(i, i + BATCH);
    // Re-asked right before the remove: only the paths still due now. A failed re-check removes nothing.
    const again = await dueFiles({ p_limit: listed.length, p_paths: listed });
    if (again.error) {
      failures.push(`recheck failed: ${again.error.message}`.slice(0, 200));
      continue;
    }
    const batch = ((again.data ?? []) as { storage_path: string }[]).map((r) => r.storage_path);
    if (batch.length === 0) continue;
    const { error: rmError } = await admin.storage.from(bucket).remove(batch);
    if (rmError) {
      failures.push(`storage remove failed: ${String(rmError.message ?? rmError)}`.slice(0, 200));
      continue;
    }
    removed += batch.length;
  }
  return { due: paths.length, removed, failures };
}
