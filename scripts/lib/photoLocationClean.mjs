/**
 * SEC-03: find the photos already in storage that still say where they were taken, and re-save them without it.
 * Pure logic with IO injected, so src/test/photoLocationClean.test.ts drives it with a storage that lives in memory.
 * The CLI is scripts/photo-location-clean.mjs.
 */
import { cleanMedia } from "../../supabase/functions/_shared/photoMetadata.ts";
import { safeRelPath, sha256 } from "./storageBackup.mjs";

/** @typedef {{ bucket: string, public: boolean, name: string, mimetype: string, cacheControl: string }} StoredFile */

const isMedia = (f) => /^(image|video)\//.test(f.mimetype) && !f.mimetype.startsWith("image/svg");

/** Reads every photo and video and says which name a place. Writes nothing. */
export async function scanFiles({ files, download, onProgress = () => {} }) {
  const byBucket = {};
  const found = [];
  const errors = [];
  let done = 0;
  for (const f of files) {
    const row = (byBucket[f.bucket] ??= { public: f.public, files: 0, checked: 0, withLocation: 0, unreadable: 0 });
    row.files++;
    if (isMedia(f)) {
      try {
        const cleaned = cleanMedia(await download(f));
        row.checked++;
        if (!cleaned.bytes) row.unreadable++;
        else if (cleaned.namesPlace) {
          row.withLocation++;
          found.push(f);
        }
      } catch (e) {
        errors.push(`${f.bucket}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    onProgress(++done, files.length);
  }
  return { byBucket, found, errors };
}

/**
 * Re-saves each found file in place. For each one, in this order, and stopping at the first thing that is not as
 * expected: the original is written to the backup and read back identical, storage is read again and still holds that
 * same file (a photo its member replaced meanwhile is left alone and counted), it is written over with the same type
 * and cache time, and what storage then serves is the cleaned file, byte for byte. What the PUBLIC address serves is a
 * separate question (a copy kept in front of storage): checkLinks.
 */
export async function cleanFiles({ found, download, backup, readBackup, upload, record }) {
  let cleaned = 0;
  let changed = 0;
  const errors = [];
  for (const f of found) {
    try {
      const original = await download(f);
      const out = cleanMedia(original);
      // Gone clean since the scan (photo-clean or a new upload got there first): nothing to do.
      if (!out.bytes || !out.namesPlace) continue;
      const rel = safeRelPath(f.bucket, f.name);
      await backup(rel, original);
      const kept = await readBackup(rel);
      if (!kept || sha256(kept) !== sha256(original)) throw new Error("the backup copy is not identical; the photo was not touched");
      if (sha256(await download(f)) !== sha256(original)) {
        changed++;
        continue;
      }
      await upload(f, out.bytes);
      const now = await download(f);
      if (sha256(now) !== sha256(out.bytes)) throw new Error("storage does not serve the cleaned file");
      await record({ bucket: f.bucket, public: f.public, name: f.name, before: sha256(original), after: sha256(out.bytes) });
      cleaned++;
    } catch (e) {
      errors.push(`${f.bucket}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { cleaned, changed, errors };
}

/**
 * What anyone with the link gets. `files` were re-saved, but a copy kept in front of the public address may still be the
 * old photo, for up to that file's cache time. Asks each public address as it is, no cache-busting, again and again until
 * every one serves a file that names no place or `tries` run out. A photo its member has since replaced or deleted is
 * fine; `gone` counts the ones no longer there.
 */
export async function checkLinks({ files, publicCopy, tries = 13, wait = () => new Promise((r) => setTimeout(r, 15_000)) }) {
  const errors = [];
  let gone = 0;
  let clean = 0;
  let old = files.filter((f) => f.public);
  for (let n = 1; old.length > 0; n++) {
    const still = [];
    for (const f of old) {
      try {
        const served = await publicCopy(f);
        const cleaned = served && cleanMedia(served);
        if (!served) gone++;
        else if (cleaned.bytes && !cleaned.namesPlace) clean++;
        else still.push(f);
      } catch (e) {
        errors.push(`${f.bucket}: public link not read: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    old = still;
    if (n >= tries) break;
    if (old.length > 0) await wait();
  }
  return { clean, gone, old: old.length, errors };
}
