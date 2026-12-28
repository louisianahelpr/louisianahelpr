/**
 * SEC-03: a stored video is cleaned without ever being held whole (supabase/functions/_shared/cleanStoredPhoto.ts).
 *
 * The first version held about four copies of it. On a 49 MB video that took the process to 410 MB (local Deno,
 * 2026-12-26) and an edge function has 256, so a video near the app's 50 MB limit could never be cleaned and would have
 * stayed public with its location. Here a 49 MB video goes through, and what is pinned is how much of it is out at once.
 *
 * @mutate supabase/functions/_shared/cleanStoredPhoto.ts |       await save(withoutTags(again, scan.size, scan.cuts)); |       await save(new Uint8Array(await new Response(withoutTags(again, scan.size, scan.cuts)).arrayBuffer()));
 * @mutate supabase/functions/_shared/cleanStoredPhoto.ts |       if (!rest \|\| seen !== size \|\| !sameCuts(blanker.cuts, cuts)) throw |       if (!rest \|\| !sameCuts(blanker.cuts, cuts)) throw
 * @mutate supabase/functions/_shared/cleanStoredPhoto.ts |       if (!rest \|\| seen !== size \|\| !sameCuts(blanker.cuts, cuts)) throw |       if (!rest \|\| seen !== size) throw
 * @mutate supabase/functions/_shared/cleanStoredPhoto.ts |   const blanker = new TagBlanker(false, cuts);\n  let seen = 0;\n  return video.pipeThrough( |   const blanker = new TagBlanker();\n  let seen = 0;\n  return video.pipeThrough(
 * @mutate supabase/functions/_shared/cleanStoredPhoto.ts |       if (!scan.namesPlace) { |       if (false) {
 * @mutate supabase/functions/_shared/cleanStoredPhoto.ts | if (!look \|\| !(await hasLeftover(look, scan.size, scan.cuts))) return | if (true) return
 * @mutate supabase/functions/_shared/cleanStoredPhoto.ts |   if (photo.size > PHOTO_MAX_BYTES) return |   if (false) return
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanStoredPhoto, PHOTO_MAX_BYTES } from "../../supabase/functions/_shared/cleanStoredPhoto";
import { cleanMedia } from "../../supabase/functions/_shared/photoMetadata";

const fixture = (n: string) => new Uint8Array(readFileSync(resolve(__dirname, "fixtures/photoLocation", n)));
const PIECE = 64 * 1024;
const VIDEO = { path: "job/scope-video.mov", contentType: "video/quicktime", cacheControl: "max-age=3600" };

/** `start`, then `filler` bytes of picture data made up as they are asked for: nothing here holds the video either. */
function store(start: Uint8Array, filler = 0) {
  const seen = { reads: 0, sent: 0, mostOut: 0, tail: new Uint8Array(0) as Uint8Array, saved: [] as { bytes: number; opts: unknown }[] };
  const head = new Uint8Array(start.length + (filler ? 8 : 0));
  head.set(start);
  if (filler) {
    new DataView(head.buffer).setUint32(start.length, filler + 8);
    head.set(new TextEncoder().encode("mdat"), start.length + 4);
  }
  const video = () => {
    seen.reads++;
    let left = filler;
    let first = true;
    seen.sent = 0;
    return new ReadableStream<Uint8Array>({
      pull(c) {
        const piece = first ? head.slice() : new Uint8Array(Math.min(PIECE, left)).fill(0x55);
        if (!first) left -= piece.length;
        first = false;
        if (piece.length > 0) c.enqueue(piece);
        seen.sent += piece.length;
        if (left <= 0) c.close();
      },
    }, { highWaterMark: 0 });
  };
  const bucket = {
    download: () => Object.assign(
      // Asking for the whole file at once is what a video must never do.
      Promise.resolve({ data: filler ? null : new Blob([start as BlobPart]), error: filler ? { message: "read whole" } : null }),
      { asStream: async () => ({ data: video(), error: null }) },
    ),
    upload: async (_path: string, body: Uint8Array | ReadableStream<Uint8Array>, opts: unknown) => {
      let bytes = 0;
      if (body instanceof Uint8Array) {
        bytes = body.length;
        seen.mostOut = Math.max(seen.mostOut, bytes);
        seen.tail = body;
      } else {
        const reader = body.getReader();
        for (;;) {
          const { done, value: piece } = await reader.read();
          if (done) break;
          seen.mostOut = Math.max(seen.mostOut, seen.sent - bytes);
          if (bytes === 0) seen.tail = piece.slice();
          bytes += piece.length;
        }
      }
      seen.saved.push({ bytes, opts });
      return { data: {}, error: null };
    },
  };
  return { bucket, seen };
}

describe("cleanStoredPhoto", () => {
  it("a 49 MB video loses its location with less than 1 MB of it out at a time", async () => {
    const mov = fixture("phone.mov");
    expect(mov.length).toBeGreaterThan(2000);
    const { bucket, seen } = store(mov, 49 * 1024 * 1024);
    const size = mov.length + 8 + 49 * 1024 * 1024;
    expect(await cleanStoredPhoto(bucket, VIDEO)).toEqual({ outcome: "cleaned", size });
    expect(seen.saved).toEqual([{ bytes: size, opts: { contentType: "video/quicktime", upsert: true, cacheControl: "3600", duplex: "half" } }]);
    expect(seen.mostOut).toBeLessThan(1024 * 1024);
    expect(seen.tail.subarray(0, mov.length)).toEqual(cleanMedia(mov).bytes);
  });

  it("a position in a track of its own goes too, though the file says where it is only at its end", async () => {
    const mp4 = fixture("drone.mp4");
    expect(Buffer.from(mp4).indexOf("moov")).toBeGreaterThan(Buffer.from(mp4).indexOf("[latitude"));
    const { bucket, seen } = store(mp4, 3 * PIECE);
    expect(await cleanStoredPhoto(bucket, { ...VIDEO, contentType: "video/mp4" })).toMatchObject({ outcome: "cleaned" });
    expect(Buffer.from(seen.tail).includes("30.4511")).toBe(false);
    expect(seen.tail.subarray(0, mp4.length)).toEqual(cleanMedia(mp4).bytes);
  });

  it("what a video writer left in the picture data goes, in a 49 MB video too, and then there is nothing left to do", async () => {
    // Its tags are out already, so what is left in the picture data is all that names the place.
    const mov = Buffer.from(fixture("fragments.mov"));
    mov.fill(0, mov.lastIndexOf("meta") + 4);
    mov.write("free", mov.lastIndexOf("meta"));
    expect(mov.includes("30.4511")).toBe(true);
    const { bucket, seen } = store(new Uint8Array(mov), 49 * 1024 * 1024);
    expect(await cleanStoredPhoto(bucket, VIDEO)).toMatchObject({ outcome: "cleaned" });
    expect(seen.mostOut).toBeLessThan(1024 * 1024);
    const out = seen.tail.slice(0, mov.length);
    expect(Buffer.from(out).includes("30.4511")).toBe(false);
    const again = store(out);
    expect(await cleanStoredPhoto(again.bucket, VIDEO)).toMatchObject({ outcome: "already_clean" });
    expect(again.seen.saved).toEqual([]);
  });

  it("a video with nothing to take out is read once and never written", async () => {
    const { bucket, seen } = store(cleanMedia(fixture("phone.webm")).bytes!);
    expect(await cleanStoredPhoto(bucket, { ...VIDEO, contentType: "video/webm" })).toMatchObject({ outcome: "already_clean" });
    expect(seen).toMatchObject({ reads: 1, saved: [] });
  });

  it("a video replaced while it is being written fails the write, so what is kept is never a mix", async () => {
    const { bucket, seen } = store(fixture("phone.mov"));
    const first = bucket.download();
    const longer = store(new Uint8Array([...fixture("phone.mov"), 0, 0, 0, 8, 0x66, 0x72, 0x65, 0x65]));
    let n = 0;
    const swapped = { ...bucket, download: () => (n++ === 0 ? first : longer.bucket.download()) };
    await expect(cleanStoredPhoto(swapped, VIDEO)).rejects.toThrow(/changed while/);
    expect(seen.saved).toEqual([]);
  });

  it("nor is one of the same length whose sound lies elsewhere", async () => {
    const mp4 = fixture("drone.mp4");
    const moved = Buffer.from(mp4);
    const sound = moved.indexOf("stco", moved.indexOf("soun")) + 12;
    moved.writeUInt32BE(moved.readUInt32BE(sound) + 1, sound);
    const { bucket, seen } = store(mp4);
    const first = bucket.download();
    let n = 0;
    const swapped = { ...bucket, download: () => (n++ === 0 ? first : store(new Uint8Array(moved)).bucket.download()) };
    await expect(cleanStoredPhoto(swapped, { ...VIDEO, contentType: "video/mp4" })).rejects.toThrow(/changed while/);
    expect(seen.saved).toEqual([]);
  });

  it("nothing is written when the video went away meanwhile, and one it cannot read is never called clean", async () => {
    const a = store(fixture("phone.mov"));
    expect(await cleanStoredPhoto(a.bucket, VIDEO, async () => false)).toEqual({ outcome: "gone" });
    const b = store(new TextEncoder().encode("not a video at all, whatever its name says"));
    expect(await cleanStoredPhoto(b.bucket, VIDEO)).toEqual({ outcome: "unreadable" });
    const c = store(fixture("phone.mov").slice(0, -20));
    expect(await cleanStoredPhoto(c.bucket, VIDEO)).toEqual({ outcome: "unreadable" });
    expect([...a.seen.saved, ...b.seen.saved, ...c.seen.saved]).toEqual([]);
  });

  it("a photo sent under a video's name is cleaned as the photo it is", async () => {
    const { bucket, seen } = store(fixture("turned.jpg"));
    expect(await cleanStoredPhoto(bucket, VIDEO)).toMatchObject({ outcome: "cleaned" });
    expect(seen.tail).toEqual(cleanMedia(fixture("turned.jpg")).bytes);
  });

  it("a photo over the limit is said to be too big, not unreadable", async () => {
    const photo = new Uint8Array(PHOTO_MAX_BYTES + 1);
    photo.set(fixture("turned.jpg"));
    const { bucket, seen } = store(photo);
    expect(await cleanStoredPhoto(bucket, { path: "a", contentType: "image/jpeg" })).toEqual({ outcome: "too_big" });
    expect(seen.saved).toEqual([]);
  });
});
