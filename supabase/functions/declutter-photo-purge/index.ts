import { createClient } from "npm:@supabase/supabase-js@2";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { serve } from "../_shared/buildStamp.ts";
import { boundedFetch } from "../_shared/boundedFetch.ts";
import { verifyCronSecret } from "../_shared/cron-auth.ts";
import { cronError, cronResult, defectTracker } from "../_shared/cron-result.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { requireFeature } from "../_shared/featureSwitch.ts";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { purgeDeclutterHandoverPhotos, purgeShopPermitFiles, purgeShopRequestPhotos } from "../_shared/declutterHandoverPhotoPurge.ts";

// Declutter photo object purge (B63, migration 20261101054258).
//
// Every deleted declutter_item_photos row queues its storage path (AFTER DELETE trigger). A photo a Helpr uploaded
// for a "Have a Helpr list it" listing sits in the HELPR's folder, and storage RLS refuses the seller's own delete
// (silently: { data: [], error: null }), so without this the object stayed public by URL.
//
// Two callers, one rule (remove ONLY queued paths, through the Storage API, then tell the database):
//   - the cron (service-role Bearer): everyone's due paths, every 15 minutes;
//   - the app, right after the seller's change (their own JWT): ONLY that caller's own queued paths. The seller id
//     comes from the verified token, never from the body.
// A Storage refusal leaves the entries queued (claim re-handed out after 15 minutes) and is a defect (non-2xx).

const FN = "declutter-photo-purge";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
/** DECLUTTER_PHOTO_BUCKET (src/lib/declutter/api.ts): Declutter photos live in the public job-photos bucket. */
const BUCKET = "job-photos";
/** DEC-579 (20261213074134): a taken-down listing's photos sit at the same path in this PRIVATE bucket. */
const HELD_BUCKET = "declutter-photos-held";
/** Storage removes up to 1000 paths per call; stay well under. */
const BATCH = 100;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
      { auth: { persistSession: false }, global: { fetch: boundedFetch() } },
    );
    let seller: string | null = null;
    if (verifyCronSecret(req) !== null) {
      const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      if (!jwt) return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      const { data: auth, error: authError } = await getUserTwoStep(admin, jwt);
      if (authError || !auth?.user) return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      const unconfirmed = refuseUnconfirmedEmail(auth.user, corsHeaders);
      if (unconfirmed) return unconfirmed;
      const refused = await requireFeature(admin, "declutter", auth.user, corsHeaders);
      if (refused) return refused;
      seller = auth.user.id;
    }
    const defects = defectTracker();
    const { data, error } = await admin.rpc("declutter_photo_purge_due", { p_limit: 500, p_seller: seller });
    // An unreadable queue is a failed run, never "nothing due".
    if (error) return cronError(FN, `queue read failed: ${error.message}`, corsHeaders);
    const paths = ((data ?? []) as { storage_path: string }[]).map((r) => r.storage_path);

    let removed = 0;
    for (let i = 0; i < paths.length; i += BATCH) {
      const claimed = paths.slice(i, i + BATCH);
      // B67 (20261101062032): re-checked right before the remove, so a path attached again since the claim is never
      // removed. A failed re-check removes nothing (the claims are re-handed out after 15 minutes).
      const { data: still, error: recheckError } = await admin.rpc("declutter_photo_purge_recheck", { p_paths: claimed });
      if (recheckError) {
        defects.record(`purge_recheck failed: ${recheckError.message}`);
        continue;
      }
      const batch = ((still ?? []) as { storage_path: string }[]).map((r) => r.storage_path);
      if (batch.length === 0) continue;
      // A path already gone is not an error in Storage: an object the app or an account purge took first is done too.
      const { error: rmError } = await admin.storage.from(BUCKET).remove(batch);
      if (rmError) {
        defects.record(`storage remove failed: ${rmError.message}`);
        continue;
      }
      // DEC-579: a row deleted while its listing was taken down left its object in the held bucket; remove it there too.
      // A refusal keeps the entries queued (re-handed out after 15 minutes), as for the public bucket.
      const { error: heldError } = await admin.storage.from(HELD_BUCKET).remove(batch);
      if (heldError) {
        defects.record(`held storage remove failed: ${heldError.message}`);
        continue;
      }
      const { error: doneError } = await admin.rpc("declutter_photo_purge_done", { p_paths: batch });
      if (doneError) {
        defects.record(`purge_done failed: ${doneError.message}`);
        continue;
      }
      removed += batch.length;
    }
    // DEC-176 (20261215194308): on the cron's run only, the private declutter-handover bucket's due photos (orphans
    // after 24 hours, a settled sale's after 90 days) go too, in their own try so a failure never hides the above.
    const handover = { due: 0, removed: 0 };
    const permits = { due: 0, removed: 0 };
    const requestPhotos = { due: 0, removed: 0 };
    if (seller === null) {
      try {
        const out = await purgeDeclutterHandoverPhotos(admin);
        handover.due = out.due;
        handover.removed = out.removed;
        for (const f of out.failures) defects.record(`handover photos: ${f}`);
      } catch (e) {
        defects.record(`handover photos: ${caughtMessage(e)}`);
      }
      // SHO-422: the shop permit copies a renewal left behind go too, in their own try for the same reason.
      try {
        const out = await purgeShopPermitFiles(admin);
        permits.due = out.due;
        permits.removed = out.removed;
        for (const f of out.failures) defects.record(`shop permit files: ${f}`);
      } catch (e) {
        defects.record(`shop permit files: ${caughtMessage(e)}`);
      }
      // SHO-327: photos on custom requests that ended 90 days ago, in their own try for the same reason.
      try {
        const out = await purgeShopRequestPhotos(admin);
        requestPhotos.due = out.due;
        requestPhotos.removed = out.removed;
        for (const f of out.failures) defects.record(`shop request photos: ${f}`);
      } catch (e) {
        defects.record(`shop request photos: ${caughtMessage(e)}`);
      }
    }
    return cronResult(FN, { due: paths.length, removed, handover_due: handover.due, handover_removed: handover.removed, permit_files_due: permits.due, permit_files_removed: permits.removed, request_photos_due: requestPhotos.due, request_photos_removed: requestPhotos.removed }, defects.defects, corsHeaders);
  } catch (e) {
    return cronError(FN, caughtMessage(e), corsHeaders);
  }
});
