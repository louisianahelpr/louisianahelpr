/**
 * The shared section bar's words ("Search <noun>", Clear search), in English (F260q). Their own file, not enDeclutter.ts:
 * the search bar sits on screens that show no Declutter words (Profile, Jobs), and importing enDeclutter put its 9 KB on
 * them (Q178, Builder 2 11-11). Importing this file registers them with t() (enRegistry.ts). Spanish: esDeclutter.ts.
 */
import { addEnglish } from "./enRegistry";

export const enSections = {
  "section.search": "Search",
  "section.noun.jobs": "jobs",
  "section.noun.jobsAndItems": "jobs and items",
  "section.noun.postedJobs": "posted jobs",
  "section.noun.jobsWorking": "jobs you're working on",
  "section.noun.homes": "homes",
  "section.noun.shops": "shops",
  "section.noun.declutter": "Declutter",
  // Owner 11-13: on Selling the bar searches the seller's own listings in place ("Search your listings").
  "section.noun.yourListings": "your listings",
  "section.closeSearch": "Close search",
  // Jobs Browse's category chips row (JobCategoryChips): the first chip and F107's Saved chip.
  "section.chipAll": "All",
  "section.chipSaved": "Saved",
  // Explore's search entry (ExploreSearchEntry.tsx, on Home and Declutter's first screens) and /search's own field:
  // here, not enSearch, so those first screens do not load all of /search's words for it (Q178, 12-03).
  "srch.fieldJI": "Search jobs and items",
  // SHO-014: the shared search row's filter button name (it was English in Español on every section).
  "section.filter": "Filter",
  "section.filterActive": "Filter ({n} active)",
  "section.filters": "Filters",
  "section.filtersActive": "Filters ({n} active)",
} as const;

addEnglish(enSections);
