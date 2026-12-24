import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEVICES, FRAMES } from "../../scripts/caption-appstore-screenshots.mjs";

// FTU-1567. The store pictures had no words on them and opened on a signed-in dashboard, so a newcomer could not
// tell what the app does. The set is now made by scripts/caption-appstore-screenshots.mjs, one caption per frame.
// @mutate scripts/caption-appstore-screenshots.mjs | out: "01-post-job" | out: "08-post-job"
const DIR = "fastlane/screenshots/en-US";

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

  it("hiring, working, selling and buying come before the signed-in home", () => {
    const order = [...FRAMES].sort((a, b) => a.out.localeCompare(b.out)).map((f) => f.raw);
    expect(order.slice(0, 4)).toEqual(["04-post-job", "02-jobs", "07-selling", "05-declutter"]);
    expect(order.slice(-1)[0]).toBe("01-home");
  });

  it("every picture is the exact size its device slot takes", () => {
    for (const [key, d] of Object.entries(DEVICES)) {
      for (const f of FRAMES) expect(jpegSize(readFileSync(`${DIR}/${key}-${f.out}.jpg`)), f.out).toEqual([d.w, d.h]);
    }
  });
});
