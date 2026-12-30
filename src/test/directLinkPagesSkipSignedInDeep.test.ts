/**
 * SPQ-02 / SPQ-03 (audit 2026-12-28): the pages people open cold from an email, a search or a shared link carry no
 * signed-in-deep chunk. Each used one to six tiny helpers that bootReach calls "deep", and the one static import brought
 * the whole chunk with everything it imports: live, /help was 626 KB gz and Page not found 603 against /fees' 263, and
 * Help's first words took 8.1 s on a slow phone against 4.6 s.
 *
 * The class: any page pathPageRoute.ts starts for a cold link, or that DIRECT_LINK_ROOTS names, may reach a deep module
 * only when a chunk of its own takes it. vite.config.ts's own groups are asked (the config is loaded, not read as text),
 * so a new helper, a new page or a lost group turns this red. critical-path-budget.json weighs the built result.
 *
 * @mutate vite.config.ts | name: { publicPages: "public-helpers", findPages | name: { publicPages: "signed-in-deep", findPages
 * @mutate vite.config.ts | directLinks[set].has(norm(id)) | false
 * @mutate scripts/perf/bootReach.mjs | "src/pages/info/HelpCenter.tsx", "src/pages/info/Support.tsx", "src/pages/info/NotFound.tsx", | "src/pages/info/Support.tsx",
 * @mutate src/pages/search/SearchStart.tsx | savedSearches/savedSearchesKey" | savedSearches/SaveSearchSheet"
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfigFromFile } from "vite";
import { DIRECT_LINK_ROOTS, directLinkSplit, signedInSplit, staticReach } from "../../scripts/perf/bootReach.mjs";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const rel = (abs: string) => abs.slice(ROOT.length + 1);

interface Group { name: string | ((id: string) => string | undefined); test?: RegExp | ((id: string) => boolean); priority?: number }

/** The page files pathPageRoute.ts imports: every page a cold link starts beside the app. */
const coldPages = [...blankComments(readFileSync(resolve(ROOT, "src/boot/pathPageRoute.ts"), "utf8")).matchAll(/import\("@\/((?:pages|components)\/[^"]+)"\)/g)]
  .map((m) => `src/${m[1]}.tsx`)
  .filter((f) => existsSync(resolve(ROOT, f)));
const pages = [...new Set([...coldPages, ...Object.values(DIRECT_LINK_ROOTS).flat()])];

async function chunkOf(): Promise<(file: string) => string> {
  const loaded = await loadConfigFromFile({ command: "build", mode: "production" }, resolve(ROOT, "vite.config.ts"), ROOT, "silent");
  const output = loaded?.config.build?.rollupOptions?.output as unknown as { codeSplitting: { groups: Group[] } };
  // rolldown reads a priority as a whole number, and the earlier group wins a tie (vite.config.ts, native-push).
  const groups = output.codeSplitting.groups.map((g, i) => ({ g, i })).sort((a, b) => Math.floor(b.g.priority ?? 0) - Math.floor(a.g.priority ?? 0) || a.i - b.i);
  return (file) => {
    for (const { g } of groups) {
      const hit = typeof g.test === "function" ? g.test(file) : g.test ? g.test.test(file) : true;
      const name = hit ? (typeof g.name === "function" ? g.name(file) : g.name) : undefined;
      if (name) return name;
    }
    return "";
  };
}

describe("pages opened from a link carry no signed-in-deep chunk", () => {
  it("reads the real pages", () => {
    expect(coldPages.length).toBeGreaterThan(10);
    for (const f of ["src/pages/info/HelpCenter.tsx", "src/pages/jobs/jobPage/JobPage.tsx", "src/pages/info/NotFound.tsx"]) expect(pages).toContain(f);
    const split = directLinkSplit(ROOT);
    expect(split.publicPages.size).toBeGreaterThan(8);
    expect(split.jobPage.size).toBeGreaterThan(20);
  });

  it("no module any of them reaches is put in signed-in-deep", async () => {
    const chunk = await chunkOf();
    const { deep } = signedInSplit(ROOT);
    // Control: the chunk still exists for the code no such page uses.
    expect([...deep].filter((f) => chunk(f) === "signed-in-deep").length).toBeGreaterThan(200);
    const loose = pages.flatMap((p) => [...staticReach(ROOT, [resolve(ROOT, p)])].filter((f) => chunk(f) === "signed-in-deep").map((f) => `${p} -> ${rel(f)}`));
    // One importer, so minShareCount leaves it inside its own page (publicPagesSkipSignedInChunks.test.ts ONE_PAGE_ONLY).
    expect(loose).toEqual(["src/pages/info/GiftGuides.tsx -> src/lib/giftGuidePageMeta.mjs"]);
  }, 60_000);

  it("the light pages' own shared helpers sit in no first screen's chunk either", async () => {
    const chunk = await chunkOf();
    const big = /^(signed-in-pages|signed-in-shared|declutter-item-pages|browse-first-screen|browse-guest-screen|jobs-browse|leaves)$/;
    const light = ["src/pages/info/NotFound.tsx", "src/pages/info/HireTownPage.tsx", "src/pages/auth/ResetPassword.tsx"];
    const loose = light.flatMap((p) => [...staticReach(ROOT, [resolve(ROOT, p)])].filter((f) => big.test(chunk(f))).map((f) => `${p} -> ${rel(f)} (${chunk(f)})`));
    expect(loose).toEqual([]);
  }, 60_000);

  // SPQ-02 / SPQ-03 (2026-12-29): each was on the page for something only a tap, or only a signed-in visitor, needs.
  // Read off the live build: 37 KB gz of /search, about 50 of /u/:handle and 12 of /jobs/:id.
  it.each([
    ["src/pages/search/SearchPage.tsx", "src/components/savedSearches/SaveSearchSheet.tsx"],
    ["src/pages/u/PublicProfilePage.tsx", "src/pages/user/VisitorProfileActions.tsx"],
    ["src/pages/jobs/jobPage/JobPage.tsx", "src/pages/posts/postedJobCard/steps/YourReviewDialog.tsx"],
  ])("%s does not carry %s", (page, sheet) => {
    const reach = [...staticReach(ROOT, [resolve(ROOT, page)])].map(rel);
    expect(reach.length).toBeGreaterThan(50);
    expect(existsSync(resolve(ROOT, sheet))).toBe(true);
    expect(reach).not.toContain(sheet);
  });
});
