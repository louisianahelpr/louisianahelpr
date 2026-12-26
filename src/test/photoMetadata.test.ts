/**
 * SEC-03: a photo loses the place it was taken and nothing else (supabase/functions/_shared/photoMetadata.ts).
 *
 * Real files made by real encoders (Pillow, macOS sips for the HEIC, ffmpeg for the videos; recorded.webm is written the
 * way a browser records, with no lengths; drone.mp4 and drone.webm have picture, sound, and the position in a caption
 * track, as a drone writes it), each with a GPS position in
 * the way its format carries one. For each: no position and no other tag is left, the decoded pixels are identical
 * (never re-encoded) and turned the same way, the colour profile stays, and a second pass changes nothing.
 *
 * @mutate supabase/functions/_shared/photoMetadata.ts |     else if (isApp && !icc && !adobe) { |     else if (isApp && !icc && !adobe && marker !== 0xe1) {
 * @mutate supabase/functions/_shared/photoMetadata.ts |         if (o !== 1) orientation = o; |         void o;
 * @mutate supabase/functions/_shared/photoMetadata.ts |     const icc = marker === 0xe2 && startsWith(data, 0, "ICC_PROFILE\0"); |     const icc = false;
 * @mutate supabase/functions/_shared/photoMetadata.ts | new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "caBX"]) | new Set(["tEXt"])
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (type === "EXIF" \|\| type === "XMP ") { |     if (type === "XMP ") {
 * @mutate supabase/functions/_shared/photoMetadata.ts |       drop = b[at + 1] === 0xfe \|\| |       drop =
 * @mutate supabase/functions/_shared/photoMetadata.ts |       if (type !== "Exif" && type !== "mime") continue; |       if (type !== "mime") continue;
 * @mutate supabase/functions/_shared/photoMetadata.ts |     const isTag = type === "udta" \|\| |     const isTag =
 * @mutate supabase/functions/_shared/photoMetadata.ts |   if (u32(b, 0) === EBML) return "video"; |
 * @mutate supabase/functions/_shared/photoMetadata.ts | new Set([0x1254c367, 0x1941a469]) | new Set([0x1941a469])
 * @mutate supabase/functions/_shared/photoMetadata.ts | id === WEBM_SEGMENT \|\| id === WEBM_CLUSTER) return | id === WEBM_SEGMENT) return
 * @mutate supabase/functions/_shared/photoMetadata.ts |     this.held = b.slice(at); |     this.held = new Uint8Array(0);
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (part.length > room) this.unseen = true; |
 * @mutate supabase/functions/_shared/photoMetadata.ts |       if (s(at) === 0x8825) gps = true; |
 * @mutate supabase/functions/_shared/photoMetadata.ts |   blanker.cut(out); |
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (this.kind === "video" && this.shownTracks === 0) return null; |
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (this.bad \|\| (this.fragmented && this.cuts.length > 0)) return null; |     if (this.bad) return null;
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (!handler \|\| handler.length < 12) { |     if (!handler) return; if (false) {
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (!runs) { |     if (!runs) return; if (false) {
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (type === "gps ") return this.fail(); |
 * @mutate supabase/functions/_shared/photoMetadata.ts |     const unknown = outer && !FORMAT_BOXES.has(type); |     const unknown = false;
 * @mutate supabase/functions/_shared/photoMetadata.ts |           if (!this.spare \|\| part.some((v) => v !== 0)) this.see(part); |           if (!this.spare) this.see(part);
 * @mutate supabase/functions/_shared/photoMetadata.ts |       if (this.otherTracks.has(track)) this.cuts.push( |       if (false) this.cuts.push(
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { cleanMedia, mediaKind, TagBlanker } from "../../supabase/functions/_shared/photoMetadata";

import { computeState } from "./storageBucketLimits.test";

const DIR = resolve(__dirname, "fixtures/photoLocation");
const read = (name: string) => new Uint8Array(readFileSync(resolve(DIR, name)));
const text = (b: Uint8Array) => Buffer.from(b).toString("latin1");
const files = readdirSync(DIR).sort();
/** What could tell where, or on what, the photo was taken: in any of these files. */
const TELLS = /TestCam|GPSLat|City Park|Baton Rouge|ISO6709|30\.4511|hello/;
const pixels = (b: Uint8Array) => sharp(b, { animated: true }).autoOrient().raw().toBuffer({ resolveWithObject: true });

describe("photo metadata", () => {
  it("covers one real file of every kind the buckets take", () => {
    expect(new Set(files.map((f) => mediaKind(read(f))))).toEqual(new Set(["jpeg", "png", "webp", "gif", "heif", "video"]));
    expect(files.length).toBeGreaterThan(8);
  });

  it("every picture and video type a bucket allows is one it can read", () => {
    const EXAMPLE: Record<string, string> = {
      "image/jpeg": "turned.jpg", "image/png": "turned.png", "image/webp": "turned.webp", "image/gif": "note.gif",
      "image/heic": "phone.heic", "video/quicktime": "phone.mov", "video/mp4": "phone.mov", "video/webm": "phone.webm",
    };
    // A drawing, not a photo: no camera writes one, and the queue leaves it out too.
    const allowed = new Set([...computeState().values()].flatMap((b) => b.mime ?? []).filter((t) => /^(image|video)\//.test(t) && t !== "image/svg+xml"));
    expect([...allowed].sort()).toEqual(Object.keys(EXAMPLE).sort());
    for (const name of Object.values(EXAMPLE)) expect(cleanMedia(read(name)).bytes, name).not.toBeNull();
  });

  it.each(files)("%s: the place is found, taken out, and a second pass changes nothing", (name) => {
    const before = read(name);
    const out = cleanMedia(before);
    expect(out.namesPlace, "found").toBe(true);
    expect(out.changed).toBe(true);
    expect(text(out.bytes!)).not.toMatch(TELLS);
    const again = cleanMedia(out.bytes!);
    expect(again).toMatchObject({ changed: false, namesPlace: false });
    // The input is never edited in place.
    expect(before).toEqual(read(name));
  });

  it.each(files.filter((f) => !/heic|mov|mp4|webm/.test(f)))("%s: the same pixels, the same way up", async (name) => {
    const [a, b] = await Promise.all([pixels(read(name)), pixels(cleanMedia(read(name)).bytes!)]);
    expect(b.info).toMatchObject({ width: a.info.width, height: a.info.height });
    expect(b.data.equals(a.data)).toBe(true);
  });

  it("a turned photo keeps its turn, and only that", async () => {
    for (const name of ["turned.jpg", "turned.png", "turned.webp"]) {
      expect((await sharp(read(name)).metadata()).orientation, name).toBe(6);
      const meta = await sharp(cleanMedia(read(name)).bytes!).metadata();
      expect(meta.orientation, name).toBe(6);
      expect(meta.exif!.length, name).toBeLessThan(40);
      expect(meta.xmp, name).toBeUndefined();
    }
    expect((await sharp(cleanMedia(read("upright.jpg")).bytes!).metadata()).exif).toBeUndefined();
  });

  it("the colour profile stays", async () => {
    const meta = async (b: Uint8Array) => (await sharp(b).metadata()).icc;
    expect(await meta(read("turned.jpg"))).toBeDefined();
    expect(await meta(cleanMedia(read("turned.jpg")).bytes!)).toEqual(await meta(read("turned.jpg")));
  });

  it("a HEIC or a video keeps its length, so nothing inside it moves", () => {
    for (const name of ["phone.heic", "phone.mov", "phone.webm", "recorded.webm", "drone.mp4", "drone.webm"]) expect(cleanMedia(read(name)).bytes!.length, name).toBe(read(name).length);
  });

  it.each(["phone.mov", "phone.webm", "recorded.webm", "drone.mp4", "drone.webm"])("%s: read in pieces of any length, the same file comes out", (name) => {
    const whole = cleanMedia(read(name)).bytes!;
    for (const length of [1, 7, 11, 64, 1000]) {
      // Read once to find what goes, and again to take it out, as cleanStoredPhoto.ts does.
      const first = new TagBlanker();
      const file = read(name);
      for (let at = 0; at < file.length; at += length) first.push(file.slice(at, at + length));
      expect(first.end(), `${length}`).not.toBeNull();
      const blanker = new TagBlanker(false, first.cuts);
      const out: Uint8Array[] = [];
      for (let at = 0; at < file.length; at += length) out.push(blanker.push(file.slice(at, at + length)).slice());
      const rest = blanker.end();
      expect(rest, `${length}`).not.toBeNull();
      expect(Buffer.concat([...out, rest!]).equals(Buffer.from(whole)), `${length}`).toBe(true);
      expect(blanker.namesPlace, `${length}`).toBe(true);
    }
  });

  it("a WebM whose picture data has no length either still loses the tags that come after it", () => {
    const file = Buffer.from(read("recorded.webm"));
    const tags = file.lastIndexOf(Buffer.from("1254c367", "hex"));
    const cluster = file.indexOf(Buffer.from("1f43b675", "hex"));
    expect(tags).toBeGreaterThan(0);
    expect(cluster).toBeGreaterThan(tags);
    // The length's own first byte says how many bytes it takes; all ones means "not known".
    const width = Math.clz32(file[cluster + 4]) - 23;
    const open = Buffer.from(file.subarray(cluster));
    open.fill(0xff, 4, 4 + width);
    open[4] = 0xff >> (width - 1);
    const late = new Uint8Array(Buffer.concat([file.subarray(0, tags), open, file.subarray(tags, cluster)]));
    const out = cleanMedia(late);
    expect(out).toMatchObject({ namesPlace: true, changed: true });
    expect(text(out.bytes!)).not.toMatch(TELLS);
  });

  describe("a position in a track of its own", () => {
    const drone = () => Buffer.from(read("drone.mp4"));
    /** `file` with the four letters `from` changed to `to`: the last ones before its tags, so the caption track's. */
    const renamed = (file: Buffer, from: string, to: string) => {
      const at = file.lastIndexOf(from, file.lastIndexOf("udta"));
      expect(at).toBeGreaterThan(0);
      file.write(to, at, "latin1");
      return new Uint8Array(file);
    };
    const box = (type: string, content = "") => {
      const b = Buffer.from(`\0\0\0\0${type}${content}`, "latin1");
      b.writeUInt32BE(b.length);
      return b;
    };

    // "sbtl": a drone's captions. "meta": a GoPro's or a phone's timed data.
    it.each(["sbtl", "meta", "text", "tmcd"])("a %s track goes, and not one byte of the picture or the sound", (handler) => {
      const file = Buffer.from(renamed(drone(), "sbtl", handler));
      const expected = Buffer.from(file);
      let captions = 0;
      for (let at = file.indexOf("[latitude"); at > 0; at = file.indexOf("[latitude", at + 1), captions++) {
        // Each caption is its length in two bytes, then its words.
        expected.fill(0, at - 2, at + file.readUInt16BE(at - 2));
      }
      expect(captions).toBe(2);
      const trak = file.lastIndexOf("trak");
      expected.fill(0, trak + 4, trak - 4 + file.readUInt32BE(trak - 4));
      expected.write("free", trak);
      const tags = file.lastIndexOf("udta");
      expected.fill(0, tags + 4, tags - 4 + file.readUInt32BE(tags - 4));
      expected.write("free", tags);
      const out = cleanMedia(new Uint8Array(file));
      expect(out).toMatchObject({ namesPlace: true, changed: true });
      expect(Buffer.from(out.bytes!).equals(expected)).toBe(true);
    });

    it("what cannot be followed to its data is never passed as clean", () => {
      const clean = Buffer.from(cleanMedia(read("drone.mp4")).bytes!);
      // In pieces (a live recording): fine with picture and sound alone, not when a third track's data is in them.
      expect(cleanMedia(new Uint8Array(Buffer.concat([clean, box("moof")]))).bytes).not.toBeNull();
      expect(cleanMedia(new Uint8Array(Buffer.concat([drone(), box("moof")]))).bytes).toBeNull();
      for (const table of ["hdlr", "stco", "stsc", "stsz"]) {
        expect(cleanMedia(renamed(drone(), table, "junk")).bytes, table).toBeNull();
      }
      // No index at all, one packed away, and a dashcam's index of positions.
      expect(cleanMedia(renamed(drone(), "moov", "skip")).bytes).toBeNull();
      expect(cleanMedia(new Uint8Array(Buffer.concat([drone().subarray(0, 32), box("moov", box("cmov", "zlib").toString("latin1"))]))).bytes).toBeNull();
      expect(cleanMedia(renamed(drone(), "udta", "gps ")).bytes).toBeNull();
    });

    it("a box nobody knows, or words left in empty space, are emptied too", () => {
      const clean = Buffer.from(cleanMedia(read("drone.mp4")).bytes!);
      for (const extra of [box("sefd", "30.4511"), box("free", "freeGPS 30.4511")]) {
        const out = cleanMedia(new Uint8Array(Buffer.concat([clean, extra])));
        expect(out).toMatchObject({ namesPlace: true, changed: true });
        expect(text(out.bytes!)).not.toMatch(TELLS);
        expect(cleanMedia(out.bytes!)).toMatchObject({ namesPlace: false, changed: false });
      }
    });
  });

  it("a tag too long to look through counts as naming a place", () => {
    const long = Buffer.alloc(2 * 1024 * 1024);
    long.writeUInt32BE(long.length, 0);
    long.write("udta", 4);
    const clean = cleanMedia(read("phone.mov")).bytes!;
    expect(cleanMedia(new Uint8Array(Buffer.concat([clean, long])))).toMatchObject({ namesPlace: true });
  });

  it("a second picture hidden after the first (a phone's motion or depth photo) goes, and its position counts", () => {
    const clean = cleanMedia(read("upright.jpg")).bytes!;
    const two = Buffer.concat([clean, read("turned.jpg")]);
    expect(cleanMedia(two)).toMatchObject({ namesPlace: true, bytes: clean });
  });

  it("a photo cut short is still cleaned", () => {
    const cut = read("turned.jpg").slice(0, -40);
    const out = cleanMedia(cut);
    expect(out.namesPlace).toBe(true);
    expect(text(out.bytes!)).not.toMatch(TELLS);
  });

  it("what is not a photo or video it can read is never passed as clean", () => {
    for (const bad of [new Uint8Array(0), new TextEncoder().encode("<svg onload=alert(1)></svg>"), read("turned.jpg").slice(0, 60), read("turned.png").slice(0, 60), read("phone.heic").slice(0, 100), read("phone.mov").slice(0, -20), read("phone.webm").slice(0, -20)]) {
      expect(cleanMedia(bad).bytes).toBeNull();
    }
  });
});
