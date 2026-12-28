import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEVICES, FRAMES } from "../../scripts/caption-appstore-screenshots.mjs";
import { blankComments } from "./helpers/blankNonCode";

// FTU-1567. The store pictures had no words on them and opened on a signed-in dashboard, so a newcomer could not
// tell what the app does. The set is now made by scripts/caption-appstore-screenshots.mjs, one caption per frame.
// FTU-1566, IOS-07 (owner 12-27: "fix all these now"): the frames are shot as the iPhone app draws them, with real photos.
// @mutate scripts/caption-appstore-screenshots.mjs | out: "01-what-it-is" | out: "09-what-it-is"
// @mutate e2e/happy-path/appstore-screenshots.spec.ts | await asTheIphoneApp(page); | await Promise.resolve();
// @mutate e2e/happy-path/store-photos/SOURCES.md | \| guitar.jpg | \| banjo.jpg
const DIR = "fastlane/screenshots/en-US";
const PHOTOS = "e2e/happy-path/store-photos";

/** Width and height from the JPEG's start-of-frame marker. */
function jpegSize(buf: Buffer): [number, number] {
  for (let i = 2; i < buf.length; i += 2 + buf.readUInt16BE(i + 2)) {
    if (buf[i + 1] >= 0xc0 && buf[i + 1] <= 0xc2) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
  }
  throw new Error("no size in this JPEG");
}

describe("App Store pictures say what the app does", () => {
  it("the folder holds exactly the captioned set", () => {
    const want = Object.keys(DEVICES).flatMap((d) => FRAMES.map((f) => `${d}-${f.out}.jpg`)).sort();
    expect(want.length).toBeGreaterThan(12);
    expect(readdirSync(DIR).filter((f) => /\.(jpe?g|png)$/.test(f)).sort()).toEqual(want);
    expect(FRAMES.every((f) => f.caption.trim().length > 0)).toBe(true);
  });

  it("the first picture shows hiring and used things together, and no picture is the signed-in home", () => {
    const order = [...FRAMES].sort((a, b) => a.out.localeCompare(b.out));
    expect(order[0].panels).toEqual(["04-post-job", "05-declutter"]);
    expect(order[0].caption).toMatch(/Hire[\s\S]*Buy and sell/);
    expect(order.slice(1, 4).map((f) => f.raw)).toEqual(["04-post-job", "02-jobs", "05-declutter"]);
    expect(order.flatMap((f) => f.panels ?? [f.raw])).not.toContain("01-home");
  });

  it("the frames are the app's own screens, and every sample photo has a public domain source", () => {
    const spec = blankComments(readFileSync("e2e/happy-path/appstore-screenshots.spec.ts", "utf8"));
    expect(spec).toContain("await asTheIphoneApp(page);");
    expect(spec).toContain("seen.match(NEVER)");
    expect(spec).not.toMatch(/\p{Extended_Pictographic}/u);
    const photos = readdirSync(PHOTOS).filter((f) => f.endsWith(".jpg")).sort();
    expect(photos.length).toBeGreaterThan(8);
    const used = [...spec.matchAll(/\bfile: "([a-z-]+)"/g)].map((m) => `${m[1]}.jpg`).sort();
    expect(used).toEqual(photos);
    const rows = readFileSync(`${PHOTOS}/SOURCES.md`, "utf8").split("\n").filter((l) => /^\| \S+\.jpg /.test(l));
    expect(rows.map((l) => l.split("|")[1].trim()).sort()).toEqual(photos);
    for (const l of rows) expect(l).toMatch(/<https:\/\/commons\.wikimedia\.org\/wiki\/File:[^>]+> \| \[CC0 1\.0\]/);
  });

  it("every picture is the exact size its device slot takes", () => {
    for (const [key, d] of Object.entries(DEVICES)) {
      for (const f of FRAMES) expect(jpegSize(readFileSync(`${DIR}/${key}-${f.out}.jpg`)), f.out).toEqual([d.w, d.h]);
    }
  });
});
