/**
 * Starts /declutter's page and every chunk it needs, for routePreload.ts.
 *
 * Its own tiny chunk because a dynamic import's preload list lives in the file
 * that holds the import: in the entry, Declutter's list (97 files, 26 of them
 * nobody else names) cost every visitor about 0.6 KB gz of entry on every page.
 * Here only a /declutter load (a member's or a guest's) fetches it, at the price of
 * one network round before the page's chunks start.
 *
 * Same rules as routePreload.ts: no static imports. The links it adds are this
 * page's own, so they carry the mark index.html's boot watchdog skips (the
 * attribute is PAGE_PRELOAD_ATTR there; copied, as an import would be a cycle
 * with the entry). App.tsx's lazy import of the same module owns any failure.
 */
const before = new Set(document.querySelectorAll('link[rel="modulepreload"]'));
import("@/pages/declutter/DeclutterPage").catch(() => {
  /* App.tsx's lazy import of the same module owns the failure */
});
// The route's gate: App.tsx renders /declutter inside DeclutterGuestOrMember for members and guests alike, so it
// starts here too instead of a round later, once App.tsx has rendered the route (Q2705, 11-07).
import("@/components/declutter/DeclutterGuestRoute").catch(() => {
  /* App.tsx's lazy import of the same module owns the failure */
});
// A member's tabs (Q2705, 2026-11-14): DeclutterHomeEntry loads DeclutterHomeView for a member only, so a guest's first
// round no longer carries the member screens. A visitor with a session starts it here, beside the page, as before.
// Same probe as routePreload.ts's hasToken(), copied (this chunk imports nothing statically).
if (hasSessionToken()) import("@/components/declutter/DeclutterHomeView").catch(() => {
  /* DeclutterHomeEntry's lazy import of the same module owns the failure */
});
// B77 (2026-11-01): each tab's code is its own chunk (DeclutterHomeView's lazy tabs), so the URL's tab starts here,
// beside the page, instead of a round later when the page has run. Same reading of the URL as DeclutterHomeView
// (?tab=, then the old ?view= links); Deliver loads its own screen. DeclutterHomeView's lazy import owns any failure.
const tabChunk = declutterTabChunkFor(location.search);
if (tabChunk) tabChunk().catch(() => {
  /* DeclutterHomeView's lazy import of the same module owns the failure */
});
for (const link of document.querySelectorAll('link[rel="modulepreload"]')) {
  if (!before.has(link)) link.setAttribute("data-lh-page-preload", "");
}

/** The chunk a /declutter URL's first tab draws with (exported for its test). */
export function declutterTabChunkFor(search: string): (() => Promise<unknown>) | null {
  const p = new URLSearchParams(search);
  const tab = p.get("tab");
  const view = p.get("view");
  if (view === "deliver") return null;
  if (view === "wanted" || tab === "wanted") return () => import("@/components/declutter/DeclutterWantedViews");
  if (tab === "free") return () => import("@/components/declutter/DeclutterFreeView");
  if (tab === "deliver") return null;
  // Q178 (11-20): Buying and Selling are two chunks, so each starts only its own. ?view=offers opens the side with an
  // offer waiting (oldDeclutterView, decided once the badge reads answer), so it starts both, as the one chunk did.
  if (tab === "buying") return () => import("@/components/declutter/DeclutterBuyingViews");
  if (tab === "selling") return () => import("@/components/declutter/DeclutterMineViews");
  // DEC-026: ?view=bought is the Buying side and ?view=sales the Selling side (notices write both); ?view=cart can open
  // Selling too (oldDeclutterView), so it starts both, as offers does.
  if (["buying", "bought"].includes(view ?? "")) return () => import("@/components/declutter/DeclutterBuyingViews");
  if (["selling", "mine", "sales"].includes(view ?? "")) return () => import("@/components/declutter/DeclutterMineViews");
  if (view === "offers" || view === "cart") {
    return () => Promise.all([import("@/components/declutter/DeclutterMineViews"), import("@/components/declutter/DeclutterBuyingViews")]);
  }
  return () => import("@/components/declutter/DeclutterBrowseView");
}

/** routePreload.ts's hasToken(), copied: a Supabase session in storage. Storage blocked reads as signed out. */
function hasSessionToken(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) return true;
    }
  } catch {
    /* storage blocked: treat as signed out, as routePreload.ts does */
  }
  return false;
}
