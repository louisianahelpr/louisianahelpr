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

/**
 * Store order. `raw` is the frame the spec shoots, `out` the name that sorts it into place. The first picture answers
 * "what is this?" for a stranger, so it shows the tops of two screens (`panels`): hiring, and used things for sale.
 */
export const FRAMES = [
  { panels: ["04-post-job", "05-declutter"], out: "01-what-it-is", caption: "Hire local help.\nBuy and sell nearby." },
  { raw: "04-post-job", out: "02-post-job", caption: "Hire local help\nfor any job" },
  { raw: "02-jobs", out: "03-jobs", caption: "Find paid work\nnear you" },
  { raw: "05-declutter", out: "04-declutter", caption: "Buy used finds\nclose to home" },
  { raw: "06-declutter-item", out: "05-item", caption: "Pick it up, or\nhave it delivered" },
  { raw: "07-selling", out: "06-selling", caption: "Sell your stuff\nto neighbors" },
  { raw: "03-job", out: "07-job", caption: "The pay is held until\nthe job is done" },
  { raw: "08-messages", out: "08-messages", caption: "Chat in the app\nbefore the job" },
];

/** Exact store sizes, how the caption and the frame share them, and the two panel heights of the first picture. */
export const DEVICES = {
  iphone69: { w: 1320, h: 2868, band: 470, frame: 1080, font: 124, radius: 72, panels: [1112, 1205] },
  ipad13: { w: 2048, h: 2732, band: 400, frame: 1600, font: 128, radius: 44, panels: [1110, 1130] },
};

/** 300 KB a picture: the fastlane/ cap in scripts/check-asset-weight.mjs. */
const MAX_BYTES = 300 * 1024;

async function main(rawDir, outDir) {
  const { chromium } = await import("@playwright/test");
  const b64 = (p) => readFileSync(p).toString("base64");
  const font = b64("public/fonts/bodoni-moda-normal-latin.woff2");
  // Every raw frame is read before anything is written, so the raw and out folders may be the same one.
  const jobs = Object.entries(DEVICES).flatMap(([key, d]) =>
    FRAMES.map((f) => ({ key, d, f, srcs: (f.panels ?? [f.raw]).map((r) => b64(join(rawDir, `${key}-${r}.jpg`))) })));
  mkdirSync(outDir, { recursive: true });
  for (const f of readdirSync(outDir)) if (/^(iphone69|ipad13)-.*\.jpg$/.test(f)) rmSync(join(outDir, f));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const { key, d, f, srcs } of jobs) {
    await page.setViewportSize({ width: d.w, height: d.h });
    await page.setContent(`<style>
      @font-face{font-family:Bodoni;src:url(data:font/woff2;base64,${font});font-weight:400 900}
      *{margin:0;box-sizing:border-box}
      body{width:${d.w}px;height:${d.h}px;background:#1F3A2B;overflow:hidden}
      h1{height:${d.band}px;display:flex;align-items:center;justify-content:center;text-align:center;white-space:pre-line;
        font:500 ${d.font}px/1.12 Bodoni;color:#FCF7EE;padding-top:24px}
      div{width:${d.frame}px;margin:0 auto 34px;overflow:hidden;border-radius:${d.radius}px;box-shadow:0 0 0 4px #C0935A,0 24px 70px rgba(0,0,0,.45)}
      img{display:block;width:100%}
    </style><h1>${f.caption}</h1>${srcs.map((src, i) => `<div${f.panels ? ` style="height:${d.panels[i]}px"` : ""}><img src="data:image/jpeg;base64,${src}"></div>`).join("")}`);
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode())); });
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
