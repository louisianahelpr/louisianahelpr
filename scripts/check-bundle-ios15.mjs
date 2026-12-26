#!/usr/bin/env node
/**
 * IOS-02: no built script may hold syntax iOS 15 cannot read.
 *
 * The App Store lets iOS 15.0 install the app. One newer construct makes a whole file, and every file importing it, a
 * syntax error there: on 2026-12-25 a single class static block (iOS 16.4) in a shared Radix chunk kept Post a job,
 * Messages, Sell, Support, Legal and member profiles from opening. The build target (vite.config.ts) rewrites what it
 * can; this reads what was built, copied files included, so nothing depends on the setting being right.
 *
 *   node scripts/check-bundle-ios15.mjs [dist/assets]      runs in `npm run build` and `npm run build:ios`
 *
 * Fast: a file is parsed only when its text could hold one of these. Every rule is syntax with no runtime way out;
 * missing FUNCTIONS (crypto.randomUUID, AbortSignal.timeout) are covered in src and guarded by
 * src/test/iphoneRunsOnIos15.test.ts.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseAst } from "vite";

/** Text that could be one of the constructs below. Broad on purpose: a miss here is a miss for good. */
const MAYBE = /static\s*\{|\(\?<[=!]|\(\?[ims-]+:|\/[dgimsuy]*v[dgimsuy]*\b|\bwith\s*\{|\busing\s+[\w$]/;

function regexProblem({ pattern, flags }) {
  if (flags.includes("v")) return "a regular expression with the v flag (iOS 17)";
  // Drop escapes and character classes, where these characters are literal.
  const bare = pattern.replace(/\\./g, "").replace(/\[[^\]]*\]/g, "");
  if (/\(\?<[=!]/.test(bare)) return "a regular expression that looks behind (iOS 16.4)";
  if (/\(\?[ims]*-?[ims]+:/.test(bare)) return "a regular expression with inline flags (iOS 18.4)";
  return null;
}

function nodeProblem(n) {
  if (n.type === "StaticBlock") return "a class static block (iOS 16.4)";
  if (n.type === "Literal" && n.regex) return regexProblem(n.regex);
  if (n.type === "VariableDeclaration" && /using$/.test(n.kind)) return "a using declaration (no iOS version)";
  if (Array.isArray(n.attributes) && n.attributes.length && /^(Import|Export)/.test(n.type)) return "import attributes (iOS 17.2)";
  return null;
}

/** What in this script iOS 15 cannot read: [{ what, offset }]. Throws when the script does not parse at all. */
export function newerThanIos15(code) {
  if (!MAYBE.test(code)) return [];
  const out = [];
  const stack = [parseAst(code)];
  while (stack.length) {
    const n = stack.pop();
    if (Array.isArray(n)) {
      for (const x of n) if (x && typeof x === "object") stack.push(x);
      continue;
    }
    if (typeof n.type === "string") {
      const what = nodeProblem(n);
      if (what) out.push({ what, offset: n.start });
    }
    for (const k in n) if (n[k] && typeof n[k] === "object" && k !== "regex" && k !== "value") stack.push(n[k]);
    // Class members and object properties keep their code under `value`.
    if (n.value && typeof n.value === "object" && typeof n.value.type === "string") stack.push(n.value);
  }
  return out.sort((a, b) => a.offset - b.offset);
}

export function checkDir(dir) {
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.m?js$/.test(f)) : [];
  if (files.length === 0) return { errors: [`no scripts in ${dir}: build first (a check of nothing is not a pass)`], scanned: 0 };
  const errors = [];
  for (const f of files) {
    for (const { what, offset } of newerThanIos15(readFileSync(join(dir, f), "utf8"))) errors.push(`${f} at ${offset}: ${what}`);
  }
  return { errors, scanned: files.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { errors, scanned } = checkDir(process.argv[2] ?? "dist/assets");
  if (errors.length) {
    for (const e of errors) console.error(`::error::${e}`);
    console.error("::error::iOS 15 stops at each of these with a syntax error, and so does every screen that loads the file. Rewrite it (build.target in vite.config.ts, or scripts/lib/pdfWorkerIos15.mjs for a copied file).");
    process.exit(1);
  }
  console.log(`check-bundle-ios15: ${scanned} scripts, all readable by iOS 15.`);
}
