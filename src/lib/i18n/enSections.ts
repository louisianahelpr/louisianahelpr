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
  // FTU-0899: a tenant invite link opened while Homes is still closed to the member (RentalsGate, rentalsUi.tsx).
  "homes.gate.inviteTitle": "Join your rental",
  "homes.gate.inviteBody": "Your landlord invited you to Homes, which isn't open on your account yet. When it opens, ask your landlord for a new link. Until then, hire help in Jobs or buy and sell in Declutter.",
} as const;

addEnglish(enSections);
