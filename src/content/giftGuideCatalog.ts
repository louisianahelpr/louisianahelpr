/**
 * /gift-guides (owner 2026-11-18 ~9:05 AM: "open to the sections first ... shop by store, you can choose the store, or
 * the budget, or the person"): every guide the page shows, as one list in three rows. Built from the two content files
 * and nothing else, so no pick, price or link is made up here:
 *   - src/content/giftGuides.ts: the ShopMy sections, their picks, the brand-site picks and the Pinterest links;
 *   - src/content/giftGuidesAmazon.ts (the owner's Amazon guides, copied from her artifact) is NOT read here: every one of
 *     its 46 guides is retired (src/content/giftGuideLive.mjs), and its 13.8 KB gz sat on every /gift-guides/<slug>
 *     first load while changing no live guide (guide trim 2026-11-24: the catalog's whole output, dumped before and
 *     after, was byte-identical). A revived Amazon guide re-adds it; src/test/giftGuideCatalogNoRetiredData.test.ts
 *     fails until then.
 * Every pick carries a `store`, read from its link's host (storeOf), and each "Shop by store" guide is every pick on
 * that store. Guard: src/test/giftGuidesPage.test.tsx.
 */
import { giftGuides, LOUISIANA_MADE_BRANDS, LOUISIANA_SHOPS, SHOPMY_COLLECTIONS, SPONSOR_BRANDS, SPONSOR_SITES, NATIONAL_SPONSOR_SITES, shopmyCollection, type GiftLink, type GiftSection } from "@/content/giftGuides";
import { GUIDE_INDEX as OWNER_INDEX } from "@/content/giftGuideIndex";
import { COVER_SLUGS } from "@/content/giftGuideCoverSlugs";
import { COVER_VERSIONS } from "@/lib/giftGuideCoverVersions.mjs";
import { CHUNK_PICK_COUNTS, CHUNK_SLUGS, PICK_CHUNKS, SECTION_ANCHORS, TOP_PICKS, RESEARCHED_STORES, type PickChunk, type ResearchedPick, type StoreDeal } from "@/content/giftGuidePicks";
import { isLiveDupes, isLivePickChunk, liveCopy, onLiveUpdate } from "@/lib/liveGuideData";
import { MERGED_INTO, isFoldedStore } from "@/content/giftGuideMerges.mjs";
import { OLD_PEOPLE_SLUGS, RELATION_PAGES } from "@/content/giftGuidePeople.mjs";
import { searchPageGuides } from "@/content/guideSearchIndex.mjs";
import { ENDED_PAGES_1129, isEndedPage, isLiveGuide, isThemeGuide } from "@/content/giftGuideLive.mjs";
import { RETIRED_TO_SEARCH_PAGE } from "@/content/retiredGuideForward";
import { guideSeasonOver } from "@/lib/guideSeason.mjs";
import { pickPriceCurrent, pickPriceShown, shownDollars } from "@/lib/pickPriceShown.mjs";
import { loadModule, untilReload } from "@/lib/loadModule";
import { dupesFor, type DupeEntry, type GuideDupe } from "@/content/giftGuideDupes";

/** The 25 Days sponsors guide: the one guide whose picks load with their gift-type labels (loadGuidePicks). */
const SPONSORS_GUIDE = "25-days-sponsors";
import { AMAZON_TAG, SEARCH_FILLER } from "./giftGuideConstants";

/**
 * The owner's list plus every store page the researched picks name (follow-up batch 2026-11-18: every store or brand
 * we hold a link for gets its own "By store" page), appended to the By store row in name order.
 */
const GUIDE_INDEX: typeof OWNER_INDEX = [
  ...OWNER_INDEX,
  ...Object.entries(RESEARCHED_STORES)
    .filter(([slug]) => !OWNER_INDEX.some((g) => g.slug === slug))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([slug, st]) => ({ group: "By store", tint: "green" as const, slug, title: st.name, lead: "shop" })),
];

/** A fixed store, or a researched store page's slug ("store-walmart"). */
export type GiftStore = "amazon" | "shopmy" | "zchocolat" | "diecast" | "louisiana" | "sponsor" | (string & {});
type FixedStore = "amazon" | "shopmy" | "zchocolat" | "diecast" | "louisiana" | "sponsor";

/** Each store, the name the page shows and the link hosts that belong to it. */
const FIXED_STORES: Record<FixedStore, { name: string; hosts: readonly string[] }> = {
  amazon: { name: "Amazon", hosts: ["www.amazon.com", "amazon.com", "amzn.to"] },
  shopmy: { name: "ShopMy", hosts: ["shopmy.us"] },
  zchocolat: { name: "zChocolat", hosts: ["www.zchocolat.com"] },
  diecast: { name: "DiecastModelsWholesale", hosts: ["www.diecastmodelswholesale.com"] },
  // The Louisiana shops' own sites (each pick names its brand, so "On <brand>" is shown, not this name).
  louisiana: { name: "a Louisiana shop", hosts: LOUISIANA_SHOPS },
  // The 25 Days sponsors' own sites (each pick names its brand, shown as "On <brand>").
  sponsor: { name: "a 25 Days sponsor", hosts: [...SPONSOR_SITES, ...NATIONAL_SPONSOR_SITES] },
};

/** Every store: the fixed ones, then each researched store page (its name and the hosts its picks' links use). */
export const STORES: Record<GiftStore, { name: string; hosts: readonly string[] }> = { ...FIXED_STORES, ...RESEARCHED_STORES };

/**
 * A SAVED gift's store, for its thumbnail on a person's list (the My lists sheet) and in the planner: any store whose
 * hosts hold the link's host, else "" (the thumbnail then shows the photo, or a plain tile). It never throws: those
 * links come from the visitor's own saves (any guide, any store, a link they pasted), not from our content. Live bug
 * 2026-11-22: storeOf threw on a saved Kids pick's go.shopmy.us link (store-grove / store-maisonette), so the owner's
 * "My lists" pill crashed the Her page as a guest ("page not found" to her; Sentry JAVASCRIPT-5W).
 */
export function storeForLink(href: string | undefined): GiftStore {
  if (!href) return "";
  let host: string;
  try {
    host = new URL(href).hostname;
  } catch {
    // A saved link that is no URL (an old or pasted save): no store, a plain tile. Silence is right: it is the
    // visitor's data, not a failure to report, and the gift still shows by name.
    return "";
  }
  const fixed = (Object.keys(FIXED_STORES) as FixedStore[]).find((s) => FIXED_STORES[s].hosts.includes(host));
  if (fixed) return fixed;
  // Audit 12-1 #56: a researched store counts only when the host is its alone. A shared affiliate host (go.shopmy.us,
  // mavely.app.link) sits on many store pages, and the first one named every saved gift ("Adidas", "831 Stories").
  const hits = Object.keys(RESEARCHED_STORES).filter((s) => RESEARCHED_STORES[s].hosts.includes(host));
  return hits.length === 1 ? hits[0] : "";
}

/** The fixed store a pick's link goes to, read from its host. A host on no fixed store is a content error, so it throws. */
export function storeOf(href: string): GiftStore {
  const host = new URL(href).hostname;
  const hit = (Object.keys(FIXED_STORES) as FixedStore[]).find((s) => FIXED_STORES[s].hosts.includes(host));
  if (!hit) throw new Error(`gift guides: ${href} is on no store in STORES`);
  return hit;
}

// The Amazon Associates ID (owner 2026-11-17) and the search filler words live in a no-import module (giftGuideConstants.ts).
export { AMAZON_TAG, SEARCH_FILLER };

/** The three Christmas-neutral gingham palettes of the owner's covers (green, oat, red), one per group, taking turns (GUIDE_INDEX). */
export type GuideTint = (typeof GUIDE_INDEX)[number]["tint"];

export interface CatalogPick {
  /** A themed guide's pick the owner sent herself (the research row's ownerAdd, guides audit 1126): it leads its price
   *  section (GiftGuideView ownerAddsFirst). Never shown. Her, Him and Kids are all hers, so none carries it. */
  ownerAdd?: true;
  name: string;
  href: string;
  store: GiftStore;
  /** A short line, when the content file has one (the ShopMy picks). Amazon items have none: none is invented. */
  line?: string;
  /** The product photo, when the content file has one. Amazon items have none (Amazon allows its product images only
   *  through SiteStripe or its API), so the page draws a letter tile instead. */
  image?: string;
  /** The maker, when the content names one (the researched picks): shown as "On <brand>" for a Louisiana shop. */
  brand?: string;
  /** Badges (owner 2026-11-18), decided from the brand, never from a free-text flag. No price is ever a badge. */
  badges?: PickBadge[];
  /** The section heading it sits under on a long store page (store-amazon, design audit 11-18 #3), from the import. */
  section?: string;
  /** A checked price (USD) and its check day (YYYY-MM-DD, Louisiana), from the import (owner 11-18). Never on Amazon. */
  price?: number;
  priceAt?: string;
  /** The price is the lowest listed amount (a ticket, a gift card, a membership: holiday audit 1121 #63), shown "from $41". */
  priceFrom?: true;
  /** A merged guide's section (1120): the old guide's slug, the section's anchor (/gift-guides/healthcare#rns). */
  sectionId?: string;
  /** The budget filter's band (1120): the price is at most this ($25, $50, $100; 500 = over $100). Never shown; none on Amazon. */
  band?: 25 | 50 | 100 | 500;
  /** Ships later than usual (pre-order, 1120: 21 Collective). */
  preorder?: true;
  /** Sold out until this day (YYYY-MM-DD, Louisiana; owner 11-22, Sleep Crown "back Dec 1"): a "Back Dec 1" chip shows before it. */
  backOn?: string;
  /** The gift type from the import ("skincare", "can-cooler"): never shown; the gift finder reads it to keep its close
   *  matches right for the person (no skincare for Dad) and to show one of each brand's gift type (gg-live-1120). */
  type?: string;
  /** The brand's discount code shown on the card (1120: 21 Collective, COLLECTIVE10). */
  code?: string;
  /** The code's last day (YYYY-MM-DD, Louisiana; 1120c: XTRATUF XT25 ends Nov 29): the chip hides after it. */
  codeEnds?: string;
  /** For Her / For Him (owner 11-20): the relationship pages it shows on ("mom", "wife" ...), from the import. Never shown. */
  rels?: string[];
  /** Her, Him, Kids (owner 11-21): the pick's place in the cheapest-first order, from the import. Never shown, never a
   *  price; the price sort reads it (src/content/giftGuidePriceSort.ts). */
  priceRank?: number;
  /** A 25 Days sponsor's logo card (owner 11-22): the gift it gives ("$25 gift card"), shown where a price would be. */
  gift?: string;
  /**
   * The 25 Days sponsors guide's gift-type label for a row with no price ("Gift card", "Experience"...), stamped when
   * that guide's picks load (loadGuidePicks), from src/content/giftGuideSponsorGiftTypes.ts loaded beside its chunk, so
   * the table is never on any guide page's first paint (lead 11-22: ~1.9 KB gz on every /gift-guides/<slug>).
   */
  giftType?: string;
  /** The owner's cheaper lookalikes for this pick (owner 2026-11-23; one or more), stamped when its guide's picks load,
   *  from src/content/giftGuideDupes.json loaded beside the chunk. Never cards of their own: only the "dupe" panel shows them. */
  dupes?: GuideDupe[];
}

/** The badges a pick can carry (owner 2026-11-18). Optional; a pick with none shows none. */
export type PickBadge = "trending" | "tiktok" | "preorder" | "louisiana-made" | "sponsor" | "ships-fast" | "local-pickup" | "shop-louisiana";

/**
 * "Shop Louisiana" (owner 2026-11-18): a pick sold by a Louisiana shop, unless it already carries the stronger
 * "Louisiana-made" badge. A louisianaFit flag alone is not enough (pre-launch audit 11-18 PM: Leatherman, Costa,
 * Lodge and Carhartt on Amazon/Walmart wore it): only Louisiana-made products and Louisiana shops are Louisiana.
 */
const withShopLouisiana = (badges: PickBadge[], store: GiftStore): PickBadge[] =>
  store === "louisiana" && !badges.includes("louisiana-made") ? [...badges, "shop-louisiana"] : badges;

/**
 * A pick's badges, in this order: Trending (its optional `trending` flag), "Louisiana-made" only when the pick is
 * marked louisianaFit AND its brand is Louisiana-based, "25 Days sponsor" for a sponsor's pick or any pick on the
 * sponsors guide (lead 2026-11-18), Ships fast and Local pickup (optional flags). Never a price.
 */
export const badgesFor = (brand: string | undefined, flags: { louisianaFit?: true; trending?: true; tiktok?: true; preorder?: true; shipsFast?: true; localPickup?: true; sponsor?: true } = {}): PickBadge[] => [
  // "Trending on TikTok" (owner-approved 11-19 9:05 PM) replaces the plain Trending on the same pick.
  ...(flags.tiktok ? (["tiktok"] as const) : flags.trending ? (["trending"] as const) : []),
  ...(flags.preorder ? (["preorder"] as const) : []),
  ...(flags.louisianaFit && brand && LOUISIANA_MADE_BRANDS.includes(brand) ? (["louisiana-made"] as const) : []),
  ...(flags.sponsor || (brand && SPONSOR_BRANDS.includes(brand)) ? (["sponsor"] as const) : []),
  ...(flags.shipsFast ? (["ships-fast"] as const) : []),
  ...(flags.localPickup ? (["local-pickup"] as const) : []),
];

/** A group's id: its label in GUIDE_INDEX, slugged ("By person" -> "by-person"). */
export type GuideRow = string;

export interface CatalogGuide {
  slug: string;
  row: GuideRow;
  /** The small script line above the title. */
  lead: string;
  title: string;
  line: string;
  /** /gift-guides/covers/<slug>.webp (the owner's square cover) when there is one; else a plain gingham tile. */
  cover?: string;
  /** The gingham palette: the guide's cover's (GUIDE_INDEX), shared by its page's band. */
  tint: GuideTint;
  picks: CatalogPick[];
  /** The guide's full collections and boards (ShopMy, Pinterest). */
  links: GiftLink[];
  /**
   * A HUB (owner 2026-11-18: "For Kids is a sub-hub, not a list"): its page shows its children's cover tiles in
   * labelled groups instead of a list. Only children that hold something are listed (never a dead tile).
   */
  children?: { label: string; slugs: string[] }[];
  /** The hub a child guide sits under. */
  parent?: string;
  /** The age band a kids guide is for ("ages 0–1"), from the owner's list; shown with its count. */
  age?: string;
  /** A store page's live deal sections, after its picks (each hidden after its end date on the page). */
  deals?: StoreDeal[];
  /** Holds nothing yet: left out of the rows, the search and the menu (its own link still opens). */
  empty?: true;
  /** A store page with fewer than STORE_ROW_MIN_PICKS picks: not a By store tile or menu entry (search and its link still find it). */
  thin?: true;
  /**
   * A relationship page (owner 11-20, For Her + For Him): /gift-guides/mom is For Her filtered to Mom (`of` the guide,
   * `rel` the tag). Its own H1, title and description; no row tile of its own (the guide's chips link to it).
   */
  /** `under`: a search page's price ceiling ("Under $15"), for its price section names (V-497 / V-520). */
  /** `groups`: the last-minute page (owner 12-15) lays its picks out in its own groups (each pick's section), never in
   *  price sections, and has no price sort (guideSearchPages.mjs LAST_MINUTE_GROUPS). */
  view?: { of: string; rel: string; under?: number; groups?: true };
}

const rowId = (label: string) => label.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The groups, in the owner's order (GUIDE_INDEX), each with its one palette: sidebar headings and landing rows. */
export const ROWS: { row: GuideRow; label: string; tint: GuideTint }[] = [...new Set(GUIDE_INDEX.map((g) => g.group))].map((group) => {
  // A group's colour is the one most of its covers wear (a guide moved between groups keeps its old cover colour).
  const tints = GUIDE_INDEX.filter((g) => g.group === group).map((g) => g.tint);
  const tint = [...new Set(tints)].sort((x, y) => tints.filter((t) => t === y).length - tints.filter((t) => t === x).length)[0];
  return { row: rowId(group), label: group, tint };
});

const section = (id: string): GiftSection => {
  const s = giftGuides.sections.find((x) => x.id === id);
  if (!s) throw new Error(`gift guides: no section ${id}`);
  return s;
};

const fromSection = (s: GiftSection): CatalogPick[] =>
  s.picks.map((p) => {
    const store = storeOf(p.href);
    const badges = withShopLouisiana([], store);
    return { name: p.name, href: p.href, store, line: p.line, image: p.image, ...(badges.length ? { badges } : {}) };
  });

type Draft = { slug: string; lead: string; title: string; line: string; picks: CatalogPick[]; links: GiftLink[] };

/**
 * Guide slugs before the owner's guide list (the 11-16 page's section ids and the Amazon artifact's guide ids) -> the
 * list's slug. An old /gift-guides#for-her pin, or /gift-guides/for-her, lands on /gift-guides/her.
 */
export const OLD_SLUGS: Record<string, string> = {
  "for-her": "her", "for-him": "him", "for-kids": "kids", "for-mom": "mom", "for-dad": "dad", "for-bf": "boyfriend-or-husband",
  "for-sister": "sister", "for-brother": "brother", "for-friends": "friends", "for-grandparents": "grandparents", "for-aunt": "aunt",
  "for-cousins": "cousins", "for-teens": "gender-neutral-teens", "for-girls": "girls", "for-boys": "boys", "for-toddler": "gender-neutral-toddlers",
  "for-teachers": "teachers", "for-coworker": "coworkers", "for-fnurse": "female-nurses", "for-mnurse": "male-nurses",
  "for-hcw": "healthcare-workers", "for-newmom": "new-mom", "for-newdad": "new-dad", "for-newlyweds": "newlyweds",
  "for-engaged": "newly-engaged", "for-homeowner": "new-homeowner", "for-homebody": "homebody", "for-coffee": "coffee-lover",
  "for-cook": "home-cook", "for-book": "book-lover", "for-golf": "golfer", "for-gamer": "gamer", "for-traveler": "traveler",
  "for-beach": "beach-lover", "for-mountain": "mountain-lover", "for-hunters": "hunters", "for-fishermen": "fishermen",
  "for-workaholic": "workaholic", "for-pink": "pink-lover", "for-blue": "blue-lover", "last-minute": "last-minute-gifts",
  "amazon": "store-amazon", "amazon-finds": "store-amazon", "brand-shops": "store-zchocolat",
};
const slugOf = (old: string) => OLD_SLUGS[old] ?? old;

const sectionGuide = (id: string): Draft => {
  const s = section(id);
  return { slug: slugOf(s.id), lead: "the gift guide", title: s.title, line: s.line, picks: fromSection(s),
    // A section's links are other guides' collections (Her: Mom, Sister, Aunt, Friends), never its own full guide (design audit 11-18 #16).
    links: [s.shop, ...s.more].map((l) => ({ ...l, related: true })) };
};

/**
 * Each ShopMy collection (SHOPMY_COLLECTIONS) -> the guide whose "full guide" link it is. A collection with no Amazon
 * or section guide still makes its guide show (its link, no picks listed: the picks live on ShopMy).
 */
const SHOPMY_GUIDE: Record<number, string> = {
  8978491: "mom", 8987388: "dad", 8987440: "sister", 8987483: "friends", 8987524: "aunt", 8987579: "grandparents",
  8987631: "cousins", 8987711: "female-nurses", 8987757: "teachers", 8987879: "louisiana-kitchen", 8987928: "hunters",
  8987957: "fishermen", 8987968: "boys", 8987983: "girls", 8987998: "gender-neutral-teens", 8988029: "homebody", 8988040: "beach-lover",
  8988060: "traveler", 8988084: "healthcare-workers", 8988105: "male-nurses", 8988114: "new-mom", 8988131: "new-dad",
  8988150: "newlyweds", 8988183: "newly-engaged", 8988205: "new-homeowner", 8988243: "mountain-lover", 8988262: "cat-person",
  8988283: "dog-lover", 8988297: "workaholic", 8988306: "pink-lover", 8988317: "blue-lover", 8999988: "coffee-lover",
  9000033: "boyfriend-or-husband", 9000034: "brother", 9000035: "gender-neutral-toddlers", 9000036: "coworkers", 9000041: "home-cook",
  9000042: "book-lover", 9000044: "golfer", 9000046: "gamer", 9000047: "gardener", 9000334: "louisiana-pantry", 9013686: "big-sisters",
};
const shopmyLinkFor = (slug: string): GiftLink[] =>
  SHOPMY_COLLECTIONS.filter((c) => SHOPMY_GUIDE[c.id] === slug).map((c) => ({ label: `${c.label} on ShopMy`, href: shopmyCollection(c.id) }));

/**
 * A researched pick's store: Amazon, a Louisiana shop, a sponsor or a brand site by its host; otherwise (an affiliate
 * link, or a ShopMy pick with a retailer) the store page the loader named.
 */
const researchedStoreOrNull = (p: ResearchedPick): GiftStore | null => {
  const host = new URL(p.href).hostname;
  const fixed = (Object.keys(FIXED_STORES) as FixedStore[]).find((s) => FIXED_STORES[s].hosts.includes(host));
  // A ShopMy link to an Amazon product stays "On ShopMy" (the Amazon page lists Amazon links only).
  if (fixed && !(fixed === "shopmy" && p.store && p.store !== "store-amazon")) return fixed;
  if (p.store && STORES[p.store]) return p.store;
  return null;
};
/** The bundled picks: a store this build does not know is a content error, so it throws (the guide tests catch it). */
const researchedStore = (p: ResearchedPick): GiftStore => {
  const store = researchedStoreOrNull(p);
  if (store === null) throw new Error(`gift guides: ${p.href} is on no store in STORES`);
  return store;
};
/**
 * A LIVE copy's picks (src/lib/liveGuideData.ts: a newer site's data, read by an older installed app or a page open
 * across a deploy) may name a store page added after this build. That is not a content error: the pick is left out
 * here (it shows once the app updates) and every other pick draws. Live bug 2026-11-30 02:52Z (Q2846): the Grinch
 * Tonie (store-tonies, added 11-26) reached an older build's Kids guide and researchedStore threw, an unhandled
 * rejection (error_logs), and a saved copy would throw on every later open of that guide.
 */
const liveStorePicks = (picks: readonly ResearchedPick[]): ResearchedPick[] =>
  picks.filter((p) => {
    try {
      return researchedStoreOrNull(p) !== null;
    } catch {
      // A link that is no URL: validation (isLivePickChunk) refuses those first; never let one break the guide.
      return false;
    }
  });
const toPick = (p: ResearchedPick): CatalogPick => {
  const store = researchedStore(p);
  const badges = withShopLouisiana(badgesFor(p.brand, p), store);
  return { name: p.name, href: p.href, store, line: p.line, brand: p.brand, ...(p.image ? { image: p.image } : {}), ...(badges.length ? { badges } : {}), ...(p.section ? { section: p.section } : {}),
    ...(p.sectionId ? { sectionId: p.sectionId } : {}), ...(p.band && store !== "amazon" ? { band: p.band } : {}), ...(p.preorder ? { preorder: p.preorder } : {}), ...(p.backOn ? { backOn: p.backOn } : {}), ...(p.type ? { type: p.type } : {}), ...(p.code ? { code: p.code, ...(p.codeEnds ? { codeEnds: p.codeEnds } : {}) } : {}),
    // Amazon prices too (owner 2026-11-21 ~12:05 PM, "each item also needs a price"; warned that Amazon allows prices
    // only from its PA-API feed and that showing them risks the Associates account, she chose "Show Amazon prices
    // anyway"). Only her saved-list picks carry one: scripts/giftGuidePrice.mjs still writes no Amazon price elsewhere.
    ...(p.price && p.priceAt ? { price: p.price, priceAt: p.priceAt, ...(p.priceFrom ? { priceFrom: p.priceFrom } : {}) } : {}), ...(p.rels ? { rels: p.rels } : {}),
    ...(typeof p.priceRank === "number" ? { priceRank: p.priceRank } : {}), ...(p.gift ? { gift: p.gift } : {}),
    ...(p.ownerAdd ? { ownerAdd: p.ownerAdd } : {}) };
};
/** The landing's "Top 10 most-loved" row (owner 2026-11-18): the picks the most guides list, photos first (generated). */
export const topPicks = (): CatalogPick[] => TOP_PICKS.map(toPick);

/** The static picks (content files). The researched picks arrive per guide, from its chunk (loadGuidePicks). */
const allPicks = (): CatalogPick[] => giftGuides.sections.flatMap(fromSection);

/**
 * PERF (follow-up 2026-11-18): the researched picks are one lazy chunk per guide (src/content/giftGuidePicks/<slug>.json,
 * generated, each page's FINAL list), so /gift-guides loads no picks and /gift-guides/<slug> loads only its own.
 * A guide in CHUNK_SLUGS shows "loading" until its chunk is in; a fixed store page (zChocolat, Diecast) adds its
 * chunk's picks to its static ones (APPEND_CHUNK).
 */
const HAS_CHUNK = new Set(CHUNK_SLUGS);
const APPEND_CHUNK = new Set(["store-amazon", "store-zchocolat", "store-diecast-models"]);
const loaded = new Map<string, { picks: CatalogPick[]; deals?: StoreDeal[] }>();
const listeners = new Set<() => void>();
let version = 0;
/** Whether a guide's picks are in hand (a guide with no chunk always is). */
/** The chunk a guide reads: a relationship page reads its guide's (/gift-guides/mom reads For Her's). */
const chunkOf = (slug: string) => RELATION_PAGES[slug]?.guide ?? slug;
/** Search pages (owner 11-23, src/content/guideSearchIndex.mjs) read every guide they list: /gift-guides/stocking-stuffers-under-10 reads Her, Him and Kids. */
const chunksOf = (slug: string): string[] => searchPageGuides(slug) ?? [chunkOf(slug)];
const chunkReady = (slug: string) => !HAS_CHUNK.has(slug) || loaded.has(slug);
export const picksReady = (slug0: string) => chunksOf(slug0).every(chunkReady);
/** Fetch a guide's chunk (once; a search page's every listed chunk); every guide object's `picks` and `deals` read it from then on. */
export const loadGuidePicks = async (slug0: string): Promise<void> => {
  await Promise.all(chunksOf(slug0).map(loadChunk));
};
const loadChunk = async (slug: string): Promise<void> => {
  if (chunkReady(slug)) return;
  const load = PICK_CHUNKS[`./giftGuidePicks/${slug}.json`];
  if (!load) throw new Error(`gift guides: no picks chunk for ${slug}`);
  // The sponsors guide's gift-type labels come with its own chunk, in parallel, so its rows draw with them (no flash) and
  // no other guide downloads the table. A prevented preload waits on the recovery reload; none coming, the load fails
  // into the page's own Try again, never rows without their labels.
  // The owner's dupes (src/content/giftGuideDupes.ts) ride the same way: their own small chunk, beside the picks, so
  // no guide's first paint carries them and a pick draws with its "dupe" word from the start.
  const [chunk, types, dupes] = await Promise.all([
    load(),
    slug === SPONSORS_GUIDE ? loadModule(() => import("./giftGuideSponsorGiftTypes")).then((m) => m ?? untilReload()) : null,
    loadModule(() => import("./giftGuideDupes.json")).then((m) => m ?? untilReload()),
  ]);
  const typed = (p: CatalogPick) => {
    const t = types?.sponsorGiftType(p.name);
    return t ? { ...p, giftType: t } : p;
  };
  // Live data (owner 2026-11-23): the owner's dupes too, so a dupe added or fixed on the site reaches the installed app
  // without a release. A newer copy re-stamps every guide already drawn (restampAll).
  if (!liveSubscribed.has("dupes")) {
    liveSubscribed.add("dupes");
    onLiveUpdate<DupesFile>("dupes", (d) => {
      dupeEntries = d.dupes;
      restampAll();
    });
  }
  dupeEntries = liveCopy<DupesFile>("dupes", dupes.default as DupesFile, isLiveDupes).dupes;
  const applyChunk = (c: PickChunk) => {
    drawn.set(slug, () => applyChunk(c));
    // A themed kids guide shows no "shop similar" except a dupe the owner approved on that page (DupeEntry.guide is
    // the theme's slug; owner 11-24: the Yoto Bluey bundle moved from Kids to Bluey with its dupe). Every other guide
    // takes every record that names its pick, as before.
    const entries = isThemeGuide(slug) ? dupeEntries.filter((d) => d.guide === slug) : dupeEntries;
    const withDupe = (p: CatalogPick) => {
      const d = dupesFor(p, entries);
      return d.length ? { ...p, dupes: d } : p;
    };
    // The bundled chunk is strict (researchedStore throws on a content error); a live copy drops what this build cannot place.
    const picks = c === chunk ? c.picks : liveStorePicks(c.picks);
    loaded.set(slug, { picks: picks.map(toPick).map(typed).map(withDupe), ...(c.deals ? { deals: c.deals } : {}) });
    version += 1;
    listeners.forEach((l) => l());
  };
  // Live data (owner 2026-11-23): the bundled chunk, or a newer copy this device saved from the live site, draws now;
  // a newer valid copy fetched after the first paint replaces it through the same listeners (src/lib/liveGuideData.ts).
  const name = `picks/${slug}`;
  if (!liveSubscribed.has(name)) {
    liveSubscribed.add(name);
    onLiveUpdate<PickChunk>(name, applyChunk);
  }
  applyChunk(liveCopy<PickChunk>(name, chunk, isLivePickChunk));
};
/** The chunks already listening for a live copy (one listener each, however often a page opens). */
const liveSubscribed = new Set<string>();
/** The dupes in use (bundled, saved or live copy of src/content/giftGuideDupes.json). */
type DupesFile = { dupes: DupeEntry[] };
let dupeEntries: readonly DupeEntry[] = [];
/** Each drawn guide's redraw with its current chunk (a newer dupes copy re-stamps them all). */
const drawn = new Map<string, () => void>();
const restampAll = () => [...drawn.values()].forEach((redraw) => redraw());
/** Every chunk (tests, and nothing on the page). */
export const loadAllGuidePicks = () => Promise.all(CHUNK_SLUGS.map(loadGuidePicks));
export const subscribeGuidePicks = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export const guidePicksVersion = () => version;

/** One pick per link (several guides share an item), first occurrence wins. */
const uniqueByHref = (picks: CatalogPick[]) => [...new Map(picks.map((p) => [p.href, p] as const)).values()];
/** One pick per product name: a ShopMy pick's link is its whole collection, so several picks share one link. */
const uniqueByName = (picks: CatalogPick[]) => [...new Map(picks.map((p) => [p.name, p] as const)).values()];

/** Every pick on the given stores: a "By store" guide. */
/** The most picks the Amazon store page shows (owner: 10-15 per store page; lead 11-19, 1530 train). */
export const AMAZON_PAGE_MAX = 15;
const storeGuide = (stores: GiftStore[], slug: string, title: string, line: string, links: GiftLink[] = []): Draft => {
  const picks = allPicks().filter((p) => stores.includes(p.store));
  // The Amazon page keeps its first AMAZON_PAGE_MAX (owner: 10-15 per store page; lead 11-19, 1530 train).
  return { slug, lead: "shop by store", title, line, picks: stores.includes("amazon") ? uniqueByHref(picks).slice(0, AMAZON_PAGE_MAX) : uniqueByName(picks), links };
};


/** Every guide's content, by slug. A GUIDE_INDEX slug with no draft (or an empty one) is hidden until it has some. */
const DRAFTS: Draft[] = [
  ...["for-her", "for-him", "for-the-home", "louisiana-made"].map(sectionGuide),
  // Kids is a hub; its section's two picks were the retired Toddlers guide's, so the hub keeps only its collection links.
  { ...sectionGuide("for-kids"), picks: [] },
  ...GUIDE_INDEX.filter((g) => shopmyLinkFor(g.slug).length > 0)
    .map((g) => ({ slug: g.slug, lead: g.lead, title: g.title, line: `The ${g.title} collection on ShopMy.`, picks: [], links: shopmyLinkFor(g.slug) })),
  storeGuide(["amazon"], "store-amazon", STORES.amazon.name, "Every Amazon find from every guide."),
  storeGuide(["zchocolat"], "store-zchocolat", STORES.zchocolat.name, "French chocolate gift boxes."),
  storeGuide(["diecast"], "store-diecast-models", STORES.diecast.name, "Diecast model cars, for collectors."),
];

/**
 * Each researched store page (two taps, like Walmart): its list ("Louisiana Helpr Picks": its own store-<x> file, then
 * every pick on that store from every guide, once each, photos first) and its deal sections come from its chunk.
 */
for (const slug of Object.keys(RESEARCHED_STORES)) {
  // The fixed store pages (Amazon, zChocolat, Diecast) keep their own draft: static picks, then their chunk's.
  if (APPEND_CHUNK.has(slug)) continue;
  const g = GUIDE_INDEX.find((x) => x.slug === slug)!;
  DRAFTS.push({ slug, lead: g.lead, title: g.title, line: "", picks: [], links: [] });
}


/**
 * The hubs, from the owner's list (GUIDE_INDEX `parent`, 2026-11-18): Kids opens Boys, Girls and Gender-Neutral, each
 * of those opens its five age guides; the career hubs (Healthcare Pros, Educators, First Responders, Military,
 * Industrial Workers) open their roles. A hub page shows its children's tiles, then any
 * picks of its own (the artifact's Boys and Girls lists stay on the Boys and Girls hubs).
 */
const HUBS: Record<string, { label: string; slugs: string[] }[]> = {};
for (const g of GUIDE_INDEX) {
  if (!g.parent) continue;
  const label = g.parent === "kids" ? "Shop for" : g.age ? "By age" : "Guides";
  (HUBS[g.parent] ??= [{ label, slugs: [] }])[0].slugs.push(g.slug);
}

/**
 * Guides with content that the owner's list (GUIDE_INDEX) no longer carries (2026-11-18). Their Amazon and ShopMy
 * items stay in the Amazon and ShopMy store guides, so no pick is lost; the guide itself is not shown, and an old
 * link to it lands on the main page.
 */
export const REMOVED_GUIDES = ["last-minute-gifts", "splurge-gifts", "workaholic", "home-finds", "nurses", "pet-lovers", "for-the-home",
  // Design audit 2026-11-18 (trust): software, VPN and "PC cleaner" stores are no gift stores; never a tile or a page.
  "store-restoro", "store-nordvpn", "store-surfshark", "store-nordpass", "store-hide-me-vpn", "store-parallels-desktop", "store-oando-software", "store-paragon-software",
  // Affiliate sweep 11-18 PM: supplements (HerbsPro) are on the skip list.
  "store-herbspro",
  // Owner 11-18 PM ("No just get rid of the expernices"): the Experiences row and its guides are gone; an old link lands on the main page.
  "louisiana-restaurants", "swamp-and-bayou-tours", "spa-days", "date-night", "concerts-and-events", "classes-and-workshops", "family-fun-days",
  // Lead 11-18 PM (analytics showed visits to store-hide-me-vpn, store-wondershare, store-rvshare): every VPN, software,
  // PC-cleaner, game, airline/travel-booking, car/RV-rental and ticket-resale store is gone (brands on the blocklist too).
  "store-keeper-security", "store-intego", "store-corel", "store-clip-studio-paint", "store-daz-3d", "store-wondershare", "store-roxio", "store-pinnacle",
  "store-lalal-ai", "store-ashampoo", "store-aomei", "store-pandaoffice", "store-jalbum", "store-abelssoft", "store-gearup", "store-yuplay",
  "store-whokeys", "store-directdeals", "store-hero-wars", "store-skytours", "store-oojo", "store-cheapvuelos", "store-ovago", "store-hopegoo",
  "store-air-india", "store-ocean-hotels", "store-rent-cars", "store-vip-cars", "store-carla-car-rental", "store-rvshare", "store-undercover-tourist", "store-pariscityvision",
  // Lead 11-19 (1530 train): blocked stores (Free Country, Gilt, Literie) and the diecast store; their brands are blocked too.
  "store-free-country", "store-gilt", "store-literie-candle", "store-diecast-models", "store-bade-sofa",
  // Technical SEO audit TS13 (1123): store guides live 11-19 (#4750-#4772), then deleted outright, so no list named them
  // and their links (held and queued pins among them) answered 404; they open the gift guides landing page like the rest.
  "store-adagio-teas", "store-amscope", "store-andaseat", "store-cashmere-boutique", "store-forte-chocolate", "store-hairmax",
  "store-kaiya-baby", "store-lofree", "store-magic-story", "store-xplora"];

/**
 * Guides the owner folded into others (2026-11-18: Female Nurses and Male Nurses go into RNs, LPNs and CNAs). Each
 * target gets the folded guides' picks and collection links, once each; an old link to a folded guide opens the
 * first target.
 */
export const MERGED_GUIDES: Record<string, string[]> = { "female-nurses": ["rns", "lpns", "cnas"], "male-nurses": ["rns", "lpns", "cnas"], "store-muck-boot-company": ["store-muck-boot"],
  // gg-r3 UX audit #13: the old Nurses guide's link opens Healthcare (vercel.json redirects it before the app loads too).
  nurses: ["healthcare"],
  // Store audit C + 1530 train (lead 11-19): duplicate store slugs fold into one canonical page (STORE_MERGES in
  // scripts/gift-guide-picks.mjs); the old slug's link opens the canonical page.
  "store-anker-us": ["store-anker"], "store-barefootdreams": ["store-barefoot-dreams"], "store-erincondren": ["store-erin-condren"],
  "store-elysebreannedesign": ["store-elyse-breanne-design"], "store-flauntcases": ["store-flaunt"], "store-glowrecipe": ["store-glow-recipe"],
  "store-rhodeskin": ["store-rhode-skin"], "store-rebeccaillustrated": ["store-rebecca-illustrated"], "store-mykitsch": ["store-kitsch"],
  "store-shopfavoritedaughter": ["store-favorite-daughter"], "store-american-eagle": ["store-ae"],
  "store-casemate": ["store-case-mate"], "store-parachutehome": ["store-parachute-home"], "store-melissaanddoug": ["store-melissa-and-doug"],
  "store-peakdesign": ["store-peak-design"], "store-warbyparker": ["store-warby-parker"],
  "store-southerntide": ["store-southern-tide"], "store-saint-bernard": ["store-st-bernard"], "store-stbernard": ["store-st-bernard"],
  "store-papersourcecom": ["store-paper-source"], "store-lillypulitzer": ["store-lilly-pulitzer"], "store-llbean": ["store-ll-bean"],
  "store-riflepaperco": ["store-rifle-paper-co"], "store-soldejaneiro": ["store-sol-de-janeiro"], "store-rmsbeauty": ["store-rms-beauty"],
  "store-kitchenaid": ["store-kitchen-aid"], "store-oliveandjune": ["store-olive-and-june"], "store-spartina449": ["store-spartina-449"] };

const draftOf = new Map(DRAFTS.map((d) => [d.slug, d] as const));
/** A guide with a researched chunk lists exactly the chunk's picks, in their order (APPEND_CHUNK: static, then chunk). */
for (const slug of CHUNK_SLUGS) {
  const g = GUIDE_INDEX.find((x) => x.slug === slug);
  if (!g || draftOf.has(slug)) continue;
  draftOf.set(slug, { slug, lead: g.lead, title: g.title, line: "", picks: [], links: [] });
}
/** Every guide on the owner's list shows, filled or not (owner 2026-11-18: an empty one opens "Picks coming soon"). */
for (const g of GUIDE_INDEX) {
  if (!draftOf.has(g.slug)) draftOf.set(g.slug, { slug: g.slug, lead: g.lead, title: g.title, line: "", picks: [], links: [] });
}
for (const [from, targets] of Object.entries(MERGED_GUIDES)) {
  const src = draftOf.get(from);
  if (!src) continue;
  for (const t of targets) {
    const d = draftOf.get(t)!;
    // A guide with researched picks keeps exactly those (the folded guides' items stay in their store guides); it
    // still gets the folded guides' collection links.
    draftOf.set(t, { ...d, picks: HAS_CHUNK.has(t) ? d.picks : uniqueByHref([...d.picks, ...src.picks]), links: [...new Map([...d.links, ...src.links].map((l) => [l.href, l] as const)).values()] });
  }
}
// 1120: a guide merged into another as a section (MERGED_INTO) and a store page not kept (isFoldedStore) have no page.
/** 1120: a guide merged into another as a section hands its collection links (ShopMy) to the parent guide. */
for (const [from, { parent }] of Object.entries(MERGED_INTO)) {
  const src = draftOf.get(from);
  const d = draftOf.get(parent);
  if (!src || !d) continue;
  draftOf.set(parent, { ...d, links: [...new Map([...d.links, ...src.links].map((l) => [l.href, l] as const)).values()] });
}
// For Her + For Him (owner 11-20): a relationship page (Mom, Wife ...) is a filtered view built below, and an old people
// slug (Boyfriend or Husband, Sister-in-Law ...) opens its relationship page; neither is a guide of its own.
// Owner 11-21 2:47 AM ("launch the 3 guides remove the rest that are live"): only Her, Him and Kids (and the 25 Days
// sponsors page) have a page; every other guide is retired (src/content/giftGuideLive.mjs) and its old link lands on /gift-guides.
const filled = (slug: string) => draftOf.has(slug) && isLiveGuide(slug) && !REMOVED_GUIDES.includes(slug) && !MERGED_GUIDES[slug] && !MERGED_INTO[slug] && !isFoldedStore(slug)
  && !RELATION_PAGES[slug] && !OLD_PEOPLE_SLUGS[slug];

/** Where an old or folded guide's link now goes (null: no such guide). */
export const newSlugFor = (slug: string): string | null => {
  // Owner 11-29 ("Black Friday deals ... and small business Saturday are over"): an ended deals page opens Cyber Monday,
  // or the landing (null) for Small Business Saturday (giftGuideLive.mjs ENDED_PAGES_1129).
  if (isEndedPage(slug)) return ENDED_PAGES_1129[slug] || null;
  const to = oldSlugTarget(slug);
  if (to) return to;
  // Lead 11-24: a retired guide with no page left but an honest search page match (stocking-stuffers, teachers,
  // hunters ...) opens that search page, never the landing (src/content/retiredGuideForward.ts).
  const s = OLD_PEOPLE_SLUGS[OLD_SLUGS[slug] ?? slug] ?? OLD_SLUGS[slug] ?? slug;
  return !isLiveGuide(s) && Object.prototype.hasOwnProperty.call(RETIRED_TO_SEARCH_PAGE, s) ? RETIRED_TO_SEARCH_PAGE[s] : null;
};
const oldSlugTarget = (slug: string): string | null => {
  const s0 = OLD_SLUGS[slug] ?? slug;
  // For Her + For Him: an old people slug opens its relationship page, and a relationship page is itself (11-20).
  const s = OLD_PEOPLE_SLUGS[s0] ?? s0;
  // Owner 11-21 (polish audit 11-22 #1): a relationship page (mom, wife, dad ...) copied Her or Him; it opens that guide.
  if (RELATION_PAGES[s]) { const of = RELATION_PAGES[s].guide; return GUIDES.some((g) => g.slug === of) ? of : null; }
  const to = MERGED_GUIDES[s]?.[0] ?? s;
  // 1120: a guide merged into another opens the parent at its section ("healthcare#nurses"; the section groups name
  // the section, SECTION_ANCHORS), or at the top when its picks folded into a guide with one list.
  const into = MERGED_INTO[to];
  if (into) return GUIDES.some((g) => g.slug === into.parent) ? (SECTION_ANCHORS[to] ? `${into.parent}#${SECTION_ANCHORS[to]}` : into.parent) : null;
  return GUIDES.some((g) => g.slug === to) ? to : null;
};
/** Every old slug the merges (1120) and the folded store pages retire: each answers a 301 (api/share.ts). */
// Owner 11-21: so does every guide retired by the live list (src/content/giftGuideLive.mjs), the removed guides and every
// store page: each opens the landing page.
export const RETIRED_SLUGS = (): string[] => [...new Set([...Object.keys(ENDED_PAGES_1129), ...Object.keys(RELATION_PAGES), ...Object.keys(MERGED_INTO).filter((s) => !RELATION_PAGES[s]), ...Object.keys(OLD_PEOPLE_SLUGS), ...GUIDE_INDEX.filter((g) => isFoldedStore(g.slug)).map((g) => g.slug),
  ...[...GUIDE_INDEX.map((g) => g.slug), ...REMOVED_GUIDES, ...Object.keys(RESEARCHED_STORES)].filter((s) => !isLiveGuide(s) && !RELATION_PAGES[s])])];
const parentOf = new Map(Object.entries(HUBS).flatMap(([hub, groups]) => groups.flatMap((x) => x.slugs.map((c) => [c, hub] as const))));


/** Every guide with content that no group shows (a test keeps this empty: nothing is dropped silently). */
export const unplacedGuides = () =>
  DRAFTS.filter((d) => filled(d.slug) && (d.picks.length > 0 || d.links.length > 0 || HAS_CHUNK.has(d.slug)) && !GUIDES.some((g) => g.slug === d.slug)).map((d) => d.slug);
/**
 * The cover files shipped in public/gift-guides/covers, one per guide that has one: the owner's index and the
 * researched store pages (design review M2), listed by scripts/gift-guide-photo-covers.py as it draws them.
 */
const hasCover = new Set(COVER_SLUGS);
/** The folder in public/ the covers are served from (static files, not an app route). */
const COVER_DIR = `${"/gift-guides"}/covers`;
/**
 * A cover's URL with its content hash (owner 2026-11-21: "the colors on the cover need to match the color when you click
 * into the guide"): a redrawn cover gets a new URL, so no browser or service worker keeps the old art.
 * src/lib/giftGuideCoverVersions.mjs is generated by scripts/gift-guide-cover-versions.mjs.
 */
const coverUrl = (slug: string) => `${COVER_DIR}/${slug}.webp${COVER_VERSIONS[slug] ? `?v=${COVER_VERSIONS[slug]}` : ""}`;

/**
 * Whether a guide holds anything (lead 2026-11-18, live: 384 of 469 guides opened "Picks coming soon"): its picks
 * (static, or a researched chunk), its collection links, or a child guide that holds something. A guide that holds
 * nothing is left out of every row, the search and the menu; its own link still opens, pointing to related guides.
 */
const holdsMemo = new Map<string, boolean>();
const holds = (slug: string): boolean => {
  if (holdsMemo.has(slug)) return holdsMemo.get(slug)!;
  const d = draftOf.get(slug);
  // Lead 11-19 (one guide per product): a guide whose chunk holds fewer than GUIDE_MIN_PICKS picks is hidden like an
  // empty one (no row, search or menu; its link opens "Picks coming soon" with related guides).
  const own = Boolean(d && (HAS_CHUNK.has(slug) ? (slug.startsWith("store-") ? (CHUNK_PICK_COUNTS[slug] ?? 0) + (APPEND_CHUNK.has(slug) ? d.picks.length : 0) > 0 : false) || (CHUNK_PICK_COUNTS[slug] ?? 0) + (APPEND_CHUNK.has(slug) ? d.picks.length : 0) >= GUIDE_MIN_PICKS : d.picks.length > 0 || d.links.length > 0));
  const v = own || (HUBS[slug] ?? []).some((x) => x.slugs.some((c) => filled(c) && holds(c)));
  holdsMemo.set(slug, v);
  return v;
};

/** The fewest picks a (non-store) guide needs to show in rows, search and the menu (lead 11-19). */
export const GUIDE_MIN_PICKS = 1;
/** The fewest picks a store page needs to be a tile in the By store row, the menu, search and the sitemap (lead 2026-11-18; 4 -> 6 lead 11-19, 1530 train: under 6 is not linked until filled); its link still opens. */
export const STORE_ROW_MIN_PICKS = 6;
/** A guide's pick count without loading its chunk (static picks, plus its chunk's count). */
const pickCount = (slug: string) => {
  const d = draftOf.get(slug)!;
  return HAS_CHUNK.has(slug) ? (APPEND_CHUNK.has(slug) ? d.picks.length : 0) + (CHUNK_PICK_COUNTS[slug] ?? 0) : d.picks.length;
};

const build = (slug: string, group: string, tint: GuideTint, listed?: { title: string; lead: string; age?: string }): CatalogGuide => {
  const d = draftOf.get(slug)!;
  const children = HUBS[slug]?.map((x) => ({ label: x.label, slugs: x.slugs.filter((c) => filled(c) && holds(c)) })).filter((x) => x.slugs.length > 0);
  const g: CatalogGuide = {
    ...d,
    title: listed?.title ?? d.title,
    lead: listed?.lead ?? d.lead,
    ...(listed?.age ? { age: listed.age } : {}),
    row: rowId(group),
    tint,
    cover: hasCover.has(slug) ? coverUrl(slug) : undefined,
    parent: parentOf.get(slug),
    ...(children?.length ? { children } : {}),
    ...(holds(slug) ? {} : { empty: true as const }),
    ...(group === "By store" && holds(slug) && pickCount(slug) < STORE_ROW_MIN_PICKS ? { thin: true as const } : {}),
  };
  if (HAS_CHUNK.has(slug)) {
    // Read from the guide's chunk once it is in (loadGuidePicks); until then the static picks (APPEND_CHUNK) or none.
    const base = APPEND_CHUNK.has(slug) ? d.picks : [];
    Object.defineProperty(g, "picks", { enumerable: true, get: () => {
      const c = loaded.get(slug);
      if (!c) return base;
      if (!APPEND_CHUNK.has(slug)) return c.picks;
      // The Amazon page's static picks open its first section, "Louisiana Helpr Picks" (design audit 11-18 #3).
      // First occurrence wins whole (uniqueByHref keeps a key's first place but its LAST value, which mixed sections).
      if (slug === "store-amazon") {
        const hrefs = new Set<string>();
        const names = new Set<string>();
        // The import's 15 best lead; the page keeps AMAZON_PAGE_MAX in all (lead 11-19, 1530 train).
        return [...c.picks, ...base.map((p) => ({ ...p, section: c.picks[0]?.section }))].filter((p) => {
          if (hrefs.has(p.href) || names.has(p.name)) return false;
          hrefs.add(p.href);
          names.add(p.name);
          return true;
        }).slice(0, AMAZON_PAGE_MAX);
      }
      return uniqueByName([...base, ...c.picks]);
    } });
    Object.defineProperty(g, "deals", { enumerable: true, get: () => loaded.get(slug)?.deals });
  }
  return g;
};

export const GUIDES: CatalogGuide[] = ROWS.flatMap((r) => [
  ...GUIDE_INDEX.filter((g) => g.group === r.label && filled(g.slug)).map((g) => build(g.slug, g.group, g.tint, g)),
]);

/**
 * No relationship page is built (owner 11-21, polish audit 11-22 #1): /gift-guides/mom, /wife, /dad ... copied Her and Him,
 * so each answers a permanent redirect to its guide (newSlugFor, api/share.ts).
 */

/**
 * The guides a group's row and menu list, in order (owner 2026-11-18, "covers in two taps"): top-level guides only.
 * Follow-up 1120 (owner 11-20 ~1:10 AM): Kids is ONE guide by age (Girls, Boys and Gender-Neutral are its sections), so
 * it is listed itself. A guide that holds nothing is not listed.
 */
export const guidesIn = (row: GuideRow) => GUIDES.filter((g) => !g.empty && !g.thin && g.row === row && !g.parent && !g.view);


/**
 * The guides an empty guide's page points to (lead 2026-11-18): its siblings under the same hub, else its row, that
 * hold something, up to six.
 */
export const relatedGuides = (g: CatalogGuide): CatalogGuide[] => {
  const ok = (x: CatalogGuide) => !x.empty && x.slug !== g.slug && !x.children;
  const siblings = g.parent ? GUIDES.filter((x) => ok(x) && x.parent === g.parent) : [];
  return (siblings.length ? siblings : GUIDES.filter((x) => ok(x) && x.row === g.row)).slice(0, 6);
};

/** The Kids hub: its page shows Girls, Boys and Gender-Neutral; the rows and menu show those three in its place. */
export const KIDS_HUB = "kids";


/** A hub's child guides, flat, in order. */
export const childrenOf = (g: CatalogGuide) => (g.children ?? []).flatMap((x) => x.slugs).map((c) => guideBySlug(c)!).filter(Boolean);

export const guideBySlug = (slug: string | undefined) => GUIDES.find((g) => g.slug === slug);

/**
 * Words a shopper types that a guide's title lacks (design audit r2 #11 and r1 #26: "lsu", "saints", "boots" and
 * "nurse" found nothing useful). Search-only: never shown.
 */
export const SEARCH_KEYWORDS: Record<string, string> = {
  "purple-and-gold-lover": "lsu tigers geaux", "game-day": "saints lsu tigers tailgate football",
  // 1120: the Muck, XTRATUF and Durango store pages folded into the guides; their boots sit on these pages now.
  "store-tractor-supply": "boots", hunters: "boots", farmers: "boots",
  rns: "nurse nurses", lpns: "nurse nurses", healthcare: "nurse nurses", "healthcare-workers": "nurse nurses",
};

/** Folds case and accents ("Caf\u00e9" -> "cafe"). */
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** A query's words: folded, punctuation dropped (a "$" and an apostrophe kept), split on spaces and hyphens. */
const queryWords = (query: string) => fold(query).replace(/[^a-z0-9$' ]+/g, " ").split(/\s+/).filter(Boolean);


/** The kids age bands, by the guides' own slug tail ("girls-little-kids"), with the ages each covers (GUIDE_INDEX `age`). */
export const KID_AGE_BANDS = [
  { tail: "babies", label: "Babies", ages: "0–1", from: 0, to: 1 },
  { tail: "toddlers", label: "Toddlers", ages: "1–3", from: 2, to: 3 },
  { tail: "little-kids", label: "Little kids", ages: "4–7", from: 4, to: 7 },
  { tail: "big-kids", label: "Big kids", ages: "8–12", from: 8, to: 12 },
  { tail: "teens", label: "Teens", ages: "13+", from: 13, to: 17 },
] as const;
type AgeTail = (typeof KID_AGE_BANDS)[number]["tail"];

/** The kids hubs whose age guides are "<hub>-<tail>". */
export const KID_AGE_HUBS = ["girls", "boys", "gender-neutral"] as const;

/**
 * Words a shopper types that point to guides by meaning, not by title (holistic review 11-18 H5: "fishing" found only a
 * store; "cheap" and "christmas" found nothing). Each entry: whole words (folded) and the guides they open, in order.
 * Search-only: never shown.
 */
// Holiday audit 1121: only Her, Him and Kids (and their relationship pages) are live, so every target here is one of
// them; the retired guides' slugs (fishermen, hunters, under-25, stocking-stuffers, grandma ...) found nothing and the
// search said "No guides match" for "hunting", "cheap" or "grandma". Guard: src/test/giftGuideHolidayPolish1121.test.tsx.
export const SEARCH_SYNONYMS: { words: string[]; slugs: string[] }[] = [
  { words: ["fishing", "fish", "fishes", "fisherman", "fishermen", "angler", "anglers", "boat", "boating", "boats"], slugs: ["him"] },
  { words: ["hunting", "hunt", "hunter", "deer", "duck"], slugs: ["him"] },
  { words: ["cheap", "cheaper", "budget", "inexpensive", "affordable"], slugs: ["her", "him", "kids"] },
  { words: ["christmas", "xmas", "stocking", "stockings", "stuffer", "stuffers"], slugs: ["her", "him", "kids"] },
  // Owner 11-21: the relationship pages (Mom, Wife ...) are retired into Her and Him, so a person word opens its guide.
  { words: ["husband", "hubby", "boyfriend", "dad", "daddy", "father", "papa", "grandpa", "grandfather", "pawpaw", "brother", "uncle"], slugs: ["him"] },
  { words: ["wife", "girlfriend", "mom", "mother", "mama", "mommy", "grandma", "grandmother", "granny", "nana", "mimi", "mawmaw", "sister", "aunt"], slugs: ["her"] },
  { words: ["niece", "nephew", "daughter", "son", "child", "children", "toddler", "baby", "girl", "boy"], slugs: ["kids"] },
  // Holiday audit 1121 #7: "nurse" still said "No guides match" (its keywords sat on the retired Healthcare guides).
  { words: ["nurse", "nurses", "rn", "rns", "lpn", "lpns"], slugs: ["her", "him"] },
];

/** Words naming a kid's sex, and the hub they point to. */
const GIRL_WORDS = new Set(["girl", "girls", "niece", "nieces", "daughter", "daughters", "granddaughter", "granddaughters"]);
const BOY_WORDS = new Set(["boy", "boys", "nephew", "nephews", "son", "sons", "grandson", "grandsons"]);
/** Words naming an age band outright. */
const BAND_WORDS: Record<string, AgeTail[]> = {
  baby: ["babies"], babies: ["babies"], infant: ["babies"], newborn: ["babies"],
  toddler: ["toddlers"], toddlers: ["toddlers"],
  tween: ["big-kids", "teens"], tweens: ["big-kids", "teens"], preteen: ["big-kids", "teens"],
  teen: ["teens"], teens: ["teens"], teenager: ["teens"], teenagers: ["teens"],
};
/** Words that only say "an age" ("4 year old", "age 4", "4yo"): used up with the number. */
const AGE_WORDS = new Set(["year", "years", "yr", "yrs", "old", "yo", "age", "ages", "month", "months", "kid", "kids", "child"]);
const BUDGET_WORDS = new Set(["under", "below", "less", "than", "max", "dollars", "dollar", "bucks"]);

/**
 * The guides a query's meaning points to, and the words it used up (holistic review 11-18 H5): a budget ("under $25"),
 * an age ("4 year old niece" -> Little kids for girls, then Niece), an age word (toddler, tween) and SEARCH_SYNONYMS.
 */
export const searchIntent = (words: string[]): { slugs: string[]; used: Set<string> } => {
  const used = new Set<string>();
  const slugs: string[] = [];
  const add = (s0: string) => {
    // 1120: a guide merged into another as a section is found as its parent guide.
    // A relationship page (Mom, Wife ...) is retired (owner 11-21): it is found as the guide it was a view of.
    const s1 = OLD_PEOPLE_SLUGS[s0] ?? s0;
    const s = RELATION_PAGES[s1] ? RELATION_PAGES[s1].guide : MERGED_INTO[s1]?.parent ?? s1;
    const g = guideBySlug(s);
    if (g && !g.empty && !slugs.includes(s)) slugs.push(s);
  };
  // A budget: "$25", "under 25", "25 dollars" -> the nearest Under $X guide at or above it.
  // Follow-up 1120: the Under $X guides are sections of Gifts by Budget (and Splurge) now; add() opens their guide.
  const budgets = [...new Set(OWNER_INDEX.flatMap((g) => /^under-(\d+)$/.exec(g.slug)?.[1] ?? []).map(Number))].sort((a, b) => a - b);
  const budgetSlugs: string[] = [];
  words.forEach((w, i) => {
    const n = /^\$?(\d+)$/.exec(w)?.[1];
    if (n === undefined) return;
    const isMoney = w.startsWith("$") || ["under", "below", "less", "than", "max"].includes(words[i - 1] ?? "") || ["dollars", "dollar", "bucks"].includes(words[i + 1] ?? "");
    if (!isMoney) return;
    const at = budgets.find((b) => b >= Number(n)) ?? budgets[budgets.length - 1];
    if (at !== undefined) budgetSlugs.push(`under-${at}`);
    // Holiday audit 1121: the Under $X guides are retired; every live list is priced and sorted low to high, so a
    // budget opens Her, Him and Kids (add() keeps only live guides, so a retired Under $X adds nothing).
    budgetSlugs.push("her", "him", "kids");
    used.add(w);
    for (const x of words) if (BUDGET_WORDS.has(x)) used.add(x);
  });
  // An age: a number beside an age word ("4 year old", "age 4", "4yo"), or a band word ("toddler", "tween").
  const hubs: readonly string[] = words.some((w) => GIRL_WORDS.has(w)) ? ["girls"] : words.some((w) => BOY_WORDS.has(w)) ? ["boys"] : KID_AGE_HUBS;
  const tails: AgeTail[] = [];
  words.forEach((w, i) => {
    const m = /^(\d{1,2})(yo|yrs?|y)?$/.exec(w);
    if (m && !used.has(w) && (m[2] || AGE_WORDS.has(words[i + 1] ?? "") || AGE_WORDS.has(words[i - 1] ?? ""))) {
      const age = words[i + 1] === "month" || words[i + 1] === "months" ? 0 : Number(m[1]);
      const band = KID_AGE_BANDS.find((b) => age >= b.from && age <= b.to);
      if (band) tails.push(band.tail);
      used.add(w);
    }
    if (BAND_WORDS[w]) {
      tails.push(...BAND_WORDS[w]);
      used.add(w);
    }
  });
  if (tails.length) {
    for (const w of words) if (AGE_WORDS.has(w) || GIRL_WORDS.has(w) || BOY_WORDS.has(w)) used.add(w);
    for (const t of tails) for (const h of hubs) add(`${h}-${t}`);
    // Holiday audit 1121: the age guides are retired; a kid's age opens the Kids list.
    add("kids");
    // A niece or nephew asked by age keeps their own guide after the age guides.
    if (words.some((w) => w.startsWith("niece"))) add("niece");
    if (words.some((w) => w.startsWith("nephew"))) add("nephew");
  }
  // The budget after the age (a 4-year-old under $25: the age guide first, then Under $25).
  budgetSlugs.forEach(add);
  for (const syn of SEARCH_SYNONYMS) {
    if (!words.some((w) => syn.words.includes(w) && !used.has(w))) continue;
    syn.slugs.forEach(add);
    // A synonym word that no guide title holds is used up, so it does not empty the title match below.
    for (const w of words) {
      if (syn.words.includes(w) && !GUIDES.some((g) => !g.empty && fold(`${g.title} ${SEARCH_KEYWORDS[g.slug] ?? ""}`).includes(w))) used.add(w);
    }
  }
  return { slugs, used };
};

/**
 * The search over every guide (owner 2026-11-18; holistic review 11-18 H5): filler words dropped; then the guides the
 * query's meaning points to (searchIntent); and every guide whose title, lead or keywords hold each remaining word, or
 * whose group's name holds it as a WHOLE word (so "mom" no longer matches "Life moments"), case- and accent-blind,
 * title matches first (design audit r2 #11). Empty words match nothing.
 */
export const searchGuides = (query: string): CatalogGuide[] => {
  const all = queryWords(query);
  const meaningful = all.filter((w) => !SEARCH_FILLER.has(w));
  const words = meaningful.length ? meaningful : all;
  if (words.length === 0) return [];
  const intent = searchIntent(words);
  const rest = words.filter((w) => !intent.used.has(w));
  const label = new Map(ROWS.map((r) => [r.row, fold(r.label).split(/[^a-z0-9]+/)] as const));
  const q = rest.join(" ");
  // Title matches first (exact, then starting with the words, then containing them), the list's order kept inside each.
  // A guide whose search keywords name the query as a whole word ranks with an exact title (gg-r3 UX audit #13: "nurse"
  // led with Nurse Practitioners; Healthcare, the nurses' hub, now leads, its RNs and LPNs after it in list order).
  const rank = (g: CatalogGuide) => {
    const t = fold(g.title);
    const keyword = q !== "" && (SEARCH_KEYWORDS[g.slug] ?? "").split(" ").includes(q);
    return t === q || keyword ? 0 : t.startsWith(q) ? 1 : rest.every((w) => t.includes(w)) ? 2 : 3;
  };
  const byWords = rest.length === 0 ? [] : GUIDES.filter((g) => {
    // A store page under STORE_ROW_MIN_PICKS (thin) is no search result either (lead 11-19); its link still opens.
    if (g.empty || g.thin) return false;
    const hay = fold(`${g.title} ${g.lead} ${SEARCH_KEYWORDS[g.slug] ?? ""} ${sectionWords(g.slug)}`);
    return rest.every((w) => hasWordStart(hay, w) || (label.get(g.row) ?? []).includes(w));
  }).map((g, i) => [g, i] as const).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([g]) => g);
  // A title that is the query itself ("mom", "tractor supply") leads; otherwise the meaning's guides lead.
  const meant = intent.slugs.map((s) => guideBySlug(s)!);
  const merged = byWords.length > 0 && rank(byWords[0]) <= 1 ? [...byWords, ...meant] : [...meant, ...byWords];
  return [...new Map(merged.map((g) => [g.slug, g] as const)).values()];
};

/**
 * Whether folded text holds `w` at the start of a word (holiday audit 1121: "her" matched Brot-her, Mot-her-in-Law
 * and "In Him" gifts; "teen" matched "Steens Mountain"). A query word of 5+ letters may still sit inside a word
 * ("pods" in "airpods" is 4, so no; "airpod" in "airpods" starts it anyway).
 */
export const hasWordStart = (hay: string, w: string): boolean => {
  if (w.length >= 5) return hay.includes(w);
  return hay.split(/[^a-z0-9]+/).some((x) => x.startsWith(w));
};

/**
 * A merged guide's searchable words (1120): each folded section's title and search keywords ("RNs nurse nursing" on
 * Healthcare Workers), so a shopper typing an old guide's name still finds the guide that holds it.
 */
const sectionWordsMemo = new Map<string, string>();
export const sectionWords = (slug: string): string => {
  if (!sectionWordsMemo.has(slug)) {
    const kids = Object.entries(MERGED_INTO).filter(([, v]) => v.parent === slug).map(([s]) => s);
    sectionWordsMemo.set(slug, kids.map((s) => `${OWNER_INDEX.find((g) => g.slug === s)?.title ?? ""} ${SEARCH_KEYWORDS[s] ?? ""}`).join(" "));
  }
  return sectionWordsMemo.get(slug)!;
};

/**
 * The gift guides' own pages that are not catalog guides (holiday audit 1121: "deals", "black friday", "cyber monday",
 * "small business", "shop small" and "codes" all said "No guides match"): each live deals day and Shop Small, with the
 * words a shopper types for them. A page shows when every meaningful query word starts one of its words.
 */
const SEARCH_PAGES: { to: string; title: string; tint: "red" | "green"; words: string; live: () => boolean }[] = [
  { to: "/gift-guides/black-friday", title: "Black Friday deals", tint: "red", words: "black friday deals deal sales sale codes code coupons coupon discount", live: () => isLiveGuide("black-friday") },
  { to: "/gift-guides/cyber-monday", get title() { return guideSeasonOver() ? "Deals" : "Holiday deals"; }, tint: "red", words: "holiday christmas cyber monday week deals deal sales sale codes code coupons coupon discount", live: () => isLiveGuide("cyber-monday") },
  { to: "/gift-guides/small-business-saturday", title: "Small Business Saturday", tint: "green", words: "small business saturday shop small local business businesses louisiana sponsors", live: () => isLiveGuide("small-business-saturday") },
];
export const searchPages = (query: string): { to: string; title: string; tint: "red" | "green" }[] => {
  const all = queryWords(query).filter((w) => !SEARCH_FILLER.has(w));
  if (all.length === 0) return [];
  return SEARCH_PAGES.filter((p) => p.live() && all.every((w) => hasWordStart(fold(`${p.title} ${p.words}`), w))).map(({ to, title, tint }) => ({ to, title, tint }));
};

/** One item row of the search index (scripts/gift-guide-search-index.mjs): its name and the guide it sits in. */
/** One item search row: its name and guide, plus its checked price and the day it was checked when it has one (#7). */
export type SearchItem = [name: string, guide: string, price?: number | null, priceAt?: string | null, image?: string];
let itemIndex: Promise<SearchItem[]> | null = null;
/** The item index, fetched once on the first keystroke (its own lazy chunk: nothing on the landing's first paint). */
// Holiday audit 1121: a failed fetch is forgotten, so the next keystroke tries again (it was cached for the whole visit,
// and product search stayed dead after the connection came back).
export const loadSearchItems = () =>
  (itemIndex ??= import("@/content/giftGuideSearchIndex.json").then(
    (m) => m.default as SearchItem[],
    (e: unknown) => {
      itemIndex = null;
      throw e;
    },
  ));

/**
 * The dollar budget a query names ("under $25", "$40", "25 dollars", "less than 50"), or null. A bare number is no
 * budget ("4 year old" is an age), as in searchIntent.
 */
export const queryBudget = (words: string[]): number | null => {
  for (let i = 0; i < words.length; i++) {
    const n = /^\$?(\d+)$/.exec(words[i])?.[1];
    if (n === undefined) continue;
    const isMoney = words[i].startsWith("$") || ["under", "below", "less", "than", "max"].includes(words[i - 1] ?? "") || ["dollars", "dollar", "bucks"].includes(words[i + 1] ?? "");
    if (isMoney && Number(n) > 0) return Number(n);
  }
  return null;
};

const searchToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());

/** The whole dollars an item search row shows ("~$24", the card's own rule, rounded), or null (#7). */
export const searchItemDollars = ([, , price, priceAt]: SearchItem, today: string = searchToday()): number | null =>
  price && priceAt && pickPriceShown(price, priceAt, today) ? shownDollars(price) : null;

/** What that row reads: "~$24", or "~$24 on Nov 24" when the price is not current, as the card does. */
export const searchItemPrice = (item: SearchItem, today: string = searchToday()): string | null => {
  const dollars = searchItemDollars(item, today);
  const [, , price, priceAt] = item;
  if (dollars === null || !priceAt) return null;
  return pickPriceCurrent(price, priceAt, today) ? giftGuides.priceApprox(dollars) : `${giftGuides.priceApprox(dollars)} ${giftGuides.priceOnDay(priceAt, today)}`;
};

/**
 * Audit 11-30 High #10: on a guide page the search ranks THAT guide's gifts first (Her "socks" led with Bluey socks;
 * Monster Jam "truck" showed no Monster Jam truck under the old 6-row cap). The index names one guide per gift (the
 * first that lists it), so a gift counts as this guide's when the index says so OR the guide's own list holds its
 * name. Order inside each group is searchItems' own. `here` rows carry the current guide as theirs, so the row says
 * "In Her" and its link opens it on this page.
 */
export const splitItemsByGuide = (hits: SearchItem[], current: string | undefined, names: readonly string[]): { here: SearchItem[]; elsewhere: SearchItem[] } => {
  if (!current) return { here: [], elsewhere: hits };
  const own = new Set(names.map((n) => fold(n.trim().replace(/\s+/g, " "))));
  const here: SearchItem[] = [];
  const elsewhere: SearchItem[] = [];
  for (const h of hits) {
    if (h[1] === current || own.has(fold(h[0]))) here.push(h[1] === current ? h : ([h[0], current, ...h.slice(2)] as SearchItem));
    else elsewhere.push(h);
  }
  return { here, elsewhere };
};

/** Gift rows the search lists before "See all N" (audit 11-30 #10: it capped at 6 with a count that said more). */
export const SEARCH_ITEM_ROWS = 20;

/**
 * The items whose name holds every meaningful word of the query (holistic review 11-18 H5: "airpods" found nothing),
 * names starting with the first word first, at most `max`. Filler words are dropped as in searchGuides.
 * Holiday audit 1121 #7: a budget ("under $25", "cheap ... under 40") keeps only the items whose shown price is at or
 * under it, cheapest first; with no other word it lists the cheapest gifts under it. An item with no price showing
 * today (none checked) is never listed under a budget.
 */
export const searchItems = (items: SearchItem[], query: string, max = 6, today: string = searchToday()): SearchItem[] => {
  const all = queryWords(query).filter((w) => !SEARCH_FILLER.has(w));
  const budget = queryBudget(all);
  const words = all.filter((w) => w.length > 1 && (budget === null || (!BUDGET_WORDS.has(w) && !/^\$?\d+$/.test(w))));
  if (words.length === 0 && budget === null) return [];
  const hits = items.filter(([name, , price, priceAt]) => {
    if (budget !== null && !(pickPriceShown(price, priceAt, today) && (price as number) <= budget)) return false;
    const n = fold(name);
    return words.every((w) => hasWordStart(n, w));
  });
  const starts = (n: string) => (words.length && fold(n).startsWith(words[0]) ? 0 : 1);
  const cost = (h: SearchItem) => (budget === null ? 0 : (h[2] as number));
  return hits.map((h, i) => [h, i] as const).sort(([a, i], [b, j]) => starts(a[0]) - starts(b[0]) || cost(a) - cost(b) || i - j).slice(0, max).map(([h]) => h);
};
