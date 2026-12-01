#!/usr/bin/env node
/**
 * Rewrites the live guide chunks after the 12-01 price + stock sweep (scripts/giftGuidePrices1201.mjs prices,
 * scripts/giftGuideSoldOut1201.mjs sold-out picks hidden until back), by the guides' own builders, like
 * scripts/kids-theme-moves.mjs (never scripts/gift-guide-picks.mjs, which rewrites many unrelated files from the Desktop
 * research): Her = her1121Picks(), Him = him1121Picks(), Kids = kids1121Picks(), each themed guide = themePicks1124(slug);
 * the 25 Days sponsors chunk (written only by the generator) takes its 12-01 prices in place. Then CHUNK_PICK_COUNTS and
 * the search index. Run it again after adding or removing a line in either list (a pick back in stock).
 *
 *   node scripts/gift-guide-sweep-1201.mjs
 *
 * Guard: src/test/giftGuideSoldOut1201.test.ts.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { her1121Picks } from "./giftGuideHer1121.mjs";
import { him1121Picks } from "./giftGuideHimKids1121.mjs";
import { THEME_GUIDES_1124 } from "../src/content/giftGuideLive.mjs";
import { themePicks1124 } from "./giftGuideThemes1124.mjs";
import { pickAt1201 } from "./giftGuidePrices1201.mjs";
import { onSale1201 } from "./giftGuideSoldOut1201.mjs";
import { writeKidsChunk } from "./kids-theme-moves.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const rel = (...p) => join(ROOT, ...p);
const chunkFile = (slug) => rel("src/content/giftGuidePicks", `${slug}.json`);

export function writeSweep1201() {
  const counts = {};
  const put = (slug, picks, rest = {}) => {
    writeFileSync(chunkFile(slug), `${JSON.stringify({ picks, ...rest })}\n`);
    counts[slug] = picks.length;
  };
  put("her", her1121Picks());
  put("him", him1121Picks());
  for (const slug of THEME_GUIDES_1124) put(slug, themePicks1124(slug));
  // The sponsors chunk keeps its order and every other field; only a 12-01 price (and a sold-out pick) changes.
  const sponsors = JSON.parse(readFileSync(chunkFile("25-days-sponsors"), "utf8"));
  const { picks: sp, ...spRest } = sponsors;
  put("25-days-sponsors", onSale1201(sp).map(pickAt1201), spRest);
  const file = rel("src/content/giftGuidePicks.ts");
  const src = readFileSync(file, "utf8");
  const re = /(export const CHUNK_PICK_COUNTS(?:: [^=]+)? = )(.*?);\n/;
  const m = src.match(re);
  if (!m) throw new Error("CHUNK_PICK_COUNTS not found");
  writeFileSync(file, src.replace(re, () => `${m[1]}${JSON.stringify({ ...JSON.parse(m[2]), ...counts })};\n`));
  // Kids last: its writer reads CHUNK_PICK_COUNTS again and sets its own entry.
  counts.kids = writeKidsChunk();
  return counts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(writeSweep1201()));
  execFileSync("node", [rel("scripts/gift-guide-search-index.mjs")], { stdio: "inherit" });
}
