/**
 * SEC-03: scripts/photo-location-clean.mjs re-saves the photos already stored, in place, only after a private copy of
 * the original is safe. Driven with a storage that lives in memory and real photos (fixtures/photoLocation); the CLI
 * itself only runs against a server started here.
 *
 * @mutate scripts/lib/photoLocationClean.mjs |       if (sha256(await download(f)) !== sha256(original)) { |       if (false) {
 * @mutate scripts/photo-location-clean.mjs |   if (MAX_FILES === null) throw |   if (false) throw
 * @mutate scripts/photo-location-clean.mjs | }?read=${Date.now()}-${++reads}` | }`
 * @mutate scripts/lib/photoLocationClean.mjs |         else if (cleaned.namesPlace) { |         else if (false) {
 * @mutate scripts/lib/photoLocationClean.mjs |       if (!kept \|\| sha256(kept) !== sha256(original)) throw | if (false) throw
 * @mutate scripts/lib/photoLocationClean.mjs |       if (sha256(now) !== sha256(out.bytes)) throw | if (false) throw
 * @mutate scripts/photo-location-clean.mjs |   if (!APPLY) process.exit( | if (false) process.exit(
 * @mutate scripts/photo-location-clean.mjs |   if (found.length > MAX_FILES) throw | if (false) throw
 * @mutate scripts/photo-location-clean.mjs |     if (existsSync(join(d, ".git"))) throw | if (false) throw
 * @mutate scripts/photo-location-clean.mjs |   process.exit(failed \|\| after.left \|\| oldLinks ? 1 : 0); |   process.exit(failed \|\| after.left ? 1 : 0);
 * @mutate scripts/photo-location-clean.mjs | files: await withProfileLinks(files), | files,
 * @mutate scripts/lib/photoLocationClean.mjs |         else if (cleaned.bytes && !cleaned.namesPlace) clean++; |         else if (cleaned.bytes) clean++;
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkLinks, cleanFiles, scanFiles, type StoredFile } from "../../scripts/lib/photoLocationClean.mjs";
import { cleanMedia } from "../../supabase/functions/_shared/photoMetadata";

const ROOT = resolve(__dirname, "../..");
const fixture = (n: string) => new Uint8Array(readFileSync(resolve(__dirname, "fixtures/photoLocation", n)));
const GPS = fixture("turned.jpg");
const CLEAN = cleanMedia(GPS).bytes!;
const file = (bucket: string, name: string, mimetype = "image/jpeg"): StoredFile => ({ bucket, public: bucket === "avatars", name, mimetype, cacheControl: "max-age=3600" });

describe("scan and clean", () => {
  const store = new Map<string, Uint8Array>();
  const kept = new Map<string, Uint8Array>();
  const events: string[] = [];
  const io = {
    download: async (f: StoredFile) => store.get(f.name)!,
    backup: (rel: string, b: Uint8Array) => { events.push(`backup ${rel}`); kept.set(rel, b); },
    readBackup: (rel: string) => kept.get(rel) ?? null,
    upload: async (f: StoredFile, b: Uint8Array) => { events.push(`upload ${f.name}`); store.set(f.name, b); },
    record: () => undefined,
  };
  const files = [file("avatars", "u/a.jpg"), file("avatars", "u/b.jpg"), file("proof-photos", "u/c.jpg"), file("proof-photos", "u/d.pdf", "application/pdf"), file("proof-photos", "u/junk.jpg")];
  beforeEach(() => {
    store.clear(); kept.clear(); events.length = 0;
    for (const [n, b] of Object.entries({ "u/a.jpg": GPS, "u/b.jpg": CLEAN, "u/c.jpg": fixture("upright.jpg"), "u/d.pdf": GPS, "u/junk.jpg": new Uint8Array(20) })) store.set(n, b);
  });

  it("counts per bucket, and finds only the ones that name a place", async () => {
    expect(GPS.length).toBeGreaterThan(1000);
    const r = await scanFiles({ files, download: io.download });
    expect(r.byBucket).toEqual({
      avatars: { public: true, files: 2, checked: 2, withLocation: 1, unreadable: 0 },
      "proof-photos": { public: false, files: 3, checked: 2, withLocation: 1, unreadable: 1 },
    });
    expect(r.found.map((f) => f.name)).toEqual(["u/a.jpg", "u/c.jpg"]);
  });

  it("keeps the original first, then writes over the same path, and a second scan finds none", async () => {
    const { found } = await scanFiles({ files, download: io.download });
    expect(await cleanFiles({ found, ...io })).toEqual({ cleaned: 2, changed: 0, errors: [] });
    expect(events).toEqual(["backup avatars/u/a.jpg", "upload u/a.jpg", "backup proof-photos/u/c.jpg", "upload u/c.jpg"]);
    expect(kept.get("avatars/u/a.jpg")).toEqual(GPS);
    expect(store.get("u/a.jpg")).toEqual(CLEAN);
    expect((await scanFiles({ files, download: io.download })).found).toEqual([]);
  });

  it("a photo its member replaced after it was read is left as they put it, and counted", async () => {
    const newer = fixture("upright.jpg");
    // The new photo arrives while the old one is being copied to the backup.
    const readBackup = (rel: string) => { store.set("u/a.jpg", newer); return kept.get(rel) ?? null; };
    expect(await cleanFiles({ found: [files[0]], ...io, readBackup })).toEqual({ cleaned: 0, changed: 1, errors: [] });
    expect(store.get("u/a.jpg")).toBe(newer);
    expect(events).toEqual(["backup avatars/u/a.jpg"]);
  });

  it("a bad backup copy means the photo is not touched, and storage serving anything else is an error", async () => {
    const found = [files[0]];
    expect(await cleanFiles({ found, ...io, readBackup: () => new Uint8Array(3) })).toMatchObject({ cleaned: 0, errors: [expect.stringMatching(/not touched/)] });
    expect(events).toEqual(["backup avatars/u/a.jpg"]);
    expect(await cleanFiles({ found, ...io, upload: async () => undefined })).toMatchObject({ cleaned: 0, errors: [expect.stringMatching(/does not serve/)] });
  });
});

describe("the public links afterwards", () => {
  const files = [file("avatars", "u/a.jpg"), file("proof-photos", "u/c.jpg")];

  it("asks again until the old copy is gone, and never for a private file", async () => {
    const served = [GPS, GPS, CLEAN];
    const asked: string[] = [];
    const publicCopy = async (f: { name: string }) => { asked.push(f.name); return served.shift()!; };
    expect(await checkLinks({ files, publicCopy, wait: async () => undefined })).toEqual({ clean: 1, gone: 0, old: 0, errors: [] });
    expect(asked).toEqual(["u/a.jpg", "u/a.jpg", "u/a.jpg"]);
  });

  it("gives up with the old copy counted; a deleted photo and an unreadable answer are told apart", async () => {
    const check = (publicCopy: () => Promise<Uint8Array | null>) => checkLinks({ files, publicCopy, tries: 3, wait: async () => undefined });
    expect(await check(async () => GPS)).toMatchObject({ clean: 0, old: 1 });
    expect(await check(async () => new Uint8Array(20))).toMatchObject({ clean: 0, old: 1 });
    expect(await check(async () => null)).toMatchObject({ gone: 1, old: 0 });
    expect(await check(async () => { throw new Error("down"); })).toMatchObject({ errors: [expect.stringMatching(/down/)] });
  });
});

describe("the command", () => {
  /** Where a run with its "not inside a git checkout" check gone would write: taken away again, so it is never committed. */
  const IN_REPO = join(ROOT, "dist-backup-test");
  /** What the copy in front of storage still serves, by full address; without an entry it serves what is stored. */
  const inFront = new Map<string, Uint8Array>();
  let server: Server;
  let dir: string;
  let stored: Uint8Array;
  let live: boolean;
  /** Every address a stored file was read at. */
  const reads: string[] = [];
  /** What the member puts there after the script has read the photo this many times. */
  let replaceAfter: number;
  const writes: { url: string; headers: Record<string, unknown> }[] = [];

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "lh-photo-"));
    stored = GPS; live = true; writes.length = 0; reads.length = 0; replaceAfter = Infinity; inFront.clear();
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c)).on("end", () => {
        const body = Buffer.concat(chunks);
        const send = (v: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
        const url = req.url!;
        if (url === "/storage/v1/bucket") return send([{ id: "avatars", public: true }]);
        if (url.startsWith("/storage/v1/object/list/")) {
          const { prefix } = JSON.parse(body.toString());
          return send(prefix === "" ? [{ name: "folder-one", id: null }] : [{ name: "avatar.jpg", id: "1", metadata: { mimetype: "image/jpeg", cacheControl: "max-age=3600" } }]);
        }
        if (url.startsWith("/storage/v1/object/authenticated/")) {
          reads.push(url);
          res.writeHead(200);
          res.end(stored);
          if (reads.length === replaceAfter) stored = fixture("upright.jpg");
          return;
        }
        if (url.startsWith("/storage/v1/object/public/")) { res.writeHead(200); return res.end(inFront.get(url) ?? stored); }
        if (url.startsWith("/rest/v1/profiles?")) return send([{ avatar_url: `https://x.supabase.co${LINK}?t=17` }]);
        if (url.startsWith("/rest/v1/rpc/")) return send(false, live ? 200 : 404);
        writes.push({ url: `${req.method} ${url}`, headers: req.headers });
        stored = new Uint8Array(body);
        return send({ Key: "k" });
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  });
  afterEach(() => { server.close(); for (const d of [dir, IN_REPO]) rmSync(d, { recursive: true, force: true }); });
  const LINK = "/storage/v1/object/public/avatars/folder-one/avatar.jpg";

  const run = (...args: string[]) => new Promise<{ code: number | null; out: string }>((done) => {
    const p = spawn(process.execPath, [resolve(ROOT, "scripts/photo-location-clean.mjs"), ...args], {
      env: { ...process.env, SUPABASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, SUPABASE_SERVICE_ROLE_KEY: "k", LH_STALE_CHECKOUT_OK: "unit test against a local server", LH_LINK_WAIT_MS: "1" },
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => done({ code, out }));
  });

  it("a dry run writes nothing, prints counts, never a member's file, and exits 3 while a public one is left", async () => {
    const r = await run();
    expect(r.out).toMatch(/with location: 1 \(1 in public buckets\)/);
    expect(r.out).not.toMatch(/folder-one|avatar\.jpg/);
    expect(r.code).toBe(3);
    expect(writes).toEqual([]);
  });

  it("--apply keeps a private original, re-saves in place, checks, and exits 0", async () => {
    const r = await run("--apply", "--backup-dir", join(dir, "originals"));
    expect(r.out).toMatch(/re-saved 1 of 1/);
    expect(r.code).toBe(0);
    expect(writes).toMatchObject([{ url: "PUT /storage/v1/object/avatars/folder-one/avatar.jpg", headers: { "x-upsert": "true", "content-type": "image/jpeg", "cache-control": "max-age=3600" } }]);
    expect(stored).toEqual(CLEAN);
    const kept = join(dir, "originals/avatars/folder-one/avatar.jpg");
    expect(new Uint8Array(readFileSync(kept))).toEqual(GPS);
    expect(statSync(kept).mode & 0o077).toBe(0);
    expect(statSync(join(dir, "originals")).mode & 0o077).toBe(0);
    expect(r.out).toMatch(/public links: 2 serve the cleaned photo; 0 still serve the old one/);
    expect(r.out).not.toMatch(/folder-one/);
  });

  it("is not done while a public link still serves the old photo, and --check-links asks again without writing", async () => {
    const originals = ["--backup-dir", join(dir, "originals")];
    // The address a profile links to is kept apart from the plain one.
    for (const old of [LINK, `${LINK}?t=17`]) {
      stored = GPS;
      inFront.set(old, GPS);
      const r = await run("--apply", ...originals);
      expect(r.out, old).toMatch(/public links: \d serve the cleaned photo; [1-9]\d* still serve the old one/);
      expect(r.code, old).toBe(1);
      inFront.clear();
    }
    writes.length = 0;
    inFront.set(LINK, GPS);
    expect((await run("--check-links", ...originals)).code).toBe(1);
    inFront.clear();
    expect(await run("--check-links", ...originals)).toMatchObject({ code: 0 });
    expect(writes).toEqual([]);
  });

  it("never writes an old photo over one its member has just put there, and says so", async () => {
    // Read once by the scan and once for the backup; the third read is the one right before writing.
    replaceAfter = 2;
    const r = await run("--apply", "--backup-dir", join(dir, "originals"));
    expect(writes).toEqual([]);
    expect(stored).toEqual(fixture("upright.jpg"));
    expect(r.out).toMatch(/re-saved 0 of 1/);
    expect(r.out).toMatch(/1 changed while this ran and were left alone/);
    // The new one names a place too, so the work is not done.
    expect(r.code).toBe(1);
    // A copy kept in front of storage would hide the change: no address is asked for twice.
    expect(new Set(reads).size).toBe(reads.length);
  });

  it("refuses a --max-files that is not a whole number, before reading anything", async () => {
    for (const n of [["abc"], ["1e3"], ["-1"], ["5.5"], [""], ["--check-links"], []]) {
      const r = await run("--apply", "--backup-dir", join(dir, "o"), "--max-files", ...n);
      expect(r.out, String(n)).toMatch(/--max-files needs a whole number/);
      expect(r.code, String(n)).toBe(1);
    }
    expect([...reads, ...writes]).toEqual([]);
  });

  it("--apply refuses without a safe backup folder, over the limit, or before the migration is live", async () => {
    for (const args of [["--apply"], ["--apply", "--backup-dir", IN_REPO], ["--apply", "--backup-dir", join(dir, "o"), "--max-files", "0"]]) {
      expect((await run(...args)).code, args.join(" ")).toBe(1);
    }
    expect(existsSync(IN_REPO)).toBe(false);
    live = false;
    expect((await run("--apply", "--backup-dir", join(dir, "o"))).out).toMatch(/not live/);
    expect(writes).toEqual([]);
  });
});
