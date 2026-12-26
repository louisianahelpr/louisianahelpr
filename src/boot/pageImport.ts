import { backgroundImport } from "@/lib/chunkReload";

/**
 * Load one of App.tsx's lazy pages whose preload list lives in the pageLists chunk (DEC-606, 2026-12-25). In a build,
 * `import("./pages/X")` in App.tsx becomes `pageImport("./pages/X", () => import("./pages/X"))` for the pages
 * scripts/perf/pageLists.mjs moves; dev and tests never load this file.
 *
 * A preload list names the files a page needs, so they download together instead of one level per round trip. main's
 * chunk carried every page's list before the first screen. Nothing waits for the lists chunk:
 *  - lists in hand: the page loads through its list, exactly as it did from App.tsx;
 *  - not yet: the page's own import starts NOW, and its list is applied when it lands, if the page is still loading.
 * main asks for the lists as it runs (below). Only pages the entry has already started with their own list, or that sit
 * behind a lazy gate, are moved, so a cold load has them before it can ask for the page.
 */
type Lists = Record<string, () => Promise<unknown>>;

let lists: Lists | null = null;
let loading = false;
const waiting = new Set<string>();

function loadPageLists(): void {
  if (lists || loading) return;
  loading = true;
  void backgroundImport(() => import("./pageLists"), "page-lists")
    .then((m) => {
      lists = m.PAGE_LISTS;
      for (const key of waiting) {
        lists[key]?.().catch(() => {
          /* the page's own import (pageImport below) owns the failure */
        });
      }
      waiting.clear();
    })
    .catch(() => {
      // Counted by backgroundImport. Pages still load, without their lists; the next one asks again.
      loading = false;
    });
}

export function pageImport<T>(key: string, load: () => Promise<T>): Promise<T> {
  const listed = lists?.[key];
  if (listed) return listed() as Promise<T>;
  waiting.add(key);
  const page = load();
  const settled = () => void waiting.delete(key);
  page.then(settled, settled);
  loadPageLists();
  return page;
}

loadPageLists();
