/**
 * The seasonal heads (audit 12-25, SEO-03 and NEW-09): what a seasonal page's title, description and link card say
 * once its season is over. Merged over the page's own entry in publicPageMeta.mjs by both sides of the page: the page
 * (usePageMeta) and api/share.ts's pre-JavaScript head. Its own module, so publicPageMeta.mjs, which every public page
 * loads, does not grow. Plain dependency-light ESM. Types: seasonPageMeta.d.mts. Guard: src/test/afterChristmas1226.test.tsx.
 */
import { giveawayOver } from "./giveawayOver.mjs";

const SPONSOR_NEXT = "Want in next December? Save a spot and get your brand in front of Louisiana families shopping for the holidays. No fees, no contracts.";

/** Once the last day has closed (7 PM on Dec 25). */
const GIVEAWAY_OVER_META = {
  "/25days": {
    title: "25 Days of Louisiana Giveaways 2026: thank you, Louisiana — Helpr",
    description: "The 2026 giveaways are over. Thank you to every sponsor and everyone who entered. See the winners on our Facebook page.",
    ogTitle: "Thank you, Louisiana! 25 Days of Louisiana Giveaways 2026",
    ogDescription: "The 2026 giveaways are over. Thank you to every sponsor and everyone who entered. See the winners on our Facebook page.",
  },
  "/sponsor": { description: SPONSOR_NEXT, ogDescription: SPONSOR_NEXT },
};

/** Once the Holiday Hub's last listed day has passed (hubSeasonOver in holidayHub.mjs decides; the caller passes it). */
const HUB_OVER_META = {
  "/holidays": {
    title: "Louisiana Holiday Hub: Christmas lights and events — Helpr",
    description: "Christmas lights, parades and holiday events across Louisiana. The 2026 season is over. See you next Christmas.",
    ogTitle: "Louisiana Holiday Hub from Louisiana Helpr",
    ogDescription: "Christmas lights, parades and holiday events across Louisiana. The 2026 season is over. See you next Christmas.",
  },
};

/** The holiday help page around Christmas (holidayHelpSeason in holidayHub.mjs decides; the caller passes it). */
const HELP_META = {
  before: {
    title: "Holiday help in Louisiana: lights, decorating and cleaning — Helpr",
    description: "Hire a local Helpr for the holidays in Louisiana: hang Christmas lights, decorate, clean before guests, set up and clean up the party, wrap gifts and haul things away.",
    ogTitle: "Holiday help from a local Louisiana Helpr",
    ogDescription: "Christmas lights hung, the house decorated and cleaned, the party set up and cleaned up. Post the job and name your price.",
  },
  after: {
    title: "Christmas light takedown and cleanup in Louisiana — Helpr",
    description: "Hire a local Helpr in Louisiana to take down the Christmas lights, pack up the decorations, haul off the tree and clean the house. You name the price.",
    ogTitle: "After-Christmas help from a local Louisiana Helpr",
    ogDescription: "The lights down, the decorations packed up, the tree hauled off and the house clean. Post the job and name your price.",
  },
};

/** PUB-11 (audit 12-27): the guides' landing and deals page once the holidays are over (guideSeason.mjs; the caller passes it). */
const GUIDES_OVER_META = {
  "/gift-guides": {
    title: "Gift ideas for her, him & kids | Louisiana Helpr",
    description: "Gift ideas for her, him and the kids, from little gifts under $10 to gifts under $25 and $50. Each pick shows the price we last checked.",
    ogTitle: "Gift guides from Louisiana Helpr",
    ogDescription: "Gift ideas for her, him and the kids, each with the price we last checked.",
  },
  "/gift-guides/cyber-monday": {
    title: "Deals and discount codes | Louisiana Helpr",
    description: "Sales and discount codes from brands you already love, picked by Louisiana Helpr.",
    ogTitle: "Deals",
    ogDescription: "Sales and discount codes from brands you already love, picked by Louisiana Helpr.",
  },
  // Owner 2026-12-29 ("Christmas is over"): the two tools that work for any gift.
  "/gift-guides/swipe": {
    description: "Swipe through gift ideas by who it's for and your budget. Save the ones you like to your gift planner.",
    ogDescription: "Swipe right to save, left to skip. Gift ideas by person and budget.",
  },
  "/gift-guides/planner": {
    title: "Gift planner | Louisiana Helpr",
    ogTitle: "Gift planner from Louisiana Helpr",
  },
};

/** The words that replace a page's own head right now, or null while its own words are still true. */
export function seasonPageMetaFor(path, { nowMs = Date.now(), hubOver = false, helpSeason = "any", guidesOver = false } = {}) {
  if (Object.prototype.hasOwnProperty.call(GUIDES_OVER_META, path)) return guidesOver ? GUIDES_OVER_META[path] : null;
  if (path === "/holidays/hire-a-helpr") return HELP_META[helpSeason] ?? null;
  const table = path === "/holidays" ? (hubOver ? HUB_OVER_META : null) : giveawayOver(nowMs) ? GIVEAWAY_OVER_META : null;
  return table && Object.prototype.hasOwnProperty.call(table, path) ? table[path] : null;
}
