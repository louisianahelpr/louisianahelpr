/**
 * SPQ-02, SPQ-03, DEC-606 (2026-12-30): Search, a public profile, Support, Help, the job page and Declutter's Browse each
 * took a few small modules out of a big shared chunk, and that one static import brought the whole chunk: 55 to 98 KB gz
 * a page never ran. Each such module has a small chunk of its own now (vite.config.ts), Declutter's reads have their own
 * file (src/lib/declutter/browseReads.ts), and the job page's sometimes-parts load when a job has them (jobPageLater.tsx).
 *
 * The class: on these pages, no module that runs may sit in another screen's big chunk. vite.config.ts's own groups are
 * asked, so a new helper or a lost group turns this red. critical-path-budget.json weighs the built result.
 *
 * @mutate vite.config.ts | "search-words": | "search-wordsx": /never/, "browse-first-screen":
 * @mutate vite.config.ts | "help-rules": | "signed-in-late":
 * @mutate vite.config.ts |     declutterApiOnlyDeclares(),\n |
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | InstantBookPanel } from "./jobPageLater"; | InstantBookPanel } from "@/components/jobs/InstantBookPanel";
 * @mutate src/lib/declutter/invokeDeclutter.ts | import { isNativePlatform } from "@/lib/nativeInit"; | import { isNativePlatform } from "@/lib/nativeInit";\nimport "@/lib/declutter/api";
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import { loadConfigFromFile } from "vite";
import { staticReach } from "../../scripts/perf/bootReach.mjs";

const ROOT = resolve(__dirname, "../..");
const API = "src/lib/declutter/api.ts";
/** The files api.ts re-exports the pages' reads from; the bundler follows a re-export to these and skips api.ts itself. */
const API_READS = ["src/lib/declutter/browseReads.ts", "src/lib/declutter/invokeDeclutter.ts", "src/lib/personCard.ts"];
const reachOf = (...files: string[]) => [...staticReach(ROOT, files.map((f) => resolve(ROOT, f)))].map((f) => f.slice(ROOT.length + 1));

const PAGES: Record<string, string[]> = {
  "/search": ["src/pages/search/SearchPage.tsx"],
  "/u/:handle": ["src/pages/u/PublicProfilePage.tsx"],
  "/support": ["src/pages/info/Support.tsx"],
  "/help": ["src/pages/info/HelpCenter.tsx"],
  "/helprs": ["src/pages/helprs/FindHelprs.tsx"],
  "/declutter": ["src/pages/declutter/DeclutterPage.tsx", "src/components/declutter/DeclutterBrowseView.tsx"],
};
/** Other screens' chunks: none of these pages may run a module that sits in one. */
const OTHER_SCREENS = new Set([
  "signed-in-deep", "signed-in-pages", "signed-in-shared", "signed-in-shared-away", "signed-in-late", "signed-in-dock", "browse-first-screen",
  "jobs-browse", "profile-first-screen", "declutter-item-pages", "decl-item-first", "declutter-first-screen", "sign-out", "home-derive-leaves",
]);

interface Group { name: string | ((id: string) => string | undefined); test?: RegExp | ((id: string) => boolean); priority?: number }
let chunk: (file: string) => string;
let plugins: string[];

beforeAll(async () => {
  const loaded = await loadConfigFromFile({ command: "build", mode: "production" }, resolve(ROOT, "vite.config.ts"), ROOT, "silent");
  const output = loaded?.config.build?.rollupOptions?.output as unknown as { codeSplitting: { groups: Group[] } };
  // rolldown reads a priority as a whole number, and the earlier group wins a tie (vite.config.ts, native-push).
  const groups = output.codeSplitting.groups.map((g, i) => ({ g, i })).sort((a, b) => Math.floor(b.g.priority ?? 0) - Math.floor(a.g.priority ?? 0) || a.i - b.i);
  chunk = (file) => {
    for (const { g } of groups) {
      const id = resolve(ROOT, file);
      const hit = typeof g.test === "function" ? g.test(id) : g.test ? g.test.test(id) : true;
      const name = hit ? (typeof g.name === "function" ? g.name(id) : g.name) : undefined;
      if (name) return name;
    }
    return "";
  };
  plugins = ((loaded?.config.plugins ?? []) as unknown[]).flat(9).map((p) => (p as { name?: string } | null)?.name ?? "");
}, 60_000);

describe("pages opened cold run no other screen's chunk", () => {
  it("reads the real groups", () => {
    expect(chunk("src/hooks/useActivityData.ts")).toBe("signed-in-shared");
    expect(chunk(API)).toBe("declutter-item-pages");
    expect(plugins).toContain("declutter-api-only-declares");
  });

  it.each(Object.entries(PAGES))("%s", (_path, roots) => {
    const all = reachOf(...roots);
    expect(all.length).toBeGreaterThan(50);
    // What the page has only through api.ts is not on it: the bundler goes straight to the read's own file.
    const viaApi = new Set(all.includes(API) ? reachOf(API) : []);
    const mine = new Set([...all.filter((f) => !viaApi.has(f)), ...(viaApi.size ? reachOf(...API_READS) : [])]);
    expect([...mine].filter((f) => OTHER_SCREENS.has(chunk(f))).map((f) => `${f} (${chunk(f)})`)).toEqual([]);
  });

  it("api.ts declares and does nothing as it loads, which vite.config.ts tells the bundler", () => {
    const src = ts.createSourceFile(API, readFileSync(resolve(ROOT, API), "utf8"), ts.ScriptTarget.Latest, true);
    expect(src.statements.length).toBeGreaterThan(80);
    expect(src.statements.filter((s) => ts.isExpressionStatement(s) || ts.isIfStatement(s) || (ts.isImportDeclaration(s) && !s.importClause)).map((s) => s.getText(src).slice(0, 80))).toEqual([]);
  });

  it("the reads' own files never lead back to api.ts", () => {
    expect(reachOf(...API_READS)).not.toContain(API);
  });
});

describe("the job page (SPQ-03) loads its sometimes-parts when a job has them", () => {
  it.each([
    "src/components/jobs/InstantBookPanel.tsx",
    "src/components/jobs/InstantBookingCard.tsx",
    "src/components/GroupJobHelpers.tsx",
    "src/components/series/SeriesDatesPanel.tsx",
    "src/components/payouts/PayoutSetupJobNotice.tsx",
    "src/components/jobs/LicensedJobState.tsx",
    "src/lib/i18n/enPostJob.ts",
  ])("%s is not in its first load", (file) => {
    expect(existsSync(resolve(ROOT, file))).toBe(true);
    const all = reachOf("src/pages/jobs/JobDetail.tsx", "src/pages/jobs/jobPage/JobPage.tsx");
    expect(all.length).toBeGreaterThan(300);
    expect(all).not.toContain(file);
  });

  it("none of its code sits with Messages', Post a job's or the jobs list's", () => {
    const all = reachOf("src/pages/jobs/JobDetail.tsx", "src/pages/jobs/jobPage/JobPage.tsx");
    const theirs = new Set(["signed-in-pages", "signed-in-dock", "browse-first-screen", "jobs-browse", "profile-first-screen", "sign-out"]);
    expect(all.filter((f) => theirs.has(chunk(f))).map((f) => `${f} (${chunk(f)})`)).toEqual([]);
  });
});
