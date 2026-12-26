// Re-saves one stored file without its location and other hidden tags, at the same path (SEC-03).
//
// Shared by photo-clean (every file that reached storage without going through photo-upload), and by the confirm step
// of shop-request-photos and shop-digital, whose files arrive through a one-time upload link and are shown to nobody
// until that step passes. The picture is copied, never re-encoded (photoMetadata.ts).
//
// An edge function has 256 MB for everything. A photo is read whole, up to PHOTO_MAX_BYTES. A video (job-photos takes
// 50 MB) never is: it is read a piece at a time, to see whether it names a place (twice, when part of it is used by no picture
// or sound), and only if it does it is read again and written back as it is read. Measured on a 49 MB video, local Deno 2026-12-26: read whole, the process
// peaked at 410 MB; this way at 128 MB, five videos in a row included. A 20 MB photo: 186 MB.
import { cleanMedia, type Cut, TagBlanker } from "./photoMetadata.ts";

/** Biggest photo read into memory. Every bucket takes less but shop-digital, which refuses a bigger one up front. */
export const PHOTO_MAX_BYTES = 20 * 1024 * 1024;

type Bytes = ReadableStream<Uint8Array>;
type Answer<T> = { data: T | null; error: { message: string } | null };
interface BucketClient {
  download(path: string): PromiseLike<Answer<Blob>> & { asStream(): PromiseLike<Answer<Bytes>> };
  upload(
    path: string,
    body: Uint8Array | Bytes,
    opts: { contentType: string; upsert: boolean; cacheControl: string; duplex?: string },
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export type StoredCleanResult =
  /** Nothing in it could tell where it was taken; nothing was written. */
  | { outcome: "already_clean"; size: number }
  /** Written back without its tags. */
  | { outcome: "cleaned"; size: number }
  | { outcome: "gone" }
  /** Not a photo or video this can read, so it cannot say the file is safe. */
  | { outcome: "unreadable" }
  /** A photo over PHOTO_MAX_BYTES: nobody looked inside. */
  | { outcome: "too_big" };

/** Storage keeps "max-age=31536000"; the upload option takes the seconds alone. */
export const cacheSeconds = (stored: unknown): string => /max-age=(\d+)/.exec(String(stored ?? ""))?.[1] ?? "3600";

/** What a download answered, or null when the file is not there. Throws when storage itself failed. */
function found<T>({ data, error }: Answer<T>): T | null {
  if (data && !error) return data;
  if (/not found/i.test(error?.message ?? "")) return null;
  throw new Error(`download failed: ${error?.message ?? "no file"}`);
}

/** Reads a video through once. `kind` is not "video" when it is something else under a video's name. */
async function scanVideo(video: Bytes) {
  const blanker = new TagBlanker();
  let size = 0;
  const reader = video.getReader();
  while (!blanker.bad) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    blanker.push(value);
  }
  // Not a video: the rest of the download is not wanted. (Nothing to stop when it was read to its end.)
  if (blanker.bad) await reader.cancel();
  return { size, kind: blanker.kind, readable: blanker.end() !== null, namesPlace: blanker.namesPlace, cuts: blanker.cuts };
}

const CHANGED = "the video changed while it was being cleaned";
const sameCuts = (a: Cut[], b: Cut[]) => a.length === b.length && a.every((c, i) => c.from === b[i].from && c.to === b[i].to);

/**
 * Whether anything is in the stretches no picture or sound uses. The first read cannot say: where they are is often known
 * only at the end of the file. Read once more, and only as far as the first thing found.
 */
async function hasLeftover(video: Bytes, size: number, cuts: Cut[]): Promise<boolean> {
  const blanker = new TagBlanker(false, cuts);
  let seen = 0;
  const reader = video.getReader();
  while (!blanker.leftover) {
    const { done, value } = await reader.read();
    if (done) break;
    seen += value.length;
    blanker.push(value);
  }
  if (blanker.leftover) await reader.cancel();
  else if (!blanker.end() || seen !== size || !sameCuts(blanker.cuts, cuts)) throw new Error(CHANGED);
  return blanker.leftover;
}

/** The video with its tags, and the tracks the first read found, emptied as it goes past. An error here stops the upload, so half a file is never kept. */
function withoutTags(video: Bytes, size: number, cuts: Cut[]): Bytes {
  const blanker = new TagBlanker(false, cuts);
  let seen = 0;
  return video.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(piece, out) {
      seen += piece.length;
      out.enqueue(blanker.push(piece));
    },
    flush(out) {
      const rest = blanker.end();
      if (!rest || seen !== size || !sameCuts(blanker.cuts, cuts)) throw new Error(CHANGED);
      out.enqueue(rest);
    },
  }));
}

/** Throws when storage itself failed, so a caller never reads a failure as "clean". */
export async function cleanStoredPhoto(
  bucket: BucketClient,
  file: { path: string; contentType: string; cacheControl?: string | null },
  /** Asked right before writing: false when the file was replaced or deleted meanwhile. */
  stillThere: () => Promise<boolean> = () => Promise.resolve(true),
): Promise<StoredCleanResult> {
  const save = async (body: Uint8Array | Bytes) => {
    const up = await bucket.upload(file.path, body, {
      contentType: file.contentType,
      upsert: true,
      cacheControl: cacheSeconds(file.cacheControl),
      ...(body instanceof ReadableStream && { duplex: "half" }),
    });
    if (up.error) throw new Error(`re-save failed: ${up.error.message}`);
  };

  if (file.contentType.startsWith("video/")) {
    const video = found(await bucket.download(file.path).asStream());
    if (!video) return { outcome: "gone" };
    const scan = await scanVideo(video);
    // A photo sent as a video is cleaned as the photo it is, below.
    if (scan.kind === "video" || scan.kind === "unknown" || scan.kind === null) {
      if (!scan.readable) return { outcome: "unreadable" };
      if (!scan.namesPlace) {
        const look = scan.cuts.length > 0 ? found(await bucket.download(file.path).asStream()) : null;
        if (scan.cuts.length > 0 && !look) return { outcome: "gone" };
        if (!look || !(await hasLeftover(look, scan.size, scan.cuts))) return { outcome: "already_clean", size: scan.size };
      }
      if (!(await stillThere())) return { outcome: "gone" };
      const again = found(await bucket.download(file.path).asStream());
      if (!again) return { outcome: "gone" };
      await save(withoutTags(again, scan.size, scan.cuts));
      return { outcome: "cleaned", size: scan.size };
    }
  }

  const photo = found(await bucket.download(file.path));
  if (!photo) return { outcome: "gone" };
  if (photo.size > PHOTO_MAX_BYTES) return { outcome: "too_big" };
  const cleaned = cleanMedia(new Uint8Array(await photo.arrayBuffer()));
  if (!cleaned.bytes) return { outcome: "unreadable" };
  if (!cleaned.namesPlace) return { outcome: "already_clean", size: photo.size };
  if (!(await stillThere())) return { outcome: "gone" };
  await save(cleaned.bytes);
  return { outcome: "cleaned", size: cleaned.bytes.length };
}
