/**
 * The head of /browse, alone. publicPageMeta.mjs holds every public page's titles and descriptions (about 7 KB gz); the
 * guest Jobs page is a first screen and downloaded all of them to read this one (2026-12-28). The table there still
 * lists it, from here, so the pre-JS head (api/share.ts) and the page say the same.
 * Plain dependency-free ESM, as publicPageMeta.mjs is. Types: browsePageMeta.d.mts.
 */
export const BROWSE_PAGE_META = {
  title: "Browse local jobs — Helpr",
  description:
    "See what your Louisiana neighbors need help with right now. No account needed to look.",
  canonical: "https://www.louisianahelpr.com/browse",
  ogTitle: "Browse local jobs — Helpr",
  ogDescription:
    "Browse open jobs across Louisiana — cleaning, yard work, moving, errands, and more. No signup required to look.",
};
