import { createClient } from "npm:@supabase/supabase-js@2";
import { serve } from "../_shared/buildStamp.ts";
import { boundedFetch } from "../_shared/boundedFetch.ts";
import { verifyCronSecret } from "../_shared/cron-auth.ts";
import { cronError, cronResult, defectTracker } from "../_shared/cron-result.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { cleanStoredPhoto } from "../_shared/cleanStoredPhoto.ts";

// Takes the location out of every photo and video that reached storage by any other way than photo-upload (SEC-03).
//
// A trigger on storage.objects (20261226…_photos_lose_their_location) queues EVERY image and video written to storage,
// whoever wrote it, and calls this at once; a cron every 10 minutes catches a call that was lost. Until a file is
// checked here, a private bucket shows it to nobody but the person who added it (a restrictive storage policy reads the
// same queue). A file with nothing to take out is only read, never written.
//
// Caller: the database (service-role Bearer) only.

const FN = "photo-clean";
/** One file is claimed at a time: a run that dies leaves only the file it was on to wait, not others with it. */
const CLAIM = 1;
/** After this many tries photo_clean_due has told ops; the file is still tried every hour, without telling again. */
const TOLD_AFTER = 5;
const RUN_MS = 60_000;
/**
 * The only GETs here are the files. boundedFetch's own 6 seconds would cover the whole body, and a video read again
 * while it is written back goes no faster than the write.
 */
const DOWNLOAD_MS = 90_000;

interface Due {
  bucket_id: string;
  name: string;
  version: string | null;
  mimetype: string | null;
  cache_control: string | null;
  /** Which try this is. */
  attempts: number;
}

serve(async (req) => {
  const refused = verifyCronSecret(req);
  if (refused) return refused;
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
      { auth: { persistSession: false }, global: { fetch: boundedFetch({ attemptMs: DOWNLOAD_MS, readAttempts: 1 }) } },
    );
    const defects = defectTracker();
    const counts = { due: 0, cleaned: 0, already_clean: 0, gone: 0, still_waiting: 0 };
    const until = Date.now() + RUN_MS;
    while (Date.now() < until) {
      const { data, error } = await admin.rpc("photo_clean_due", { p_limit: CLAIM });
      // An unreadable queue is a failed run, never "nothing due".
      if (error) return cronError(FN, `queue read failed: ${error.message}`);
      const due = (data ?? []) as Due[];
      if (due.length === 0) break;
      counts.due += due.length;
      for (const f of due) {
        const failed = (why: string) => {
          if (f.attempts <= TOLD_AFTER) return defects.record(`${f.bucket_id}: ${why}`);
          counts.still_waiting++;
          console.error(`[${FN}] try ${f.attempts} failed:`, f.bucket_id, why);
        };
        try {
          const bucket = admin.storage.from(f.bucket_id);
          const key = { p_bucket: f.bucket_id, p_name: f.name, p_version: f.version };
          const result = await cleanStoredPhoto(
            bucket,
            { path: f.name, contentType: f.mimetype ?? "image/jpeg", cacheControl: f.cache_control },
            async () => {
              const still = await admin.rpc("photo_clean_still_due", key);
              if (still.error) throw new Error(`re-check failed: ${still.error.message}`);
              return still.data === true;
            },
          );
          if (result.outcome === "unreadable" || result.outcome === "too_big") {
            // Left queued (and hidden in a private bucket): nobody can say it is safe. Told to ops by photo_clean_due.
            failed(result.outcome === "too_big" ? "a photo too big to clean" : "a file that is not a readable photo or video");
            continue;
          }
          const done = await admin.rpc("photo_clean_done", { ...key, p_rewritten: result.outcome === "cleaned" });
          if (done.error) throw new Error(`not marked done: ${done.error.message}`);
          // The member deleted it between the read and the write, and the write brought it back: take it away again.
          if (done.data === "deleted_meanwhile") {
            const rm = await bucket.remove([f.name]);
            if (rm.error) throw new Error(`deleted photo came back and was not removed: ${rm.error.message}`);
            counts.gone++;
          } else counts[result.outcome]++;
        } catch (e) {
          // Stays queued: handed out again after 5 minutes, and from the sixth try on every hour.
          failed(caughtMessage(e));
        }
      }
    }
    return cronResult(FN, counts, defects.defects);
  } catch (e) {
    // Not silent: the watcher reads this answer, and every claimed file is handed out again.
    return cronError(FN, caughtMessage(e));
  }
});
