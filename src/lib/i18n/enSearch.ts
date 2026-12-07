/**
 * Design audit area 02 #3 (11-18): /search was all English in Español (title, Save this search, saved searches,
 * Browse by category, Nothing matches). Its words, and the Save this search pill's. Importing this file registers
 * them with t() (enRegistry.ts). Spanish: esSearch.ts.
 */
import { addEnglish } from "./enRegistry";

export const enSearch = {
  "srch.title": "Search",
  "srch.pageTitle": "Search — Helpr",
  "srch.formAria": "Search Helpr",
  "srch.field": "Search jobs, items and shops",
  "srch.fieldJS": "Search jobs and shops",
  "srch.fieldJ": "Search jobs",
  "srch.clear": "Clear search",
  "srch.showFrom": "Show results from",
  "srch.all": "All",
  "srch.failed": "We couldn't load search results.",
  "srch.failedBody": "Try again. If it sticks, our end is having a hiccup, not yours.",
  "srch.tryAgain": "Try again",
  "srch.searching": "Searching…",
  "srch.nothing": "Nothing matches “{q}” yet",
  "srch.nothingMember": "Save this search and we'll tell you when something new matches, or look through everything open now.",
  "srch.nothingGuest": "Try fewer words, or look through everything open now.",
  "srch.browseJobs": "Browse all jobs",
  "srch.browseDeclutter": "Browse Declutter",
  "srch.seeMore": "See more",
  "srch.seeAllN": "See all {n}",
  "srch.seeAllJobs": "See all {n} in Jobs",
  "srch.parish": "{parish} Parish",
  "srch.soonOne": "{name} is coming soon.",
  "srch.soonMany": "{names} are coming soon.",
  "srch.and": "and",
  "srch.everySection": "Find jobs and items for sale across Louisiana.",
  "srch.recent": "Recent searches",
  "srch.saved": "Your saved searches",
  "srch.byCategory": "Browse by category",
  "srch.save": "Save this search",
  "srch.savedPill": "Search saved",
  "srch.seeAllDeclutter": "See all {n} in Declutter",
  "srch.onHold": "On hold",
  // SHO-015: past 20 shops, the way on to Shops Browse with the same words.
  "srch.seeAllShops": "See all {n} in Shops",
} as const;

addEnglish(enSearch);
