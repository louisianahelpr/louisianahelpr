/**
 * /gift-guides: EVERY word, pick and link on the Holiday gift guides page lives in this one file (owner 2026-11-16:
 * "i think we should add this to our landing pages on louisiana helpr so people can see our gift guides"; pop-up
 * choice "New gift guide page"). Edit here; nothing else needs to change.
 *
 * Where the links come from (read 2026-11-16 from the owner's own accounts, never invented):
 *   - ShopMy collections: shopmy.us/shop/lexilombas, "Gift Guides" and "Louisiana" tabs. Each collection opens at
 *     https://shopmy.us/collections/<id>.
 *   - Pinterest boards and sections: pinterest.com/lexilombas ("Gift Guides", "Amazon Gift Guides").
 *   - Each pick is a real product in the collection its `href` opens, and its `image` is that product's photo on
 *     ShopMy's image host. A pick's Shop link opens the collection the product sits in.
 *
 * Rules (src/test/giftGuidesPage.test.tsx checks them):
 *   - Every link is https and on shopmy.us, pinterest.com, amazon.com / amzn.to, or a brand site in BRAND_SITES. The
 *     page gives every one rel="sponsored noopener" and opens it in a new tab. Every Amazon link carries
 *     tag=louisianahelpr-20 (the Amazon guides live in src/content/giftGuidesAmazon.ts).
 *   - Never invent a product, a price or a claim. No prices here at all: they change, and a stale one misleads.
 *   - A section with no confirmed ShopMy collection links to the Pinterest board instead.
 *   - `disclosure` is the FTC affiliate disclosure (16 CFR Part 255) holding `amazonStatement`, the exact line the Amazon
 *     Associates Operating Agreement requires. It sits at the BOTTOM of the page as one small plain line (owner
 *     2026-11-18; one line 2026-11-22).
 */
import { inGuideLang } from "./giftGuidesLang";
import { checkedDays, priceDay } from "@/lib/pickPriceShown.mjs";
import { dealsPageName, guideSeasonOver } from "@/lib/guideSeason.mjs";
import codesFile from "@/content/giftGuideCodes.json";
import type { SponsorGiftType } from "./giftGuideSponsorGiftTypes";

export interface GiftLink {
  label: string;
  href: string;
  /** Another guide's collection (Her lists Mom, Sister, Aunt, Friends): shown under "More on ShopMy", never as this guide's own. */
  related?: boolean;
}

export interface GiftPick {
  /** The product's name as the collection lists it. */
  name: string;
  /** One short line: what the thing is. No price, no claim we have not checked. */
  line: string;
  /** The product photo (https). Shown lazy-loaded at a fixed size. */
  image: string;
  /** Where "Shop" goes: the collection holding this product, or the brand's own site (BRAND_SITES). */
  href: string;
}

export interface GiftSection {
  id: string;
  title: string;
  line: string;
  /** The section's main link: its full guide. */
  shop: GiftLink;
  /** More guides for the same section. */
  more: GiftLink[];
  picks: GiftPick[];
}

/**
 * Brand sites the owner approved as picks (owner via the lead, 2026-11-16: zChocolat, approved on CJ; and
 * DiecastModelsWholesale.com). Plain site links for now; the lead swaps in the CJ tracking links later. Each image is
 * one the brand's own home page shows.
 */
// 1530 train (lead 11-19): zChocolat left the For Her row and DiecastModelsWholesale is blocked; no link uses either host.
// Big batch 1120 (lead, from the owner): the small nurse and RT shops she asked for by name before the "only where we
// earn" rule (21 Collective, a 25 Days sponsor with code COLLECTIVE10; Seven2seven; Monochromatic Finds badge reels;
// Vix Socks), shown on their own sites at 0% and sorted by commission like every pick (so they sit lower).
// Follow-up 1120 (owner: no 0% pick but a sponsor's): the owner-named nurse shops were swapped for earning picks.
export const BRAND_SITES = [] as const;

/**
 * The affiliate networks' link hosts a pick's `affiliate_href` may use (follow-up batch 2026-11-18: Later/Mavely,
 * Walmart Creator, CJ, Awin, Rakuten, ShopMy product links). Exact hosts; two-way (each is used by some link).
 */
export const AFFILIATE_HOSTS = ["mavely.app.link", "walmrt.us", "www.anrdoezrs.net", "click.linksynergy.com", "go.shopmy.us", "samsclub.co"] as const;

/**
 * Louisiana shops and 25 Days sponsors the researched picks link to (lead 2026-11-18, ~/Desktop/Gift-guide-picks:
 * each link a product page from the shop's own list, HTTP 200 when opened). Exact hosts, never a wildcard.
 */
// Follow-up 1120 (owner 11-20 ~12:05 AM): a 0% Louisiana shop shows only when it is a 25 Days sponsor, so the
// non-sponsor shops' hosts left with their picks (Dirty Coast, Fleurty Girl, NOLA Couture, Aunt Sally's, KREWE ...).
export const LOUISIANA_SHOPS = ["crew-dog.com", "dupuys.com", "www.ripvanwinklegardens.com"] as const;

/**
 * Brands made in Louisiana: only these get the "Louisiana-made" badge (a pick marked louisianaFit that is not one of
 * them, e.g. YETI, gets none). Each is a Louisiana company making the product in Louisiana.
 */
export const LOUISIANA_MADE_BRANDS = ["Dirty Coast", "Fleurty Girl", "Café Du Monde", "Tony Chachere's", "Community Coffee", "NOLA Couture", "Aunt Sally's", "KREWE", "Leah's Pralines", "Southern Marsh", "Slap Ya Mama", "Zatarain's", "Joe Gambino's Bakery", "Cajun Power", "Savoie's", "Zapp's", "Magic Seasoning Blends", "French Market", "TABASCO", "Camellia Brand", "Steen's", "Kary's", "Abita", "Crystal", "Blue Plate", "Louisiana Fish Fry", "Bruce's", "Cafe Du Monde", "French Truck Coffee", "Red Stick Spice Company", "Panola Pepper Co.", "Poche's", "Randazzo King Cake", "Southern Candymakers"];

/**
 * The 25 Days of Giveaways sponsors' own sites (lead 2026-11-18, ~/Desktop/Gift-guide-picks/25-days-sponsors.json):
 * the sponsors guide links each sponsor's gift. Exact hosts, never a wildcard.
 */
// Follow-up 1120 (owner 11-20 ~12:40 AM): every confirmed Louisiana sponsor on Shop Small Louisiana links its website,
// Facebook or Instagram (src/content/giftGuideSmallBiz.json); City Sightseeing New Orleans on Louisiana by Region.
// Owner's standard plan (11-20 evening) + holiday audit B (a name-only sponsor is never carded): Shop Small Louisiana cards
// the 10 sponsors with a shop photo, so the 14 hosts no card links any more left this list (hotworx, Mary Kay, Facebook,
// Instagram and the sponsors' own sites); a sponsor carded again adds its host back.
// Owner 11-22 ("Find images from their Facebook or use there logo so all are included"): every sponsor once named only
// is a logo card linking its site, else its Facebook or Instagram page, else the 25 Days page, so those hosts are back.
// Links audit 1122 night #3: God's Country RV Resort links its operator's page (streamsideparks.com/gods-country-resort-shreveport-la/,
// where godscountryresort.com redirects); its old ?p=902 page was a 404 and its Facebook Page no longer loads.
// Guide audit 1123 #4: 10 sponsor cards link the website Small Business Saturday already links (basicbee.co was here), so
// their 9 other hosts join the list. Guide audit links-1122n/12 (2026-11-24): Adage Pilates Centre and Teleflora link their own site.
// 25 Days placements 2026-11-27: Luminous Advanced Aesthetics, Miss Claudia's (its Etsy shop, from its Instagram bio) and
// Jubilant Soapsetions link the website Small Business Saturday links.
export const SPONSOR_SITES = ["www.luminousadvancedaesthetics.com", "missclaudiasvintage.etsy.com", "jubilantsoapsetions.com", "www.ethansclosetccb.com", "charmedpagebooks.com", "wildcatbrothers.com", "pixiedust.eco", "thestrandtheatre.com", "www.cmientertainment.com", "worldballetcompany.com", "basicbee.co", "www.zydecochopchop.com", "www.faulkcalls.com", "www.writtenontheriver.com", "www.rozlecompte.com", "meganbenoitscloset.com", "www.lepetittheatre.com", "www.theallwayslounge.net", "citysightseeingneworleans.com", "davidrabalaisfilm.com", "www.facebook.com", "www.instagram.com", "calendly.com", "www.shopbirdwells.com", "www.goodwolfyoga.com", "www.tayssweets.org", "treefrogspark.com", "www.handmadebyhayli.com", "thecrabmanplus.com", "tysboutiqueshop.bigcartel.com", "jaboombaits.com", "www.perfectlyplannedeventsla.com", "cajunfiya.com", "www.louisianahelpr.com", "www.beaversabundance.com", "www.softlifecollective.org", "www.creolequeen.com", "suzimarquesphotography.com", "www.crabtrapfunctionalfitness.com", "jessicalanhamphoto.com", "www.phyllisguydancecenter.com", "www.botanicalnailandskinstudio.com", "www.adagepilatescentre.com", "www.tabasco.com"] as const;
/**
 * The national 25 Days sponsors' own shops (train 1120b, owner 11-20 ~8:35 AM: each gets one best-fit guide spot with
 * the sponsor badge, 0% allowed). Kept apart from SPONSOR_SITES, which are Louisiana businesses: a Louisiana host's
 * pick stays in the Louisiana section, a national sponsor's does not. FUFU&GAGA and Homsee (2026-12-14, owner OK) link
 * their own plain site from their sponsors-guide card.
 */
export const NATIONAL_SPONSOR_SITES = ["chattanoogabeard.co", "sweetbeeorganics.com", "homerunpet.com", "www.drinkryse.com", "www.rockbottomgolf.com", "www.timelessha.com", "gentlestylebrush.com", "srilabs.com", "thesculptsociety.com", "aevabeauty.com", "www.katemcleod.com", "mantasleep.com", "drinklmnt.com", "www.oyubotanica.com", "iokaskinscience.com", "saltycat.com", "mindtheskinlabs.com", "idrawellness.com", "bostonmints.com", "saranoni.com", "skyandsol.co", "criquetshirts.com", "www.aosulife.com", "catlady.com", "www.demingdelights.com", "21collectiveco.com", "www.bimebeauty.com", "www.texasbeardcompany.com", "www.drinkbashi.com", "streamsideparks.com", "www.teleflora.com", "fufugaga.com", "homsee.com"] as const;

/** The 25 Days of Giveaways sponsors among the picks' brands: their picks get the "25 Days sponsor" badge. */
export const SPONSOR_BRANDS = ["Crew Dog", "Zydeco Chop Chop", "21 Collective"];

const shopmy = (id: number) => `https://shopmy.us/collections/${id}`;
const PIN = "https://www.pinterest.com/lexilombas";

const MOM = shopmy(8978491);
const DAD = shopmy(8987388);
const TODDLERS = shopmy(9000035);
const NEW_HOMEOWNER = shopmy(8988205);
const LOUISIANA_PANTRY = shopmy(9000334);

/**
 * Every collection on the owner's ShopMy shop (read 2026-11-18 from shopmy.us/shop/lexilombas, one fetch per
 * collection; collection 9000043 answered 502 and is left out). Each becomes a guide or the "full guide" link of the
 * matching guide (src/content/giftGuideCatalog.ts).
 */
export const SHOPMY_COLLECTIONS: { id: number; label: string }[] = [
  { id: 8978491, label: "Gifts for Mom" },
  { id: 8987388, label: "Gifts for Dad" },
  { id: 8987440, label: "Gifts for Sister" },
  { id: 8987483, label: "Gifts for Friends" },
  { id: 8987524, label: "Gifts for Aunt" },
  { id: 8987579, label: "Gifts for Grandparents" },
  { id: 8987631, label: "Gifts for Cousins" },
  { id: 8987711, label: "Gifts for Female Nurses" },
  { id: 8987757, label: "Gifts for Teachers" },
  { id: 8987879, label: "Louisiana Kitchen" },
  { id: 8987928, label: "Gifts for Hunters" },
  { id: 8987957, label: "Gifts for Fishermen" },
  { id: 8987968, label: "Gifts for Boys" },
  { id: 8987983, label: "Gifts for Girls" },
  { id: 8987998, label: "Gifts for Teens" },
  { id: 8988029, label: "Gifts for the Homebody" },
  { id: 8988040, label: "Gifts for the Beach Lover" },
  { id: 8988060, label: "Gifts for the Traveler" },
  { id: 8988084, label: "Gifts for Healthcare Workers" },
  { id: 8988105, label: "Gifts for Male Nurses" },
  { id: 8988114, label: "Gifts for the New Mom" },
  { id: 8988131, label: "Gifts for the New Dad" },
  { id: 8988150, label: "Gifts for Newlyweds" },
  { id: 8988183, label: "Gifts for the Newly Engaged" },
  { id: 8988205, label: "Gifts for the New Homeowner" },
  { id: 8988243, label: "Gifts for the Mountain Lover" },
  { id: 8988262, label: "Gifts for the Cat Person" },
  { id: 8988283, label: "Gifts for the Dog Lover" },
  { id: 8988297, label: "Gifts for the Workaholic" },
  { id: 8988306, label: "Gifts for the Pink Lover" },
  { id: 8988317, label: "Gifts for the Blue Lover" },
  { id: 8999988, label: "Gifts for the Coffee Lover" },
  { id: 9000033, label: "Gifts for Boyfriend or Husband" },
  { id: 9000034, label: "Gifts for Brother" },
  { id: 9000035, label: "Gifts for Toddlers" },
  { id: 9000036, label: "Gifts for Coworkers" },
  { id: 9000041, label: "Gifts for the Home Cook" },
  { id: 9000042, label: "Gifts for the Book Lover" },
  { id: 9000044, label: "Gifts for the Golfer" },
  { id: 9000046, label: "Gifts for the Gamer" },
  { id: 9000047, label: "Gifts for the Gardener" },
  { id: 9000334, label: "Louisiana Pantry" },
  { id: 9013686, label: "Creative Gifts for Big Sisters" },
];

export const shopmyCollection = (id: number) => shopmy(id);

/**
 * The owner's discount codes for the sidebar's "Discount codes" section (owner 2026-11-18). Copied from her list
 * (~/Desktop/Gift-guide-discount-codes-1118.json: each code is in a brand's own email to her, named there), offers
 * shortened to the brand's own words. Instant Funding is left out (owner). A code past `expires` hides itself.
 */
export interface DiscountCode {
  /** The store's place in the list: Louisiana popularity, most popular first (owner 2026-11-18). */
  rank: number;
  store: string;
  /** The code to copy; "" for a brand's no-code sale (its card then shows no copy chip). */
  code: string;
  offer: string;
  /** When the code works, if the brand limited it ("Nov 29 – Dec 6"). */
  dates?: string;
  /** YYYY-MM-DD, the last day it works; from the next day it is hidden. */
  expires?: string;
  /** YYYY-MM-DD, the first day it works; until then it is hidden (affiliate sweep 11-18: Muck Boot CYBER showed early). */
  starts?: string;
  /**
   * The brand embargoed the code until `starts`: no page names it before that day, even a deal day's page that previews
   * the codes working on its later day (guide audit 1123 #5, giftGuideDealCounts.ts codesOn).
   */
  embargo?: true;
  /** The store's affiliate link, so a shopper who copies the code can open the store (holiday audit 1121 #81). */
  href?: string;
}
/*
 * The codes themselves are DATA: src/content/giftGuideCodes.json, one code per line (live data, owner 2026-11-23: the
 * app pulls newer codes and deals from the site with no release; scripts/lib/giftGuideLiveData.mjs emits it as "codes"
 * and GiftGuideDeals.tsx swaps a newer copy in, giftGuideDealCounts.ts useStoreCodes). JSON keeps no comments, so where
 * each code came from is kept here, in file order:
 *
 * Holiday audit 1121 #81 (lead 11-21: look each brand up ourselves): each code carries its store link, the brand's
 * affiliate link where we have one (CJ / Rakuten deep link to the home page, from the Link-library master-links.csv),
 * else the brand's plain https home page. Guard: src/test/giftGuideHolidayPolish1121c.test.tsx.
 * Train 1120c (lead 11-20 11:31 AM, CJ): XTRATUF's Black Friday code, 25% off sitewide, free shipping on $99+.
 * Affiliate audit 1123 F8: TAKE30 runs Nov 20 to Dec 6 (Affiliate-approvals-1117.md, Durango's Nov 19 email); with no
 * dates it never hid and would have shown after it ended.
 * Deals queue 11-23 (owner 11-23: every incoming Black Friday / Cyber Monday deal goes on the deals pages): Zappos's
 * own ShopMy chat (Nov 19 "November News" image, read Nov 23). The link is our ShopMy Zappos holiday gift guide link
 * (Link-library master-links.csv, used on the Zappos store page). TAKE20 is embargoed: Zappos asked creators not to
 * share it until Nov 27, so no page names it before then (codesOn). HOKA Bondi 9 20% off is left off: no end date.
 * Guard: src/test/giftGuideDealsQueue1123.test.tsx.
 * Bruno Marc's Black Friday + Cyber Monday sale (CJ member mail, Commission-offers-log.md Nov 23): 25% off sitewide,
 * taken off automatically with no code, Nov 23 to Dec 1. GREEN20 likely won't stack, so it steps aside for the sale
 * and comes back Dec 2. A row with code "" is a no-code sale: its card shows no copy chip (CodeCard).
 * Follow-up batch 2026-11-18: the rest of her list (the brands' own codes for her; Instant Funding still left out).
 * Club Recess (ShopMy Discount Codes + their 11-20 chat, ShopMy-codes-1121-night.md): LEXI5 (5%, works on top of the store's sales)
 * through Dec 12; LEXI15 comes back Dec 13.
 * Deals queue 11-23: Club Recess's Black Friday sale (their ShopMy chat, Nov 23): sale prices on the site, no code,
 * Nov 24 through Cyber Monday Nov 30, and you can still use LEXI5. After LEXI5 so a pick's code chip stays LEXI5.
 * Affiliate sweep 11-18 #10: the brands in her code list that have a pick here (Bonheur's Celine Huggy Hoops, Spa
 * Days). EF Collection, Quip and The Foggy Dog have no pick, so their codes stay off. BLKFRIDAY35 is embargoed to Nov 26.
 * Tushbaby confirmed LAHELPR25 for us (11-18 PM; we told the brand we'd list it): shows Dec 1, hides after Dec 25.
 *
 * Deals queue 11-23, second pass (lead 11-23; our ShopMy earning links made 1:46-2:12 PM, ~/.lh-shots/deals-queue-1123.md
 * "LINKS MADE"): Dream Pairs BLC521 (CJ mail, to Dec 10), PatchMD BF50 (CJ mail, to Dec 4; its later SAVE/HOLIDAY/END
 * codes are not listed yet), Perelel BF2026 (ShopMy chat, sale Nov 9-29) and Perk Energy's free gifts (ShopMy chat,
 * to Nov 27). Left off: Adagio Teas (on the owner's 11-19 blocklist, scripts/giftGuideBlocklist.mjs), Ravin Crossbows
 * (no end day stated) and Pomp and Circumstance (no link of ours yet). UNice Hair's BF150 is left off too: it ends Nov 25,
 * before Black Friday, and a deals page lists only the codes working on its own day (codesDay), so it would never show.
 * Guard: src/test/giftGuideDealsQueue1123.test.tsx.
 *
 * Holiday Deals 2026-12-01 (owner pop-up 11-30, "Rename to Holiday Deals"): Georgia Boot's Cyber Week sale, Dec 1-6,
 * 25% off sitewide plus $79 Romeos, no code (Georgia Boot's CJ email Nov 29, ~/.lh-shots/codes-master-1125.md; not yet
 * on georgiaboot.com when cm-check-1130 read it Nov 30), after its Nov 30 row. Durango's, Bruno Marc's and Kiehl's offers
 * no longer name Cyber Week / Cyber Monday. Codes that ended stay in the file with their end day (a pick's code chip
 * reads its expiry here, so deleting one would bring an ended chip back). Guard: src/test/holidayDealsRename1201.test.tsx.
 */
export const discountCodes: DiscountCode[] = [...(codesFile.codes as DiscountCode[])];
/** src/content/giftGuideCodes.json's shape: the bundled copy, and a live copy the deals page swaps in. */
export type DiscountCodesFile = { codes: DiscountCode[] };
/** The bundled codes file as imported (never changed: the live data compares a copy's hash with it). */
export const BUNDLED_CODES_FILE = codesFile as DiscountCodesFile;

/** The codes still good on `today` (YYYY-MM-DD, local): a code is shown through its `expires` day. */
export const activeCodes = (codes: DiscountCode[], today: string) => codes.filter((c) => (!c.expires || c.expires >= today) && (!c.starts || c.starts <= today));

/**
 * V-028 (audit 12-3): a pick's code chip says what the code gives. `offer` is the short part of the codes file's offer
 * for that code ("7% off", "25% off sitewide"), or null when the file has no row for it. `show` is false when the file
 * lists the code but no row of it works on `today` (ended, or not started), so an old chip never shows.
 */
export const pickCodeOffer = (code: string, today: string, codes: DiscountCode[] = discountCodes): { show: boolean; offer: string | null } => {
  const rows = codes.filter((c) => c.code === code);
  if (rows.length === 0) return { show: true, offer: null };
  const live = activeCodes(rows, today);
  if (live.length === 0) return { show: false, offer: null };
  const offer = live[0].offer.split(/[;,(]/)[0].trim();
  return { show: true, offer: offer || null };
};

/** One box per store, by rank (owner 2026-11-18: a store with two codes shows both in one box). */
export const codesByStore = (codes: DiscountCode[]) => {
  const stores = new Map<string, DiscountCode[]>();
  for (const c of [...codes].sort((a, b) => a.rank - b.rank)) stores.set(c.store, [...(stores.get(c.store) ?? []), c]);
  return [...stores.entries()].map(([store, list]) => ({ store, codes: list }));
};

/** A guides sub-page's banner words and gingham colour (the guides' own three: CatalogGuide["tint"]). */
/** The price check days as one short span (src/lib/pickPriceShown.mjs, shared with the guides' Q&A). */
export { checkedDays };

export interface PageBanner { lead: string; title: string; tint: "red" | "green" | "oat" }

const giftGuidesEnglish = {
  /** The header title on every gift guides page, by the back arrow (owner 11-21: "add holiday to gift guides where it is by the back arrow"). */
  // PUB-11 (audit 12-27): "Holiday" through the greeting's own last day (guideSeason.mjs), then plain "Gift guides".
  get headerTitle(): string { return guideSeasonOver() ? "Gift guides" : "Holiday gift guides"; },
  get title(): string { return guideSeasonOver() ? "Gift guides" : "Holiday gift guides"; },
  /**
   * Each guides sub-page's banner (owner 2026-11-22 #13: "gifts tags and all the other sections should have the same top
   * section as the guides and the deals"): the small italic lead and the big serif title in the gingham arch, its
   * colour by the menu group (the guides' red / green / beige): Free printables red, Fun extras beige, Louisiana green,
   * the wish lists red. Drawn by GuidesTop (src/pages/info/giftGuides/GuidesTop.tsx).
   */
  pageBanners: {
    "/gift-guides/printables/gift-tags": { lead: "free printables", title: "Gift Tags", tint: "red" },
    "/gift-guides/printables/coloring-books": { lead: "free printables", title: "Coloring Books", tint: "red" },
    "/gift-guides/printables/banners": { lead: "free printables", title: "Banners", tint: "red" },
    finder: { lead: "make it fun", title: "Find a Gift", tint: "oat" },
    "/gift-guides/swipe": { lead: "make it fun", title: "Swipe to Find Gifts", tint: "oat" },
    "/gift-guides/draw-names": { lead: "make it fun", title: "Secret Santa Name Draw", tint: "oat" },
    "/gift-guides/planner": { lead: "make it fun", title: "Gift Planner", tint: "oat" },
    reveal: { lead: "shh, it's a secret", title: "Your Secret Santa", tint: "oat" },
    // V-551 (audit 12-3): the h1 says what the page holds (lights and events, not gift guides); the Hub's name stays as the banner's lead.
    "/holidays": { lead: "Louisiana", title: "Christmas lights & holiday events", tint: "green" },
    // FTU-0915: the Hub's "hire a Helpr" page wears the guides' top too, like the Hub.
    "/holidays/hire-a-helpr": { lead: "holiday help", title: "Hire a Helpr", tint: "green" },
    myList: { lead: "your saved gifts", title: "My Wish List", tint: "red" },
    shared: { lead: "shared with you", title: "Wish List", tint: "red" },
  } satisfies Record<string, PageBanner>,
  /**
   * The landing's ONE set of ways in (owner 11-20 PM: "a tidy grid of nicely spaced cards, each with a good photo and
   * title"): a card per main group, its photo the named guide's own cover, its short line below the title; then the
   * smaller groups as a plain line of links. Every guide is one tap from its group's page.
   */
  browseTitle: "Browse the guides",
  // The landing's greeting (owner 11-21, option B without gifts): a cream card in a candy-cane border.
  greetTitle: "Happy holidays, y'all",
  greetLine: "Gifts we love for everyone on your list",
  /** NEW-09 (audit 12-25): the holiday greeting ends with the year; from January 1 the card says this instead. */
  greetTitleAfter: "Good gifts, any day",
  greetLineAfter: "Birthdays, thank-yous and just because",
  /**
   * The one-line menu tip (owner 2026-11-22, 11:40 PM, after the longer lists were "way too busy": visitors don't find the
   * printables, deals and Holiday Hub, "they don't even know what to do or look for"): a small box on a phone, "Tap [menu
   * icon] for deals, free printables & more", with a Close; GiftGuideMenuHint.tsx.
   */
  // afterShort: under 375px wide only (guide train p 11-23: at 320px and 360px the full line ran out of room and ended in
  // "..."; the owner wants it on one line), the same tip without "free"; 375px and wider keep her exact words.
  menuHint: { before: "Tap", icon: "the menu", get after(): string { return guideSeasonOver() ? "for deals, gift planner & more" : "for deals, free printables & more"; }, get afterShort(): string { return guideSeasonOver() ? "for deals, planner & more" : "for deals, printables & more"; }, close: "Close" },
  /** The landing's Top 10 row (owner 2026-11-21 ~5:05 PM, src/content/giftGuideTop10.ts). */
  top10Title: "Top 10 gifts for her",
  /** The quiet line under a landing tile (lead 11-21): "36 gifts". */
  tileCount: (n: number) => `${n} ${n === 1 ? "gift" : "gifts"}`,
  /**
   * The footer's ONE disclosure line (owner 2026-11-22: "Make this small on 1 line"): the affiliate disclosure (FTC, 16
   * CFR Part 255) and Amazon's statement in one short sentence, `disclosureLead` + " " + `amazonStatement` (the footer
   * draws the statement as its own span, word for word).
   */
  disclosure: "Affiliate links: Louisiana Helpr may earn a commission when you buy from Walmart, Target, Amazon or another store linked here, at no extra cost to you. As an Amazon Associate, Louisiana Helpr earns from qualifying purchases.",
  disclosureLead: "Affiliate links:",
  /**
   * V-012 (first-time audit 12-03): the line named only Amazon while the guides link Walmart, Target, Kohl's, Macy's and
   * more. It now says every linked store can pay us, ahead of Amazon's own statement. The place (bottom, small, owner
   * 11-18 / 11-22) is unchanged.
   */
  storesStatement: "Louisiana Helpr may earn a commission when you buy from Walmart, Target, Amazon or another store linked here, at no extra cost to you.",
  /** Amazon Associates Operating Agreement: the exact statement every site with Amazon links must show. */
  amazonStatement: "As an Amazon Associate, Louisiana Helpr earns from qualifying purchases.",
  /**
   * Amazon Associates bounty (lead 11-21, owner pop-up: all of the growth items). Amazon's Commission Income Statement
   * (affiliate-program.amazon.com/welcome/compensation, read 2026-11-21) lists "Prime Free Trial", homepage
   * "https://www.amazon.com/prime", bounty $12.00; its Program Policies (updated April 14, 2026) say "Special Links to
   * the bounty-specific homepages listed in the Appendix are permitted". The link is that homepage with our tag; the
   * Amazon statement above covers it. One per guide page, under a list that shows an Amazon pick.
   */
  // V-498 / V-522: the line says why it is there (Amazon picks on the page) and that it is an affiliate link.
  primeTrial: { lead: "Some of these gifts ship from Amazon.", get label(): string { return guideSeasonOver() ? "Try Prime free for faster delivery" : "Try Prime free for faster holiday delivery"; }, tag: "(affiliate link)", href: "https://www.amazon.com/prime?tag=louisianahelpr-20" },
  /** V-495: the phone's list of the other kids' theme guides at the end of a theme guide (no sidebar there). */
  moreKidsGuides: "More kids' guides",
  /** V-517: the line under a gift that only works with something else. */
  needsLine: (what: string) => `Needs ${what} (sold separately)`,
  /** V-517: what a figure or card plays on (giftGuidePickNotes.ts), drawn in needsLine. */
  needsWhat: { toniebox: "a Toniebox", yoto: "a Yoto player" },
  /** V-517: the line under a player on a theme guide, saying why it is there (giftGuidePickNotes.ts). */
  playsLine: { "numberblocks-tonies": "Plays the Numberblocks tonies", "numberblocks-yoto": "Plays the Numberblocks Yoto card" },
  allGuidesLabel: "All guides",
  get sidebarLabel(): string { return guideSeasonOver() ? "Gift guides" : "Holiday gift guides"; },
  /** The phone menu sheet's title: the phone header's own words (guide consistency audit 1122 #19). */
  menuSheetTitle: "Gift guides",
  /**
   * FTU-1512 (audit 12-3): the one line under the banner when an ended page's old link brought the visitor here
   * (vercel.json and ENDED_PAGES_1129 add ?from=), so they know why they landed on another page.
   */
  endedFrom: {
    "black-friday": "Black Friday is over. These deals are still on.",
    sbs: "Small Business Saturday is over. You can still shop these Louisiana businesses.",
  },
  endedFromDismiss: "Dismiss",
  /**
   * The left menu's links to the deals page's three day sections (owner 11-21). The ids are the section anchors of the
   * one deals page (src/content/giftGuideDeals.mjs DEAL_EVENTS on feat/guide-deals-bfcm-1121).
   */
  // Owner 2026-11-29 ("Black Friday deals ... and small business Saturday are over. Remove that."): only Cyber Monday
  // is left (giftGuideLive.mjs ENDED_PAGES_1129).
  get sideDeals(): { id: string; label: string }[] { return [{ id: "cyber-monday", label: dealsPageName("Holiday Deals") }]; },
  /** The left menu's group headings (owner 11-21: "guides, deals, free, make it fun should all be their own section"). */
  sideHeads: { guides: "Guides", deals: "Deals", free: "Free printables", louisiana: "Louisiana" },
  /** UI-19 (audit 12-25): what the + beside Kids opens, read by screen readers only. */
  sideKidsThemes: "Kids guides by theme",
  sideHolidayHub: "Holiday lights & events",
  /** V-541 (fix queue 12-03 Q3-08): the gray words under that row. V-029/V-036: the row itself now says what the page is, the footer's words. */
  sideHolidayHubSub: "Around Louisiana",
  /** FTU-1506 (fix queue 1203 Q4-50): the holiday jobs page's row, under Holiday Hub. */
  sideHolidayHire: "Holiday help (hire a Helpr)",
  /** V-541: a menu number's hover words ("224 gifts"); `gifts` false for printables and deals ("12 items"). */
  sideCount: (n: number, gifts: boolean) => `${n} ${gifts ? (n === 1 ? "gift" : "gifts") : n === 1 ? "item" : "items"}`,
  /**
   * The phone's head row (owner 2026-11-22: "Remove everything under the holiday gift guides on the phone view ... Only
   * thing that will stay is the 3 line with no circle around it"; later: the heart goes "by the search and icons filter.
   * The 3 line dash stays up"): the three-line icon that opens the menu sheet.
   */
  phoneMenuLabel: "Guides menu",
  /** The left menu's entry for the 25 Days sponsors page (owner 11-21: "move 25 day sponsors to the left panel"). */
  sideSponsorsLabel: "25 Days of Giveaways: sponsors",
  shopLabel: "Shop",
  /** Every item's visible Shop pill (holistic review 11-18 H4): "Shop at Amazon", or plain "Shop" with no store name. */
  /** The kids age rows (holistic review 11-18 H1): the landing's For kids section and the Niece, Nephew and Cousins pages. */
  agesTitle: "Kids by age",
  byAgeLabel: "By age",
  ageHubLabels: { girls: "Girls", boys: "Boys", "gender-neutral": "Gender-neutral" } as Record<string, string>,
  /** The quick-pick chips under search on the landing (holistic review 11-18 M9). */
  quickPicksLabel: "Quick picks",
  kidsByAgeChip: "Kids by age",
  /** A guide's item count under its banner (holistic review 11-18 L3). */
  itemCount: (n: number) => `${n} ${n === 1 ? "gift" : "gifts"}`,
  /** Search results, in two groups (holistic review 11-18 H5). */
  searchGuidesTitle: "Guides",
  searchItemsTitle: "Gifts",
  searchItemIn: (guide: string) => `In ${guide}`,
  /** Audit 11-30 #10: the label over the other guides' gifts, under this guide's own. */
  searchOtherGuides: "In other guides",
  searchSeeAll: (n: number) => `See all ${n} gifts`,
  /** Polish audit 11-27 #148: a 25 Days sponsor business in the results (it has no price): what it is, not its page. */
  searchLocalShop: "Louisiana shop",
  /** A store page's live deal sections (follow-up batch 2026-11-18), after its picks. */
  get dealsTitle(): string { return guideSeasonOver() ? "Deals and shops" : "Deals and holiday shops"; },
  /** A deal's end date, "2026-11-22" -> "Ends Nov 22". */
  dealEnds: (ymd: string) => `Ends ${new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`,
  newTab: "opens in a new tab",
  /** FTU-0917: under the link the share menu shows when the phone will not copy it. */
  pressToCopy: "Press and hold to copy",
  /** V-038 (visual audit 12-03): a computer has no press and hold; the link is already selected. */
  pressToCopyDesktop: "The link is selected. Press Ctrl+C (or Command+C on a Mac) to copy it.",
  /** A pick photo's alt (Google search setup 11-23, image search). The photo is aria-hidden: the link already reads the name. */
  photoAlt: (name: string) => `${name} gift idea`,
  // Amazon Buy Now on a card (owner 11-21): the cart icon's spoken label.
  addToAmazonCart: (name: string) => `Add ${name} to your Amazon cart (opens in a new tab)`,
  /** FTU-1519: the cart icon's hover title, so it never reads as our own cart. */
  amazonCartTitle: "Add to your Amazon cart",
  /** FTU-1519: shown once, the first time the Amazon cart icon is tapped. */
  amazonCartHint: "Opens your Amazon cart in a new tab.",
  /** V-515: under a monster-truck gift on the Monster Jam guide that is not the Monster Jam brand. */
  notMonsterJam: "Not Monster Jam brand",
  /** V-508: under grown-up clothing (Men's, Women's, Adult) on a kids theme guide, so nobody buys an adult size by mistake. */
  adultSize: "Adult size",
  /** V-511: under a LEGO set from LEGO's grown-up lines (Architecture, Art, Icons, Ideas, Botanicals) with no stated age. */
  grownUpBuilders: "For grown-up builders",
  /** FTU-1520: a "shop similar" panel that did not load. */
  dupeFailed: "Couldn't load. Tap to try again.",
  onStore: (store: string) => `On ${store}`,
  /** A ShopMy collection link opens a page of many products, not this one (design audit r2 #3/#9): the row says so. */
  collectionOnShopMy: "Collection on ShopMy",
  /** The pick badges (owner 2026-11-18). Never a price. */
  badges: { trending: "Trending", tiktok: "Trending on TikTok", preorder: "Pre-order", "louisiana-made": "Louisiana-made", sponsor: "25 Days sponsor", "ships-fast": "Ships fast", "local-pickup": "Local pickup", "shop-louisiana": "Shop Louisiana" },
  alsoSponsoringTitle: "Also sponsoring",
  /** A pick's checked price beside Shop (owner 11-18), rounded to the dollar: "~$24". Amazon too since owner 11-21. */
  priceApprox: (dollars: number) => `~$${dollars}`,
  /** A ticket, gift card or membership's lowest listed amount (holiday audit 1121 #63). */
  priceFrom: (dollars: number) => `from $${dollars}`,
  /** After an older price: the day we checked it ("~$24 on Nov 24"), so it never reads as today's (audit 12-27 PUB-01). */
  priceOnDay: (ymd: string, today: string) => `on ${priceDay(ymd, today, "en-US")}`,
  /**
   * One note per page under a list that shows prices. Audit 11-30 #106: it named only the OLDEST check day ("Prices as
   * of Nov 21") after the Walmart picks were re-priced Nov 29; it now names the span of the shown prices' check days,
   * "Prices checked Nov 21–29, may change" (one day: "Prices checked Nov 21, may change"). Days are YYYY-MM-DD.
   */
  pricesAsOf: (first: string, last: string) => `Prices checked ${checkedDays(first, last, "en-US")}, may change`,
  /** A sponsor tile with no guide spot links to the 25 Days sponsors page (GiftGuideSponsorRow.tsx SponsorTile). */
  sponsorRow: {
    allHref: "/gift-guides/25-days-sponsors",
  },
  /** The 25 Days card on the landing (owner 2026-11-18). No shopper page exists yet, so it points to the Facebook page. */
  giveaways: {
    title: "25 Days of Louisiana Giveaways",
    // FTU-0907 (audit 12-3): free to enter, where to enter, and the one Facebook line (sponsorPage.ts entrant words).
    // V-484 (audit 12-3): also says what you can win. Never HOW to enter (owner 11-21: that is on Facebook only).
    body: "Free to enter. Win gifts from local businesses and brands, with a new giveaway every day from December 1 to 25. How to enter is on our Facebook post.",
    cta: "How to enter on Facebook",
    notFacebook: "This giveaway isn't sponsored or run by Facebook.",
    /** Audit 11-30 #107: the card says when it starts, then which day it is (GiftGuideLanding giveawayDayLine). */
    startsTomorrow: "Starts tomorrow, Dec 1",
    startsOn: "Starts Dec 1",
    dayOf: (n: number) => `Day ${n} of 25`,
    sponsors: "See the sponsors ›",
  },
  /** Audit 11-30 #56: the hub's one row to the Cyber Monday deals, through Cyber Monday. */
  cyberMondayRow: (today: boolean) => (today ? "Cyber Monday deals and codes, today" : "Cyber Monday deals and codes"),
  helpr: {
    title: "No time to wrap?",
    // FTU-1505 (fix queue 1203 Q3-11): says what a Helpr is and what posting costs (the same claim as pub.town.free).
    // FTU-0905 / FTU-1030 / V-032 (fix queue 1203 Q3-13): the button fills in a gift-wrapping job, so the card offers
    // wrapping only and the button says so; toys and lights are on the "See holiday jobs" page under it.
    body: "Hire a local neighbor (a Helpr) to wrap your gifts. Posting is free and you name your price.",
    cta: "Post a gift-wrapping job",
  },
  myListLabel: "My list",
  searchNone: "No gifts match that. Try another word.",
  /** The small line at the top of the search results while typing (owner 11-22 search polish). */
  searchCount: (n: number) => (n === 1 ? "1 result" : `${n} results`),
  searchFailed: "Couldn't load gift results. Check your connection.",
  codesLabel: "Discount codes",
  /** The sidebar's Sales (follow-up 2026-11-18): every live store sale, soonest end first; each hidden after it ends. */
  salesLabel: "Sales",
  /** The Sales list shows its first few, then this button opens the rest (design audit r2 #10: 229 in one list). */
  allSalesLabel: (n: number) => `See all sales (${n})`,
  /**
   * The one slim icon row under every title (owner redesign 11-18 PM: "share text search list codes is too much buttons
   * right here"): search, My list and Share. Text and Copy link live in Share's menu; codes are a page section.
   */
  quickLabel: "Gift guide tools",
  searchLabel: "Search gift guides",
  /** Closes the opened search field (owner 11-21: "make search an icon always"). */
  searchCloseLabel: "Close search",
  searchPlaceholder: "Search gifts",
  myListCount: (n: number) => `My list, ${n} saved`,
  shareLabel: "Share",
  shareMenuLabel: "Share options",
  copyLink: "Copy link",
  linkCopied: "Link copied",
  textGuide: "Text this guide",
  textGuides: "Text these guides",
  moreShare: "More ways to share",
  /** One collapsed section for every discount (owner 11-18 PM: "Codes should be a section with the other discount stuff"). */
  dealsAndCodesLabel: "Deals & codes",
  /** The deals day page could not load its chunk (train 1121i: it loads on its own, off the guide pages). */
  dealsLoadFailed: "Couldn't load the deals. Check your connection and try again.",
  // Holiday audit 1121: the box's sales are store sales (the page's deal cards are something else).
  dealsCount: (deals: number, codes: number) => [deals ? `${deals} store sale${deals === 1 ? "" : "s"}` : "", codes ? `${codes} code${codes === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · "),
  allCodesLabel: (n: number) => `See all codes (${n})`,
  /** A store page's compact deals list (live audit r3 #1): its first few rows, then this opens the rest. */
  allDealsLabel: (n: number) => `See all deals (${n})`,
  copyCode: "Copy",
  codeShop: "Shop",
  copiedCode: "Copied",
  codeEnds: (date: string) => `Ends ${date}`,
  codeValid: (dates: string) => `Valid ${dates}`,
  comingSoonTitle: "Picks coming soon",
  comingSoonBody: "We're gathering the best gifts for this guide. Check back soon, or browse another guide.",
  relatedTitle: "Try these guides",
  loadingPicks: "Loading picks…",
  /** A data file that did not load (holiday audit 1121): offline or a failed chunk, never "Loading…" for good. */
  picksFailed: "We couldn't load these gifts. Check your connection and try again.",
  dealsFailed: "The deals didn't load. Check your connection and try again.",
  loadRetry: "Try again",
  /** Under a long list (design audit 11-18 #3: store-amazon drew 827 rows at once): the next 50. */
  /** A merged guide's section links under its banner (1120): one per section, "Jump to" read by screen readers. */
  sectionNavLabel: "Jump to a section",
  /** A brand's discount code on its cards (1120: 21 Collective). */
  codeChip: (code: string) => `Code ${code}`,
  /** V-028 (audit 12-3): the chip when the codes file says what the code gives (pickCodeOffer). */
  codeChipOffer: (code: string, offer: string) => `${offer} with code ${code}`,
  /** A sold-out pick's restock day (owner 11-22: a short "back Dec 1" note on the row). */
  backOnChip: (day: string) => `Back ${new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`,
  /** The budget filter inside every guide (owner-approved 11-19 9:05 PM). A pick with no checked price leaves a budget view. */
  budgetLabel: "Budget",
  budgetAll: "Any price",
  budgetUnder: (n: number) => `Under $${n}`,
  budgetNote: "Items without a checked price aren't shown in a budget view.",
  budgetNone: "Nothing in this budget yet. Try a higher one.",
  /** The price sections on Her, Him and Kids (owner 2026-11-21: "they all need to be sorted in sections by price"). */
  priceSection: {
    /** Owner 2026-11-23 (pop-up "Under 10"): the first section of Her, Him and Kids. */
    // Owner 2026-12-29 ("Christmas is over"): plain words once the season ends (guideSeason.mjs).
    get "stocking-stuffers"(): string { return guideSeasonOver() ? "Little gifts under $10" : "Stocking stuffers under $10"; },
    "under-25": "$10–$25",
    "25-to-50": "$25–$50",
    "50-to-75": "$50–$75",
    "75-to-100": "$75–$100",
    "100-and-up": "$100+",
    "price-soon": "See price at store",
  },
  priceSectionCount: (n: number) => ` (${n})`,
  /** The price sort on Her, Him and Kids (owner 2026-11-21: "the guides should be able to be sorted by price"). One name
   *  per action on the sliders icon (consistency audit 1122 #6): a menu that sorts is "Sort", one that filters "Filter". */
  sortLabel: "Sort",
  /** The sort icon's name while a price order is on (audit 1122 #21: nothing showed it was on). */
  sortLabelActive: (order: string) => `Sort, ${order}`,
  /** The 25 Days sponsors page's Filter (owner 11-21: its section links and price limits moved into it). */
  filterLabel: "Filter",
  filterLabelActive: (n: number) => `Filter, ${n} on`,
  /** The For Kids filters (owner 2026-11-23: "Age + price + girls/boys"): the groups, the live count and Clear. */
  kidsAgeLabel: "Age",
  kidsPriceLabel: "Price",
  kidsForLabel: "For",
  filterShown: (n: number, total: number) => `${n} of ${total} ${total === 1 ? "gift" : "gifts"}`,
  filterClear: "Clear",
  /** Audit 11-30 #58: the Kids panel's pinned foot button, which closes it onto the list. */
  filterShow: (n: number) => `Show ${n} ${n === 1 ? "gift" : "gifts"}`,
  kidsMatch: (n: number) => `${n} ${n === 1 ? "gift matches" : "gifts match"} your filters.`,
  kidsNone: "No gifts match these filters.",
  kidsClear: "Clear filters",
  /** The Kids page's row of themed guide covers (owner 11-24): its name for screen readers and its arrows on a desktop. */
  themeRowLabel: "Themed kids gift guides",
  themeRowEarlier: "Earlier themed guides",
  themeRowMore: "More themed guides",
  sortTop: "Recommended",
  sortLowHigh: "Price: low to high",
  sortHighLow: "Price: high to low",
  /**
   * Audit 11-30 #55: words that live in other tables (a guide's banner lead and title, the Kids filter chips, the menu's
   * tool rows), passed through here so a Spanish reader gets giftGuidesEs.ts's twin. English: the table's own words.
   * Brand and theme names (Monster Jam, Bluey...) are never translated.
   */
  guideLead: (lead: string) => lead,
  guideTitle: (title: string) => title,
  kidLabel: (_id: string, english: string) => english,
  menuTool: (_to: string, english: string) => english,
  sections: [
    {
      id: "for-her",
      title: "For Her",
      line: "For mom, sisters, aunts and friends.",
      shop: { label: "Gifts for Mom", href: MOM },
      more: [
        { label: "Gifts for Sister", href: shopmy(8987440) },
        { label: "Gifts for Aunt", href: shopmy(8987524) },
        { label: "Gifts for Friends", href: shopmy(8987483) },
      ],
      picks: [
        {
          name: "UGG Women's Tasman II Slipper",
          line: "A slipper from the Gifts for Mom guide.",
          image: "https://static.shopmy.us/pins/zoom-103906626-1794380185104-7463182f-3d64-4bba-98b2-08572887c09a.jpeg",
          href: MOM,
        },
        {
          name: "Le Creuset Signature 7.25-Qt. Round Dutch Oven",
          line: "A Dutch oven from the Gifts for Mom guide.",
          image: "https://static.shopmy.us/pins/zoom-104050519-1794418254578-.jpg",
          href: MOM,
        },
        // Lead 11-19 (1530 train): the zChocolat box is off the For Her row.
      ],
    },
    {
      id: "for-him",
      title: "For Him",
      line: "For dad, your guy and brothers.",
      shop: { label: "Gifts for Dad", href: DAD },
      more: [
        { label: "Gifts for Boyfriend or Husband", href: shopmy(9000033) },
        { label: "Gifts for Brother", href: shopmy(9000034) },
      ],
      picks: [
        {
          name: "Solo Stove Ranger 2.0 Firepit",
          line: "A fire pit from the Gifts for Dad guide.",
          image: "https://static.shopmy.us/uploads/pretty-prod-1764742009311",
          href: DAD,
        },
        {
          name: "YETI Roadie 24 2.0 Hard Cooler",
          line: "A hard cooler from the Gifts for Dad guide.",
          image: "https://static.shopmy.us/uploads/pretty-prod-1765315393509",
          href: DAD,
        },
        // Lead 11-19 (1530 train): the diecast store is off the For Him row (DiecastModelsWholesale is on the blocklist).
      ],
    },
    {
      id: "for-kids",
      title: "For Kids and Little Ones",
      line: "For toddlers, girls, boys and teens.",
      shop: { label: "Gifts for Toddlers", href: TODDLERS },
      more: [
        { label: "Gifts for Girls", href: shopmy(8987983) },
        { label: "Gifts for Boys", href: shopmy(8987968) },
        { label: "Gifts for Teens", href: shopmy(8987998) },
      ],
      picks: [
        {
          name: "Yoto 4th Gen Player",
          line: "A kids' audio player from the Gifts for Toddlers guide.",
          image: "https://static.shopmy.us/uploads/pretty-prod-1789686406501",
          href: TODDLERS,
        },
        {
          name: "LEGO DUPLO Animal Train 10412",
          line: "A DUPLO set from the Gifts for Toddlers guide.",
          image: "https://static.shopmy.us/uploads/pretty-prod-1794219508743",
          href: TODDLERS,
        },
      ],
    },
    {
      id: "for-the-home",
      title: "For the Home",
      line: "For new homeowners, homebodies and home cooks.",
      shop: { label: "Gifts for the New Homeowner", href: NEW_HOMEOWNER },
      more: [
        { label: "Gifts for the Homebody", href: shopmy(8988029) },
        { label: "Gifts for the Home Cook", href: shopmy(9000041) },
      ],
      picks: [
        {
          name: "Brooklinen Essential Sheet Set",
          line: "A sheet set from the Gifts for the New Homeowner guide.",
          image: "https://static.shopmy.us/uploads/img-product-1793059152298",
          href: NEW_HOMEOWNER,
        },
        {
          name: "Millwood Pines Esenia Acacia Charcuterie Board",
          line: "A charcuterie board from the Gifts for the New Homeowner guide.",
          image: "https://static.shopmy.us/pins/zoom-103905152-1794379486075-.jpg",
          href: NEW_HOMEOWNER,
        },
      ],
    },
    {
      // No ShopMy stocking-stuffer collection yet: the Pinterest sections stand in (rule above).
      id: "stocking-stuffers",
      title: "Stocking Stuffers",
      line: "Little gifts that fit in a stocking.",
      shop: { label: "Stocking Stuffers on Pinterest", href: `${PIN}/amazon-gift-guides/stocking-stuffers/` },
      more: [{ label: "Gifts under $25 on Pinterest", href: `${PIN}/amazon-gift-guides/under-25/` }],
      picks: [],
    },
    {
      id: "louisiana-made",
      title: "Louisiana-made",
      line: "Pantry staples and kitchen favorites from home.",
      shop: { label: "Louisiana Pantry", href: LOUISIANA_PANTRY },
      more: [{ label: "Louisiana Kitchen", href: shopmy(8987879) }],
      picks: [
        {
          name: "Cafe Du Monde Coffee and Chicory",
          line: "Coffee from the Louisiana Pantry guide.",
          image: "https://static.shopmy.us/pins/zoom-104066048-1794420042859-124391_XXX_v1.jpg",
          href: LOUISIANA_PANTRY,
        },
        {
          name: "Tony Chachere's Original Creole Seasoning, 17 oz",
          line: "Creole seasoning from the Louisiana Pantry guide.",
          image: "https://static.shopmy.us/pins/zoom-13310115-1739836672681-Tony-Chachere-s-Creole-Original-Seasoning-17-Oz_9eefe6d3-49c2-4b4e-aecd-3df46b2eb053.417856d4f5ed70d8391fb53bbd414e01.jpeg",
          href: LOUISIANA_PANTRY,
        },
      ],
    },
  ] satisfies GiftSection[],
  /**
   * Fix queue 1203 Q4-13 (FTU-1018, FTU-1019, FTU-1502): where a list is kept, with a way to sign up or sign in that
   * comes back to the same page. "Sign in" everywhere (never "Log in" here).
   */
  keep: {
    deviceSaved: "Saved on this device.",
    account: "Create a free account",
    or: "or",
    signIn: "sign in",
    allDevices: "to keep it on all your devices.",
    /** Signed out, under a shared link: the link is a copy of the list as it is now (deleted after 90 days). */
    shareSnapshot: "This link shows your list as it is now and works for 90 days. Added more gifts? Share again for a new link.",
    oneLink: "to keep one link that updates.",
  },
  /** FTU-0911: the phone menu's chunk did not load; the next tap tries again. */
  menuFailed: "The menu didn't load. Check your connection and tap the menu again.",
  /** FTU-0911: the Kids themed covers did not load; this opens the menu, which lists every theme guide. */
  themeRowFailed: "See the themed kids guides",
  /** FTU-1500: on My Wish List, when gifts are saved for other people too. */
  alsoSaved: (names: string) => `You also saved gifts for ${names}.`,
  alsoSavedLink: "See all my lists",
  /** V-490: the heading over the Kids page's themed guide covers (their printed names are too small to read on a phone). */
  themeRowHead: "Shop by favorite character",
  /** V-493 (audit 12-3): the themed guides' button back up a long page. */
  backToTop: "Back to top",
  /**
   * Fix queue 1203 Q3-11. FTU-0904 / FTU-1497: what Louisiana Helpr is, for a phone visitor who gets no site bar on the
   * guides (the landing's greeting card, the phone menu sheet and the landing's back arrow). The line after "From
   * Louisiana Helpr:" is the locked landing subhead word for word (hero.subhead).
   */
  greetAbout: "From Louisiana Helpr: Hire help, find work, or buy and sell. One account, real neighbors.",
  sheetAbout: {
    title: "Louisiana Helpr",
    line: "Hire help, find work, or buy and sell. One account, real neighbors.",
    home: "Home",
    hire: "Hire help",
    work: "Find work",
    declutter: "Buy & sell on Declutter",
    join: "Join free / Log in",
    joinSub: "Keep your wish lists on every device",
  },
  headBackHome: "Louisiana Helpr home",
  /** FTU-1505: the "No time to wrap?" card's quiet second link, to the Holiday Hub's jobs page. */
  helprJobs: "See holiday jobs",
  /** V-543 / FTU-1504 / FTU-0908: the 25 Days card at the top of the sponsors page says who these businesses are. */
  sponsorsIntro: "These Louisiana businesses and brands make the 25 Days of Louisiana Giveaways happen. Thank them by shopping local this Christmas.",
  /** The same thank-you once the giveaway is over (audit 12-25). */
  sponsorsIntroOver: "These businesses and brands made our 25 Days of Louisiana Giveaways happen. Thank them by shopping with them.",
  /** FTU-0908 / V-545: the sponsors page counts sponsors, not gifts. */
  sponsorCount: (n: number) => `${n} ${n === 1 ? "sponsor" : "sponsors"}`,
  /** FTU-0908 / V-544: a sponsor row's prize type reads as a prize, not a price. */
  sponsorPrizeLead: "Giving away: ",
  /** The same line once the giveaway is over (audit 12-27 PUB-09). */
  sponsorPrizeLeadOver: "Gave: ",
  /** FTU-0908: a sponsor row with no page of its own says so, so the row doesn't look broken. */
  sponsorNoSite: "No website yet",
  /** FTU-1508: under a list someone shared, how to make your own. */
  sharedOwnHow: "Make your own: tap ♥ on any gift in our guides, then Share.",
  sharedOwnStart: "Start with gifts for Her",
  /** FTU-1012: My Wish List shows the gifts saved for other people too. */
  othersTitle: "Saved for other people",
  otherRow: (name: string, n: number) => `${name} · ${n} ${n === 1 ? "gift" : "gifts"}`,
  openPlanner: "Open gift planner",
  emptyMineOthers: "Nothing saved for you yet. Your gifts for other people are below.",
  myListsCount: (n: number) => `My lists, ${n} saved`,
  /** V-526: the gift planner's first screen shows how it works and what a filled-in person looks like. */
  plannerSteps: ["Add a person", "Set a budget", "Save gifts from the guides and check them off"],
  plannerExampleTag: "Example",
  plannerExample: "Mia · budget $50 · 1 of 3 gifts bought",
  /** V-544 (fix queue 1203 Q3-11): a sponsor row's prize type as the shopper reads it after "Giving away: ". The bare
   *  "Product" said nothing, so it reads as one of the sponsor's own products. Keyed by the type (giftGuideSponsorGiftTypes.ts). */
  sponsorPrizeType: {
    "Gift card": "Gift card",
    Experience: "Experience",
    "Photo session": "Photo session",
    Classes: "Classes",
    "Wellness sessions": "Wellness sessions",
    "Gift set": "Gift set",
    Product: "One of their products",
  } satisfies Record<SponsorGiftType, string> as Record<string, string>,
  /** Q4-13 (FTU-0906, FTU-1499): on the heart's "Saved" note, opens Save for someone for the gift just saved. */
  saveForOther: "Save for someone else",
  saveForOtherShort: "For someone else",
  /**
   * Fix queue 1203 Q4-13 (V-548): a sponsor shown by a person's name (owner 11-19) says what the prize actually is, so
   * "Giving away: Gift card" next to a name doesn't read like an ad. Keyed by the row's name in 25-days-sponsors.json;
   * the words come from that row's gift and the lineup's prize (sponsorPage.ts).
   */
  sponsorPrizeNamed: {
    "Tevin Lewis, District 2 Alderman": "A gift card to Shucks",
    "Haylie Rudisill": "A Santa wreath sash",
  } as Record<string, string>,
  /**
   * Fix queue 1203 Q3-02 (V-011, V-024): the line at the top of a guide's list, so a first-time shopper knows who
   * picked the gifts, where a tap goes and what "~$24" means before scrolling to the bottom. The price part shows only
   * while a row shows a price; it names the same span of check days as the list's one price note (pricesAsOf).
   */
  guideAbout: "Gift ideas picked by Louisiana Helpr. Tap a gift to buy it from the store that sells it.",
  guidePricesAbout: (first: string, last: string) => `"~$24" means about $24. Prices checked ${checkedDays(first, last, "en-US")}, and the store may change them.`,
  /**
   * Fix queue 1203 Q3-11 (V-025): the one line above a guide's list that says what a card's small buttons do. The heart
   * part always shows; the cart part only when a row has the Amazon cart; the "shop similar" part only when a row has it.
   */
  guideIconsHeart: "Tap the heart to save a gift to your list.",
  guideIconsCart: "The cart icon puts an Amazon gift in your Amazon cart.",
  guideIconsSimilar: '"shop similar" shows ones like it for less.',
  /** V-520 (fix queue 1203 Q3-13): on a search page ("Secret Santa gifts under $25") the first price section is a plain
   *  price band; "Stocking stuffers" made people think they were on the wrong page. */
  searchStockingSection: "Under $10",
  /** V-497: on a page whose ceiling sits inside a band (coworkers, under $15) that band ends at the page's ceiling. */
  priceSectionTo: (lo: number, hi: number) => `$${lo}–$${hi}`,
  /** V-491 / V-492: the maker's age under a kids gift's name ("Ages 3+", "Ages 6–12"). */
  kidAgeLine: (min: number, max?: number) => (max === undefined ? `Ages ${min}+` : `Ages ${min}–${max}`),
  /** Q3-13 review: a maker's age that starts at a part year ("1.5") reads in months: "18 months and up", "3 to 6 months". */
  kidAgeMonths: (min: number, max?: number) => (max === undefined ? `${min} months and up` : `${min} to ${max} months`),
  /** Q3-13 review: a part-year start with a whole-year end: "18 months to 5 years". */
  kidAgeMonthsTo: (minMonths: number, maxYears: number) => `${minMonths} months to ${maxYears} years`,
  /** V-026 (fix queue 1203 Q3-13): the short word under each toolbar icon. Each sits inside its button's spoken name. */
  toolWords: { search: "Search", sort: "Sort", filter: "Filter", saved: "Saved", share: "Share" },
  /**
   * The last-minute page (owner 2026-12-15 ~8:45 PM, via the lead): the card at the top of Her, Him and Kids, its menu
   * row, and the page's group heads and lines (guideSearchPages.mjs LAST_MINUTE_GROUPS). Honest, no promise: an
   * "arrives" or "pickup" group names only what its store offers in general and sends the reader to the store's own date.
   */
  lastMinute: {
    cardTitle: "Last-minute Christmas gifts",
    // Lead 2026-12-21 (owner: "Are our gift guides up to date?"): most standard shipping cutoffs have passed, so the
    // card and the page lead with what still makes it (e-gift cards, store pickup) and send the reader to the store's
    // own date. No promised day.
    cardBody: "Most stores' shipping cutoffs have passed. Here are e-gift cards, free Walmart pickup, and gifts to check for fast delivery.",
    cardCta: "See last-minute gifts",
    menu: "Last-minute gifts",
    groups: {
      "gift-cards": { title: "E-gift cards (instant)", line: "Out of time? Amazon and Walmart sell e-gift cards that arrive by email, so they still make it on Christmas morning. A gift card from a local Louisiana shop works too." },
      pickup: { title: "Free pickup at Walmart", line: "Many Walmart stores have free pickup, often the same day. The Walmart page shows whether your store has it and when it's ready." },
      "under-25": { title: "Under $25", line: "Pick these up free at many Walmart stores, or check Amazon's delivery date for your address before you order." },
      arrives: { title: "Fast shipping (check the date)", line: "Most standard shipping cutoffs have passed. Amazon shows the delivery date for your address on each item's page, so only order if it says it arrives in time." },
    },
    /** SEO-10 (audit 12-25): the two lines that talk about Christmas, on every day but December 15 to 25. */
    linesAfter: {
      "gift-cards": "Amazon and Walmart sell e-gift cards that arrive by email. A gift card from a local Louisiana shop works too.",
      arrives: "Amazon shows the delivery date for your address on each item's page. Check it before you order.",
    },
  },
};

/** The words in English: the type the Spanish twin (giftGuidesEs.ts) mirrors. */
export type GiftGuidesWords = typeof giftGuidesEnglish;

/**
 * The guides' words, in the reader's language (audit 11-30 #55): Spanish twins from giftGuidesEs.ts for a Spanish
 * reader (read at access time, giftGuidesLang.ts), the English above for everyone else.
 */
export const giftGuides: GiftGuidesWords = inGuideLang(giftGuidesEnglish);
