/**
 * IOS-02 (audit 2026-12-25): the App Store lets iOS 15.0 install the app, and one class static block (iOS 16.4) in a
 * shared chunk kept Post a job, Messages, Sell, Support, Legal and member profiles from opening there.
 *
 *   1. scripts/check-bundle-ios15.mjs, which both builds run, finds every construct iOS 15 cannot parse, in the exact
 *      text that shipped, and stays quiet on look-alikes. It fails on an empty folder.
 *   2. the build targets rewrite those constructs, and pdf.js's copied worker is rewritten by hand;
 *   3. functions that arrived after iOS 15.0 are not called bare in src/: each has a fallback that works.
 *
 * Shown red on the original: the built files of 44a3b5f5c6 fail with "a class static block (iOS 16.4)" in PdfPages,
 * the Radix chunk and pdf.worker.min.
 *
 * @mutate scripts/check-bundle-ios15.mjs |   if (n.type === "StaticBlock") return "a class static block (iOS 16.4)"; |
 * @mutate scripts/check-bundle-ios15.mjs |   if (files.length === 0) return { errors: [`no scripts in ${dir}: build first (a check of nothing is not a pass)`], scanned: 0 }; |
 * @mutate scripts/lib/pdfWorkerIos15.mjs |   return code.replace(BLOCK, "static _lhStart=($1);"); |   return code;
 * @mutate vite.config.ts | target: isCapacitorBuild ? ["es2022", "ios15"] : ["es2022", "safari16"], | target: "es2022",
 * @mutate package.json | vite build && node scripts/check-bundle-ios15.mjs && node scripts/check-csp-inline-scripts.mjs && node scripts/inline-shell-css.mjs | vite build && node scripts/check-csp-inline-scripts.mjs && node scripts/inline-shell-css.mjs
 * @mutate src/lib/addressLookup.ts | signal: timeoutSignal(NOMINATIM_TIMEOUT_MS) | signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS)
 * @mutate src/lib/timeoutSignal.ts |   setTimeout(() => c.abort(), ms); |
 * @mutate src/lib/ota/otaUpdater.ts | import "../olderIosFallbacks"; |
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkDir, newerThanIos15 } from "../../scripts/check-bundle-ios15.mjs";
import { PDF_WORKER_ID, pdfWorkerForIos15 } from "../../scripts/lib/pdfWorkerIos15.mjs";
import { installOlderIosFallbacks, uuidV4 } from "@/lib/olderIosFallbacks";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { blankComments } from "./helpers/blankNonCode";
import { walkSource, readSource } from "./helpers/walkSource";

const ROOT = process.cwd();
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
/** The Radix chunk as it shipped (assets/dist-6E0C1Xrj.js, live update 20261223095045), cut to the class. */
const SHIPPED = "var u=(e,t)=>e;class a extends Map{static{u(this,`OrderedDict`)}#e;constructor(e){super(e),this.#e=[...super.keys()]}}";

describe("1. the check on the built files", () => {
  it("finds each construct iOS 15 cannot read", () => {
    expect(newerThanIos15(SHIPPED).map((h) => h.what)).toEqual(["a class static block (iOS 16.4)"]);
    const red: Array<[string, RegExp]> = [
      ["const o={m(){return class{static {this.x=1}}}}", /static block/],
      ["const r=/(?<=\\$)\\d+/", /looks behind/],
      ["const r=/(?<!a)b/g", /looks behind/],
      ["const r=/[\\p{L}--[a-z]]/v", /v flag/],
      ["const r=/(?i:a)b/", /inline flags/],
      ["async function f(){ using x=g() }", /using/],
      ['import d from"./d.json"with{type:"json"};d', /import attributes/],
    ];
    for (const [code, what] of red) expect(newerThanIos15(code).map((h) => h.what).join(), code).toMatch(what);
    expect(red.length).toBeGreaterThan(6);
  });

  it("stays quiet on what iOS 15 does read", () => {
    for (const code of [
      "class a{static x=1;#p=2;static m(){return 1}has(o){return #p in o}}",
      "const s='static{';const t=`(?<=x)`",
      "const r=/(?<year>\\d+)/.exec(s);const q=/[(?<=]/",
      "a??=b?.c;const d=x/v/y;const using=1;using",
    ]) expect(newerThanIos15(code), code).toEqual([]);
  });

  it("names the file, and fails on a folder with no scripts", () => {
    const dir = mkdtempSync(join(tmpdir(), "lh-ios15-"));
    expect(checkDir(dir).errors[0]).toMatch(/no scripts/);
    expect(checkDir(join(dir, "missing")).errors[0]).toMatch(/no scripts/);
    writeFileSync(join(dir, "ok-1.js"), "export const a=1");
    expect(checkDir(dir)).toEqual({ errors: [], scanned: 1 });
    writeFileSync(join(dir, "dist-6E0C1Xrj.js"), SHIPPED);
    expect(checkDir(dir).errors).toEqual([expect.stringMatching(/^dist-6E0C1Xrj\.js at \d+: a class static block/)]);
  });
});

describe("2. the build", () => {
  it("rewrites newer syntax for both builds, and both builds run the check", () => {
    const config = blankComments(read("vite.config.ts"));
    expect(config).toMatch(/^\s+target: isCapacitorBuild \? \["es2022", "ios15"\] : \["es2022", "safari16"\],$/m);
    expect(config.match(/^\s+(css)?[tT]arget:/gm)).toHaveLength(1);
    expect(config).toMatch(/pdfWorkerForIos15\(readFileSync\(/);
    const scripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
    for (const name of ["build", "build:ios"]) expect(scripts[name], name).toMatch(/vite build && node scripts\/check-bundle-ios15\.mjs/);
    // The promise the target keeps.
    expect(read("fastlane/ios_app_metadata.yml")).toMatch(/ios_deployment_target: "15\.0"/);
  });

  it("pdf.js's worker is readable by iOS 15 after the rewrite, and changes nowhere else", () => {
    const before = read(join("node_modules", PDF_WORKER_ID));
    expect(newerThanIos15(before)).toHaveLength(1);
    const after = pdfWorkerForIos15(before);
    expect(newerThanIos15(after)).toEqual([]);
    expect(after.length - before.length).toBe("static _lhStart=();".length - "static{}".length);
    expect(() => pdfWorkerForIos15("class a{}")).toThrow(/pdfjs-dist changed/);
  });
});

describe("3. functions newer than iOS 15.0", () => {
  afterEach(() => vi.restoreAllMocks());

  it("none is called bare in src/", () => {
    // Function -> the one file allowed to name it, which checks for it first.
    const guarded: Record<string, { re: RegExp; only: string | null }> = {
      "AbortSignal.timeout (16.0)": { re: /AbortSignal\.timeout\b/, only: "src/lib/timeoutSignal.ts" },
      "AbortSignal.any (17.4)": { re: /AbortSignal\.any\b/, only: "src/lib/signOutAbort.ts" },
      "toSorted, toReversed, toSpliced (16.0)": { re: /\.to(Sorted|Reversed|Spliced)\(/, only: null },
      "findLast (15.4)": { re: /\.findLast(Index)?\(/, only: null },
      "structuredClone (15.4)": { re: /\bstructuredClone\(/, only: null },
      "groupBy, withResolvers, fromAsync (17.4)": { re: /\b(Object|Map)\.groupBy\(|\bPromise\.withResolvers\(|\bArray\.fromAsync\(/, only: null },
    };
    const files = walkSource([join(ROOT, "src")]).map((f) => f.slice(ROOT.length + 1)).filter((f) => /\.tsx?$/.test(f) && !/\.(test|spec)\.tsx?$/.test(f) && !f.startsWith("src/test/"));
    expect(files.length).toBeGreaterThan(500);
    const found: Record<string, string[]> = {};
    for (const f of files) {
      const text = readSource(join(ROOT, f)) ?? "";
      for (const [name, { re }] of Object.entries(guarded)) {
        if (re.test(text) && re.test(blankComments(text))) (found[name] ??= []).push(f);
      }
    }
    for (const [name, { only }] of Object.entries(guarded)) expect(found[name] ?? [], `${name}: iOS 15 has no such function`).toEqual(only ? [only] : []);
  });

  it("timeoutSignal aborts on time without AbortSignal.timeout", async () => {
    const real = AbortSignal.timeout;
    Object.defineProperty(AbortSignal, "timeout", { value: undefined, configurable: true, writable: true });
    try {
      const s = timeoutSignal(5);
      expect(s.aborted).toBe(false);
      await new Promise((r) => setTimeout(r, 30));
      expect(s.aborted).toBe(true);
    } finally {
      Object.defineProperty(AbortSignal, "timeout", { value: real, configurable: true, writable: true });
    }
  });

  it("crypto.randomUUID, Object.hasOwn and .at() are added only where missing, and work", () => {
    const scope = { crypto: {} as { randomUUID?: () => string }, Object: {} as { hasOwn?: (o: object, k: string) => boolean }, protos: [{} as { at?: (i: number) => unknown }] };
    installOlderIosFallbacks(scope);
    expect(scope.crypto.randomUUID!()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(new Set(Array.from({ length: 200 }, uuidV4)).size).toBe(200);
    expect(scope.Object.hasOwn!({ a: 1 }, "a")).toBe(true);
    expect(scope.Object.hasOwn!({ a: 1 }, "toString")).toBe(false);
    const at = scope.protos[0].at!;
    expect([at.call("abc", -1), at.call("abc", 0), at.call("abc", 5), at.call("abc", -5)]).toEqual(["c", "a", undefined, undefined]);
    const own = () => "own";
    const has = { crypto: { randomUUID: own }, Object: { hasOwn: own }, protos: [{ at: own }] };
    installOlderIosFallbacks(has);
    expect([has.crypto.randomUUID, has.Object.hasOwn, has.protos[0].at]).toEqual([own, own, own]);
  });

  it("the fallbacks load in the iPhone app, with the module main.tsx always starts there", () => {
    expect(blankComments(read("src/lib/ota/otaUpdater.ts"))).toMatch(/^import "\.\.\/olderIosFallbacks";$/m);
    expect(blankComments(read("src/main.tsx"))).toMatch(/if \(isNativeIos\) \{\s+void backgroundImport\(\(\) => import\("\.\/lib\/ota\/otaUpdater"\)/);
  });
});
