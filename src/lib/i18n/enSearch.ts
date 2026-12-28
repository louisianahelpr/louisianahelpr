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
  "srch.recentClear": "Clear",
  "srch.saved": "Your saved searches",
  "srch.byCategory": "Browse by category",
  "srch.save": "Save this search",
  "srch.savedPill": "Search saved",
  // DEC-031: Browse opened from a saved search's Edit filters.
  "srch.update": "Update saved search",
  "srch.updated": "Saved search updated.",
  "srch.updateFailed": "Couldn’t update that search. Try again.",
  "srch.seeAllDeclutter": "See all {n} in Declutter",
  "srch.onHold": "On hold",
  // SHO-015: past 20 shops, the way on to Shops Browse with the same words.
  "srch.seeAllShops": "See all {n} in Shops",
  // FTU-0193 / FTU-1683 / FTU-0044 / V-089 / V-088 (fix queue 12-03): Helprs in search, the hire line, the start rows.
  "srch.helprs": "Helprs you can hire",
  "srch.helprsSeeAll": "See all Helprs for {skill}",
  "srch.where": "Results from all over Louisiana.",
  "srch.hireLead": "Need this done?",
  "srch.postJob": "Post a job",
  "srch.or": "or",
  "srch.findHelpr": "Find a Helpr",
  "srch.findHelprLower": "find a Helpr",
  "srch.startJobs": "Jobs people posted",
  "srch.startDeclutter": "Used items for sale",
  "srch.startHire": "Hire a Helpr",
  "srch.hireChipAria": "Hire a Helpr for {skill}",
  // DEC-035 / FTU-0209: the save-search sheet's "In the app" line says what happens, and where to turn it off.
  "srch.ss.appDecl": "A notice in the app when something new matches. Turn these off in Settings › Notifications › Wanted and saved searches.",
  "srch.ss.appJobs": "A notice in the app when a new job matches. Turn these off in Settings › Notifications › New job alerts.",
  // FTU-0209: when "Pause all alerts" is on, the sheet's In the app row says Paused and how to turn alerts back on.
  "srch.ss.paused": "Paused",
  "srch.ss.pausedLine": "Turn alerts back on in Saved searches.",
  // Fix queue 1203 Q4-93 (DEC-018): the compact Save on a phone search's head row.
  // FTUD-244: "Save" by a search read like saving an item; it sets an alert.
  "srch.saveShort": "Alert me",
  "srch.savedShort": "Alert on",
  "srch.guestAlert": "Get an alert when one is listed",
  // Fix queue 1203 Q5-01 (FTU-0230, DEC-030, DEC-021): the save-search sheet's own words.
  "srch.ss.title": "Save this search",
  "srch.ss.tellMe": "Tell me about new matches by",
  "srch.ss.inApp": "In the app",
  "srch.ss.on": "On",
  "srch.ss.off": "Off",
  "srch.ss.wantedOffLine": "Off. Wanted and saved searches is turned off in your notification settings.",
  "srch.ss.wantedOffGo": "Open notification settings",
  "srch.ss.email": "Email",
  "srch.ss.emailBody": "At most one a day, when something new matches",
  "srch.ss.save": "Save search",
  "srch.ss.whichSection": "Which section",
  "srch.ss.alreadyOff": "Its alerts are off. Turn them on in Saved searches.",
  "srch.ss.already": "You already saved this search",
  "srch.ss.findIt": "Find it in You › Settings › Saved searches.",
  "srch.ss.view": "View",
  "srch.ss.saveFailed": "Couldn’t save your search. Try again.",
  "srch.ss.saved": "Search saved",
  // Said to a screen reader only (ResultsAnnouncer), after a search, a filter or "Show more".
  "said.filter": "{name}: {n}",
  "said.oneFor": "1 result for “{q}”",
  "said.nFor": "{n} results for “{q}”",
  "said.nShown": "Showing {n}",
} as const;

addEnglish(enSearch);
