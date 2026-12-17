/**
 * The only gift guides live on the site (owner 2026-11-21 2:47 AM: "launch the 3 guides remove the rest that are live
 * ... should we jsut do him, her and kids?"; decided yes). Every other guide (the interest guides, every store page,
 * the deals and Small Business Saturday pages, any hub child) is retired for now: no tile, menu entry, search row,
 * sitemap or SEO entry, no picks chunk in the bundle, and an old link lands on /gift-guides. The research data and
 * chunk sources stay, so a guide comes back by adding its slug here and regenerating
 * (node scripts/gift-guide-picks.mjs && node scripts/gift-guide-search-index.mjs && node scripts/generate-sitemap.mjs).
 * The relationship pages (mom, wife, dad ... src/content/giftGuidePeople.mjs RELATION_PAGES) are views of Her and Him
 * and stay with them. "25-days-sponsors" is the 25 Days of Giveaways sponsors page, not a gift guide: it stays as is.
 * "black-friday", "small-business-saturday" and "cyber-monday" are the deals days (owner 2026-11-21: "we still need to
 * do the black friday section, small business saturday, and cyber monday deals"; later "like each day has its own
 * section, no need to put them all in 1"): one page per day, never inside Her, Him or Kids (src/content/giftGuideDeals.mjs
 * DEAL_DAY_SLUGS). Small Business Saturday is the confirmed Louisiana 25 Days sponsors only. The old one-page address
 * "black-friday-cyber-monday" opens Black Friday. The store codes and sales live on the deals days too (owner 11-21:
 * "Codes and deals shouldn't randomly show in sections"), each day only its own, with a sidebar entry and no tile.
 * The themed kids guides (THEME_GUIDE_NAMES_1124 below: Monster Jam, then Bluey, Pokémon ...) are live too, right after
 * Kids. Guard: src/test/giftGuideOnlyThree1121.test.tsx.
 */

/**
 * The themed kids guides (owner 2026-11-24: Monster Jam first, then Marvel, Bluey, KPop Demon Hunters ...): her own
 * researched lists in their own groups ("with every item we can find"), so the general guides' section sizes, type
 * variety, commission order and Amazon-price rules do not apply to them (each guard skips isThemeGuide).
 * slug -> the theme's name (the menu row's label; the page is "<name> Gift Guide"), in menu order. A theme is here
 * exactly when its rows file scripts/gift-guide-themes/<slug>.json exists: `node scripts/theme-guide-import.mjs` adds
 * both. Guard: src/test/giftGuideThemes1124.test.tsx.
 */
export const THEME_GUIDE_NAMES_1124 = { "monster-jam": "Monster Jam", "bluey": "Bluey", "marvel": "Marvel", "kpop-demon-hunters": "KPop Demon Hunters", "pokemon": "Pokémon", "minecraft": "Minecraft", "hot-wheels": "Hot Wheels", "cars": "Pixar Cars", "numberblocks": "Numberblocks", "melissa-and-doug": "Melissa & Doug", "lego": "LEGO", "sams-club-black-friday": "Sam's Club Black Friday" };
export const THEME_GUIDES_1124 = Object.keys(THEME_GUIDE_NAMES_1124);

/**
 * The deals pages that are over (owner 2026-11-29 11:35 PM: "Black Friday deals, Thanksgiving banner, and small business
 * Saturday are over. Remove that."): no tile, menu row, search row, sitemap, SEO or share entry, and their old links
 * (hundreds of pins, Threads replies and Facebook posts) never 404: each answers a permanent redirect to the page here
 * (vercel.json, api/share.ts, and in the app newSlugFor / the router). Small Business Saturday opens the 25 Days sponsors page's Louisiana Shops & Makers (audit 11-30 #101; it went to the landing). "" would be the /gift-guides landing (Shop Small
 * Louisiana is not live). The data and chunk sources stay. Guard: src/test/seasonalPagesOff1129.test.ts.
 */
// FTU-1512 (audit 12-3): each target carries ?from=, so the page it opens says why (giftGuides.ts endedFrom).
export const ENDED_PAGES_1129 = { "black-friday": "cyber-monday?from=black-friday", "sams-club-black-friday": "cyber-monday?from=black-friday", "black-friday-cyber-monday": "cyber-monday?from=black-friday", "small-business-saturday": "25-days-sponsors?from=sbs#louisiana-shops" };
/** Whether a guide slug is an ended deals page (ENDED_PAGES_1129). */
export const isEndedPage = (slug) => Object.prototype.hasOwnProperty.call(ENDED_PAGES_1129, slug);

export const LIVE_GUIDES_1121 = ["her", "him", "kids", ...THEME_GUIDES_1124, "25-days-sponsors", "black-friday", "small-business-saturday", "cyber-monday"].filter((s) => !isEndedPage(s));

/** Whether a guide slug is one of the themed kids guides (THEME_GUIDES_1124). */
export const isThemeGuide = (slug) => THEME_GUIDES_1124.includes(slug);

/**
 * The store deals guides (owner 2026-11-25 ~4:55 PM: "Can you make a gift guide with the Sam's Club Black Friday deals"):
 * built by the same one-command import as a themed guide (theme-guide-import.mjs: rows file, picks chunk, price sections,
 * green cover with six photos, 1200x630 card), but they are deals pages, not kids guides: no Kids cover row, no row under
 * Kids in the menu, no Kids Filter and no "for kids" words. They sit in the menu's Deals group and on the Black Friday
 * page, never on the /gift-guides landing tiles (owner 11-24: only Her, Him and Kids). slug -> the page's title.
 * Guard: src/test/samsClubBlackFriday1125.test.tsx.
 */
export const DEAL_THEME_TITLES_1125 = { "sams-club-black-friday": "Sam's Club Black Friday Deals 2026" };
/** Whether a guide slug is a store deals guide (DEAL_THEME_TITLES_1125). */
export const isDealTheme = (slug) => Object.prototype.hasOwnProperty.call(DEAL_THEME_TITLES_1125, slug);
/** The themed KIDS guides: every theme but the store deals guides (the Kids cover row, the menu under Kids, Kids' SEO list). */
export const KIDS_THEME_GUIDES_1124 = THEME_GUIDES_1124.filter((s) => !isDealTheme(s));
/** Whether a guide slug is one of the themed kids guides that sit under Kids. */
export const isKidsTheme = (slug) => KIDS_THEME_GUIDES_1124.includes(slug);
/** A themed guide's page title: "<name> Gift Guide", or a store deals guide's own title. */
export const themeTitle = (slug) => (isDealTheme(slug) ? DEAL_THEME_TITLES_1125[slug] : `${THEME_GUIDE_NAMES_1124[slug]} Gift Guide`);

/** Whether a guide slug is live (LIVE_GUIDES_1121). */
export const isLiveGuide = (slug) => LIVE_GUIDES_1121.includes(slug);
