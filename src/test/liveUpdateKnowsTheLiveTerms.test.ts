/**
 * IOS-01 (audit 2026-12-25). On 2026-12-24 the database began asking for the "Dec 2026" Terms while the live update
 * every iPhone runs knew only "Oct 2026". All 20 members on record as using the app were refused when they posted,
 * applied, sold, bought or cashed out, and no check said so. scripts/check-live-update-current.mjs asks every hour
 * (prod-freshness.yml); this drives it, and its rules, on that exact state.
 *
 * The app's half (a version it has never heard of opens the agree box) is D3 in src/test/termsGate.test.tsx.
 *
 * @mutate scripts/lib/liveUpdateInfo.mjs |   else if (live > inApp) { |   else if (false) {
 * @mutate scripts/lib/liveUpdateInfo.mjs |   if (info.compatEpoch !== null && db.floor > info.compatEpoch) { |   if (false) {
 * @mutate scripts/lib/liveUpdateInfo.mjs |   if (oldest !== undefined && now - oldest > maxDaysWaiting * DAY_MS) { |   if (false) {
 * @mutate scripts/lib/liveUpdateInfo.mjs |   return found.length === 1 ? found[0] : null; |   return found[0] ?? null;
 * @mutate scripts/check-live-update-current.mjs |   if (createHash("sha256").update(text).digest("hex") !== file.sha256) couldNot( |   if (false) couldNot(
 * @mutate scripts/check-live-update-current.mjs | !== f.sha256) wrong.push(f.name); | !== f.sha256) void wrong;
 * @mutate scripts/check-live-update-current.mjs | if (judged) problems.push(...phoneProblems( | if (false) problems.push(...phoneProblems(
 * @mutate scripts/lib/liveUpdateInfo.mjs | wanted.includes(String(p.bundle)) && p.starts > 0 | p.starts > 0
 * @mutate vite.config.ts |       name: "ios-build-info",\n      apply: "build", |       name: "ios-build-info",\n      apply: "serve",
 * @mutate .github/workflows/prod-freshness.yml |         run: node scripts/check-live-update-current.mjs |         run: echo skipped
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPORTS_STARTS, bundleDate, liveUpdateProblems, phoneProblems, readAppVersions, termsRank, termsVersionInScript } from "../../scripts/lib/liveUpdateInfo.mjs";
import { CLIENT_COMPAT_EPOCH } from "@/lib/clientCompat";
import { LATEST_TERMS_VERSION, termsVersionRank } from "@/lib/consent";
import { blankComments } from "./helpers/blankNonCode";

/** Cut from assets/TermsReconsentMount-C5S4V2f4.js in live update 20261223095045, the bundle phones ran that day. */
const SHIPPED_MOUNT = "function p(){return l.useEffect(()=>{n&&!o&&(a(r,`Oct 2026`)||c(!0))},[n,r,o]),o?u.jsx(d,{requestSeq:p}):null}";
const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 25);

describe("the rules", () => {
  const ok = { bundle: 20261223095045, info: { termsVersion: "Dec 2026", compatEpoch: 4 }, db: { terms: "Dec 2026", floor: 4 }, now };

  it("the 2026-12-24 state is a problem, and a current update is not", () => {
    expect(termsVersionInScript(SHIPPED_MOUNT)).toBe("Oct 2026");
    const found = liveUpdateProblems({ ...ok, info: { termsVersion: termsVersionInScript(SHIPPED_MOUNT), compatEpoch: null } });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/asks for the "Dec 2026" Terms and live update 20261223095045 knows only "Oct 2026"/);
    expect(liveUpdateProblems(ok)).toEqual([]);
    // An update published before its Terms go live is ahead, which is fine.
    expect(liveUpdateProblems({ ...ok, info: { termsVersion: "Jan 2027", compatEpoch: 5 } })).toEqual([]);
  });

  it("a floor above the bundle, an unreadable version and a week-old change are problems", () => {
    expect(liveUpdateProblems({ ...ok, db: { terms: "Dec 2026", floor: 5 } })[0]).toMatch(/data version 5/);
    expect(liveUpdateProblems({ ...ok, info: { termsVersion: null, compatEpoch: 4 } })[0]).toMatch(/does not say/);
    expect(liveUpdateProblems({ ...ok, db: { terms: "", floor: 4 } })[0]).toMatch(/not "Mon YYYY"/);
    const at = (days: number) => new Date(now - days * DAY).toISOString();
    expect(liveUpdateProblems({ ...ok, waiting: [at(1), at(6.9)] })).toEqual([]);
    expect(liveUpdateProblems({ ...ok, waiting: [at(1), at(8)] })[0]).toMatch(/2 app change\(s\).*waited 8 days/);
  });

  it("an iPhone on the newest update, or the one before it, is enough; an older one is not", () => {
    const on = (b: number, starts = 1) => phoneProblems({ bundle: 3, previous: 2, phones: [{ bundle: String(b), starts }] });
    expect(on(3)).toEqual([]);
    expect(on(2)).toEqual([]);
    expect(on(1)[0]).toMatch(/no iPhone has started live update 3 or 2 in 3 days; starts reported: 1 \(1\)/);
    expect(phoneProblems({ bundle: 3, previous: null, phones: [] })[0]).toMatch(/none at all/);
    // The check reads this line in the app's own source to know which updates report.
    expect(readFileSync("src/lib/ota/otaUpdater.ts", "utf8")).toContain(REPORTS_STARTS);
  });

  it("reads this repo's own versions, and ranks them as the app does", () => {
    expect(readAppVersions(process.cwd())).toEqual({ termsVersion: LATEST_TERMS_VERSION, compatEpoch: CLIENT_COMPAT_EPOCH });
    for (const v of ["Oct 2026", "Dec 2026", "Jan 2027", "", "oct 2026", "2026-10"]) expect(termsRank(v), v).toBe(termsVersionRank(v));
    expect(termsVersionInScript("a(`Oct 2026`),b(`Nov 2026`)")).toBeNull();
    expect(termsVersionInScript("a(`Foo 2026`)")).toBeNull();
    expect(bundleDate(20261223095045)?.toISOString()).toBe("2026-12-23T09:50:45.000Z");
  });

  it("can read the live update committed here", () => {
    const manifest = JSON.parse(readFileSync("public/ota/ios/manifest.json", "utf8")) as { files: { name: string; sha256: string }[] };
    const file = manifest.files.find((f) => f.name === "build-info.json") ?? manifest.files.find((f) => f.name.startsWith("assets/TermsReconsentMount-"));
    expect(file).toBeDefined();
    const path = `public/ota/ios/files/${file!.sha256}`;
    expect(existsSync(path)).toBe(true);
    const text = readFileSync(path, "utf8");
    const version = file!.name === "build-info.json" ? (JSON.parse(text) as { termsVersion: string }).termsVersion : termsVersionInScript(text);
    expect(termsRank(version)).not.toBeNull();
  });
});

describe("the check, run against a stand-in website and database", () => {
  let server: Server;
  let base = "";
  let live: { terms: string; floor: number; phones?: { bundle: string; starts: number }[] } = { terms: "Dec 2026", floor: 4 };
  let changedFile = "";
  let releases = "";
  let files: Record<string, string> = {};
  let tamper = false;
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  // Built "now", so no commit in this checkout can be waiting on it.
  const bundle = Number(new Date(Date.now() + DAY).toISOString().replace(/[^0-9]/g, "").slice(0, 14));

  // CI's test jobs check out one commit, and the script refuses a shallow clone. A stub git
  // answers its two questions: `shallow`, and no app change waiting.
  let bin: string;
  let shallow = "false";
  let updater = "";
  beforeAll(async () => {
    bin = mkdtempSync(join(tmpdir(), "live-update-git-"));
    writeFileSync(join(bin, "git"), '#!/bin/sh\ncase "$1" in rev-parse) echo "$STUB_SHALLOW";; log) case "$*" in *ota/ios/manifest.json*) printf "$STUB_RELEASES";; esac;; show) case "$2" in *manifest.json) echo "{\\"bundle\\":20261201000000}";; *) echo "$STUB_UPDATER";; esac;; *) exit 9;; esac\n');
    chmodSync(join(bin, "git"), 0o755);
    server = createServer((req, res) => {
      if (req.url?.includes("/database/query")) return void res.end(JSON.stringify([live]));
      if (req.url === "/ota/ios/manifest.json") {
        return void res.end(JSON.stringify({ bundle, files: Object.entries(files).map(([name, text]) => ({ name, sha256: sha(text), url: name.endsWith(".png") ? `https://www.louisianahelpr.com/${name}` : `https://www.louisianahelpr.com/ota/ios/files/${sha(text)}` })) }));
      }
      if (req.url?.endsWith(".png")) return void res.end(changedFile || files[req.url.slice(1)]);
      const text = Object.values(files).find((t) => req.url === `/ota/ios/files/${sha(t)}`);
      res.statusCode = text === undefined ? 404 : 200;
      res.end(`${text ?? ""}${tamper ? " " : ""}`);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const a = server.address();
    base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
  });
  afterAll(async () => {
    rmSync(bin, { recursive: true, force: true });
    await new Promise<void>((r) => server.close(() => r()));
  });

  const run = () =>
    new Promise<{ code: number; out: string }>((done) => {
      execFile(process.execPath, ["scripts/check-live-update-current.mjs"], {
        env: { PATH: `${bin}${delimiter}${process.env.PATH}`, STUB_SHALLOW: shallow, STUB_RELEASES: releases, STUB_UPDATER: updater, HOME: process.env.HOME, SUPABASE_ACCESS_TOKEN: "stub", SUPABASE_PROJECT_REF: "stub", LH_SUPABASE_API_BASE: base, LH_SITE_BASE: base },
      }, (err, stdout, stderr) => done({ code: err ? Number(err.code) : 0, out: `${stdout}\n${stderr}` }));
    });
  const info = (termsVersion: string, compatEpoch = 4) => ({ "build-info.json": JSON.stringify({ termsVersion, compatEpoch }) });

  it("red on the 2026-12-24 state, before and after build-info.json; green when current", async () => {
    live = { terms: "Dec 2026", floor: 4 };
    files = { "assets/TermsReconsentMount-C5S4V2f4.js": SHIPPED_MOUNT };
    const shipped = await run();
    expect(shipped.out).toMatch(/knows only "Oct 2026"/);
    expect(shipped.code).toBe(1);
    files = info("Oct 2026");
    expect((await run()).code).toBe(1);
    files = info("Dec 2026");
    const current = await run();
    expect(current.out).toMatch(/OK: the live update is current/);
    expect(current.code).toBe(0);
  }, 30_000);

  it("red when one file on the website is no longer the one the update names (2026-12-14 to 12-22)", async () => {
    live = { terms: "Dec 2026", floor: 4 };
    files = { ...info("Dec 2026"), "og-25days.png": "the photo" };
    expect((await run()).code).toBe(0);
    changedFile = "a newer photo";
    const refused = await run();
    changedFile = "";
    expect(refused.out).toMatch(/1 file\(s\) on the website do not match live update \d+, so every iPhone refuses all of it: og-25days\.png/);
    expect(refused.code).toBe(1);
  }, 30_000);

  it("red when no iPhone has started the newest update or the one before it in 3 days", async () => {
    files = info("Dec 2026");
    releases = `abc ${new Date(Date.now() - 4 * DAY).toISOString()}\\n`;
    live = { terms: "Dec 2026", floor: 4, phones: [{ bundle: "20261111000000", starts: 7 }] };
    // An update from before starts were reported cannot be asked for.
    const early = await run();
    expect(early.out).toMatch(/not judged yet/);
    expect(early.code).toBe(0);
    updater = `${REPORTS_STARTS}, {})`;
    const stuck = await run();
    expect(stuck.out).toMatch(/no iPhone has started live update \d+ or 20261201000000 in 3 days; starts reported: 20261111000000 \(7\)/);
    expect(stuck.code).toBe(1);
    live.phones = [{ bundle: "20261201000000", starts: 1 }];
    expect((await run()).code).toBe(0);
    live.phones = undefined;
    expect((await run()).code).toBe(2);
    releases = "";
    updater = "";
  }, 30_000);

  it("could-not-check is exit 2: an unsigned file, or a bundle that says nothing about itself", async () => {
    files = info("Dec 2026");
    tamper = true;
    const changed = await run();
    tamper = false;
    expect(changed.out).toMatch(/does not match the manifest/);
    expect(changed.code).toBe(2);
    files = { "index.html": "<html>" };
    expect((await run()).code).toBe(2);
    files = info("Dec 2026");
    shallow = "true";
    const noHistory = await run();
    shallow = "false";
    expect(noHistory.out).toMatch(/shallow clone: fetch full history/);
    expect(noHistory.code).toBe(2);
  }, 30_000);
});

describe("it is wired up", () => {
  it("the iPhone build writes build-info.json, and prod-freshness asks every hour and reports it", () => {
    const config = blankComments(readFileSync("vite.config.ts", "utf8"));
    expect(config).toMatch(/isCapacitorBuild && \{\s+name: "ios-build-info",\s+apply: "build",[\s\S]{0,300}?\.\.\.readAppVersions\(__dirname\)/);
    const wf = readFileSync(".github/workflows/prod-freshness.yml", "utf8");
    expect(wf).toMatch(/- cron: "45 \* \* \* \*"/);
    expect(wf).toMatch(/^ {8}run: node scripts\/check-live-update-current\.mjs$/m);
    expect(wf).toMatch(/needs: \[vercel-config, served-commit, live-app-update\]/);
    expect(wf).toMatch(/status: .*needs\.live-app-update\.result == 'success'/);
  });
});
