#!/usr/bin/env node
/**
 * No console.log from OUR code in a built bundle (docs/OPEN.md Q2842).
 *
 * deploy.yml's old guard grepped dist/assets/*.js for `console.log` and skipped chunks by a hand-kept list of vendor
 * file names; the list went stale in April 2026 (pdf.js, Vercel Insights, the social-login lib, jspdf) and the lane
 * stayed red. Vite's minifier (oxc) does not strip console.* (vite.config.ts, OBS-004), so the question is not "is
 * the word in a chunk" but "does any console.log in a chunk come from src/". The build writes hidden sourcemaps
 * (build.sourcemap "hidden"), so each occurrence is mapped back to its original file: one under node_modules is a
 * vendor's (a logger property, a feature check) and passes; one under src/ fails the check. A chunk with an occurrence
 * but no map, or a position the map cannot place, fails too: an occurrence nobody can attribute is not proven safe.
 *
 * Usage: node scripts/check-bundle-console-log.mjs [dist/assets]
 * Exit: 0 clean; 1 an app console.log, an unattributable one, or no bundle at all.
 */
import { PDF_WORKER_ID, pdfWorkerForIos15 } from "./lib/pdfWorkerIos15.mjs";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { SourceMapConsumer } from "source-map-js";

const NEEDLE = /console\.log\b/g;

/** 1-based line and 0-based column of a character offset. */
export function lineCol(text, offset) {
  let line = 1;
  let last = -1;
  for (let i = text.indexOf("\n"); i !== -1 && i < offset; i = text.indexOf("\n", i + 1)) {
    line += 1;
    last = i;
  }
  return { line, column: offset - last - 1 };
}

/** Is an original source path first-party (src/), as opposed to a dependency or a bundler shim? */
export function isAppSource(source) {
  if (!source) return false;
  const s = source.replace(/\\/g, "/");
  if (/(^|\/)node_modules\//.test(s)) return false;
  return /(^|\/)src\//.test(s);
}

/**
 * Every console.log in one chunk, attributed. `map` is the parsed sourcemap or null.
 * Returns [{ offset, source, verdict: "vendor" | "app" | "unattributed" }].
 */
export function attribute(code, map) {
  const hits = [];
  const consumer = map ? new SourceMapConsumer(map) : null;
  for (const m of code.matchAll(NEEDLE)) {
    if (!consumer) {
      hits.push({ offset: m.index, source: null, verdict: "unattributed" });
      continue;
    }
    const { line, column } = lineCol(code, m.index);
    const pos = consumer.originalPositionFor({ line, column, bias: SourceMapConsumer.GREATEST_LOWER_BOUND });
    const source = pos.source ?? null;
    hits.push({ offset: m.index, source, verdict: !source ? "unattributed" : isAppSource(source) ? "app" : "vendor" });
  }
  return hits;
}

/**
 * A file Vite copies verbatim has no sourcemap: a package file src/ imports with `?url` (PdfPages.tsx's
 * `pdfjs-dist/legacy/build/pdf.worker.min.mjs?url`, measured 2026-11-29: the emitted pdf.worker.min-*.js is
 * byte-identical to it). Returns the contents of every such package file, so an unmapped chunk that equals one of them
 * is attributed to that package by its bytes, never by its name.
 */
export function urlImportedPackageFiles(srcDir = "src", nodeModules = "node_modules") {
  const out = new Map();
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx?|mjs|jsx?)$/.test(e.name)) {
        for (const m of readFileSync(p, "utf8").matchAll(/from\s+["']([^"'.][^"']*)\?url["']/g)) {
          const file = join(nodeModules, m[1]);
          if (!existsSync(file)) continue;
          const code = readFileSync(file, "utf8");
          // The one copied file the build rewrites (one static block, for iOS 15).
          out.set(m[1], m[1] === PDF_WORKER_ID ? pdfWorkerForIos15(code) : code);
        }
      }
    }
  };
  if (existsSync(srcDir)) walk(srcDir);
  return out;
}

export function checkDir(dir, copied = urlImportedPackageFiles()) {
  if (!existsSync(dir)) return { errors: [`${dir} does not exist: build first`], scanned: 0 };
  const files = readdirSync(dir).filter((f) => f.endsWith(".js"));
  if (files.length === 0) return { errors: [`no ${dir}/*.js to scan: the check would pass on nothing`], scanned: 0 };
  const errors = [];
  const copies = new Set(copied.values());
  for (const f of files) {
    const code = readFileSync(join(dir, f), "utf8");
    if (!NEEDLE.test(code)) continue;
    NEEDLE.lastIndex = 0;
    const mapPath = join(dir, `${f}.map`);
    const map = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, "utf8")) : null;
    if (!map && copies.has(code)) continue; // a package file copied byte for byte (a ?url import): the package's

    for (const h of attribute(code, map)) {
      if (h.verdict === "app") errors.push(`${f}: console.log from ${h.source}`);
      else if (h.verdict === "unattributed") errors.push(`${f}: console.log at offset ${h.offset} that ${map ? "the sourcemap cannot place" : "has no sourcemap"}`);
    }
  }
  return { errors, scanned: files.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = process.argv[2] ?? "dist/assets";
  const { errors, scanned } = checkDir(dir);
  if (errors.length) {
    for (const e of errors) console.error(`::error::${e}`);
    console.error(`::error::${errors.length} console.log call(s) in the bundle are ours or unattributable. Remove the call (or gate it behind import.meta.env.DEV); never skip a chunk by name.`);
    process.exit(1);
  }
  console.log(`check-bundle-console-log: ${scanned} chunk(s) scanned; every console.log is a dependency's.`);
}
