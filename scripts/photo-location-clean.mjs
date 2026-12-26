#!/usr/bin/env node
/**
 * SEC-03: takes the location out of the photos and videos ALREADY in storage, in place: same bucket, same path, same
 * type and cache time, so no link changes, and the picture itself is copied, never re-encoded. New uploads are cleaned
 * on the way in (photo-upload, photo-clean); this is for what was there before.
 *
 *   node scripts/photo-location-clean.mjs
 *       DRY RUN (the default): reads every photo and video in every bucket, public and private, and prints counts per
 *       bucket. No name, member or position is ever printed. Writes nothing. Exit 3 when a public file still has one.
 *
 *   node scripts/photo-location-clean.mjs --apply --backup-dir ~/.lh-private/photo-originals-<date>
 *       Copies each original to that folder first (readable by you only, never inside a git checkout: this repo is
 *       public), re-saves it (unless its member replaced it meanwhile), reads it back, then scans everything again. Then asks for each re-saved public photo at the
 *       address everyone uses, for up to 3 minutes: a copy kept in front of storage can still be the old one. Exit 0 only
 *       when none is left and no public link serves an old copy.
 *
 *   node scripts/photo-location-clean.mjs --check-links --backup-dir <the same folder>
 *       Read-only: asks those public links again, from the list in the folder. For when --apply ended with old copies.
 *
 *   --max-files N   refuse to write when more than N files are found (default 100; anything but a whole number is refused)
 *
 * A file named here is one with a GPS block, or with tags that can name a place (IPTC, XMP or video location tags), so
 * the count is higher than the audit's 17, which counted GPS positions alone.
 *
 * --apply needs migration 20261226065128 live and refuses without it: storage leaves a file the server writes with no
 * owner, and that migration's photo_keep_owner trigger is what keeps it the member's.
 *
 * Env: SUPABASE_URL (or SUPABASE_PROJECT_REF), SUPABASE_SERVICE_ROLE_KEY.
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { checkLinks, cleanFiles, scanFiles } from "./lib/photoLocationClean.mjs";
import { httpError, withTransientRetry } from "./lib/storageBackup.mjs";
import { supabaseBase } from "./lib/apiBase.mjs";
import { assertFreshCheckout } from "./lib/freshCheckout.mjs";

// Refuse to write prod from a stale checkout (Q?stale-shared-checkout-writes).
assertFreshCheckout(import.meta.url);

const args = process.argv.slice(2);
const opt = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
const APPLY = args.includes("--apply");
const CHECK_LINKS = args.includes("--check-links");
const MAX_FILES = args.includes("--max-files") ? (/^\d+$/.test(opt("max-files") ?? "") ? Number(opt("max-files")) : null) : 100;

const REF = process.env.SUPABASE_PROJECT_REF;
const BASE = supabaseBase(process.env.SUPABASE_URL ?? (REF ? `https://${REF}.supabase.co` : ""));
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

async function api(method, path, { headers = {}, body } = {}) {
  return withTransientRetry(async () => {
    const res = await fetch(`${BASE}${path}`, {
      method, body, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, ...headers }, signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw httpError(res.status, res.headers.get("retry-after"));
    return res;
  });
}
const json = (method, path, body) =>
  api(method, path, { headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) }).then((r) => r.json());
const enc = (name) => name.split("/").map(encodeURIComponent).join("/");

async function listFiles() {
  const files = [];
  for (const b of await json("GET", "/storage/v1/bucket")) {
    const folders = [""];
    while (folders.length) {
      const prefix = folders.pop();
      for (let offset = 0; ; offset += 1000) {
        const page = await json("POST", `/storage/v1/object/list/${b.id}`, { prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
        for (const o of page) {
          const name = prefix ? `${prefix}/${o.name}` : o.name;
          if (o.id === null) folders.push(name);
          else files.push({ bucket: b.id, public: b.public === true, name, mimetype: o.metadata?.mimetype ?? "", cacheControl: o.metadata?.cacheControl ?? "" });
        }
        if (page.length < 1000) break;
      }
    }
  }
  if (!files.length) throw new Error("storage listed no files at all: the scan proves nothing");
  return files;
}

/** What storage holds now: a new address every time, so a copy kept in front of it is never the answer. */
let reads = 0;
const download = async (f) =>
  new Uint8Array(await (await api("GET", `/storage/v1/object/authenticated/${f.bucket}/${enc(f.name)}?read=${Date.now()}-${++reads}`)).arrayBuffer());

/** The address the site and the app use, asked as a stranger would: no key, no cache-busting. */
async function publicCopy(f) {
  return withTransientRetry(async () => {
    const res = await fetch(`${BASE}/storage/v1/object/public/${f.bucket}/${enc(f.name)}${f.query ?? ""}`, { signal: AbortSignal.timeout(120_000) });
    // Storage answers 400 with "404" in the body for a file that is not there.
    if (res.status === 404 || (res.status === 400 && /not.?found/i.test(await res.text()))) return null;
    if (!res.ok) throw httpError(res.status, res.headers.get("retry-after"));
    return new Uint8Array(await res.arrayBuffer());
  });
}

/**
 * A profile links its photo as <address>?t=<when>, and a copy is kept for each full address, so those are asked for too.
 * avatar_url is the only column with such links (every public column that holds a photo link read on prod, 2026-12-26).
 */
async function withProfileLinks(files) {
  const rows = await json("GET", "/rest/v1/profiles?select=avatar_url&avatar_url=like.*%3F*&limit=1000");
  if (rows.length >= 1000) throw new Error("1000 profile links read and there may be more: page this read");
  return files.flatMap((f) => [f, ...rows
    .map((r) => r.avatar_url.split(`/object/public/${f.bucket}/${enc(f.name)}?`)[1])
    .filter(Boolean).map((q) => ({ ...f, query: `?${q}` }))]);
}

/** How many of the photos listed in the backup folder still go out with their location, or could not be asked for. */
async function linksLeft(dir) {
  const list = join(dir, "cleaned.jsonl");
  let files = existsSync(list) ? readFileSync(list, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  // A second run lists a photo again.
  files = [...new Map(files.map((f) => [`${f.bucket}/${f.name}`, f])).values()];
  const r = await checkLinks({ files: await withProfileLinks(files), publicCopy, ...(process.env.LH_LINK_WAIT_MS && { wait: () => new Promise((go) => setTimeout(go, Number(process.env.LH_LINK_WAIT_MS))) }) });
  console.log(`\npublic links: ${r.clean} serve the cleaned photo; ${r.old} still serve the old one; ${r.gone} no longer there; ${r.errors.length} could not be read`);
  if (r.old) console.log("::error::an old copy is still served in front of storage. Purge it, or wait for it to expire, then run --check-links again with the same --backup-dir");
  for (const e of r.errors) console.log(`::error::${e}`);
  // Every photo "gone" is a wrong address, not a proof.
  const noProof = r.gone > 0 && r.clean + r.old === 0;
  if (noProof) console.log("::error::no public link answered with a photo, so this proves nothing");
  return r.old + r.errors.length + (noProof ? 1 : 0);
}

async function scan(title) {
  const files = await listFiles();
  const result = await scanFiles({
    files, download,
    onProgress: (done, total) => { if (done % 200 === 0) console.log(`  read ${done} of ${total}`); },
  });
  console.log(`\n${title}`);
  console.table(result.byBucket);
  const sum = (key, only = () => true) => Object.values(result.byBucket).filter(only).reduce((n, b) => n + b[key], 0);
  console.log(`with location: ${sum("withLocation")} (${sum("withLocation", (b) => b.public)} in public buckets); checked: ${sum("checked")}; could not be read as a photo or video: ${sum("unreadable")}; failed downloads: ${result.errors.length}`);
  if (result.errors.length) throw new Error(`${result.errors.length} file(s) could not be downloaded, so the count is not complete: ${result.errors[0]}`);
  return { ...result, publicLeft: sum("withLocation", (b) => b.public), left: sum("withLocation") };
}

function backupFolder() {
  const given = opt("backup-dir");
  if (!given || given.startsWith("--")) throw new Error("--apply and --check-links need --backup-dir <a private folder>");
  const dir = resolve(given);
  for (let d = dir; d !== dirname(d); d = dirname(d)) {
    if (existsSync(join(d, ".git"))) throw new Error("--backup-dir is inside a git checkout, and this repo is public. Use a folder under ~/.lh-private");
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  return dir;
}

async function apply(found, dir) {
  if (found.length > MAX_FILES) throw new Error(`${found.length} files found, over --max-files ${MAX_FILES}: nothing was written`);
  try {
    await json("POST", "/rest/v1/rpc/photo_clean_still_due", { p_bucket: "avatars", p_name: "-", p_version: "-" });
  } catch (e) {
    throw new Error(`migration 20261226065128 is not live (${e.message}): nothing was written`);
  }
  const { cleaned, changed, errors } = await cleanFiles({
    found, download,
    backup: (rel, bytes) => {
      const to = join(dir, rel);
      mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
      // "wx" never writes over a backup that is there: an earlier run kept it, and the check below reads it back.
      try {
        writeFileSync(to, bytes, { mode: 0o600, flag: "wx" });
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
    },
    readBackup: (rel) => new Uint8Array(readFileSync(join(dir, rel))),
    upload: async (f, bytes) => {
      await api("PUT", `/storage/v1/object/${f.bucket}/${enc(f.name)}`, {
        body: bytes,
        headers: { "Content-Type": f.mimetype, "x-upsert": "true", "cache-control": "max-age=3600", ...(f.cacheControl && { "cache-control": f.cacheControl }) },
      });
    },
    record: (row) => appendFileSync(join(dir, "cleaned.jsonl"), `${JSON.stringify(row)}\n`, { mode: 0o600 }),
  });
  console.log(`\nre-saved ${cleaned} of ${found.length}; originals in ${dir}`);
  if (changed) console.log(`${changed} changed while this ran and were left alone: the count below says whether a new one has a location`);
  for (const e of errors) console.log(`::error::${e}`);
  return errors.length;
}

try {
  if (MAX_FILES === null) throw new Error("--max-files needs a whole number: nothing was read or written");
  if (!BASE || !KEY) throw new Error("needs SUPABASE_URL (or SUPABASE_PROJECT_REF) and SUPABASE_SERVICE_ROLE_KEY");
  if (CHECK_LINKS) process.exit((await linksLeft(backupFolder())) ? 1 : 0);
  const before = await scan(APPLY ? "Before" : "Dry run: nothing was written");
  if (!APPLY) process.exit(before.publicLeft ? 3 : 0);
  const dir = backupFolder();
  const failed = await apply(before.found, dir);
  const after = await scan("After");
  const oldLinks = await linksLeft(dir);
  process.exit(failed || after.left || oldLinks ? 1 : 0);
} catch (e) {
  console.error(`::error::${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
