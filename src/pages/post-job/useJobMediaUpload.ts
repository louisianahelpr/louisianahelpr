import { IMMUTABLE_OBJECT_CACHE_CONTROL, MUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { compressImage } from "@/lib/imageCompression";
import { report } from "@/lib/errorLogger";
import { unwrapMutation } from "@/lib/mutationResult";
import { SCOPE_VIDEO_BUCKET, SCOPE_VIDEO_UNREADABLE, readVideoDuration, scopeVideoDurationProblem, scopeVideoFileProblem, withoutPlace } from "@/lib/scopeVideo";
import { storageExtFor } from "@/lib/storageExt";
import { heicToJpeg, isHeicFile } from "@/lib/heicToJpeg";

/**
 * useJobMediaUpload — owns the post-a-job photo + scope-video state and the
 * storage upload flow. Pure structural extraction from usePostJobForm: state,
 * handlers, and upload behavior are unchanged.
 *
 * The returned `uploadAndAttachPhotos` / `uploadAndAttachScopeVideo` are called
 * by the submit flow after the job row is inserted.
 */
/** FTU-0308: a failed scope video gets the same toast as failed photos, never silence. */
export const VIDEO_DIDNT_ATTACH = "Your job posted, but the video didn’t attach. You can add it from the job page.";

/** The photo types a job takes (a pick and a prefill alike). */
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/** How much of a kept post's media is not on this page. */
export interface LostMedia { photos: number; video: boolean }

/** A stored photo or clip as a File, or null when it can't be read (reported: the poster is told how many). */
async function fileFrom(url: string, fallbackType: string): Promise<File | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`kept media read answered HTTP ${res.status}`);
    const blob = await res.blob();
    return new File([blob], url.split("?")[0].split("/").pop() || "media", { type: blob.type || fallbackType });
  } catch (err) {
    report(err, { severity: "warning", tags: { source: "useJobMediaUpload.restore" } });
    return null;
  }
}

/** Takes media off a job the poster has not paid for yet. */
async function clearJobMedia(jobId: string, which: "photos" | "video"): Promise<void> {
  try {
    unwrapMutation(
      which === "photos"
        ? await supabase.from("jobs").update({ photos: [] }).eq("id", jobId).select("id")
        : await supabase.from("jobs").update({ scope_video_url: null }).eq("id", jobId).select("id"),
      { action: "update the photos on the job" },
    );
  } catch (err) {
    report(err, { tags: { source: "useJobMediaUpload.clearJobMedia" }, context: { job_id: jobId } });
    toast.error("A photo or video you removed is still on the job. You can remove it from the job page.");
  }
}

export function useJobMediaUpload() {
  // Image upload state
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  // The photos as of the latest render, for a prefill that lands after awaits
  // (its closure's imageFiles would be stale and drop photos picked meanwhile).
  const imageFilesRef = useRef(imageFiles);
  imageFilesRef.current = imageFiles;

  // Scope video — optional 30s clip attached to the job.
  // Stored as a blob URL locally for preview; uploaded to storage on submit.
  const [scopeVideoFile, setScopeVideoFile] = useState<File | null>(null);
  const [scopeVideoPreviewUrl, setScopeVideoPreviewUrl] = useState<string | null>(null);
  const scopeVideoRef = useRef(scopeVideoFile);
  scopeVideoRef.current = scopeVideoFile;

  /**
   * JPO-05: goes up whenever the POSTER changes the photos or the video (a pick, a removal, a new order). The submit
   * remembers the number whose media its job already carries, so a photo added after a payment that did not go through
   * is uploaded before the next try, and an untouched set is not uploaded twice.
   */
  const [mediaRev, setMediaRev] = useState(0);
  const mediaRevRef = useRef(0);
  const mediaChanged = () => { mediaRevRef.current += 1; setMediaRev(mediaRevRef.current); };
  /** Photos or a video of the kept post that this page could not bring back, said on the form and on Review. */
  const [lostMedia, setLostMedia] = useState<LostMedia | null>(null);

  // A clip the bucket would refuse is refused here, with the reason: the upload
  // runs after the job posts and is non-fatal, so a refusal there is silent.
  const handleVideoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    const problem =
      scopeVideoFileProblem(file) ?? scopeVideoDurationProblem(await readVideoDuration(file));
    // SEC-03: the clip loses the place it was filmed before it leaves the phone.
    const clip = problem ? null : await withoutPlace(file);
    if (!clip) {
      toast.error(problem ?? SCOPE_VIDEO_UNREADABLE);
      input.value = "";
      return;
    }
    const url = URL.createObjectURL(clip);
    setScopeVideoFile(clip);
    setScopeVideoPreviewUrl(url);
    mediaChanged();
    setLostMedia((l) => (l && l.photos > 0 ? { ...l, video: false } : null));
  };

  const clearVideo = () => {
    if (scopeVideoFile) mediaChanged();
    setScopeVideoFile(null);
    setScopeVideoPreviewUrl(null);
  };
  /** Every photo and the scope video gone: a template starts a new job (owner, 2026-10-21). */
  const clearMedia = () => {
    setImageFiles([]);
    setImagePreviews([]);
    setUploadProgressByIndex({});
    clearVideo();
    mediaChanged();
    setLostMedia(null);
  };
  // Per-image progress 0..1 keyed by current index in `imageFiles`.
  // Combined view of compression progress (selection time) and upload
  // progress (submit time) — only one phase runs at any given moment.
  const [uploadProgressByIndex, setUploadProgressByIndex] = useState<Record<number, number>>({});

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    // JOB-081: an iPhone HEIC picked on a Mac or Android is turned into a JPEG first (the helper proof photos use;
    // it also catches a .heic with an empty type). Refused only when this browser can't open it.
    const readied = await Promise.all(files.map((f) => (isHeicFile(f) ? heicToJpeg(f) : Promise.resolve(f))));
    const opened = readied.filter((f): f is File => f !== null);
    if (opened.length !== readied.length) {
      toast.error("This browser couldn’t open that HEIC photo. Save it as a JPG and try again.");
    }
    // Strict MIME allowlist — keeps the broader `image/*` check honest
    // (a maliciously crafted SVG/AVIF could still be image/*) and gives
    // a precise toast for rejected files.
    const allowed = opened.filter((file) => allowedImageTypes.has(file.type));

    if (allowed.length !== opened.length) {
      toast.error("Only JPG, PNG, WEBP, and GIF images are allowed.");
    }

    // JOB-081: over the cap, add what fits rather than none of them.
    const room = Math.max(0, 5 - imageFiles.length);
    const safeFiles = allowed.slice(0, room);
    if (allowed.length > room) {
      toast.error(room === 0 ? "A job can have up to 5 photos." : `Added ${room}. A job can have up to 5 photos.`);
    }
    if (safeFiles.length === 0) return;
    // Compress images before storing. The compressImage pipeline re-
    // encodes through a canvas, which also strips EXIF metadata (GPS,
    // device model, timestamps) — see src/lib/imageCompression.ts.
    // We feed per-image compression progress into the same map the
    // thumbnail progress bar reads from during upload, so the user gets
    // a visible "working on it" signal during the canvas re-encode too.
    const baseIndex = imageFiles.length;
    setUploadProgressByIndex((prev) => {
      const next = { ...prev };
      safeFiles.forEach((_, i) => { next[baseIndex + i] = 0; });
      return next;
    });
    const compressed = await Promise.all(
      safeFiles.map((f, i) =>
        compressImage(f, 1920, 0.8, (p) => {
          setUploadProgressByIndex((prev) => ({ ...prev, [baseIndex + i]: p }));
        }),
      ),
    );
    // Clear the synthetic compression progress entries once compression
    // is done. They get refilled at upload time with real progress.
    setUploadProgressByIndex((prev) => {
      const next = { ...prev };
      safeFiles.forEach((_, i) => { delete next[baseIndex + i]; });
      return next;
    });
    const newFiles = [...imageFiles, ...compressed].slice(0, 5);
    mediaChanged();
    setLostMedia((l) => (l?.video ? { photos: 0, video: true } : null));
    setImageFiles(newFiles);
    const previews = newFiles.map((f) => URL.createObjectURL(f));
    setImagePreviews(previews);

  };

  /**
   * Photos handed over by a prefill (a Declutter haul-away copies the listing's
   * photos onto the job). Same type allowlist and 5-photo cap as a pick; the
   * listing photos were already cleaned (EXIF stripped) when they were listed.
   */
  const addPrefillImages = (files: File[]) => {
    const safe = files.filter((f) => allowedImageTypes.has(f.type));
    if (safe.length === 0) return;
    const next = [...imageFilesRef.current, ...safe].slice(0, 5);
    imageFilesRef.current = next;
    mediaChanged();
    setImageFiles(next);
    setImagePreviews(next.map((f) => URL.createObjectURL(f)));
  };

  // The media of a kept post on its way back. The submit waits for it, so a quick tap never posts without the photos.
  const restoring = useRef<Promise<unknown>>(Promise.resolve());
  /**
   * JPO-04: a kept post's photos and video come back into the form as files, so an edited post carries them too. Not a
   * change by the poster (mediaRev stays): the job they are on already has them. What can't be read is said, never lost
   * in silence.
   */
  const restoreMedia = (kept: { photos: string[]; video: string | null }) => {
    const asked = mediaRevRef.current;
    const work = (async () => {
      const [photos, video] = await Promise.all([
        Promise.all(kept.photos.slice(0, 5).map((url) => fileFrom(url, "image/jpeg"))),
        kept.video ? fileFrom(kept.video, "video/mp4") : Promise.resolve(null),
      ]);
      // The poster already picked something else: theirs stands.
      if (mediaRevRef.current !== asked) return;
      const files = photos.filter((f): f is File => !!f);
      if (files.length > 0) {
        imageFilesRef.current = files;
        setImageFiles(files);
        setImagePreviews(files.map((f) => URL.createObjectURL(f)));
      }
      if (video) {
        scopeVideoRef.current = video;
        setScopeVideoFile(video);
        setScopeVideoPreviewUrl(URL.createObjectURL(video));
      }
      const gone = { photos: kept.photos.slice(0, 5).length - files.length, video: !!kept.video && !video };
      setLostMedia(gone.photos > 0 || gone.video ? gone : null);
    })();
    restoring.current = work;
    return work;
  };

  const removeImage = (index: number) => {
    const newFiles = imageFiles.filter((_, i) => i !== index);
    mediaChanged();
    setImageFiles(newFiles);
    setImagePreviews(newFiles.map((f) => URL.createObjectURL(f)));
    setUploadProgressByIndex({});
  };

  /**
   * Reorder photos locally (pre-submit only). `nextOrder` is the new
   * sequence of old indices — e.g. moving photo 2 to position 0 yields
   * `[2, 0, 1]`. Persisted into Supabase Storage in that order at submit.
   */
  const reorderImages = (nextOrder: number[]) => {
    if (nextOrder.length !== imageFiles.length) return;
    const reordered = nextOrder.map((i) => imageFiles[i]);
    mediaChanged();
    setImageFiles(reordered);
    // The same addresses in the new order: a new one made each photo a new tile, and the button in use lost focus.
    setImagePreviews((prev) => nextOrder.map((i) => prev[i]));
    // Reset the progress map — the index→progress mapping is now stale.
    setUploadProgressByIndex({});
  };

  // Tracks upload progress so the submit button can show "Uploading 2/3"
  // instead of an opaque spinner. Set back to null after upload completes.
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);

  const uploadImages = async (jobId: string): Promise<string[]> => {
    const urls: string[] = [];
    // The ref, not this render's list: a submit that waited for the kept photos still holds the list from before them.
    const imageFiles = imageFilesRef.current;
    const total = imageFiles.length;
    if (total === 0) return urls;
    setUploadProgress({ done: 0, total });
    // Seed each photo's progress to 0 so the bars render immediately at
    // the start of upload, instead of jumping from absent → 100%.
    setUploadProgressByIndex(() => {
      const next: Record<number, number> = {};
      for (let i = 0; i < total; i++) next[i] = 0;
      return next;
    });
    for (let i = 0; i < imageFiles.length; i++) {
      const file = imageFiles[i];
      // Extension from the file's MIME type, never its name
      // (docs/OPEN.md LIVE DEFECT #5). compressImage always re-encodes to
      // image/jpeg, so "jpg" is also the expected steady-state value, not
      // just a fallback.
      const ext = storageExtFor(file, "jpg");
      const path = `${jobId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      // Supabase storage.upload doesn't expose a fetch-level progress
      // callback, so we report a coarse 0 → 1 transition per file. It's
      // enough for the per-image bar to visibly advance and the user to
      // see which image is currently in flight.
      const { error } = await supabase.storage.from("job-photos").upload(path, file, { cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
      if (error) {
        report(error, { tags: { source: "PostJob.uploadImage" } });
      } else {
        const { data: urlData } = supabase.storage.from("job-photos").getPublicUrl(path);
        urls.push(urlData.publicUrl);
      }
      setUploadProgress({ done: i + 1, total });
      setUploadProgressByIndex((prev) => ({ ...prev, [i]: 1 }));
    }
    setUploadProgress(null);
    return urls;
  };

  /**
   * Uploads the selected photos to storage and, if any landed, patches
   * the job row's `photos` column. No-op when there are no images.
   * Toggles the `uploading` flag around the work.
   * JOB-075: the scope video is uploadAndAttachScopeVideo's alone (it used to upload here too, then again there).
   */
  const uploadAndAttachPhotos = async (jobId: string, replace = false): Promise<number> => {
    const imageFiles = imageFilesRef.current;
    if (imageFiles.length === 0) {
      // JPO-05: every photo was taken off since the last try, so the job drops them too.
      if (replace) await clearJobMedia(jobId, "photos");
      return 0;
    }
    setUploading(true);
    const photoUrls = await uploadImages(jobId);
    // JOB-056: how many picked photos did not end up on the job (storage refusals included), for /payment-success.
    let missing = imageFiles.length - photoUrls.length;
    if (photoUrls.length > 0) {
      try {
        unwrapMutation(
          await supabase.from("jobs").update({ photos: photoUrls }).eq("id", jobId).select("id"),
          { action: "attach these photos to the job" },
        );
      } catch (photoErr) {
        report(photoErr as Error, { tags: { source: "useJobMediaUpload.attachPhotos" } });
        toast.error("Your job posted, but the photos didn’t attach. You can add them from the job page.");
        missing = imageFiles.length;
      }
    }
    setUploading(false);
    return missing;
  };

  /**
   * Uploads the scope video (if selected) to the job-photos bucket and
   * patches the job row's scope_video_url column. No-op if no video.
   * PGRST202-safe: if the column doesn't exist yet the update silently fails.
   */
  const uploadAndAttachScopeVideo = async (jobId: string, replace = false) => {
    const scopeVideoFile = scopeVideoRef.current;
    if (!scopeVideoFile) {
      if (replace) await clearJobMedia(jobId, "video");
      return;
    }
    setUploading(true);
    try {
      await attachScopeVideo(jobId, scopeVideoFile);
    } finally {
      setUploading(false);
    }
  };

  const attachScopeVideo = async (jobId: string, scopeVideoFile: File) => {
    // Extension from the file's MIME type, never its name (docs/OPEN.md
    // LIVE DEFECT #5).
    const ext = storageExtFor(scopeVideoFile, "mp4");
    const path = `${jobId}/scope-video.${ext}`;
    const { error: upErr } = await supabase.storage
      .from(SCOPE_VIDEO_BUCKET)
      .upload(path, scopeVideoFile, { upsert: true, cacheControl: MUTABLE_OBJECT_CACHE_CONTROL });
    if (upErr) {
      // Non-fatal (the video is a nice-to-have), but reported.
      report(upErr, { tags: { source: "PostJob.uploadScopeVideo" }, context: { jobId } });
      // FTU-0308: a failed video tells the poster, like photos do.
      toast.error(VIDEO_DIDNT_ATTACH);
      return;
    }
    const { data } = supabase.storage.from(SCOPE_VIDEO_BUCKET).getPublicUrl(path);
    if (!data?.publicUrl) return;
    // Non-fatal — the column may not exist on prod yet — but BOTH failures are
    // now surfaced. The intent of the old comment was right and its code was
    // backwards: `const { data: rows } = …` followed by
    // `rows && rows.length === 0` reports only the zero-row case, and on a real
    // failure supabase-js returns `{ data: null, error }`, so `rows` is null,
    // the condition is false, and the error it meant to "ignore" was ignored so
    // thoroughly it never even reached the log it was supposed to be visible in.
    const { data: rows, error: attachErr } = await supabase
      .from("jobs")
      .update({ scope_video_url: data.publicUrl })
      .eq("id", jobId)
      .select("id");
    if (attachErr) {
      report(attachErr, {
        tags: { source: "PostJob.uploadAndAttachScopeVideo" },
        context: { jobId, failure: "write_failed" },
      });
      toast.error(VIDEO_DIDNT_ATTACH);
    } else if ((rows ?? []).length === 0) {
      report(new Error("scope video attach affected 0 rows"), {
        tags: { source: "PostJob.uploadAndAttachScopeVideo" },
        context: { jobId, failure: "zero_rows" },
      });
    }
  };

  return {
    mediaRev,
    lostMedia,
    setLostMedia,
    restoreMedia,
    mediaReady: () => restoring.current,
    imageFiles,
    imagePreviews,
    uploading,
    uploadProgress,
    uploadProgressByIndex,
    scopeVideoFile,
    scopeVideoPreviewUrl,
    handleVideoSelect,
    clearVideo,
    clearMedia,
    handleImageSelect,
    addPrefillImages,
    removeImage,
    reorderImages,
    uploadAndAttachPhotos,
    uploadAndAttachScopeVideo,
  };
}
