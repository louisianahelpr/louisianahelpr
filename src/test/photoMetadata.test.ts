/**
 * SEC-03: a photo loses the place it was taken and nothing else (supabase/functions/_shared/photoMetadata.ts).
 *
 * Real files made by real encoders (Pillow, macOS sips for the HEIC, ffmpeg for the videos; recorded.webm is written the
 * way a browser records, with no lengths; drone.mp4 and drone.webm have picture, sound, and the position in a caption
 * track, as a drone writes it; fragments.mov and unfinished.mov are Apple's AVAssetWriter with movieFragmentInterval, the
 * first one finished, so its old index lies in the picture data, the second stopped half way), each with a GPS position in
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
 * @mutate supabase/functions/_shared/photoMetadata.ts |   const leftover = blanker.cut(out); |   const leftover = false;
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (this.bad \|\| (this.kind === "video" && this.shownTracks === 0)) return null; |     if (this.bad) return null;
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (this.kind === "video" && !this.webm() && !this.unused()) return null; |
 * @mutate supabase/functions/_shared/photoMetadata.ts |       if (stays === undefined) return false; |
 * @mutate supabase/functions/_shared/photoMetadata.ts |         if (run.from < from \|\| run.to > end) return false; |
 * @mutate supabase/functions/_shared/photoMetadata.ts |   return same === 1 \|\| same === real ? real : null; |   return same;
 * @mutate supabase/functions/_shared/photoMetadata.ts | unseen: blanker.unseen \|\| leftover | unseen: blanker.unseen
 * @mutate supabase/functions/_shared/photoMetadata.ts | if (this.tracks.get(track) === false) this.remove(box); | void box;
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (!handler \|\| handler.length < 12 \|\| |     if (!handler) return; if (
 * @mutate supabase/functions/_shared/photoMetadata.ts |     if (!runs \|\| this.tracks.has(number) \|\| |     if (!runs) return; if (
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
    for (const name of ["phone.heic", "phone.mov", "phone.webm", "recorded.webm", "drone.mp4", "drone.webm", "fragments.mov", "unfinished.mov", "dronefragments.mp4"]) expect(cleanMedia(read(name)).bytes!.length, name).toBe(read(name).length);
  });

  it.each(["phone.mov", "phone.webm", "recorded.webm", "drone.mp4", "drone.webm", "fragments.mov", "unfinished.mov", "dronefragments.mp4"])("%s: read in pieces of any length, the same file comes out", (name) => {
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
    const renamed = (file: Buffer, from: string, to: string, before = file.lastIndexOf("udta")) => {
      const at = file.lastIndexOf(from, before);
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
      // A fragment that belongs to no track, or whose first box does not say which.
      const live = Buffer.from(read("unfinished.mov"));
      const strange = Buffer.from(live);
      strange[strange.indexOf("tfhd") + 11] = 9;
      expect(cleanMedia(new Uint8Array(strange)).bytes).toBeNull();
      expect(cleanMedia(renamed(live, "tfhd", "junk", live.length)).bytes).toBeNull();
      // Picture said to lie outside the picture data.
      const outside = Buffer.from(clean);
      outside.writeUInt32BE(4, outside.indexOf("stco") + 12);
      expect(cleanMedia(new Uint8Array(outside)).bytes).toBeNull();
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

  describe("what a video writer leaves in the picture data", () => {
    /** Where the content of the box `type` starts and ends, the first one after `after`. */
    const at = (file: Buffer, type: string, after = 0) => {
      const name = file.indexOf(type, after);
      return [name + 4, name - 4 + file.readUInt32BE(name - 4)];
    };

    it("the old index of a clip saved in fragments goes, and not one byte of the picture or the sound", () => {
      const file = Buffer.from(read("fragments.mov"));
      const [from, to] = at(file, "mdat");
      const old = file.indexOf("30.4511");
      expect(old).toBeGreaterThan(from);
      expect(old).toBeLessThan(to);
      const out = Buffer.from(cleanMedia(read("fragments.mov")).bytes!);
      // Every sample, from the file's own tables: one chunk after another, each with its samples end to end.
      const used = new Uint8Array(file.length);
      let samples = 0;
      for (let t = file.indexOf("trak", to); t > 0; t = file.indexOf("trak", t + 4)) {
        const table = (type: string) => file.subarray(at(file, type, t)[0] + 4);
        const [stsc, stsz, stco] = [table("stsc"), table("stsz"), table("stco")];
        let n = 0;
        for (let c = 0; c < stco.readUInt32BE(0); c++) {
          let per = 0;
          for (let r = 0; r < stsc.readUInt32BE(0); r++) if (stsc.readUInt32BE(4 + r * 12) <= c + 1) per = stsc.readUInt32BE(8 + r * 12);
          let pos = stco.readUInt32BE(4 + c * 4);
          for (let i = 0; i < per; i++, n++) {
            const size = stsz.readUInt32BE(8 + n * 4);
            used.fill(1, pos, pos + size);
            pos += size;
          }
        }
        expect(n).toBe(stsz.readUInt32BE(4));
        samples += n;
      }
      expect(samples).toBeGreaterThan(20);
      for (let i = from; i < to; i++) if (out[i] !== (used[i] ? file[i] : 0)) expect.fail(`byte ${i}`);
    });

    it("in a clip still in fragments, a caption track's part of each one goes with it", () => {
      const count = (b: Uint8Array, name: string) => text(b).split(name).length - 1;
      const before = read("dronefragments.mp4");
      const after = cleanMedia(before).bytes!;
      for (const [name, tracks] of [["trak", 3], ["trex", 3]] as const) expect([count(before, name), count(after, name)], name).toEqual([tracks, tracks - 1]);
      expect(count(after, "traf")).toBeGreaterThan(1);
      expect(count(after, "traf")).toBeLessThan(count(before, "traf"));
    });

    it("anything else there that no picture or sound uses goes too, and empty space there is not a place", () => {
      const clean = Buffer.from(cleanMedia(read("phone.mov")).bytes!);
      const extra = (content: Buffer) => {
        const b = Buffer.alloc(8 + content.length);
        b.writeUInt32BE(b.length);
        b.write("mdat", 4);
        content.copy(b, 8);
        return new Uint8Array(Buffer.concat([clean, b]));
      };
      expect(cleanMedia(extra(Buffer.from("30.4511")))).toMatchObject({ namesPlace: true, changed: true, bytes: extra(Buffer.alloc(7)) });
      expect(cleanMedia(extra(Buffer.alloc(7)))).toMatchObject({ namesPlace: false, changed: false });
    });

    it("sound whose table counts single bytes (an old camera's) keeps all of it, or the clip is not read", () => {
      const box = (type: string, ...parts: (Buffer | number[])[]) => {
        const content = Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.concat(p.map((n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; })))));
        const head = Buffer.alloc(8);
        head.writeUInt32BE(8 + content.length);
        head.write(type, 4, "latin1");
        return Buffer.concat([head, content]);
      };
      /** 10 frames of two channels, 16 bits each: 40 bytes, then a position. */
      const camera = (codec: string, size: number) => {
        const data = Buffer.concat([Buffer.alloc(40, 0x55), Buffer.from("30.4511")]);
        const entry = Buffer.alloc(28);
        entry.writeUInt16BE(1, 6);
        entry.writeUInt16BE(2, 16);
        entry.writeUInt16BE(16, 18);
        const stbl = box("stbl", box("stsd", [0, 1], box(codec, entry)), box("stsc", [0, 1, 1, 10, 1]), box("stsz", [0, size, 10]), box("stco", [0, 1, 8]));
        const hdlr = box("hdlr", [0, 0], Buffer.from("soun"), Buffer.alloc(13));
        return new Uint8Array(Buffer.concat([box("mdat", data), box("moov", box("trak", box("tkhd", [0, 0, 0, 1]), box("mdia", hdlr, box("minf", stbl))))]));
      };
      for (const size of [1, 4]) {
        const out = Buffer.from(cleanMedia(camera("sowt", size)).bytes!);
        expect(out.subarray(8, 48).equals(Buffer.alloc(40, 0x55)), `${size}`).toBe(true);
        expect(out.subarray(48, 55).equals(Buffer.alloc(7)), `${size}`).toBe(true);
      }
      expect(cleanMedia(camera("sowt", 2)).bytes).toBeNull();
      expect(cleanMedia(camera("ima4", 1)).bytes).toBeNull();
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
