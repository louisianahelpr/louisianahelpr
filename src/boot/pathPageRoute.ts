/**
 * Starts the page chunks of the routes routePreload.ts matches by PATTERN, not by exact path (PATH_PAGE_PATH): a
 * Declutter item page, Help center and a /hire/<service>/<town> page. It picks the page from the URL itself.
 *
 * One chunk for all three (Q2705, 11-06): each had its own boot chunk, and each loader plus its ENTRY_ROUTE_CHUNKS row
 * cost the ENTRY chunk bytes on every page; the info pages' row put the entry +69 B gz, over its band (lander l108).
 * Merged, the entry carries one loader and one pattern.
 *
 * - Declutter item (Q2708, 11-05): the guest/member gate (DeclutterGuestRoute) and the page (DeclutterItemPage) were
 *   asked for only once App.tsx had run and rendered the route. The item's two reads and first photo already start
 *   from the entry (declutterItemPrefetch.ts).
 * - Help center and the hire town pages (Q2705, 11-06): live (www, Slow 4G + 4x, 375, guest, 2 runs) /help drew its
 *   frame at ~3.1 s and its topic list (the LCP) at 4.9-5.0 s, when the HelpCenter chunk arrived. Lab (dummy-backend
 *   dists, guest, 375 Slow 4G + 4x, chromium, 3 runs, 0 outside requests): /help LCP 4572 -> 3748 ms,
 *   /hire/assembly/abbeville 4504 -> 3512 ms. The app's own frame (the header) draws later (/help 2.80 -> 3.55 s),
 *   since the page's bytes now share the link with the app's; the content is what moved up. The policy pages (Legal)
 *   are left out: they already drew with the app (2.84 s), and starting them here drew 3.73 s.
 *
 * Its own tiny chunk, like declutterRoute.ts: a preload list lives in the file that holds the import, so only a load
 * of one of these pages pays for it, and bootReach.mjs (which does not follow `import()`) reads no new first screen.
 * - The gift guides and the 25 Days page (speed 11-20): see their branch below.
 *
 * Rules: no static imports; the links it adds carry the mark index.html's boot watchdog skips; App.tsx's lazy imports
 * of the same modules own any failure.
 */
/** Each live guide's picks chunk: the same files as src/content/giftGuidePicks.ts PICK_CHUNKS (one chunk per file). */
const GUIDE_PICK_CHUNKS = import.meta.glob<{ picks?: { image?: string }[] }>(["../content/giftGuidePicks/25-days-sponsors.json","../content/giftGuidePicks/bluey.json","../content/giftGuidePicks/cars.json","../content/giftGuidePicks/her.json","../content/giftGuidePicks/him.json","../content/giftGuidePicks/hot-wheels.json","../content/giftGuidePicks/kids.json","../content/giftGuidePicks/kpop-demon-hunters.json","../content/giftGuidePicks/lego.json","../content/giftGuidePicks/marvel.json","../content/giftGuidePicks/melissa-and-doug.json","../content/giftGuidePicks/minecraft.json","../content/giftGuidePicks/monster-jam.json","../content/giftGuidePicks/numberblocks.json","../content/giftGuidePicks/pokemon.json"], { import: "default" });
/** How many first photos a guide preloads: the rows a 375 phone shows above the fold (about four). */
const FIRST_PHOTOS = 4;
/** A copy of src/pages/info/giftGuides/guideThumbSrc.ts (this chunk may not import it): our cutouts' sized copies and the list's sizes. */
const CUTOUT = /^https:\/\/www\.louisianahelpr\.com(\/gift-guides\/cutouts\/[\w.-]+\.(?:webp|png|jpe?g))$/;
const THUMB_SIZES = "(max-width: 767px) 72px, 300px";
/**
 * Preloads the photos of a guide's first rows, in list order, exactly as PickThumb asks for them (same src, srcset and
 * sizes, so the browser takes the image from the preload). The list is the chunk's own order: the page draws the first
 * section's picks first.
 */
function preloadFirstPhotos(chunk: { picks?: { image?: string }[] }) {
  const urls = (chunk.picks ?? []).map((p) => p.image).filter((u): u is string => typeof u === "string" && u.length > 0);
  for (const image of urls.slice(0, FIRST_PHOTOS)) {
    const link = document.createElement("link");
    link.rel = "preload";
    link.setAttribute("as", "image");
    const m = CUTOUT.exec(image);
    if (m) {
      const sized = (w: number) => `https://www.louisianahelpr.com/_vercel/image?url=${encodeURIComponent(m[1])}&w=${w}&q=75`;
      link.href = sized(256);
      link.setAttribute("imagesrcset", [...[128, 256, 384].map((w) => `${sized(w)} ${w}w`), `${image} 480w`].join(", "));
      link.setAttribute("imagesizes", THUMB_SIZES);
    } else {
      link.href = image;
    }
    link.setAttribute("data-lh-page-preload", "");
    document.head.appendChild(link);
  }
}

const path = location.pathname.length > 1 ? location.pathname.replace(/\/+$/, "") : location.pathname;
const before = new Set(document.querySelectorAll('link[rel="modulepreload"]'));
if (path.startsWith("/declutter/item/")) {
  import("@/components/declutter/DeclutterGuestRoute").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
  import("@/pages/declutter/DeclutterItemPage").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (/^\/jobs\/[0-9a-f-]{36}$/i.test(path)) {
  // F288a (audit 11-10: job pages took 2.4-2.5 s to their largest paint on a phone). Measured 11-14 on a local build
  // against prod (390, 3x CPU, cold cache): JobDetail ran only after App.tsx, then asked for JobPage, and only then the
  // job's own read started (JobPage chunk at 2.67 s, read 2.74-2.96 s, LCP 3.02 s). Both chunks start here, beside the
  // app. JobPage is a member's page; a guest gets JobDetail's own guest page, so it is started only with a session.
  import("@/pages/jobs/JobDetail").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
  let member = false;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) member = true;
    }
  } catch {
    /* storage blocked: treat as signed out, as routePreload's hasToken does */
  }
  if (member) {
    import("@/pages/jobs/jobPage/JobPage").catch(() => {
      /* JobDetail's lazy import of the same module owns the failure */
    });
  }
} else if (path === "/help") {
  import("@/pages/info/HelpCenter").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (path.startsWith("/hire/")) {
  import("@/pages/info/HireTownPage").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (path === "/sponsor" || path === "/25days") {
  // Speed 11-20: on prod (www, Slow 4G + 4x, 375, guest, 2 runs) SponsorPage was asked for only once App.tsx had run,
  // so its sponsor_public_state read (the page waits on it: it says whether the giveaway is on) started at 6.9-7.0 s
  // and the first words drew at 8.3-8.6 s. The page, and with it the client its read needs, now start beside the app.
  import("@/pages/sponsor/SponsorPage").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (path.startsWith("/gift-guides") && !/^\/gift-guides\/(?:draw-names|swipe|planner)$/.test(path)) {
  // Speed 11-20: the gift guides page starts beside the app (the fun pages, draw-names, swipe and planner, are their
  // own chunks). On prod (same profile) the landing's covers drew at 7.3 s and a guide's list at 8.1 s. The page's own
  // module starts the guide's picks chunk as it runs (GiftGuides.tsx), before React renders it.
  import("@/pages/info/GiftGuides").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
  // Speed 11-29 (Q2705, Facebook traffic lands on the guides): GiftGuides.tsx started the guide's picks chunk only once
  // the page module RAN, i.e. after its whole static closure arrived. On prod (www, cwv-lab Slow 4G + 4x, 375, guest)
  // /gift-guides/her drew "Loading picks…" at 5.3 s, asked for her.js at 4.96 s (the page round ended at 4.90 s),
  // drew the list at 6.1 s and its first photos at ~8.0 s. The picks chunk and the dupes file (both leaves: JSON, no
  // imports) now start here, beside the page; giftGuideCatalog's import() of the same files takes them from the module
  // map. Once the picks are in, the first rows' photos are preloaded, so they do not wait for React to draw the list.
  // GUIDE_PICK_CHUNKS mirrors src/content/giftGuidePicks.ts PICK_CHUNKS (generated); src/boot/guidePicksStartEarly.test.ts
  // keeps the two lists equal.
  const slug = /^\/gift-guides\/([^/]+)$/.exec(path)?.[1];
  const loadPicks = slug ? GUIDE_PICK_CHUNKS[`../content/giftGuidePicks/${slug}.json`] : undefined;
  if (loadPicks) {
    import("@/content/giftGuideDupes.json").catch(() => {
      /* giftGuideCatalog's import of the same module owns the failure */
    });
    loadPicks()
      .then((chunk) => preloadFirstPhotos(chunk))
      .catch(() => {
        /* giftGuideCatalog's import of the same module owns the failure */
      });
  }
  // Guide speed 1124 (speed-1122n S4/S5): a deals day page drew "Loading your list…", then "Loading deals…", then its
  // cards, because its chunk and its deals file each waited for the one before (GiftGuides -> GiftGuideDeals ->
  // giftGuideDeals.json). The deals file (a leaf: no imports) starts here, beside the page; GiftGuides.tsx starts
  // GiftGuideDeals as it runs. Starting GiftGuideDeals here too split the guides' shared chunk (+2 KB gz on every
  // guide's critical path, over its budget).
  // Owner 11-29: Black Friday and Small Business Saturday are over (giftGuideLive.mjs ENDED_PAGES_1129); Cyber Monday stays.
  if (path === "/gift-guides/cyber-monday") {
    import("@/content/giftGuideDeals.json").catch(() => {
      /* GiftGuideDeals' import of the same module owns the failure */
    });
  }
} else if (path === "/holidays") {
  // Guide speed 1124 (speed-1122n S2): the Holiday Hub drew at 5.7 s; its page chunk waited for App.tsx.
  import("@/pages/info/holidays/HolidayHub").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (path === "/fees") {
  // Exec review 12-07 E2: /fees, /safety, /support, /helprs and the 404 page drew the blank route fallback (a white
  // screen, 0.2-1.4 s on the live site, cold, unthrottled) while their chunk waited for App.tsx. They start here, beside
  // the app, and App.tsx takes the module at once (COLD_ROUTE_PAGES), so the first render is the page.
  import("@/pages/info/Fees").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (path === "/safety") {
  import("@/pages/info/Safety").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (path === "/support") {
  import("@/pages/info/Support").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (path === "/helprs") {
  // A guest's page too (ProtectedRoute allowGuest), so the gate starts with it.
  import("@/components/ProtectedRoute").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
  import("@/pages/helprs/FindHelprs").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (path === "/search") {
  // SPQ-02 (2026-12-30): with its gate, as /helprs (a guest's page too).
  import("@/components/ProtectedRoute").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
  import("@/pages/search/SearchPage").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (path.startsWith("/u/")) {
  // A guest's read of the page starts beside its code; the module that hands the answer over comes with it.
  import("@/boot/publicProfileRead").catch(() => {
    /* the page reads for itself */
  });
  import("@/lib/profileBootPrefetch").catch(() => {
    /* profileBootTake's import of the same module owns the failure */
  });
  import("@/pages/u/PublicProfilePage").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (path === "/shops") {
  // UI-01 (audit 12-25): the guest page is the gate's own (ShopsGuestRoute), so a visitor needs nothing more; a member's
  // ShopsPage starts from ProtectedRoute's preload of its lazy child.
  import("@/components/shops/ShopsGuestRoute").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
} else if (document.querySelector("#root[data-lh-404]")) {
  // An unknown address: api/share.ts marks its #root (notFoundPage), since no path pattern can name it.
  import("@/pages/info/NotFound").catch(() => {
    /* App.tsx's lazy import of the same module owns the failure */
  });
}
for (const link of document.querySelectorAll('link[rel="modulepreload"]')) {
  if (!before.has(link)) link.setAttribute("data-lh-page-preload", "");
}

export {};
