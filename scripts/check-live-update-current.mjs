#!/usr/bin/env node
/**
 * LIVE (IOS-01): can the live update iPhones run still work with the live database?
 *
 * Reads the published manifest from the website, what that bundle says about itself (build-info.json; before that file
 * existed, the Terms version compiled into its TermsReconsentMount script), and the database's current_terms_version()
 * and client_compat_floor(). Red when the database is ahead of the bundle on either, or when an app change on main has
 * waited more than a week for a live update (IOS-06). The fix is always the same: publish one (docs/OTA_UPDATES.md).
 *
 *   node scripts/check-live-update-current.mjs
 *       env SUPABASE_ACCESS_TOKEN + SUPABASE_PROJECT_REF; needs full git history
 *       (LH_SUPABASE_API_BASE and LH_SITE_BASE for tests)
 * Exit status: zero when current, one when the app is behind, two when it could not read something (never clean).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { apiBase } from "./lib/apiBase.mjs";
import { BUILD_INFO_FILE, bundleDate, liveUpdateProblems, termsVersionInScript } from "./lib/liveUpdateInfo.mjs";

const SITE = "https://www.louisianahelpr.com";

function couldNot(msg) {
  console.error(`::error::could not check the iPhone live update: ${msg}`);
  process.exit(2);
}

async function get(url) {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) }).catch((e) => couldNot(`GET ${url}: ${e.message}`));
  if (!res.ok) couldNot(`GET ${url}: ${res.status}`);
  return res.text();
}

function json(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    return couldNot(`${what} is not JSON`);
  }
}

if (!process.env.SUPABASE_ACCESS_TOKEN || !process.env.SUPABASE_PROJECT_REF) couldNot("SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required");

// The database first: with no answer there is nothing to compare.
const api = apiBase(process.env.LH_SUPABASE_API_BASE, "https://api.supabase.com");
const res = await fetch(`${api}/v1/projects/${process.env.SUPABASE_PROJECT_REF}/database/query`, {
  method: "POST",
  headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify({ query: "select public.current_terms_version() as terms, public.client_compat_floor() as floor" }),
}).catch((e) => couldNot(`database: ${e.message}`));
const answer = await res.text();
if (!res.ok) couldNot(`database: Management API ${res.status} ${answer.slice(0, 200)}`);
const row = json(answer, "the database answer")?.[0];
if (typeof row?.terms !== "string" || !Number.isInteger(row?.floor)) couldNot("the database answered no Terms version or no floor");

const site = apiBase(process.env.LH_SITE_BASE, SITE);
const manifest = json(await get(`${site}/ota/ios/manifest.json`), "the live update manifest");
if (!Array.isArray(manifest?.files) || manifest.files.length === 0 || !bundleDate(manifest.bundle)) couldNot("the live update manifest lists no files or no bundle number");

/** One file of the bundle, as phones get it: at its own url, matching its signed hash. */
async function bundleFile(file) {
  const text = await get(String(file.url).replace(SITE, site));
  if (createHash("sha256").update(text).digest("hex") !== file.sha256) couldNot(`${file.name} on the website does not match the manifest, so phones refuse this update`);
  return text;
}

const stated = manifest.files.find((f) => f.name === BUILD_INFO_FILE);
const mount = manifest.files.find((f) => /^assets\/TermsReconsentMount-[\w-]+\.js$/.test(f.name));
let info;
if (stated) {
  const raw = json(await bundleFile(stated), BUILD_INFO_FILE);
  info = { termsVersion: raw.termsVersion ?? null, compatEpoch: Number.isInteger(raw.compatEpoch) ? raw.compatEpoch : couldNot(`${BUILD_INFO_FILE} has no compatEpoch`) };
} else if (mount) {
  info = { termsVersion: termsVersionInScript(await bundleFile(mount)), compatEpoch: null };
} else {
  couldNot(`live update ${manifest.bundle} has neither ${BUILD_INFO_FILE} nor a TermsReconsentMount script`);
}

let waiting;
try {
  const since = bundleDate(manifest.bundle).toISOString();
  const root = fileURLToPath(new URL("..", import.meta.url));
  if (execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: root, encoding: "utf8" }).trim() === "true") throw new Error("shallow clone: fetch full history");
  waiting = execFileSync("git", ["log", `--since=${since}`, "--format=%cI", "HEAD", "--", "src", "index.html"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
} catch (e) {
  couldNot(`git history: ${e.message}`);
}

console.log(`live update ${manifest.bundle}: Terms "${info.termsVersion}", data version ${info.compatEpoch ?? "not stated"}; database: Terms "${row.terms}", floor ${row.floor}; app changes waiting on main: ${waiting.length}`);
const problems = liveUpdateProblems({ bundle: manifest.bundle, info, db: row, waiting });
if (problems.length) {
  for (const p of problems) console.error(`::error::${p}`);
  console.error("::error::Publish a live update from current main: docs/OTA_UPDATES.md, \"Shipping an update\".");
  process.exit(1);
}
console.log("OK: the live update is current with the database.");
