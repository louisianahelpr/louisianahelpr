/**
 * Scope video (the optional clip on a job post): what the client accepts
 * before the job is posted.
 *
 * The video uploads AFTER the job row exists, and a failed upload is
 * non-fatal (the job posts without it), so a file the bucket would refuse
 * must be refused here, at selection, where the person can still pick
 * another. Size and type restate the `job-photos` bucket's own
 * `file_size_limit` / `allowed_mime_types`
 * (20260915055517_storage_bucket_limits.sql; src/test/uploadCapsWithinBucketLimit.test.ts
 * keeps the size at or under the bucket's). The 30-second limit is the one
 * the picker's own label promises.
 */

export const SCOPE_VIDEO_BUCKET = "job-photos";

/** The bucket's file_size_limit (50 MB). */
export const SCOPE_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

/** The bucket's video MIME types. */
const SCOPE_VIDEO_TYPES: readonly string[] = ["video/mp4", "video/quicktime", "video/webm"];

/** The picker label says "30s Max"; half a second of slack for container rounding. */
export const SCOPE_VIDEO_MAX_SECONDS = 30;
const DURATION_SLACK_SECONDS = 0.5;

/** Why a picked file cannot be the scope video, or null when size and type are fine. */
export function scopeVideoFileProblem(file: { type: string; size: number }): string | null {
  if (!SCOPE_VIDEO_TYPES.includes(file.type)) {
    return "That video format isn’t supported. Use an MP4, MOV or WebM clip.";
  }
  if (file.size > SCOPE_VIDEO_MAX_BYTES) {
    return "That video is too large (max 50 MB). Try a shorter clip.";
  }
  return null;
}

/** Why a clip of this length cannot be the scope video, or null. An unknown length is allowed (the bucket's size cap still bounds it). */
export function scopeVideoDurationProblem(seconds: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  if (seconds > SCOPE_VIDEO_MAX_SECONDS + DURATION_SLACK_SECONDS) {
    return `That video is ${Math.round(seconds)}s long. Pick a clip of ${SCOPE_VIDEO_MAX_SECONDS} seconds or less.`;
  }
  return null;
}

export const SCOPE_VIDEO_UNREADABLE = "We couldn’t read that video. Try another clip.";

/**
 * The clip without the place it was filmed (SEC-03), or null when it is not a video this can read. job-photos is
 * public, so the tags come off before the clip leaves the phone; the server checks every stored video too
 * (supabase/functions/photo-clean), for an older app. The picture and sound are not touched.
 */
export async function withoutPlace(file: File): Promise<File | null> {
  // Loaded only when someone picks a video.
  const { TagBlanker } = await import("../../supabase/functions/_shared/photoMetadata");
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const blanker = new TagBlanker();
    blanker.push(bytes); // empties the tags in `bytes` itself
    if (!blanker.end()) return null;
    blanker.cut(bytes); // and any track that is not picture or sound
    return blanker.changed ? new File([bytes], file.name, { type: file.type, lastModified: file.lastModified }) : file;
  } catch (err) {
    // The phone could not hand the clip over (deleted, or still in the cloud): the person is asked for another.
    console.warn("[scope video] could not be read", err);
    return null;
  }
}

/**
 * The clip's length in seconds, read from its metadata, or null when the
 * browser cannot read it within `timeoutMs` (an unreadable container is not
 * a reason to refuse the clip).
 */
export function readVideoDuration(file: Blob, timeoutMs = 5000): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") {
      resolve(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    video.preload = "metadata";
    video.onloadedmetadata = () => finish(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => finish(null);
    video.src = url;
  });
}

/**
 * The URL a <video> may play for a job's scope video, or null (A2-B6). The
 * stored value is the job-photos bucket's public https URL; on the post-job
 * Review step it is the picked file's blob: preview. Anything else (an empty
 * value, an unparseable string, another scheme) plays nothing.
 */
export function safeScopeVideoUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "blob:" ? url : null;
  } catch {
    // Not a parseable URL, so not one to play; the null IS the handling.
    return null;
  }
}
