#!/usr/bin/env node
/**
 * Makes evidence from a live-site test run safe to upload (SEC-01, 2026-12-25).
 *
 * WHY. This repo is PUBLIC: any GitHub account can download its Actions
 * artifacts. The browser suites run on the real backend as the test accounts,
 * one of them an admin, and uploaded Playwright traces, videos and screenshots
 * as they were. One trace held the whole member list (370 rows) and a working
 * admin login.
 *
 * WHAT. The files are packed and encrypted with a passphrase only the repo's
 * secrets hold (E2E_EVIDENCE_PASSPHRASE), the way db-backup.yml encrypts the
 * database, and only the encrypted file and a count of what is in it are
 * uploaded. No passphrase, or a short one: nothing raw is kept at all, only the
 * counts. File names never appear in the summary (the press suite names its
 * screenshots after the control it pressed, which can be a member's name).
 *
 *   seal:  SEAL_PASSPHRASE=… node scripts/ci/seal-evidence.mjs seal --out <dir> --name <name> <path>…
 *   open:  SEAL_PASSPHRASE=… node scripts/ci/seal-evidence.mjs open <file>.sealed <into-dir>
 *
 * Node's own crypto (scrypt key, AES-256-GCM), not gpg: the Mac that opens
 * these has no gpg. Workflows call it through .github/actions/safe-evidence.
 * Guard: src/test/liveEvidenceStaysPrivate.test.ts.
 */
import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { closeSync, createReadStream, createWriteStream, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const MAGIC = Buffer.from("LHSEAL1\n");
const TAG = 16;
/** The file sits on a public page for days, open to offline guessing. */
export const MIN_PASSPHRASE = 24;

const keyFor = (passphrase, salt) => scryptSync(passphrase, salt, 32, { N: 1 << 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });

/** Every regular file under `paths`, skipping dot files and folders (session caches, .env) and links. */
export function collect(paths) {
  const out = [];
  const walk = (p) => {
    const st = lstatSync(p, { throwIfNoEntry: false });
    if (!st) return;
    if (st.isDirectory()) {
      for (const n of readdirSync(p)) if (!n.startsWith(".")) walk(join(p, n));
    } else if (st.isFile()) out.push(p);
  };
  for (const p of paths) walk(resolve(p.replace(/^~(?=\/)/, homedir())));
  return [...new Set(out)];
}

/** What was captured, by kind of file. Counts only: a file name can carry a member's name. */
export function summarize(files, { name, sealed, why }) {
  const byKind = {};
  let bytes = 0;
  for (const f of files) {
    const kind = /^\.[a-z0-9]{1,5}$/i.test(extname(f)) ? extname(f).slice(1).toLowerCase() : "other";
    byKind[kind] = (byKind[kind] ?? 0) + 1;
    bytes += statSync(f).size;
  }
  return { name, sealed, why, files: files.length, bytes, byKind };
}

export async function encryptFile(from, to, passphrase) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(passphrase, salt), iv);
  const out = createWriteStream(to, { mode: 0o600 });
  out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(createReadStream(from), cipher, async function* (source) {
    yield* source;
    yield cipher.getAuthTag();
  }, out);
}

export async function decryptFile(from, to, passphrase) {
  const head = Buffer.alloc(MAGIC.length + 28);
  const tag = Buffer.alloc(TAG);
  // One open file for the size, the header, the tag and the body, so all four are read from the same file.
  const fd = openSync(from, "r");
  try {
    const { size } = fstatSync(fd);
    if (size < head.length + TAG) throw new Error(`${from} is not a sealed evidence file`);
    readSync(fd, head, 0, head.length, 0);
    readSync(fd, tag, 0, TAG, size - TAG);
    await decryptBody({ from, fd, head, tag, end: size - TAG - 1, to, passphrase });
  } finally {
    closeSync(fd);
  }
}

async function decryptBody({ from, fd, head, tag, end, to, passphrase }) {
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error(`${from} is not a sealed evidence file`);
  const salt = head.subarray(MAGIC.length, MAGIC.length + 16);
  const decipher = createDecipheriv("aes-256-gcm", keyFor(passphrase, salt), head.subarray(MAGIC.length + 16));
  decipher.setAuthTag(tag);
  const body = end >= head.length ? createReadStream("", { fd, autoClose: false, start: head.length, end }) : (async function* () {})();
  await pipeline(body, decipher, createWriteStream(to, { mode: 0o600 }));
}

/** Seal `paths` into `<outDir>/<name>.sealed` beside `<name>.summary.json`. Returns the summary. */
export async function seal({ paths, outDir, name, passphrase }) {
  if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error(`unusable evidence name "${name}"`);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const files = collect(paths);
  const usable = (passphrase ?? "").length >= MIN_PASSPHRASE;
  let summary;
  if (!files.length) summary = summarize(files, { name, sealed: false, why: "the run left no evidence files" });
  else if (!usable) summary = summarize(files, { name, sealed: false, why: `not kept: E2E_EVIDENCE_PASSPHRASE is not set, or is shorter than ${MIN_PASSPHRASE} characters` });
  else {
    const work = mkdtempSync(join(tmpdir(), "seal-"));
    try {
      const list = join(work, "files");
      // Relative to / so files inside and outside the checkout pack alike.
      const base = process.cwd();
      const inside = files.every((f) => !relative(base, f).startsWith(".."));
      const root = inside ? base : "/";
      writeFileSync(list, files.map((f) => `${relative(root, f)}\0`).join(""));
      const tar = join(work, "evidence.tar.gz");
      execFileSync("tar", ["-czf", tar, "-C", root, "--null", "-T", list], { stdio: ["ignore", "ignore", "inherit"] });
      await encryptFile(tar, join(outDir, `${name}.sealed`), passphrase);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
    summary = summarize(files, { name, sealed: true, why: "open with scripts/ci/seal-evidence.mjs open" });
  }
  writeFileSync(join(outDir, `${name}.summary.json`), `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

export async function open({ file, into, passphrase }) {
  mkdirSync(into, { recursive: true, mode: 0o700 });
  const work = mkdtempSync(join(tmpdir(), "unseal-"));
  try {
    const tar = join(work, "evidence.tar.gz");
    await decryptFile(file, tar, passphrase);
    execFileSync("tar", ["-xzf", tar, "-C", into], { stdio: ["ignore", "ignore", "inherit"] });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function main([cmd, ...args]) {
  const passphrase = process.env.SEAL_PASSPHRASE ?? "";
  if (cmd === "seal") {
    const take = (flag) => {
      const i = args.indexOf(flag);
      if (i < 0 || !args[i + 1]) throw new Error(`seal needs ${flag} <value>`);
      return args.splice(i, 2)[1];
    };
    const outDir = take("--out");
    const name = take("--name");
    // SEAL_PATHS: a workflow's newline-separated path list.
    const paths = [...args, ...(process.env.SEAL_PATHS ?? "").split("\n").map((l) => l.trim()).filter(Boolean)];
    const s = await seal({ paths, outDir, name, passphrase });
    console.log(`${name}: ${s.files} file(s), ${s.sealed ? "encrypted" : `NOT kept (${s.why})`}`);
    if (s.files && !s.sealed) console.log(`::warning title=Evidence not kept::${name}: ${s.why}`);
    return;
  }
  if (cmd === "open" && args.length === 2) {
    if (!passphrase) throw new Error("SEAL_PASSPHRASE is not set");
    await open({ file: args[0], into: isAbsolute(args[1]) ? args[1] : resolve(args[1]), passphrase });
    return;
  }
  throw new Error("usage: seal-evidence.mjs seal --out <dir> --name <name> <path>… | open <file>.sealed <into-dir>");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`seal-evidence: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
