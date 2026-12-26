// digitalFileCheck — what a Shops digital download may be (owner 11-08: PDF, ZIP, PNG or JPG, at most 100 MB, never
// a program), decided from the file's own bytes. The extension and the browser's declared type are never trusted
// alone: shop-digital reads the uploaded object's first bytes (and, for a ZIP, its central directory) and refuses a
// file whose bytes do not match its extension. A Windows/Mac/Linux program (MZ, ELF, Mach-O) never matches any of the
// four signatures, and a ZIP whose entries include a program or script is refused by name.
// Pure functions only (no Deno, no network) so vitest can prove them: src/test/digitalFileCheck.test.ts.

export type DigitalExt = "pdf" | "zip" | "png" | "jpg";

export const DIGITAL_MAX_BYTES = 100 * 1024 * 1024;
/**
 * A PNG or JPG: shop-digital reads it whole to take out where it was taken (SEC-03), and this is what it has room for
 * (PHOTO_MAX_BYTES in cleanStoredPhoto.ts; src/test/shopsDigitalDownloads.test.ts keeps the two equal).
 */
export const DIGITAL_PICTURE_MAX_BYTES = 20 * 1024 * 1024;
export const DIGITAL_MAX_FILES = 5;

/** The extension a seller's file name maps to, or null when it is not one of the four. */
export function digitalExtFromName(name: string): DigitalExt | null {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(name.trim());
  if (!m) return null;
  const e = m[1].toLowerCase();
  if (e === "pdf" || e === "zip" || e === "png" || e === "jpg") return e;
  if (e === "jpeg") return "jpg";
  return null;
}

/** Why a file of this size is refused, or null. */
export function digitalSizeProblem(ext: DigitalExt, bytes: number): "file_too_big" | "picture_too_big" | null {
  if (!Number.isInteger(bytes) || bytes < 1 || bytes > DIGITAL_MAX_BYTES) return "file_too_big";
  return (ext === "png" || ext === "jpg") && bytes > DIGITAL_PICTURE_MAX_BYTES ? "picture_too_big" : null;
}

/** The download's saved name: no path parts, no control characters, at most 120 characters, ending in its ext. */
export function cleanDownloadName(name: string, ext: DigitalExt): string {
  // eslint-disable-next-line no-control-regex
  const base = name.replace(/[/\\\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
  if (!base) return `download.${ext}`;
  return base;
}

const SIGNATURES: Record<DigitalExt, ReadonlyArray<ReadonlyArray<number>>> = {
  // "%PDF-"
  pdf: [[0x25, 0x50, 0x44, 0x46, 0x2d]],
  // "PK\x03\x04" (a local file header) or "PK\x05\x06" (an empty archive)
  zip: [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06]],
  // "\x89PNG\r\n\x1a\n"
  png: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  // JPEG SOI + the next marker's 0xFF
  jpg: [[0xff, 0xd8, 0xff]],
};

/** The first bytes needed to decide (the longest signature). */
export const SNIFF_BYTES = 16;

/** True when the file's first bytes are the signature of its extension. */
export function bytesMatchExt(ext: DigitalExt, head: Uint8Array): boolean {
  return SIGNATURES[ext].some((sig) => head.length >= sig.length && sig.every((b, i) => head[i] === b));
}

export type PhotoKind = "png" | "jpg" | "webp";

/**
 * Q1956: what a shop photo really is, from its first bytes (shop-photo-check reads them; the uploaded mimetype is only what
 * the browser said). PNG and JPEG use the download signatures above; WebP is "RIFF" + 4 size bytes + "WEBP".
 */
export function imageKindFromBytes(head: Uint8Array): PhotoKind | null {
  if (bytesMatchExt("png", head)) return "png";
  if (bytesMatchExt("jpg", head)) return "jpg";
  const riff = [0x52, 0x49, 0x46, 0x46];
  const webp = [0x57, 0x45, 0x42, 0x50];
  if (head.length >= 12 && riff.every((b, i) => head[i] === b) && webp.every((b, i) => head[8 + i] === b)) return "webp";
  return null;
}

// Entry names a ZIP may not carry: programs, installers, scripts and disk images on Windows, Mac, Linux and Android.
const EXECUTABLE_EXT = new Set([
  "exe", "com", "scr", "msi", "msp", "bat", "cmd", "ps1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta", "cpl",
  "dll", "sys", "lnk", "reg", "jar", "app", "dmg", "pkg", "command", "sh", "bash", "zsh", "csh", "run", "bin",
  "elf", "so", "dylib", "apk", "ipa", "deb", "rpm", "appimage", "iso", "img", "vhd", "py", "pl", "rb", "php",
  // SHO-373: pages and links that run or open things, newer Windows installers, and macro Office files.
  "html", "htm", "xhtml", "svg", "msix", "msixbundle", "appx", "appxbundle", "url", "webloc", "desktop",
  "docm", "xlsm", "pptm", "dotm", "xltm",
  // SHO-373: a nested archive could hide any of the above, and its inside is never read, so it is refused too.
  "zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "xz", "cab", "zipx",
]);

/** The End Of Central Directory record, read from the archive's last bytes. */
export interface ZipDirectory {
  entries: number;
  cdSize: number;
  cdOffset: number;
}

/**
 * Finds the EOCD record (signature PK\x05\x06) in the archive's tail. `tail` is the last bytes of the file and
 * `fileSize` the whole size. Returns null when there is none, or when the archive is ZIP64 (0xFFFF/0xFFFFFFFF
 * markers) or its directory points outside the file: such a file is refused, never guessed at.
 */
export function findZipDirectory(tail: Uint8Array, fileSize: number): ZipDirectory | null {
  const tailStart = fileSize - tail.length;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) {
      const dv = new DataView(tail.buffer, tail.byteOffset + i, 22);
      const entries = dv.getUint16(10, true);
      const cdSize = dv.getUint32(12, true);
      const cdOffset = dv.getUint32(16, true);
      if (entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return null;
      if (cdOffset + cdSize > tailStart + i) return null;
      return { entries, cdSize, cdOffset };
    }
  }
  return null;
}

/** The ZIP central directory's largest size shop-digital reads (enough for tens of thousands of names). */
export const ZIP_DIRECTORY_MAX_BYTES = 4 * 1024 * 1024;

/** One central-directory entry: its name (raw bytes and decoded) and where its local header starts. */
export interface ZipCentralEntry {
  name: string;
  nameBytes: Uint8Array;
  localOffset: number;
}

const refusedName = (name: string): boolean => {
  const leaf = name.split(/[/\\]/).pop() ?? "";
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(leaf);
  return !!m && EXECUTABLE_EXT.has(m[1].toLowerCase());
};

/**
 * Reads the central directory's entries. Returns the first entry that is a program or script (by its extension, or a
 * nested archive name hiding one) as `{ bad }`, "unreadable" when the directory is malformed, or the entries.
 */
export function zipCentralEntries(cd: Uint8Array, expectedEntries: number): ZipCentralEntry[] | { bad: string } | "unreadable" {
  const dv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  let p = 0;
  const out: ZipCentralEntry[] = [];
  const dec = new TextDecoder("utf-8", { fatal: false });
  while (p + 46 <= cd.length) {
    if (dv.getUint32(p, true) !== 0x02014b50) return "unreadable";
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    if (p + 46 + nameLen > cd.length) return "unreadable";
    const nameBytes = cd.slice(p + 46, p + 46 + nameLen);
    const name = dec.decode(nameBytes);
    if (refusedName(name)) return { bad: name };
    out.push({ name, nameBytes, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (out.length !== expectedEntries) return "unreadable";
  return out;
}

/**
 * Reads the central directory's entry names. Returns the first entry that is a program or script (by its extension,
 * or a nested archive name hiding one), "unreadable" when the directory is malformed, or null when all entries are
 * fine.
 */
export function zipProgramEntry(cd: Uint8Array, expectedEntries: number): string | null {
  const r = zipCentralEntries(cd, expectedEntries);
  if (r === "unreadable") return r;
  return Array.isArray(r) ? null : r.bad;
}

/** The words when no entry name can be shown (the same as src/lib/shops/errors.ts zip_has_program). */
const ZIP_REFUSED_PLAIN =
  "That ZIP has a file we can't sell as a download inside: a program, web page, SVG or another ZIP. Take it out and upload the ZIP again.";
/** The longest file name the hint shows, the ellipsis included. */
const HINT_NAME_MAX = 60;

/**
 * SHO-373: the seller's words for a refused ZIP entry, naming the file to take out (its last path part, without
 * control or direction-changing characters, cut to HINT_NAME_MAX with its extension kept) and the kinds a ZIP can't
 * hold. With no name left to show, the plain words.
 */
export function zipRefusedEntryHint(entryName: string): string {
  const leaf = (entryName.split(/[/\\]/).pop() ?? "").replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  if (!leaf) return ZIP_REFUSED_PLAIN;
  let shown = leaf;
  if (leaf.length > HINT_NAME_MAX) {
    const ext = /\.[A-Za-z0-9]{1,10}$/.exec(leaf)?.[0] ?? "";
    shown = `${leaf.slice(0, HINT_NAME_MAX - 1 - ext.length)}…${ext}`;
  }
  return `That ZIP has "${shown}" inside. Downloads can't hold programs, web pages, SVG files or other ZIP files. Take it out and upload the ZIP again.`;
}

/**
 * SHO-373: one entry's LOCAL header, read at the offset the central directory gives (`header` = its first
 * 30 + name-length bytes). Many unzip tools name the extracted file from the local header, so a ZIP whose local header
 * says "setup.exe" while the central directory says "setup.pdf" would pass a check of the directory alone. Returns the
 * local name when it is a refused type, "unreadable" when the header is missing or its name differs from the central
 * one, or null when the two agree.
 */
function zipLocalHeaderProblem(header: Uint8Array, entry: ZipCentralEntry): string | null {
  if (header.length < 30) return "unreadable";
  const dv = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (dv.getUint32(0, true) !== 0x04034b50) return "unreadable";
  const nameLen = dv.getUint16(26, true);
  const local = header.subarray(30, 30 + nameLen);
  const localName = new TextDecoder("utf-8", { fatal: false }).decode(local);
  if (refusedName(localName)) return localName;
  if (nameLen !== entry.nameBytes.length || local.length !== nameLen || !local.every((b, i) => b === entry.nameBytes[i])) return "unreadable";
  return null;
}

/**
 * SHO-373: checks every entry's local header against its central-directory entry while the archive streams past once
 * (`chunks`, in order from byte 0), keeping only the header bytes: no second copy of a 100 MB file, one request.
 * Each header is read as 30 + the CENTRAL name's length bytes, so a local name of another length is a mismatch.
 * Returns what zipLocalHeaderProblem returns for the first bad entry, "unreadable" when a header lies outside
 * `before` (the central directory's offset) or the stream ends first, or null when all agree.
 */
export async function zipLocalHeadersProblem(
  entries: readonly ZipCentralEntry[],
  before: number,
  chunks: AsyncIterable<Uint8Array>,
): Promise<string | null> {
  const spans = entries
    .map((e) => ({ e, start: e.localOffset, end: e.localOffset + 30 + e.nameBytes.length }))
    .sort((a, b) => a.start - b.start);
  if (spans.some((s) => s.end > before)) return "unreadable";
  const bufs = spans.map((s) => new Uint8Array(s.end - s.start));
  let first = 0; // spans before this one are complete
  let pos = 0;
  for await (const chunk of chunks) {
    const chunkEnd = pos + chunk.length;
    for (let i = first; i < spans.length && spans[i].start < chunkEnd; i++) {
      const s = spans[i];
      const from = Math.max(s.start, pos);
      const to = Math.min(s.end, chunkEnd);
      if (to > from) bufs[i].set(chunk.subarray(from - pos, to - pos), from - s.start);
    }
    pos = chunkEnd;
    while (first < spans.length && spans[first].end <= pos) {
      const problem = zipLocalHeaderProblem(bufs[first], spans[first].e);
      if (problem) return problem;
      first++;
    }
    if (first === spans.length) return null;
  }
  return first === spans.length ? null : "unreadable";
}
