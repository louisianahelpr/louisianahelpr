/**
 * DEC-606 (2026-12-25): the preload lists of pages a cold load cannot ask for yet are not in the chunk every page waits
 * for. main carried every page's list (593 hashed file names, ~14 KB gz of its 32) before the first screen; /browse
 * stood at 291 KB gz against 277 + 5% and /posts at 155 against 147 + 5%, and no change to src/ could land. With this,
 * the router trim and the smaller class table: 281 and 142.
 *
 * What must hold, and is checked here:
 *  1. only pages that lose nothing move: the entry starts them itself, or a lazy gate has to load before them;
 *  2. a moved page starts at once whether or not the lists are in hand, and its list is applied when it lands;
 *  3. main drops exactly the lists the pageLists chunk carries, keeps a page's stylesheet, and adds no <link> for the
 *     lists chunk (index.html's watchdog reads a failed one before first paint as a stale page);
 *  4. Home-only shared code outside src/lib & co. stays off boot (it was in app-shared).
 * The bytes and rounds themselves: scripts/perf/critical-path.mjs --check on a real build.
 */
// @mutate scripts/perf/entryRouteDeps.mjs |     if (lists && bundle[lists].dynamicImports?.includes(filename)) return deps.filter((d) => d.endsWith(".css")); |     void lists;
// @mutate scripts/perf/entryRouteDeps.mjs |     if (PAGE_LISTS_CHUNK_RE.test(filename)) return []; |     void 0;
// @mutate scripts/perf/pageLists.mjs |       return opened > route.split(`</${g}>`).length - 1; |       return opened >= 0;
// @mutate scripts/perf/pageLists.mjs |     if (keep.has(specifier) \|\| same.some((p) => gate(p.name))) continue; |     if (keep.has(specifier)) continue;
// @mutate scripts/perf/pageLists.mjs | .test(specifier)) throw new Error( | .test(specifier)) void new Error(
// @mutate src/boot/pageImport.ts |   const page = load(); |   const page = new Promise<T>(() => {});
// @mutate src/boot/pageImport.ts |       for (const key of waiting) { |       for (const key of [] as string[]) {
// @mutate src/boot/pageImport.ts | \n\nloadPageLists();\n | \n
// @mutate vite.config.ts |     pageLists(),\n | \n
// @mutate vite.config.ts |               test: (id: string) => (SHARED_DIR_RE.test(id) \|\| HOME_ONLY_ELSEWHERE.test(id)) && homeOnly(norm(id)), |               test: (id: string) => SHARED_DIR_RE.test(id) && homeOnly(norm(id)),
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import MagicString from "magic-string";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { trimLoadedDeps, type EntryRouteBundle } from "../../scripts/perf/entryRouteDeps.mjs";
import { movedPages, movedPagesOf, onlyInsideAGate, pageImportsIn, pageListsModule, rewritePageImports } from "../../scripts/perf/pageLists.mjs";
import { bootModules, homePageRoots, staticReach } from "../../scripts/perf/bootReach.mjs";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = join(__dirname, "../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const app = read("src/App.tsx");
const pages = pageImportsIn(app);
const moved = movedPagesOf(ROOT);

describe("which pages' lists leave main's chunk", () => {
  it("reads App.tsx's pages", () => {
    expect(pages.length).toBeGreaterThan(70);
    expect(moved.size).toBeGreaterThan(30);
    for (const p of pages) expect(app.slice(p.start, p.end)).toBe(`import("${p.specifier}")`);
  });

  it("the pages the entry starts and the pages behind a gate move", () => {
    for (const p of ["./pages/home/DashboardGuest", "./pages/posts/PostsPage", "./pages/home/HomeDashboard", "./pages/messages/Messages", "./pages/shops/ShopsPage", "./pages/admin/sponsors/AdminSponsorsPage"])
      expect([...moved], p).toContain(p);
  });

  it("no public page, gate, or page the budget walks from main moves", () => {
    for (const p of [
      "./pages/info/Legal", "./pages/auth/ResetPassword", "./pages/auth/ForgotPassword", "./pages/u/PublicProfilePage", "./pages/declutter/DeclutterItemPage", "./pages/info/GiftGuides",
      "./pages/sponsor/SponsorPage", "./pages/helprs/FindHelprs", "./components/ProtectedRoute", "./components/AdminRoute", "./components/shops/ShopsGuestRoute", "./pages/profile/Profile", "./pages/admin/Admin",
    ]) {
      expect(pages.some((x) => x.specifier === p), `${p} is not a page of App.tsx any more`).toBe(true);
      expect([...moved], p).not.toContain(p);
    }
  });

  it("a page counts as gated only when every use of it is inside an open gate", () => {
    const src = (routes: string, more = "") =>
      `const Gate = lazyWithPreload(() => import("./Gate"));\nconst Page = lazyWithPreload(() => import("./Page"));\n${more}\n${routes}\n`;
    const move = (s: string) => [...movedPages(s, new Set(), new Set())];
    expect(move(src(`<Route path="/a" element={<Gate><Page /></Gate>} />`))).toEqual(["./Page"]);
    expect(move(src(`<Route path="/a" element={<Gate full fallback={<Bone />}><Page /></Gate>} />`))).toEqual(["./Page"]);
    expect(move(src(`<Route path="/a" element={<Gate><Page /></Gate>} />\n<Route path="/b" element={<Page />} />`))).toEqual([]);
    expect(move(src(`<Route path="/a" element={<><Gate>x</Gate><Page /></>} />`))).toEqual([]);
    expect(move(src(`<Route path="/a" element={<Gate><Page /></Gate>} />`, `const COLD = { "/a": Page };`))).toEqual([]);
    expect(onlyInsideAGate(src(""), "Page", ["Gate", "Page"])).toBe(false);
  });
});

describe("the build's rewrite of App.tsx", () => {
  const { code } = rewritePageImports(app, moved, MagicString);

  it("writes only a plain page path into the code, never one that could end the string", () => {
    expect(pageListsModule(new Set(["./pages/a-b/C_1"]))).toContain('"./pages/a-b/C_1": () => import("../pages/a-b/C_1"),');
    for (const s of ["pages/A", "/pages/A", './A"); evil("', "./A\\", "./A\n", "./A\u2028", "./A</script>", "./"]) {
      expect(() => pageListsModule(new Set([s])), JSON.stringify(s)).toThrow(/unusable page path/);
    }
  });

  it("routes each moved page through pageImport and nothing else, on the same lines", () => {
    expect(code.split("\n")).toHaveLength(app.split("\n").length);
    expect(code.match(/pageImport\("/g)).toHaveLength(pages.filter((p) => moved.has(p.specifier)).length);
    expect(code).toContain('const PostsPage = lazyWithPreload(() => pageImport("./pages/posts/PostsPage", () => import("./pages/posts/PostsPage")));');
    expect(code).toContain('const Legal = lazyWithPreload(() => import("./pages/info/Legal"));');
  });

  it("the lists module imports the same files, from src/boot/", () => {
    const targets = [...pageListsModule(moved).matchAll(/^ {2}"\.\/([^"]+)": \(\) => import\("\.\.\/([^"]+)"\),$/gm)];
    expect(targets).toHaveLength(moved.size);
    for (const [, key, target] of targets) {
      expect(target).toBe(key);
      expect(existsSync(join(ROOT, "src", `${key}.tsx`)), key).toBe(true);
    }
  });

  it("vite.config.ts runs it", () => {
    const cfg = blankComments(read("vite.config.ts"));
    expect(cfg).toMatch(/^\s*pageLists\(\),$/m);
    expect(cfg).toMatch(/rewritePageImports\(code, movedPagesOf\(process\.cwd\(\)\)/);
    expect(cfg).toMatch(/pageListsModule\(movedPagesOf\(process\.cwd\(\)\)\)/);
  });
});

describe("main's preload lists", () => {
  const chunk = (imports: string[] = [], dynamicImports: string[] = [], isEntry = false) => ({ type: "chunk", isEntry, imports, dynamicImports });
  const bundle: EntryRouteBundle = {
    "assets/index-AAAAAAAA.js": chunk([], ["assets/main-BBBBBBBB.js"], true),
    "assets/main-BBBBBBBB.js": chunk(["assets/react-CCCCCCCC.js"], ["assets/Posts-DDDDDDDD.js", "assets/Legal-EEEEEEEE.js", "assets/pageLists-FFFFFFFF.js"]),
    "assets/pageLists-FFFFFFFF.js": chunk([], ["assets/Posts-DDDDDDDD.js"]),
    "assets/react-CCCCCCCC.js": chunk(),
  };
  const main = "assets/main-BBBBBBBB.js";
  const posts = ["assets/Posts-DDDDDDDD.js", "assets/react-CCCCCCCC.js", "assets/cards-GGGGGGGG.js", "assets/Posts-HHHHHHHH.css"];

  it("drops a list the lists chunk carries, but for its stylesheet", () => {
    expect(trimLoadedDeps(bundle, main, "assets/Posts-DDDDDDDD.js", posts)).toEqual(["assets/Posts-HHHHHHHH.css"]);
  });

  it("the lists chunk itself carries the whole list, less what is loaded", () => {
    expect(trimLoadedDeps(bundle, "assets/pageLists-FFFFFFFF.js", "assets/Posts-DDDDDDDD.js", posts)).toEqual([posts[0], posts[2], posts[3]]);
  });

  it("keeps a list nothing else carries, and names no file for the lists chunk", () => {
    expect(trimLoadedDeps(bundle, main, "assets/Legal-EEEEEEEE.js", ["assets/Legal-EEEEEEEE.js", "assets/cards-GGGGGGGG.js"])).toEqual(["assets/Legal-EEEEEEEE.js", "assets/cards-GGGGGGGG.js"]);
    expect(trimLoadedDeps(bundle, main, "assets/pageLists-FFFFFFFF.js", ["assets/pageLists-FFFFFFFF.js"])).toEqual([]);
  });
});

describe("pageImport", () => {
  const listed = vi.fn(async () => ({ default: "page" }));
  let arrive: () => void = () => {};
  let asked = false;
  const flush = () => new Promise((r) => setTimeout(r, 0));

  beforeEach(() => {
    vi.resetModules();
    listed.mockClear();
    asked = false;
    vi.doMock("@/lib/chunkReload", () => ({ backgroundImport: (load: () => Promise<unknown>) => load() }));
    vi.doMock("@/boot/pageLists", async () => {
      asked = true;
      await new Promise<void>((r) => (arrive = r));
      return { PAGE_LISTS: { "./pages/A": listed } };
    });
  });

  it("asks for the lists as main runs, before any page is asked for", async () => {
    await import("@/boot/pageImport");
    await vi.waitFor(() => expect(asked).toBe(true));
    arrive();
  });

  it("starts the page at once, applies its list when it lands, and then loads through the list", async () => {
    const { pageImport } = await import("@/boot/pageImport");
    let done: (m: { default: string }) => void = () => {};
    const load = vi.fn(() => new Promise<{ default: string }>((r) => (done = r)));
    const page = pageImport("./pages/A", load);
    expect(load).toHaveBeenCalledTimes(1); // not after the lists: now
    expect(listed).not.toHaveBeenCalled();
    await flush();
    arrive();
    await vi.waitFor(() => expect(listed).toHaveBeenCalledTimes(1));
    done({ default: "own" });
    expect(await page).toEqual({ default: "own" });

    const again = vi.fn(async () => ({ default: "own" }));
    expect(await pageImport("./pages/A", again)).toEqual({ default: "page" });
    expect(again).not.toHaveBeenCalled(); // one import, through its list
    expect(await pageImport("./pages/B", again)).toEqual({ default: "own" }); // no list for it: its own import
  });

  it("a page that has already arrived is not asked for again, and its failure is its own", async () => {
    const { pageImport } = await import("@/boot/pageImport");
    await expect(pageImport("./pages/A", () => Promise.reject(new Error("gone")))).rejects.toThrow("gone");
    await flush();
    arrive();
    await flush();
    await flush();
    expect(listed).not.toHaveBeenCalled();
  });
});

describe("Home-only shared code stays off boot", () => {
  const cfg = read("vite.config.ts");
  const elsewhere = new RegExp(cfg.match(/const HOME_ONLY_ELSEWHERE = \/(.*)\/;/)?.[1] ?? "(?!)");
  const boot = bootModules(ROOT);
  const home = staticReach(ROOT, homePageRoots(ROOT));

  it("names files Home reaches and boot does not, and the group takes them", () => {
    const hits = [...home].filter((f) => elsewhere.test(f) && !boot.has(f));
    expect(hits.length).toBeGreaterThan(6);
    expect(hits.some((f) => f.endsWith("/_shared/cancellationFee.ts"))).toBe(true);
    expect(blankComments(cfg)).toMatch(/name: "home-shared",\s*test: \(id: string\) => \(SHARED_DIR_RE\.test\(id\) \|\| HOME_ONLY_ELSEWHERE\.test\(id\)\) && homeOnly\(norm\(id\)\),/);
  });
});
