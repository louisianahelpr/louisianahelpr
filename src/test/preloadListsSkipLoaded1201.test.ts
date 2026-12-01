/**
 * Home trim (2026-12-01): preload lists name only what is not already loaded, and the native-only app sign-in hook is
 * off the web boot path.
 *
 * /home's critical path (scripts/perf/critical-path.mjs, gzip) read 301,632 B on the round-2 train against a fail line
 * of 301,568 B (280 KB + 5%), and main sat 32 B under it. Two cuts, measured on the bundle-size.yml env, same HEAD:
 *
 *  1. Vite writes a dynamic import's whole static closure into its host's __vite__mapDeps list, including the chunks
 *     the host statically imports (fetched before the host can run) and main.tsx's closure (preloaded by index.html
 *     and by the entry's `import("./main")` before any other chunk runs). The preload helper adds no link for a URL it
 *     has seen or that already has one, so those names were bytes only. scripts/perf/entryRouteDeps.mjs
 *     trimLoadedDeps drops them from every non-entry host's lists. /home 301,632 -> 298,793 B; every route smaller
 *     (/declutter?tab=buying -10,582 B), every route's rounds unchanged.
 *  2. appSignIns.ts (record_app_open, a no-op on the web) loads from its own chunk, only in the native app
 *     (src/components/AppOpenRecorder.tsx), beside NativePushSetup.
 *
 * @mutate scripts/perf/entryRouteDeps.mjs |   return deps.filter((d) => d === filename \|\| !loaded.has(d)); |   return deps;
 * @mutate scripts/perf/entryRouteDeps.mjs |   if (mainFile) walk(mainFile); |   void mainFile;
 * @mutate scripts/perf/entryRouteDeps.mjs |   if (!bundle \|\| !host \|\| host.isEntry) return deps; |   if (!bundle \|\| !host) return deps;
 * @mutate scripts/perf/entryRouteDeps.mjs |   const mainFile = entries.length === 1 ? | const mainFile = entries.length >= 1 ?
 * @mutate src/components/SessionManager.tsx | import { isNativePlatform } from "@/lib/nativeInit"; | import { isNativePlatform } from "@/lib/nativeInit"; import "@/lib/appSignIns";
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { trimLoadedDeps, type EntryRouteBundle } from "../../scripts/perf/entryRouteDeps.mjs";
import { bootModules } from "../../scripts/perf/bootReach.mjs";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = join(__dirname, "..", "..");
const code = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));

const bundle: EntryRouteBundle = {
  "assets/index-AAAAAAAA.js": { type: "chunk", isEntry: true, imports: ["assets/preload-helper-B.js"], dynamicImports: ["assets/main-CCCCCCCC.js", "assets/Home-DDDDDDDD.js"] },
  "assets/preload-helper-B.js": { type: "chunk", imports: [] },
  "assets/main-CCCCCCCC.js": { type: "chunk", imports: ["assets/react-vendor-E.js", "assets/app-shared-F.js"], dynamicImports: ["assets/Home-DDDDDDDD.js"] },
  "assets/app-shared-F.js": { type: "chunk", imports: ["assets/supabase-G.js"] },
  "assets/react-vendor-E.js": { type: "chunk", imports: [] },
  "assets/supabase-G.js": { type: "chunk", imports: [] },
  "assets/Home-DDDDDDDD.js": { type: "chunk", imports: ["assets/react-vendor-E.js", "assets/home-shared-H.js"], dynamicImports: ["assets/Sheet-JJJJJJJJ.js"] },
  "assets/home-shared-H.js": { type: "chunk", imports: ["assets/icons-K.js"] },
  "assets/icons-K.js": { type: "chunk", imports: [] },
  "assets/Sheet-JJJJJJJJ.js": { type: "chunk", imports: ["assets/supabase-G.js", "assets/icons-K.js", "assets/sheet-only-L.js"] },
  "assets/sheet-only-L.js": { type: "chunk", imports: [] },
};
const sheetDeps = ["assets/Sheet-JJJJJJJJ.js", "assets/supabase-G.js", "assets/icons-K.js", "assets/sheet-only-L.js"];

describe("preload lists skip what is already loaded when the import can run", () => {
  it("a non-entry host's list drops its own static closure (transitively) and main's, and keeps the target", () => {
    expect(trimLoadedDeps(bundle, "assets/Home-DDDDDDDD.js", "assets/Sheet-JJJJJJJJ.js", sheetDeps)).toEqual(["assets/Sheet-JJJJJJJJ.js", "assets/sheet-only-L.js"]);
  });

  it("main's own lists drop main's closure; a target already in the host's closure is still named", () => {
    const homeDeps = ["assets/Home-DDDDDDDD.js", "assets/react-vendor-E.js", "assets/home-shared-H.js", "assets/icons-K.js"];
    expect(trimLoadedDeps(bundle, "assets/main-CCCCCCCC.js", "assets/Home-DDDDDDDD.js", homeDeps)).toEqual(["assets/Home-DDDDDDDD.js", "assets/home-shared-H.js", "assets/icons-K.js"]);
    expect(trimLoadedDeps(bundle, "assets/Home-DDDDDDDD.js", "assets/icons-K.js", ["assets/icons-K.js"])).toEqual(["assets/icons-K.js"]);
  });

  it("the entry's lists, an unreadable bundle and an unknown host stay whole", () => {
    expect(trimLoadedDeps(bundle, "assets/index-AAAAAAAA.js", "assets/Home-DDDDDDDD.js", sheetDeps)).toEqual(sheetDeps);
    expect(trimLoadedDeps(null, "assets/Home-DDDDDDDD.js", "assets/Sheet-JJJJJJJJ.js", sheetDeps)).toEqual(sheetDeps);
    expect(trimLoadedDeps(bundle, "assets/Nope-ZZZZZZZZ.js", "assets/Sheet-JJJJJJJJ.js", sheetDeps)).toEqual(sheetDeps);
  });

  it("with two entries, main's closure is not assumed loaded: only the host's own closure is dropped", () => {
    const twoEntries: EntryRouteBundle = { ...bundle, "assets/other-entry-M.js": { type: "chunk", isEntry: true, imports: [], dynamicImports: ["assets/Sheet-JJJJJJJJ.js"] } };
    expect(trimLoadedDeps(twoEntries, "assets/Home-DDDDDDDD.js", "assets/Sheet-JJJJJJJJ.js", sheetDeps)).toEqual(["assets/Sheet-JJJJJJJJ.js", "assets/supabase-G.js", "assets/sheet-only-L.js"]);
  });

  it("vite.config.ts runs every JS host's list through it, after the entry's trim", () => {
    expect(code("vite.config.ts")).toMatch(/hostType === "js" \? trimLoadedDeps\(builtBundle, hostId, filename, trimEntryRouteDeps\(builtBundle, hostId, filename, deps\)\) : deps/);
  });
});

describe("the native-only app sign-in hook is off the web boot path", () => {
  const boot = [...bootModules(ROOT)].map((f) => f.replace(/\\/g, "/"));

  it("reads the real boot graph", () => {
    expect(boot.length).toBeGreaterThan(80);
    expect(boot.some((b) => b.endsWith("/src/components/SessionManager.tsx"))).toBe(true);
  });

  it.each(["src/lib/appSignIns.ts", "src/components/AppOpenRecorder.tsx"])("%s is not in main.tsx's static closure", (f) => {
    expect(boot.filter((b) => b.endsWith(`/${f}`))).toEqual([]);
  });
});
