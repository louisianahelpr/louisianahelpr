#!/usr/bin/env node
/**
 * LIVE (IOS-01): can the live update iPhones run still work with the live database?
 *
 * Reads the published manifest from the website, what that bundle says about itself (build-info.json; before that file
 * existed, the Terms version compiled into its TermsReconsentMount script), and the database's current_terms_version()
 * and client_compat_floor(). Red when the database is ahead of the bundle on either, or when an app change on main has
 * waited more than a week for a live update (IOS-06). The fix for those: publish one (docs/OTA_UPDATES.md).
 *
 * Also red when phones cannot be getting it: a file whose bytes on the website no longer match the signed list (one is
 * enough for every iPhone to refuse the whole update: 2026-12-14 to 12-22), or no iPhone start reported from the newest
 * update or the one before it in 3 days.
 *
 *   node scripts/check-live-update-current.mjs
 *       env SUPABASE_ACCESS_TOKEN + SUPABASE_PROJECT_REF; needs full git history
 *       (LH_SUPABASE_API_BASE and LH_SITE_BASE for tests)
 * Exit status: zero when current, one when the app is behind, two when it could not read something (never clean).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { ROBOT_EVENT_SQL } from "./lib/analyticsFreshness.mjs";
import { apiBase } from "./lib/apiBase.mjs";
import { BUILD_INFO_FILE, PHONE_REPORT_DAYS, REPORTS_STARTS, bundleDate, liveUpdateProblems, phoneProblems, termsVersionInScript } from "./lib/liveUpdateInfo.mjs";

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
  body: JSON.stringify({
    read_only: true,
    // The two answers are read out of the functions' own bodies: the read-only role may not run either. A body that no
    // longer holds one plain value answers null, which is "could not check", never clean.
    query: `select
      (select substring(prosrc from '^\\s*SELECT ''([A-Z][a-z]{2} [0-9]{4})''(::text)?\\s*;?\\s*$') from pg_proc where oid = to_regprocedure('public.current_terms_version()')) as terms,
      (select substring(prosrc from '^\\s*SELECT ([0-9]+)\\s*;?\\s*$')::int from pg_proc where oid = to_regprocedure('public.client_compat_floor()')) as floor,
      (select coalesce(json_agg(p), '[]'::json) from (
        select properties->>'running' as bundle, count(*)::int as starts from public.analytics_events e
         where NOT ${ROBOT_EVENT_SQL} and event = 'app_live_update' and platform = 'ios' and properties->>'step' = 'started'
           and created_at > now() - interval '${PHONE_REPORT_DAYS} days'
         group by 1 order by 2 desc limit 20) p) as phones`,
  }),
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

// Every file kept at a website path, and a different 40 of the hosted ones each hour.
const wrong = [];
const hosted = (f) => String(f.url).endsWith(`/ota/ios/files/${f.sha256}`);
const own = manifest.files.filter(hosted);
const step = Math.max(1, Math.ceil(own.length / 40));
const toRead = [...manifest.files.filter((f) => !hosted(f)), ...own.filter((_, i) => i % step === new Date().getUTCHours() % step)];
for (let i = 0; i < toRead.length; i += 8) {
  await Promise.all(toRead.slice(i, i + 8).map(async (f) => {
    const r = await fetch(String(f.url).replace(SITE, site), { cache: "no-store", signal: AbortSignal.timeout(30_000) }).catch((e) => couldNot(`GET ${f.url}: ${e.message}`));
    if (r.status >= 500) couldNot(`GET ${f.url}: ${r.status}`);
    if (!r.ok || createHash("sha256").update(Buffer.from(await r.arrayBuffer())).digest("hex") !== f.sha256) wrong.push(f.name);
  }));
}

let waiting;
let previous = null;
let judged;
try {
  const since = bundleDate(manifest.bundle).toISOString();
  const root = fileURLToPath(new URL("..", import.meta.url));
  if (execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: root, encoding: "utf8" }).trim() === "true") throw new Error("shallow clone: fetch full history");
  waiting = execFileSync("git", ["log", `--since=${since}`, "--format=%cI", "HEAD", "--", "src", "index.html"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const releases = git("log", "-30", "--format=%H %cI", "--", "public/ota/ios/manifest.json").split("\n").filter(Boolean).map((l) => l.split(" "));
  for (const [commit] of releases) {
    const b = JSON.parse(git("show", `${commit}:public/ota/ios/manifest.json`)).bundle;
    if (b < manifest.bundle) { previous = b; break; }
  }
  // Phones are asked for only once an update that reports its starts has been out for the whole window.
  const settled = releases.find(([, at]) => Date.now() - Date.parse(at) > PHONE_REPORT_DAYS * 86_400_000);
  judged = !!settled && git("show", `${settled[0]}:src/lib/ota/otaUpdater.ts`).includes(REPORTS_STARTS);
} catch (e) {
  couldNot(`git history: ${e.message}`);
}
if (judged && !Array.isArray(row.phones)) couldNot("the database answered no list of iPhone starts");

console.log(`live update ${manifest.bundle}: Terms "${info.termsVersion}", data version ${info.compatEpoch ?? "not stated"}; database: Terms "${row.terms}", floor ${row.floor}; app changes waiting on main: ${waiting.length}; files read back: ${toRead.length}`);
console.log(`iPhone starts in ${PHONE_REPORT_DAYS} days: ${JSON.stringify(row.phones ?? [])}${judged ? "" : " (not judged yet: no update that reports its starts has been out that long)"}`);
const problems = liveUpdateProblems({ bundle: manifest.bundle, info, db: row, waiting });
if (wrong.length) problems.push(`${wrong.length} file(s) on the website do not match live update ${manifest.bundle}, so every iPhone refuses all of it: ${wrong.slice(0, 5).join(", ")}`);
if (judged) problems.push(...phoneProblems({ bundle: manifest.bundle, previous, phones: row.phones }));
if (problems.length) {
  for (const p of problems) console.error(`::error::${p}`);
  console.error("::error::Publish a live update from current main: docs/OTA_UPDATES.md, \"Shipping an update\".");
  process.exit(1);
}
console.log("OK: the live update is current with the database.");
