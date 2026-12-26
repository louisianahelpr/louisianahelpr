/**
 * App.tsx's page preload lists, moved out of the chunk every page waits for (DEC-606, 2026-12-25).
 *
 * Vite writes a dynamic import's preload list into the chunk that holds the `import()`. App.tsx holds one per page, so
 * main's chunk, which every cold load downloads before its first screen, carried the file names of every page in the
 * app: 593 hashed names (hashes do not compress) and 137 index lists, ~14 KB gz of main's 32. In a build:
 *  - rewritePageImports: a moved page's `import("./x")` in App.tsx goes through pageImport("./x", ...)
 *    (src/boot/pageImport.ts);
 *  - pageListsModule: src/boot/pageLists.ts becomes one `import()` per moved page, so ITS chunk gets their lists;
 *  - scripts/perf/entryRouteDeps.mjs trimLoadedDeps drops from main's chunk every list the pageLists chunk carries.
 *
 * WHICH PAGES MOVE: only those that cannot be asked for before the lists chunk is in hand, so no page starts its files
 * a round later. main asks for the lists chunk as it runs. A page moves when either
 *  - the entry starts it itself, with its own list, on its own address (src/boot/routePreload.ts); or
 *  - App.tsx draws it only INSIDE a lazy gate (ProtectedRoute, AdminRoute, a guest gate): the gate's chunk has to
 *    arrive and run first, and the lists chunk downloads in that same round.
 * Every other page keeps its list in main: the public pages, the gates themselves, and the pages critical-path.mjs
 * walks from main because a src/boot/*Route.ts chunk starts them (/profile, /admin: the check reads their list there).
 * App.tsx is read, never copied by hand: a new page keeps its list unless it matches the rule.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROUTES } from "./critical-path.mjs";

/** `const X = lazyWithPreload(...import("./...")...)` or `lazy(...)`. Not optionalLazy / skeletonOnDemand: those mount
 *  beside the first screen, so their lists have to be in hand when App runs. */
const PAGE_LINE_RE = /^const (\w+) = (?:lazyWithPreload|lazy)\(.*?(import\("(\.\/[^"]+)"\)).*$/gm;

/** Every lazy page in App.tsx: its name, its specifier and where the `import("...")` text sits. */
export function pageImportsIn(appSource) {
  return [...appSource.matchAll(PAGE_LINE_RE)].map((m) => {
    const start = m.index + m[0].indexOf(m[2]);
    return { name: m[1], specifier: m[3], start, end: start + m[2].length };
  });
}

/** A tag whose prop holds an element (`fallback={<Skeleton />}`) read as one tag. */
const plainTags = (jsx) => jsx.replace(/=\{<\w+ \/>\}/g, "={0}");

/**
 * Whether App.tsx only ever draws `name` inside a lazy gate, and starts it nowhere else. Read per <Route>: a gate is
 * another lazy page with children (`<Gate ...>`), open where `name` is drawn. Any other mention (a preload() call, a
 * cold-page table) means it can start before the gate, so it does not count.
 */
export function onlyInsideAGate(appSource, name, lazyNames) {
  const skip = new RegExp(`^\\s*(?://|\\*|/\\*|\\{/\\*|const ${name} = )`);
  const uses = [...appSource.matchAll(new RegExp(`\\b${name}\\b`, "g"))].filter((m) => {
    const line = appSource.slice(appSource.lastIndexOf("\n", m.index) + 1, appSource.indexOf("\n", m.index));
    return !skip.test(line);
  });
  if (uses.length === 0) return false;
  return uses.every((m) => {
    if (appSource[m.index - 1] !== "<") return false;
    const route = plainTags(appSource.slice(appSource.lastIndexOf("<Route ", m.index), m.index - 1));
    return lazyNames.some((g) => {
      if (g === name) return false;
      const opened = [...route.matchAll(new RegExp(`<${g}(?:\\s[^<>]*)?>`, "g"))].filter((t) => !t[0].endsWith("/>")).length;
      return opened > route.split(`</${g}>`).length - 1;
    });
  });
}

/** The specifiers whose lists leave main's chunk. `direct`: what the entry starts itself; `keep`: pages whose list has
 *  to stay (both as "./pages/..." specifiers). */
export function movedPages(appSource, direct, keep) {
  const pages = pageImportsIn(appSource);
  const names = pages.map((p) => p.name);
  const tags = plainTags(appSource);
  const gate = (name) => new RegExp(`<${name}(?:\\s[^<>]*[^/<>])?>`).test(tags);
  const moved = new Set();
  for (const { specifier } of pages) {
    const same = pages.filter((p) => p.specifier === specifier);
    if (keep.has(specifier) || same.some((p) => gate(p.name))) continue;
    if (direct.has(specifier) || same.every((p) => onlyInsideAGate(appSource, p.name, names))) moved.add(specifier);
  }
  return moved;
}

/** The moved pages of the repo at `root`. */
export function movedPagesOf(root) {
  const boot = join(root, "src/boot");
  const starts = (file) =>
    [...readFileSync(join(boot, file), "utf8").matchAll(/^(?!\s*(?:\*|\/\/)).*?\bimport\("@\/([^"]+)"\)/gm)].map((m) => `./${m[1]}`);
  const walked = new Set(ROUTES.map((r) => r.chunk));
  const startedByARouteChunk = readdirSync(boot).filter((f) => /Route\.ts$/.test(f)).flatMap(starts);
  const keep = startedByARouteChunk.filter((s) => walked.has(s.replace(/^.*\//, "")));
  return movedPages(readFileSync(join(root, "src/App.tsx"), "utf8"), new Set(starts("routePreload.ts")), new Set(keep));
}

/** A page's import path as a string literal in the code the build writes. Only a plain relative path is ever written. */
function pathLiteral(specifier) {
  if (!/^\.{1,2}\/[A-Za-z0-9_./-]+$/.test(specifier)) throw new Error(`pageLists: unusable page path ${JSON.stringify(specifier)} in src/App.tsx`);
  return `"${specifier}"`;
}

/** App.tsx with each moved page's import routed through pageImport. No line moves, so stacks keep their line numbers. */
export function rewritePageImports(appSource, moved, MagicString) {
  const s = new MagicString(appSource);
  for (const { specifier, start, end } of pageImportsIn(appSource)) {
    if (!moved.has(specifier)) continue;
    s.appendLeft(start, `pageImport(${pathLiteral(specifier)}, () => `);
    s.appendRight(end, ")");
  }
  s.prepend(`import { pageImport } from "./boot/pageImport"; `);
  return { code: s.toString(), map: s.generateMap({ hires: true }) };
}

/** What src/boot/pageLists.ts holds in a build: the moved pages, imported from src/boot/. */
export function pageListsModule(moved) {
  const rows = [...moved].map((s) => `  ${pathLiteral(s)}: () => import(${pathLiteral(s.replace(/^\.\//, "../"))}),`);
  return `export const PAGE_LISTS = {\n${rows.join("\n")}\n};\n`;
}
