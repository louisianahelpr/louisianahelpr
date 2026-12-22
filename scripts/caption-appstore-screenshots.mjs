// The App Store search page shows only the first few pictures, so each one says in words what the app does
// (FTU-1567). This puts a caption above every raw frame, in the order a newcomer should meet them, and writes the
// exact pixel sizes `deliver` maps to a device slot.
//
//   1. shoot the raw frames:  e2e/happy-path/appstore-screenshots.spec.ts (it names them <device>-<raw>.jpg)
//   2. caption them:          node scripts/caption-appstore-screenshots.mjs <raw dir> [out dir]
//
// Guard: src/test/appStoreShotsAreCaptioned.test.ts.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Store order. `raw` is the frame the spec shoots, `out` the name that sorts it into place. */
export const FRAMES = [
  { raw: "04-post-job", out: "01-post-job", caption: "Hire local help\nfor any job" },
  { raw: "02-jobs", out: "02-jobs", caption: "Find paid work\nnear you" },
  { raw: "07-selling", out: "03-selling", caption: "Sell your stuff\nto neighbors" },
  { raw: "05-declutter", out: "04-declutter", caption: "Buy used finds\nclose to home" },
  { raw: "03-job", out: "05-job", caption: "Your money is held\nuntil the job is done" },
  { raw: "08-messages", out: "06-messages", caption: "Chat in the app\nbefore you hire" },
  { raw: "01-home", out: "07-home", caption: "One account\ndoes it all" },
];

/** Exact store sizes, and how the caption and the frame share them. */
export const DEVICES = {
  iphone69: { w: 1320, h: 2868, band: 470, frame: 1080, font: 124, radius: 72 },
  ipad13: { w: 2048, h: 2732, band: 400, frame: 1720, font: 128, radius: 44 },
};

/** 300 KB a picture: the fastlane/ cap in scripts/check-asset-weight.mjs. */
const MAX_BYTES = 300 * 1024;

async function main(rawDir, outDir) {
  const { chromium } = await import("@playwright/test");
  const b64 = (p) => readFileSync(p).toString("base64");
  const font = b64("public/fonts/bodoni-moda-normal-latin.woff2");
  // Every raw frame is read before anything is written, so the raw and out folders may be the same one.
  const jobs = Object.entries(DEVICES).flatMap(([key, d]) =>
    FRAMES.map((f) => ({ key, d, f, src: b64(join(rawDir, `${key}-${f.raw}.jpg`)) })));
  mkdirSync(outDir, { recursive: true });
  for (const f of readdirSync(outDir)) if (/^(iphone69|ipad13)-.*\.jpg$/.test(f)) rmSync(join(outDir, f));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const { key, d, f, src } of jobs) {
    await page.setViewportSize({ width: d.w, height: d.h });
    await page.setContent(`<style>
      @font-face{font-family:Bodoni;src:url(data:font/woff2;base64,${font});font-weight:400 900}
      *{margin:0;box-sizing:border-box}
      body{width:${d.w}px;height:${d.h}px;background:#1F3A2B;overflow:hidden}
      h1{height:${d.band}px;display:flex;align-items:center;justify-content:center;text-align:center;white-space:pre-line;
        font:500 ${d.font}px/1.12 Bodoni;color:#FCF7EE;padding-top:24px}
      img{display:block;width:${d.frame}px;margin:0 auto;border-radius:${d.radius}px;box-shadow:0 0 0 4px #C0935A,0 24px 70px rgba(0,0,0,.45)}
    </style><h1>${f.caption}</h1><img src="data:image/jpeg;base64,${src}">`);
    await page.evaluate(async () => { await document.fonts.ready; await document.images[0].decode(); });
    // Under scripts/check-asset-weight.mjs's fastlane cap: a photo-heavy frame steps its quality down until it fits.
    let shot;
    for (let quality = 88; quality >= 60; quality -= 4) {
      shot = await page.screenshot({ type: "jpeg", quality });
      if (shot.length <= MAX_BYTES) break;
    }
    writeFileSync(join(outDir, `${key}-${f.out}.jpg`), shot);
  }
  await browser.close();
  console.log(`${jobs.length} captioned screenshots in ${outDir}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [raw, out = "fastlane/screenshots/en-US"] = process.argv.slice(2);
  if (!raw || !existsSync(raw)) {
    console.error("Usage: node scripts/caption-appstore-screenshots.mjs <raw dir> [out dir]");
    process.exit(2);
  }
  await main(raw, out);
}
