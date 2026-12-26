// Takes the place a photo was taken (and every other hidden tag) out of a file, WITHOUT re-encoding it (SEC-03).
//
// WHY: 17 public profile and work photos of 12 members still held their GPS position on 2026-12-25. The app cleans a
// photo in the browser, but that is not enforcement: complete-signup stored the sign-up photo's bytes as they came,
// the work photos went up raw until 2026-12-03, and an old app version or a crafted upload can skip the browser.
// photo-upload, photo-clean, complete-signup, sponsor-25days, shop-digital, shop-request-photos and
// scripts/photo-location-clean.mjs all run this one function.
//
// The picture data is copied byte for byte, so nothing about its quality changes. What the picture needs to look right
// stays: colour profiles (every chunk) and the ORIENTATION, which is written back alone in a minimal EXIF block when
// it is not "upright". (jpegStripMetadata.ts drops the orientation too: right for the renders it serves, which are
// already turned, wrong for a stored original.)
//
// `namesPlace` says whether what was taken out could tell where the photo was taken: a GPS block, or text (XMP, IPTC,
// a video's tags) that carries a position or a place name. After one pass it is always false, so cleaning a cleaned
// file changes nothing.
//
// Zero imports, pure: also run by Node (scripts/photo-location-clean.mjs) and by the app, which cleans a job's video
// before it leaves the phone (src/lib/scopeVideo.ts). Tests: src/test/photoMetadata.test.ts.

export type MediaKind = "jpeg" | "png" | "webp" | "gif" | "heif" | "video" | "unknown";

export interface CleanedMedia {
  kind: MediaKind;
  /** The file without its tags, or null when it is not a photo or video this can read (never "use it as it is"). */
  bytes: Uint8Array | null;
  /** Something hidden was taken out. */
  changed: boolean;
  /** What was taken out could tell where the photo was taken. */
  namesPlace: boolean;
}

interface Split {
  bytes: Uint8Array;
  dropped: Uint8Array[];
  /** More was taken out than was kept to look at, so it counts as naming a place. */
  unseen?: boolean;
}

const tag4 = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
const u16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const le32 = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
const startsWith = (b: Uint8Array, at: number, text: string) => {
  if (at + text.length > b.length) return false;
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
};

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function mediaKind(b: Uint8Array): MediaKind {
  if (b.length < 12) return "unknown";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (u32(b, 0) === 0x89504e47 && u32(b, 4) === 0x0d0a1a0a) return "png";
  if (tag4(b, 0) === "RIFF" && tag4(b, 8) === "WEBP") return "webp";
  if (startsWith(b, 0, "GIF8")) return "gif";
  if (u32(b, 0) === EBML) return "video";
  const box = tag4(b, 4);
  if (box === "ftyp") return /^(hei|hev|mif|msf|avi)/.test(tag4(b, 8)) ? "heif" : "video";
  // An old QuickTime file starts with its first box and no ftyp.
  if (box === "moov" || box === "mdat" || box === "wide") return "video";
  return "unknown";
}

// ── EXIF (a TIFF block) ──────────────────────────────────────────────────────

interface Tiff {
  orientation: number;
  gps: boolean;
}

/** Reads the two things that matter from a TIFF block. Anything out of bounds reads as "not there". */
function readTiff(t: Uint8Array): Tiff {
  const none = { orientation: 1, gps: false };
  if (t.length < 14) return none;
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return none;
  const s = (at: number) => (at + 2 > t.length ? 0 : le ? t[at] | (t[at + 1] << 8) : u16(t, at));
  const l = (at: number) => (at + 4 > t.length ? 0 : le ? le32(t, at) : u32(t, at));
  let orientation = 1;
  let gps = false;
  // The main image's tags, then the thumbnail's (a phone can put a GPS pointer in either).
  let ifd = l(4);
  for (let hop = 0; hop < 2 && ifd >= 8 && ifd + 2 <= t.length; hop++) {
    const n = s(ifd);
    for (let i = 0; i < n && ifd + 14 + i * 12 <= t.length; i++) {
      const at = ifd + 2 + i * 12;
      if (hop === 0 && s(at) === 0x0112) orientation = s(at + 8);
      // Any GPS block counts, a half-empty one too: a false alarm costs one rewrite, a miss leaves a home address up.
      if (s(at) === 0x8825) gps = true;
    }
    ifd = l(ifd + 2 + n * 12);
  }
  return { orientation: orientation >= 1 && orientation <= 8 ? orientation : 1, gps };
}

/** A TIFF block that says which way up the picture goes, and nothing else. */
function orientationTiff(o: number): Uint8Array {
  return new Uint8Array([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0]);
}

/** The TIFF part of an EXIF block, whichever way the file format wraps it. */
function tiffIn(block: Uint8Array): Uint8Array | null {
  const limit = Math.min(block.length - 4, 64);
  for (let at = 0; at <= limit; at++) {
    const v = u32(block, at);
    if (v === 0x4d4d002a || v === 0x49492a00) return block.subarray(at);
  }
  return null;
}

/** Position or place words of XMP, IPTC-in-XMP and video tags. */
const PLACE_WORDS = /GPS(?:Lat|Long|Dest|Pos|Coord)|GPMF|freeGPS|ISO6709|\xa9xyz|\xa9loc|loci|City|Location|Sublocation|Province|CountryName|geo:lat|LocationShown/i;

function namesAPlace(dropped: Uint8Array[]): boolean {
  return dropped.some((d) => {
    const tiff = tiffIn(d);
    if (tiff && readTiff(tiff).gps) return true;
    // IPTC (Photoshop) and compressed text cannot be read as plain words, so they count as naming a place.
    if (startsWith(d, 0, "Photoshop 3.0") || tag4(d, 4) === "zTXt") return true;
    if (mediaKind(d) === "jpeg") return namesAPlace(splitJpeg(d)?.dropped ?? []);
    let text = "";
    for (let i = 0; i < d.length; i += 8192) {
      // Overlap by 32 so a word cut at a boundary is still seen.
      text = String.fromCharCode(...d.subarray(Math.max(0, i - 32), i + 8192));
      if (PLACE_WORDS.test(text)) return true;
    }
    return false;
  });
}

// ── JPEG ─────────────────────────────────────────────────────────────────────

function splitJpeg(b: Uint8Array): Split | null {
  const n = b.length;
  const head: Uint8Array[] = [];
  const rest: Uint8Array[] = [];
  const dropped: Uint8Array[] = [];
  let orientation = 1;
  let pos = 2;
  let sawScan = false;
  while (pos < n) {
    if (b[pos] !== 0xff) {
      // Bytes between segments: damage. After the first scan the picture is there, so what is left is cut off.
      if (!sawScan) return null;
      dropped.push(b.subarray(pos));
      break;
    }
    let m = pos + 1;
    while (m < n && b[m] === 0xff) m++;
    if (m >= n) break;
    const marker = b[m];
    if (marker === 0xd9) {
      rest.push(b.subarray(m - 1, m + 1));
      // After the end of the picture: a phone's extra pictures and motion clips, each with their own tags.
      if (m + 1 < n) dropped.push(b.subarray(m + 1));
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      rest.push(b.subarray(m - 1, m + 1));
      pos = m + 1;
      continue;
    }
    const len = m + 2 < n ? u16(b, m + 1) : 0;
    const end = m + 1 + len;
    if (marker === 0xd8 || len < 2 || end > n) {
      if (!sawScan) return null;
      dropped.push(b.subarray(pos));
      break;
    }
    const data = b.subarray(m + 3, end);
    const segment = b.subarray(m - 1, end);
    const jfif = marker === 0xe0 && len === 16 && startsWith(data, 0, "JFIF\0") && data[12] === 0 && data[13] === 0;
    const icc = marker === 0xe2 && startsWith(data, 0, "ICC_PROFILE\0");
    const adobe = marker === 0xee && len === 14 && startsWith(data, 0, "Adobe");
    const isApp = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (jfif && head.length === 0 && rest.length === 0) head.push(segment);
    else if (isApp && !icc && !adobe) {
      if (marker === 0xe1 && startsWith(data, 0, "Exif\0")) {
        const o = readTiff(data.subarray(6)).orientation;
        if (o !== 1) orientation = o;
      }
      dropped.push(data);
    } else rest.push(segment);
    pos = end;
    if (marker === 0xda) {
      sawScan = true;
      // The picture data runs to the next real marker (0xFF then neither a stuffed 0x00 nor a restart marker).
      let e = pos;
      while (e < n && !(b[e] === 0xff && e + 1 < n && b[e + 1] !== 0 && b[e + 1] !== 0xff && !(b[e + 1] >= 0xd0 && b[e + 1] <= 0xd7))) e++;
      rest.push(b.subarray(pos, e));
      pos = e;
    }
  }
  if (!sawScan) return null;
  if (orientation !== 1) {
    const tiff = orientationTiff(orientation);
    head.push(concat([new Uint8Array([0xff, 0xe1, 0, 8 + tiff.length, 0x45, 0x78, 0x69, 0x66, 0, 0]), tiff]));
  }
  return { bytes: concat([b.subarray(0, 2), ...head, ...rest]), dropped };
}

// ── PNG ──────────────────────────────────────────────────────────────────────

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Text, dates, EXIF and content-credential chunks. Everything a viewer needs to draw the picture stays. */
const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "caBX"]);

function splitPng(b: Uint8Array): Split | null {
  const keep: Uint8Array[] = [b.subarray(0, 8)];
  const dropped: Uint8Array[] = [];
  let orientation = 1;
  let at = 8;
  let ended = false;
  while (at + 12 <= b.length && !ended) {
    const end = at + 12 + u32(b, at);
    if (end > b.length) return null;
    const type = tag4(b, at + 4);
    const chunk = b.subarray(at, end);
    if (PNG_DROP.has(type)) {
      if (type === "eXIf") orientation = readTiff(chunk.subarray(8)).orientation;
      dropped.push(chunk);
    } else keep.push(chunk);
    ended = type === "IEND";
    at = end;
  }
  if (!ended) return null;
  if (at < b.length) dropped.push(b.subarray(at));
  if (orientation !== 1) {
    // eXIf must come before the picture data: right after IHDR.
    const body = concat([new Uint8Array([0x65, 0x58, 0x49, 0x66]), orientationTiff(orientation)]);
    const crc = crc32(body);
    keep.splice(2, 0, concat([
      new Uint8Array([0, 0, 0, body.length - 4]), body, new Uint8Array([crc >>> 24, crc >>> 16, crc >>> 8, crc]),
    ]));
  }
  return { bytes: concat(keep), dropped };
}

// ── WebP ─────────────────────────────────────────────────────────────────────

function splitWebp(b: Uint8Array): Split | null {
  const end = Math.min(b.length, 8 + le32(b, 4));
  const keep: Uint8Array[] = [];
  const dropped: Uint8Array[] = [];
  let header: Uint8Array | null = null;
  let orientation = 1;
  let at = 12;
  while (at + 8 <= end) {
    const type = tag4(b, at);
    const size = le32(b, at + 4);
    if (at + 8 + size > end) return null;
    const next = Math.min(at + 8 + size + (size & 1), end);
    if (type === "EXIF" || type === "XMP ") {
      const tiff = type === "EXIF" ? tiffIn(b.subarray(at + 8, next)) : null;
      if (tiff) orientation = readTiff(tiff).orientation;
      dropped.push(b.subarray(at, next));
    } else {
      const chunk = b.slice(at, next);
      if (type === "VP8X" && chunk.length > 8) {
        chunk[8] &= ~(0x08 | 0x04);
        header = chunk;
      }
      keep.push(chunk);
    }
    at = next;
  }
  if (keep.length === 0) return null;
  if (end < b.length) dropped.push(b.subarray(end));
  if (orientation !== 1 && header) {
    header[8] |= 0x08;
    const tiff = orientationTiff(orientation);
    keep.push(concat([new Uint8Array([0x45, 0x58, 0x49, 0x46, tiff.length, 0, 0, 0]), tiff]));
  }
  const body = concat(keep);
  const riff = body.length + 4;
  const out = concat([b.subarray(0, 12), body]);
  out.set([riff & 0xff, (riff >>> 8) & 0xff, (riff >>> 16) & 0xff, (riff >>> 24) & 0xff], 4);
  return { bytes: out, dropped };
}

// ── GIF ──────────────────────────────────────────────────────────────────────

function splitGif(b: Uint8Array): Split | null {
  const table = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  /** The position after a run of data blocks, or -1 when it runs past the end. */
  const skip = (from: number) => {
    let p = from;
    while (p < b.length && b[p] !== 0) p += b[p] + 1;
    return p < b.length ? p + 1 : -1;
  };
  let at = 13 + table(b[10]);
  const keep: Uint8Array[] = [b.subarray(0, at)];
  const dropped: Uint8Array[] = [];
  while (at < b.length) {
    if (b[at] === 0x3b) {
      keep.push(b.subarray(at, at + 1));
      if (at + 1 < b.length) dropped.push(b.subarray(at + 1));
      return { bytes: concat(keep), dropped };
    }
    let end: number;
    let drop = false;
    if (b[at] === 0x2c) end = skip(at + 11 + table(b[at + 9]));
    else if (b[at] === 0x21) {
      end = skip(at + 2);
      const app = b[at + 1] === 0xff;
      // An application block other than the loop count and the colour profile is a tag (XMP lives in one).
      drop = b[at + 1] === 0xfe || (app && !/^(NETSCAPE|ANIMEXTS|ICCRGBG1)/.test(tag4(b, at + 3) + tag4(b, at + 7)));
    } else return null;
    if (end < 0) return null;
    (drop ? dropped : keep).push(b.subarray(at, end));
    at = end;
  }
  return null;
}

// ── HEIC / AVIF and MP4 / QuickTime (boxes), WebM (elements) ───────────────

interface Box {
  type: string;
  at: number;
  /** Where its content starts. */
  data: number;
  end: number;
}

/** The boxes in [from, to), or null when one runs past the end. */
function boxes(b: Uint8Array, from: number, to: number): Box[] | null {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = u32(b, at);
    let data = at + 8;
    if (size === 1) {
      if (at + 16 > to) return null;
      size = u32(b, at + 8) * 2 ** 32 + u32(b, at + 12);
      data = at + 16;
    } else if (size === 0) size = to - at;
    if (size < data - at || at + size > to) return null;
    out.push({ type: tag4(b, at + 4), at, data, end: at + size });
    at += size;
  }
  return out;
}

/** The first four bytes of a WebM (Matroska) file, and the elements that matter in it. */
const EBML = 0x1a45dfa3;
const WEBM_SEGMENT = 0x18538067;
const WEBM_CLUSTER = 0x1f43b675;
const WEBM_TRACKS = 0x1654ae6b;
const WEBM_TRACK = 0xae;
const WEBM_TRACK_NUMBER = 0xd7;
const WEBM_TRACK_TYPE = 0x83;
const WEBM_GROUP = 0xa0;
const WEBM_BLOCK = 0xa1;
const WEBM_SIMPLE_BLOCK = 0xa3;
/** An element a player skips. Its id is one byte, and so is a track's, a block's and a group's. */
const WEBM_VOID = 0xec;
/** Tags (a phone's LOCATION is one) and attached files (a cover picture has tags of its own). */
const WEBM_DROP = new Set([0x1254c367, 0x1941a469]);
/** How much of one tag is kept to see whether it names a place. A real one is a few hundred bytes. */
const SEEN_BYTES = 1024 * 1024;

/** The boxes of an MP4, QuickTime or HEIC file that are read inside. */
const INSIDE = new Set(["moov", "trak", "mdia", "minf", "stbl", "mvex", "moof", "traf"]);
/** What the file itself, its index and a track are made of. Any other box there is something nobody has looked at. */
const FORMAT_BOXES = new Set([
  "ftyp", "styp", "mdat", "moov", "moof", "mfra", "sidx", "ssix", "prft", "pdin", "wide", "free", "skip", "meta", "udta", "uuid",
  "mvhd", "trak", "mvex", "iods", "pssh", "clip", "ctab",
  "tkhd", "edts", "tref", "mdia", "txas", "tapt", "load", "matt", "trgr", "ludt",
]);
/** Picture (a HEIC's and a depth picture's too) and sound. Any other track is captions, timed positions and the like. */
const SHOWN = new Set(["vide", "soun", "pict", "auxv"]);
/**
 * The boxes that say what a track is and where its samples lie, by the box they are in: how big the samples are, how many
 * to a chunk, where each chunk starts; and for a video saved in fragments, the same again in each fragment.
 */
const TABLES: Record<string, Set<string>> = {
  trak: new Set(["tkhd"]),
  mdia: new Set(["hdlr"]),
  stbl: new Set(["stsd", "stsz", "stz2", "stsc", "stco", "co64"]),
  mvex: new Set(["trex"]),
  traf: new Set(["tfhd", "trun"]),
};
/** These may come more than once in the box they are in, so each is read as it goes past. */
const REPEATED = new Set(["trex", "trun"]);
/** More stretches of samples than any video a bucket takes has. */
const MAX_RUNS = 100_000;
/** Uncompressed sound: the bytes of one sample of one channel; 0 where the track says how many bits. */
const PCM: Record<string, number> = { "raw ": 0, NONE: 0, twos: 0, sowt: 0, in24: 3, in32: 4, fl32: 4, fl64: 8, ulaw: 1, alaw: 1, lpcm: 0 };
/** More table than any video a bucket takes has (a sample is 4 bytes of it). */
const TABLE_BYTES = 8 * 1024 * 1024;

/** A stretch of the file to empty, and what to write at its start. */
export interface Cut {
  from: number;
  to: number;
  put?: number[];
}

/** A stretch of the file that samples of one track lie in. */
interface Run {
  from: number;
  to: number;
}

/**
 * The bytes one sample of a sound track takes when its table gives one size for all, or null when that cannot be told.
 * Old QuickTime counts single bytes, or one channel, where a sample has more, and only the sound's description has the
 * real number: believed as it stands, part of the sound would look like something nobody uses.
 */
function soundSample(stsd: Uint8Array | undefined, same: number): number | null {
  if (!stsd || stsd.length < 44) return same > 1 ? same : null;
  const version = u16(stsd, 24);
  const each = PCM[tag4(stsd, 12)];
  let real: number | null = null;
  if (version === 1 && stsd.length >= 56 && u32(stsd, 44) > 0 && (each !== undefined || same === 1)) real = u32(stsd, 52) / u32(stsd, 44);
  else if (version === 2 && stsd.length >= 80 && u32(stsd, 76) > 0 && each !== undefined) real = u32(stsd, 72) / u32(stsd, 76);
  else if (version === 0 && each !== undefined) real = u16(stsd, 32) * (each || Math.ceil(u16(stsd, 34) / 8));
  if (!real) return same > 1 ? same : null;
  return same === 1 || same === real ? real : null;
}

/** Every stretch of the file a track's samples lie in, or null when its tables do not say. */
function sampleRuns(tables: Map<string, Uint8Array>, sound: boolean): Run[] | null {
  const chunks = tables.get("co64") ?? tables.get("stco");
  const runs = tables.get("stsc");
  const sizes = tables.get("stsz") ?? tables.get("stz2");
  if (!chunks || !runs || !sizes || chunks.length < 8 || runs.length < 8 || sizes.length < 12) return null;
  const wide = tables.has("co64") ? 8 : 4;
  const chunkCount = u32(chunks, 4);
  const runCount = u32(runs, 4);
  const count = u32(sizes, 8);
  // One size for all of them, or a list with this many bits for each.
  const listed = tables.has("stsz") ? u32(sizes, 4) : 0;
  const same = sound && listed > 0 && count > 0 ? soundSample(tables.get("stsd"), listed) : listed;
  if (same === null) return null;
  const bits = tables.has("stsz") ? 32 : sizes[7];
  if (![4, 8, 16, 32].includes(bits) || chunkCount > MAX_RUNS) return null;
  if (chunks.length < 8 + chunkCount * wide || runs.length < 8 + runCount * 12) return null;
  if (same === 0 && sizes.length < 12 + Math.ceil((count * bits) / 8)) return null;
  const sizeOf = (i: number) => {
    if (bits === 32) return u32(sizes, 12 + i * 4);
    if (bits === 16) return u16(sizes, 12 + i * 2);
    const byte = sizes[12 + Math.floor((i * bits) / 8)];
    return bits === 8 ? byte : i % 2 === 0 ? byte >> 4 : byte & 15;
  };
  const out: Run[] = [];
  let sample = 0;
  let run = -1;
  for (let c = 0; c < chunkCount && sample < count; c++) {
    while (run + 1 < runCount && u32(runs, 8 + (run + 1) * 12) <= c + 1) run++;
    if (run < 0) return null;
    const n = Math.min(u32(runs, 12 + run * 12), count - sample);
    let length = same * n;
    if (same === 0) for (let i = 0; i < n; i++) length += sizeOf(sample + i);
    if (!Number.isInteger(length)) return null;
    sample += n;
    const at = 8 + c * wide;
    const from = wide === 8 ? u32(chunks, at) * 2 ** 32 + u32(chunks, at + 4) : u32(chunks, at);
    out.push({ from, to: from + length });
  }
  return sample === count ? out : null;
}

/**
 * Empties the tags of a video as it goes past, one piece at a time, so a 50 MB video never has to be in memory
 * (cleanStoredPhoto.ts). Each tag becomes an empty box of the same length that a player skips, so the file keeps its
 * length and nothing inside it moves. An MP4 or QuickTime file keeps its place in `moov` (the udta and meta boxes of
 * the file and of each track) and in top-level boxes; a WebM in its Tags. `heif`: the same for a HEIC, whose file-level
 * meta box is the picture itself.
 *
 * A place can also be in a track of its own: a drone's captions, a GoPro's or a phone's timed data. Every track that is
 * not picture or sound goes, with its data. Where that data lies is often said only at the END of the file, after it has
 * gone past, so it takes two reads: the first leaves what is to go in `cuts`, and a second TagBlanker is given them.
 * With the whole file in memory, `cut(file)` after `end()` does the same.
 *
 * And a place can lie loose in the picture data (`mdat`): Apple's writer, saving in fragments, leaves its first index
 * there, tags and all. So everything there that no picture or sound sample uses goes too, which needs to know where every
 * sample is: a video whose samples cannot all be followed is not one this can read. Such a stretch is in `cuts` whether or
 * not anything is in it, because it has gone past by then; `leftover` says so once it has been emptied.
 */
export class TagBlanker {
  kind: MediaKind | null = null;
  /** Not a file this can read. */
  bad = false;
  readonly dropped: Uint8Array[] = [];
  unseen = false;
  /** Something was in a stretch this was given to empty. */
  leftover = false;
  /** The tracks that are not picture or sound, and what no picture or sound sample uses; complete after end(). */
  readonly cuts: Cut[] = [];
  /** The start of a header whose rest is in the next piece. */
  private held = new Uint8Array(0);
  /** Where in the file the next unread byte is. */
  private pos = 0;
  /** The boxes we are inside. */
  private readonly inside: Box[] = [];
  /** What is left of the current box, and whether it is a tag. */
  private left = 0;
  private tag: Uint8Array[] | null = null;
  private kept = 0;
  /** The current box is empty space: a tag only when something was left in it. */
  private spare = false;
  /** The current box is one whose content is kept to be read. */
  private table: { name: string; parts: Uint8Array[] } | null = null;
  /** What was kept of the track we are in. */
  private readonly tables = new Map<string, Uint8Array>();
  private tableBytes = 0;
  private shownTracks = 0;
  /** MP4: where the picture data lies, and where the samples of the tracks that stay do. */
  private readonly data: Run[] = [];
  private readonly used: Run[] = [];
  /** Every track by its number: whether it stays. */
  private readonly tracks = new Map<number, boolean>();
  /** The boxes about one track in a video saved in fragments, to go when that track goes. */
  private readonly parts: { track: number; box: Box }[] = [];
  /** Where a fragment's samples lie, each with its track's number: the tracks may be described later in the file. */
  private readonly fragments: (Run & { track: number })[] = [];
  /** The size of a track's samples when its fragments do not say. */
  private readonly usualSize = new Map<number, number>();
  private moofAt = 0;
  private base = 0;
  private fragment: { track: number; next: number; size: number | undefined } | null = null;
  /** Where the samples of the fragment before ended. */
  private fragmentEnd = 0;
  /** WebM: where the last element we stepped into ends; the tracks; the track, or group of blocks, we are in. */
  private reach = 0;
  private tracksEnd = 0;
  private entry: Cut[] | null = null;
  private entryEnd = 0;
  private group: Cut[] = [];
  private groupEnd = 0;
  private sawCluster = false;
  private readonly otherTracks = new Set<number>();
  /** The file's first four bytes: they say whether it is made of boxes or of WebM elements. */
  private first: Uint8Array | null = null;
  private readonly heif: boolean;
  private readonly given: Cut[];
  private givenAt = 0;

  // Not a parameter property: Node runs this file by stripping its types, which cannot turn one into code.
  constructor(heif = false, cuts: Cut[] = []) {
    this.heif = heif;
    this.given = [...cuts].sort((a, b) => a.from - b.from);
  }

  get changed(): boolean {
    return this.dropped.length > 0 || this.cuts.length > 0;
  }
  get namesPlace(): boolean {
    return this.unseen || namesAPlace(this.dropped);
  }

  /** The bytes to pass on (`piece` itself, edited in place, when no header was cut in two). */
  push(piece: Uint8Array): Uint8Array {
    const b = this.held.length > 0 ? concat([this.held, piece]) : piece;
    const from = this.pos;
    let at = 0;
    if (this.kind === null && b.length >= 12) {
      this.first = b.slice(0, 4);
      this.kind = mediaKind(b);
      this.bad = this.kind !== (this.heif ? "heif" : "video");
    }
    while (this.kind !== null && !this.bad && at < b.length) {
      if (this.left > 0) {
        const n = Math.min(this.left, b.length - at);
        const part = b.subarray(at, at + n);
        if (this.table) this.table.parts.push(part.slice());
        if (this.tag) {
          if (!this.spare || part.some((v) => v !== 0)) this.see(part);
          part.fill(0);
        }
        this.left -= n;
        this.pos += n;
        at += n;
      } else {
        const head = this.webm() ? this.element(b, at) : this.box(b, at);
        if (head < 0) break;
        this.pos += head;
        at += head;
      }
      if (this.left === 0) this.close();
    }
    this.held = b.slice(at);
    this.apply(b.subarray(0, at), from);
    return b.subarray(0, at);
  }

  /** After the last piece: the bytes still held back, or null when the file could not be read to its end. */
  end(): Uint8Array | null {
    const cut = this.inside.some((x) => x.end !== Infinity && x.end > this.pos) || (this.left > 0 && this.left !== Infinity) || this.reach > this.pos;
    // A QuickTime file may end in a few loose bytes. A WebM may not.
    const loose = this.first && this.webm() ? 0 : 7;
    if (this.bad || this.kind === null || cut || this.held.length > loose) return null;
    this.left = 0;
    this.close();
    while (this.inside.length > 0) this.leave();
    this.endEntry();
    // A video nobody can play says nothing about what is in it.
    if (this.bad || (this.kind === "video" && this.shownTracks === 0)) return null;
    if (this.kind === "video" && !this.webm() && !this.unused()) return null;
    return this.held;
  }

  /** Empties what was found, in the whole file at once. Only after end(). True: something was in it. */
  cut(file: Uint8Array): boolean {
    const all = new TagBlanker(this.heif, this.cuts);
    all.apply(file, 0);
    return all.leftover;
  }

  /** Finds the picture data that no picture or sound sample uses. False: not every sample could be followed. */
  private unused(): boolean {
    for (const f of this.fragments) {
      const stays = this.tracks.get(f.track);
      if (stays === undefined) return false;
      if (stays) this.used.push(f);
    }
    for (const { track, box } of this.parts) if (this.tracks.get(track) === false) this.remove(box);
    this.used.sort((a, b) => a.from - b.from);
    let i = 0;
    for (const { from, to } of this.data) {
      const end = Math.min(to, this.pos);
      let at = from;
      for (; i < this.used.length && this.used[i].from < end; i++) {
        const run = this.used[i];
        if (run.from < from || run.to > end) return false;
        if (run.from > at) this.cuts.push({ from: at, to: run.from });
        at = Math.max(at, run.to);
      }
      if (at < end) this.cuts.push({ from: at, to: end });
    }
    return i === this.used.length;
  }

  /** Makes a box empty space of the same length, so no player looks for what is gone. */
  private remove(box: Box): void {
    this.cuts.push({ from: box.at + 4, to: box.at + 8, put: [0x66, 0x72, 0x65, 0x65] }, { from: box.data, to: box.end });
  }

  /** Empties what this was given of the bytes that start at `from` in the file. */
  private apply(b: Uint8Array, from: number): void {
    const end = from + b.length;
    while (this.givenAt < this.given.length && this.given[this.givenAt].to <= from) this.givenAt++;
    for (let i = this.givenAt; i < this.given.length && this.given[i].from < end; i++) {
      const c = this.given[i];
      if (c.to <= from) continue;
      const part = b.subarray(Math.max(0, c.from - from), Math.min(b.length, c.to - from));
      this.leftover ||= part.some((v) => v !== 0);
      part.fill(0);
      c.put?.forEach((v, k) => {
        const at = c.from + k - from;
        if (at >= 0 && at < b.length) b[at] = v;
      });
    }
  }

  private webm(): boolean {
    return u32(this.first!, 0) === EBML;
  }

  private see(part: Uint8Array): void {
    const room = SEEN_BYTES - this.kept;
    if (part.length > room) this.unseen = true;
    this.tag!.push(part.slice(0, room));
    this.kept += Math.min(part.length, room);
  }

  /** The current box has gone past. */
  private close(): void {
    if (this.tag && this.tag.length > 0) this.dropped.push(concat(this.tag));
    this.tag = null;
    this.spare = false;
    if (this.table) {
      const { name } = this.table;
      const content = concat(this.table.parts);
      this.table = null;
      // Twice the same table: which one a player follows is anyone's guess.
      if (this.tables.has(name)) this.bad = true;
      if (name === "trex") this.trex(content);
      else if (name === "tfhd") this.tfhd(content);
      else if (name === "trun") this.trun(content);
      if (!REPEATED.has(name)) this.tables.set(name, content);
    }
  }

  private open(head: Uint8Array, left: number, isTag: boolean, spare = false): number {
    this.left = left;
    this.spare = spare;
    if (isTag) {
      this.tag = [];
      this.kept = 0;
      if (!spare) this.see(head);
    }
    return head.length;
  }

  /** Keeps the content of the box just opened. */
  private keep(name: string, bytes: number): void {
    this.tableBytes += bytes;
    if (this.tableBytes > TABLE_BYTES) this.bad = true;
    else this.table = { name, parts: [] };
  }

  private fail(): number {
    this.bad = true;
    return -1;
  }

  /** One track's usual sample size, for a video saved in fragments. */
  private trex(b: Uint8Array): void {
    if (b.length < 24) this.bad = true;
    else {
      this.usualSize.set(u32(b, 4), u32(b, 16));
      this.parts.push({ track: u32(b, 4), box: { type: "trex", at: this.pos - b.length - 8, data: this.pos - b.length, end: this.pos } });
    }
  }

  /** The start of one track's part of a fragment: which track, and where its samples are counted from. */
  private tfhd(b: Uint8Array): void {
    const flags = u32(b, 0) & 0xffffff;
    const optional = (flag: number, bytes: number) => (flags & flag ? bytes : 0);
    const sizeAt = 8 + optional(1, 8) + optional(2, 4) + optional(8, 4);
    if (b.length < sizeAt + optional(0x10, 4)) {
      this.bad = true;
      return;
    }
    const track = u32(b, 4);
    let next = flags & 0x20000 || this.fragmentEnd === 0 ? this.moofAt : this.fragmentEnd;
    if (flags & 1) next = u32(b, 8) * 2 ** 32 + u32(b, 12);
    this.fragment = { track, next, size: flags & 0x10 ? u32(b, sizeAt) : this.usualSize.get(track) };
    this.base = next;
    this.parts.push({ track, box: this.inside[this.inside.length - 1] });
  }

  /** One run of samples in a fragment, end to end. */
  private trun(b: Uint8Array): void {
    const flags = u32(b, 0) & 0xffffff;
    const count = u32(b, 4);
    let at = 8;
    if (flags & 1) at += 4;
    if (flags & 4) at += 4;
    const has = (flag: number) => (flags & flag ? 4 : 0);
    const each = has(0x100) + has(0x200) + has(0x400) + has(0x800);
    const f = this.fragment;
    if (!f || b.length < at + each * count || (!has(0x200) && f.size === undefined) || this.fragments.length >= MAX_RUNS) {
      this.bad = true;
      return;
    }
    // Counted from the fragment's own start, and it may be negative.
    const from = flags & 1 ? this.base + (u32(b, 8) | 0) : f.next;
    let length = has(0x200) ? 0 : f.size! * count;
    if (has(0x200)) for (let i = 0; i < count; i++) length += u32(b, at + i * each + has(0x100));
    f.next = from + length;
    this.fragmentEnd = f.next;
    if (length > 0) this.fragments.push({ track: f.track, from, to: f.next });
  }

  private newTrack(): void {
    this.tables.clear();
    this.tableBytes = 0;
  }

  /** The end of a box we were inside. After a track's we know what it is, and where its data lies. */
  private leave(): void {
    const box = this.inside.pop()!;
    if (box.type !== "trak") return;
    const handler = this.tables.get("hdlr");
    const head = this.tables.get("tkhd");
    const wide = head?.[0] === 1;
    if (!handler || handler.length < 12 || !head || head.length < (wide ? 24 : 16)) {
      this.bad = true;
      return;
    }
    const kind = tag4(handler, 8);
    const stays = SHOWN.has(kind);
    const number = u32(head, wide ? 20 : 12);
    const runs = sampleRuns(this.tables, kind === "soun");
    if (!runs || this.tracks.has(number) || this.used.length + runs.length > MAX_RUNS) {
      this.bad = true;
      return;
    }
    this.tracks.set(number, stays);
    if (stays) {
      this.shownTracks++;
      for (const r of runs) if (r.to > r.from) this.used.push(r);
      return;
    }
    // Its data is picture data nobody uses now (unused).
    this.remove(box);
    this.unseen = true;
  }

  /** Reads one box header; the bytes it takes, or -1 when it is cut in two (or not a header at all). */
  private box(b: Uint8Array, at: number): number {
    while (this.inside.length > 0 && this.inside[this.inside.length - 1].end <= this.pos) this.leave();
    if (this.bad) return -1;
    const parent = this.inside[this.inside.length - 1];
    const room = (parent?.end ?? Infinity) - this.pos;
    if (room < 8) {
      // The loose zero bytes that may close a box.
      this.left = room;
      return 0;
    }
    if (b.length - at < 8) return -1;
    let size = u32(b, at);
    let data = 8;
    if (size === 1) {
      if (room < 16) return this.fail();
      if (b.length - at < 16) return -1;
      size = u32(b, at + 8) * 2 ** 32 + u32(b, at + 12);
      data = 16;
    } else if (size === 0) size = room;
    if (size < data || size > room) return this.fail();
    const type = tag4(b, at + 4);
    // A dashcam's list of where in the picture data its positions lie.
    if (type === "gps ") return this.fail();
    if (INSIDE.has(type)) {
      if (type === "moof") {
        this.moofAt = this.pos;
        this.fragmentEnd = 0;
      }
      if (type === "traf") this.fragment = null;
      if (type === "trak" || type === "traf") this.newTrack();
      this.inside.push({ type, at: this.pos, data: this.pos + data, end: this.pos + size });
      return data;
    }
    const outer = !parent || parent.type === "moov" || parent.type === "trak";
    const unknown = outer && !FORMAT_BOXES.has(type);
    const isTag = type === "udta" || type === "uuid" || unknown || (type === "meta" && !(this.heif && !parent));
    const spare = type === "free" || type === "skip";
    // Not words anyone could look for, so it counts as naming a place.
    if (unknown) this.unseen = true;
    this.open(b.subarray(at, at + data), size - data, isTag || spare, spare);
    if (type === "mdat") this.data.push({ from: this.pos + data, to: this.pos + size });
    if (parent && TABLES[parent.type]?.has(type)) {
      // Never so long that its length takes the long form.
      if (data !== 8) return this.fail();
      this.keep(type, size - data);
    }
    if (isTag) b.set([0x66, 0x72, 0x65, 0x65], at + 4);
    return data;
  }

  /** WebM: after a track's last element, whether it is one that goes. */
  private endEntry(): void {
    if (!this.entry) return;
    const value = (id: number) => this.tables.get(String(id))?.reduce((n, v) => n * 256 + v, 0);
    const type = value(WEBM_TRACK_TYPE);
    const number = value(WEBM_TRACK_NUMBER);
    if (type === undefined || number === undefined) this.bad = true;
    else if (type === 1 || type === 2) this.shownTracks++;
    // Named only after its data may have gone past.
    else if (this.sawCluster) this.bad = true;
    else {
      this.otherTracks.add(number);
      this.cuts.push(...this.entry);
      this.unseen = true;
    }
    this.entry = null;
  }

  /** The same for a WebM element: an id, a length, the content. */
  private element(b: Uint8Array, at: number): number {
    if (this.entry && this.pos >= this.entryEnd) this.endEntry();
    if (this.bad) return -1;
    // The leading zero bits of the first byte say how long the id is, and again how long the length is.
    const idLen = Math.clz32(b[at]) - 23;
    if (idLen > 4) return this.fail();
    if (at + idLen >= b.length) return -1;
    const sizeLen = Math.clz32(b[at + idLen]) - 23;
    if (sizeLen > 8) return this.fail();
    const data = idLen + sizeLen;
    if (at + data > b.length) return -1;
    let id = 0;
    for (let i = 0; i < idLen; i++) id = id * 256 + b[at + i];
    let size = b[at + idLen] & (0xff >> sizeLen);
    for (let i = idLen + 1; i < data; i++) size = size * 256 + b[at + i];
    // All ones: "length not known", as a browser's recording writes it for the two elements that hold the rest.
    const unknown = size >= 2 ** Math.min(7 * sizeLen, 53) - 1;
    const start = this.pos + data;
    const end = start + size;
    /** This element as an empty one of the same length: its one-byte id changes, its length stays. */
    const emptied: Cut[] = [{ from: this.pos, to: this.pos + 1, put: [WEBM_VOID] }, { from: start, to: end }];
    // Step inside: what these hold is read like everything else.
    const step = () => {
      if (!unknown) this.reach = Math.max(this.reach, end);
      return data;
    };
    if (id === WEBM_CLUSTER) this.sawCluster = true;
    if (id === WEBM_SEGMENT || id === WEBM_CLUSTER) return step();
    if (unknown) return this.fail();
    if (id === WEBM_TRACKS) {
      this.tracksEnd = end;
      return step();
    }
    if (id === WEBM_TRACK && this.pos < this.tracksEnd) {
      this.newTrack();
      this.entry = emptied;
      this.entryEnd = end;
      return step();
    }
    if (id === WEBM_GROUP) {
      this.group = emptied;
      this.groupEnd = end;
      return step();
    }
    if ((id === WEBM_BLOCK || id === WEBM_SIMPLE_BLOCK) && this.otherTracks.size > 0) {
      // A block starts with the number of its track, written like a length.
      if (at + data >= b.length) return size > 0 ? -1 : this.fail();
      const width = Math.clz32(b[at + data]) - 23;
      if (width > 8 || width > size) return this.fail();
      if (at + data + width > b.length) return -1;
      let track = b[at + data] & (0xff >> width);
      for (let i = 1; i < width; i++) track = track * 256 + b[at + data + i];
      if (this.otherTracks.has(track)) this.cuts.push(...(this.pos < this.groupEnd ? this.group : emptied));
    }
    const isTag = WEBM_DROP.has(id);
    const spare = id === WEBM_VOID;
    this.open(b.subarray(at, at + data), size, isTag || spare, spare);
    if (this.entry && (id === WEBM_TRACK_NUMBER || id === WEBM_TRACK_TYPE)) this.keep(String(id), size);
    if (isTag) {
      // An empty "Void" element of the same length: a one-byte id, then the length in the bytes the old header had.
      const width = Math.min(8, data - 1);
      let left = data + size - 1 - width;
      b.fill(0, at, at + data);
      b[at] = WEBM_VOID;
      for (let i = width; i > 0; i--, left = Math.floor(left / 256)) b[at + i] = left % 256;
      b[at + 1] |= 0x80 >> (width - 1);
    }
    return data;
  }
}

/** The whole file at once. `out` is edited in place. */
function blankTags(out: Uint8Array, heif: boolean): Split | null {
  const blanker = new TagBlanker(heif);
  blanker.push(out);
  if (!blanker.end()) return null;
  const leftover = blanker.cut(out);
  return { bytes: out, dropped: blanker.dropped, unseen: blanker.unseen || leftover };
}

/** HEIC and AVIF keep EXIF and XMP as "items" the meta box points at; the turn is a property (irot), so it stays. */
function splitHeif(b: Uint8Array): Split | null {
  const blanked = blankTags(b.slice(), true);
  if (!blanked) return null;
  const { bytes: out, dropped, unseen } = blanked;
  const meta = boxes(out, 0, out.length)?.find((x) => x.type === "meta");
  if (!meta) return null;
  const parts = boxes(out, meta.data + 4, meta.end);
  const iinf = parts?.find((x) => x.type === "iinf");
  const iloc = parts?.find((x) => x.type === "iloc");
  if (!parts || !iinf || !iloc) return null;
  const idat = parts.find((x) => x.type === "idat");

  const items = new Map<number, string>();
  const entries = boxes(out, iinf.data + (out[iinf.data] === 0 ? 6 : 8), iinf.end);
  if (!entries) return null;
  for (const e of entries) {
    const version = out[e.data];
    if (e.type !== "infe" || version < 2) continue;
    const wide = version > 2;
    const id = wide ? u32(out, e.data + 4) : u16(out, e.data + 4);
    items.set(id, tag4(out, e.data + (wide ? 10 : 8)));
  }

  const version = out[iloc.data];
  if (version > 2) return null;
  const sizes = u16(out, iloc.data + 4);
  const [offSize, lenSize, baseSize, idxSize] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15, version ? sizes & 15 : 0];
  let p = iloc.data + 6;
  const read = (size: number) => {
    let v = 0;
    for (let i = 0; i < size; i++) v = v * 256 + out[p++];
    return v;
  };
  const count = read(version < 2 ? 2 : 4);
  for (let i = 0; i < count; i++) {
    const id = read(version < 2 ? 2 : 4);
    const method = version ? read(2) & 15 : 0;
    p += 2;
    const base = read(baseSize);
    const extents = read(2);
    let first = true;
    for (let k = 0; k < extents; k++) {
      p += idxSize;
      const offset = base + read(offSize);
      const length = read(lenSize);
      if (p > iloc.end) return null;
      const type = items.get(id);
      if (type !== "Exif" && type !== "mime") continue;
      const at = method === 1 && idat ? idat.data + offset : offset;
      const end = length === 0 ? (method === 1 && idat ? idat.end : out.length) : at + length;
      if (method > 1 || end > out.length) return null;
      // Length 0 means "to the end of the file", which would blank the picture: no camera writes it for a tag.
      if (length === 0) return null;
      dropped.push(out.slice(at, end));
      out.fill(type === "mime" ? 0x20 : 0, at, end);
      // An EXIF item that is still a readable, empty TIFF block (a 4-byte offset first), so no reader calls it damaged.
      if (type === "Exif" && first && end - at >= 18) out.set([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8], at + 4);
      first = false;
    }
  }
  return { bytes: out, dropped, unseen };
}

const SPLIT: Record<Exclude<MediaKind, "unknown">, (b: Uint8Array) => Split | null> = {
  jpeg: splitJpeg,
  png: splitPng,
  webp: splitWebp,
  gif: splitGif,
  heif: splitHeif,
  video: (b) => blankTags(b.slice(), false),
};

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The file without its hidden tags. The picture itself is copied, never re-encoded. */
export function cleanMedia(b: Uint8Array): CleanedMedia {
  const kind = mediaKind(b);
  const split = kind === "unknown" ? null : SPLIT[kind](b);
  if (!split) return { kind, bytes: null, changed: false, namesPlace: false };
  return { kind, bytes: split.bytes, changed: !sameBytes(b, split.bytes), namesPlace: split.unseen === true || namesAPlace(split.dropped) };
}
