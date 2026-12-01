/**
 * OWNER 11-24 (Tue Nov 24, 2026, ~1:10-2:35 AM CT): higher-commission switches, her Macy's adds and the Black Friday
 * steals she ticked (scripts/giftGuideSteals1124.mjs), For Her / For Him / For Kids. Guard: src/test/giftGuideOwner1124.test.ts.
 *
 * SWITCHES. She approved all 16 rows (2026-11-24) of the Desktop review page "Louisiana Helpr Tracker/reviews/later-switches-1124.html"
 * and set two standing rules: "[if we have a] higher commission no need to ask", and compare the SAME item across stores
 * on every factor (in stock, the shopper's price, our rate, our $ per sale = price x rate; a store that is clearly pricier
 * loses unless it pays about 2x per sale with a gap under ~15%). Each row below moves one pick to the best-paying link for
 * the same item, with the rate the network showed when the link was made (her ShopMy and Later accounts, 11-24 1:12-1:35
 * AM) and the price read on the store's own page then. Keyed by the pick's OLD link; the builders pass their rows
 * through rateSwitch1124, so the old row stays readable beside its history and this is the one place that says what
 * moved. A switched pick takes the new link, store, commission, price and check day; an ex-Amazon pick also takes the
 * store's own photo (Amazon's photo is allowed only on an Amazon link), cut out (CUTOUTS_1124). Line, type and
 * relationship tags stay; the name changes only where the store sells a newer version under its own name.
 * Measured and NOT switched (the comparison is in the Desktop tracker, commissions.js, what-changed 11-24):
 *   - Step2 Rain Showers water table, Tamagotchi Paradise (Kids) and BISSELL Little Green Mini (Her), all ShopMy Target 4%:
 *     Later's Target rate is by category (Toys 2.8%, Home & Outdoor 4.9%, Health & Beauty 3.5%, base 1.4%; its "up to
 *     7%" is Target's HeyDay brand only), so the toys earn less there, and the vacuum's category is not shown;
 *     bissell.com on ShopMy pays 4% too.
 *   - Anker Nano Power Bank (Her, Him; Amazon 4%): anker.com sells it only in a bundle with a charger.
 *   - Sol de Janeiro Cheirosa Sol & Go mist set (Her; Amazon 10%): not on soldejaneiro.com or Ulta.
 */

import { HER_OWNER_1125_ROWS, HER_OWNER_1126_ROWS, HER_STEALS_1124_ROWS, HIM_OWNER_1126_ROWS, HIM_STEALS_1124_ROWS, KIDS_OWNER_1126_ROWS, KIDS_STEALS_1124_ROWS, PRICE_AT_1126, STEALS_CUTOUTS_1124, HER_TRENDING_1126_ROWS, KIDS_TRENDING_1126_ROWS, TRENDING_CUTOUTS_1126 } from "./giftGuideSteals1124.mjs";

/** The Louisiana day these prices were read on the stores' own pages. */
export const OWNER_1124_PRICE_AT = "2026-11-24";

const shopmy = (pin) => `https://go.shopmy.us/${pin}`;
const amz = (asin) => `https://www.amazon.com/dp/${asin}?tag=louisianahelpr-20`;

/**
 * old link -> the new link and what changes with it. `was` and `now` are for people (network, rate and price before and
 * after); the builders read only href, store, commission, price, image, name and a code (with its last day).
 * @type {Record<string, { href: string, store: string, commission: number, price: number, image?: string, name?: string, code?: string, codeEnds?: string, was: string, now: string }>}
 */
export const RATE_SWITCHES_1124 = {
  // For Her.
  [amz("B0GGTPW6Q9")]: {
    href: shopmy("p-110118023"), store: "store-ulta-beauty", commission: 13, price: 119.99, image: "https://media.ulta.com/i/ulta/2656433",
    was: "Amazon 3% ($119.99, Carbon)", now: "Ulta via ShopMy 13% ($119.99, Purple; Ulta sells Pink and Purple, no Carbon; Later sharkninja.com Carbon 8.4%)",
  },
  [shopmy("p-107555566")]: {
    href: shopmy("p-110117910"), store: "store-ulta-beauty", commission: 13, price: 149.99,
    was: "sharkninja.com via ShopMy 8% ($149.99, Pink Sparkle)", now: "Ulta via ShopMy 13% ($149.99, Pink; Later sharkninja.com 8.4%)",
  },
  [amz("B0D858S2H5")]: {
    href: shopmy("p-110117645"), store: "store-stanley", commission: 18, price: 22.5, image: "https://cdn.shopify.com/s/files/1/0375/3269/6635/files/Web_PNG_Square-The_Adventure_To-Go_Food_Jar_18OZ_-_Frost_-_Front.png",
    was: "Amazon 4.5% ($22.50)", now: "stanley1913.com via ShopMy 18% ($22.50, Frost 18 oz, in stock; Later 14%)",
  },
  [amz("B0CMJZVT5P")]: {
    href: shopmy("p-110118320"), store: "store-ulta-beauty", commission: 13, price: 9, image: "https://media.ulta.com/i/ulta/2615650",
    was: "Amazon 3% ($9, Honey Talks)", now: "Ulta via ShopMy 13% ($9, Honey Talks; Later elfcosmetics.com 10.5%)",
  },
  [amz("B0CB23NZGT")]: {
    href: "https://mavely.app.link/TptnXLe0j8b", store: "store-elf", commission: 10.5, price: 6, image: "https://cdn.shopify.com/s/files/1/0661/2251/4520/files/83475_OpenA_0553_R.png",
    was: "Amazon 3% ($4.78)", now: "elfcosmetics.com via Later 10.5% ($6, Brown Sugar; not at Ulta). $1.22 more for the shopper, inside the ~$5 band for cheap items; $0.63 a sale vs $0.14",
  },
  [amz("B01EXQ582Q")]: {
    href: shopmy("p-110117734"), store: "store-sol-de-janeiro", commission: 16, price: 18, image: "https://cdn.shopify.com/s/files/1/2826/2250/files/01_SDJ_PPage_DTC_BB_BC_75ML_OVERHEAD_RGB_1452X1452_7c2cc7d8-2ea3-4724-b7b5-f0120fb14919.jpg",
    was: "Amazon 10% ($18)", now: "soldejaneiro.com via ShopMy 16% ($18, 75 ml; Later 10.5%)",
  },
  // For Him.
  // Lead 11-24 ~3:55 AM (owner rule, no ask): her accepted Clinique campaign on Amazon Creator Connections pays 30% (aff-sweep
  // 11-24 3:30 AM) against ShopMy clinique.com 21%; Amazon's price is the same (both read on amazon.com ~4:00 AM, in stock).
  // The clinique.com photo's cutout stays (same product); an Amazon row shows its image as given, so it names the cutout.
  [shopmy("p-108625882")]: {
    href: amz("B00IPWN1LK"), store: "store-amazon", commission: 30, price: 29.4, image: "https://www.louisianahelpr.com/gift-guides/cutouts/clinique-for-men-oil-free-moisturizer-0b9a93.webp",
    was: "clinique.com via ShopMy 21% ($29.40)", now: "Amazon Creator Connections Clinique campaign 30% ($29.40, 3.4 oz, in stock; $8.82 a sale vs $6.17)",
  },
  [shopmy("p-108625877")]: {
    href: amz("B00P4WVQNE"), store: "store-amazon", commission: 30, price: 23.1, image: "https://www.louisianahelpr.com/gift-guides/cutouts/clinique-for-men-post-shave-soother-3ebdc1.webp",
    was: "clinique.com via ShopMy 21% ($23.10)", now: "Amazon Creator Connections Clinique campaign 30% ($23.10, 2.5 oz, in stock; $6.93 a sale vs $4.85)",
  },
  [amz("B0H51ZX6SB")]: {
    href: "https://walmrt.us/4zZkihX", store: "store-walmart", commission: 9, price: 179, image: "https://i5.walmartimages.com/seo/GE-Profile-Opal-Mini-Nugget-Countertop-Ice-Maker-with-Descaler-36lb-Daily-Capacity-with-WIFI-Charcoal-Gray_d654d424-b612-4ab4-9b40-dd4601a73c1f.afe665b60cd90b79522d9dd708ee901a.jpeg",
    was: "Amazon 3% ($299, 11-22)", now: "Walmart Creator 9% ($179, was $279, Charcoal Gray; $120 less for the shopper and $16.11 a sale vs $8.97)",
  },
  [amz("B0FY9LPSCW")]: {
    href: "https://mavely.app.link/rBTVe27Zj8b", store: "store-columbia", commission: 8.4, price: 22.5, image: "https://media.columbia.com/i/columbia/2070981_126_f_tt",
    was: "Amazon 4% ($30, Ancient Fossil/Road Runner)", now: "columbia.com via Later 8.4% ($22.50, Sea Salt/Buffalo; columbia.com does not sell the Road Runner color; ShopMy 8%)",
  },
  [amz("B0076R6MN4")]: {
    href: "https://mavely.app.link/LP97ij8Zj8b", store: "store-columbia", commission: 8.4, price: 39, image: "https://media.columbia.com/i/columbia/1476671_011_f_om",
    name: "Columbia Men's Steens Mountain 2.0 Full Zip Fleece Jacket",
    was: "Amazon 4% (shown $34.50 from 11-21; $37.05 on amazon.com 11-24, Black/Grill)", now: "columbia.com via Later 8.4% ($39, the 2.0 version, Black/Grill; 5% above Amazon's $37.05, $3.28 a sale vs $1.48)",
  },
  // Owner 11-24 ~3:35 AM: Later signed in again; links made ~3:30 AM in her Later account, rate read on Later's BISSELL brand
  // page ("Up to 14%", base commission), prices read on bissell.com then (both in stock).
  [shopmy("p-109151385")]: {
    href: "https://mavely.app.link/SSVg1LN9j8b", store: "store-bissell", commission: 14, price: 79.99, image: "https://www.bissell.com/dw/image/v2/BDKV_PRD/on/demandware.static/-/Sites-master-catalog-bissell/default/dwc952753b/pwa-hi-res/Product-Images/4075/4075_Hero.png",
    name: "BISSELL Little Green Mini Portable Carpet Cleaner",
    was: "Target via ShopMy 4% ($79.99)", now: "bissell.com via Later 14% ($79.99, 4075, in stock; $11.20 a sale vs $3.20)",
  },
  [amz("B0DQLLPYGM")]: {
    href: "https://mavely.app.link/68WdqBM9j8b", store: "store-bissell", commission: 14, price: 189.99, image: "https://www.bissell.com/dw/image/v2/BDKV_PRD/on/demandware.static/-/Sites-master-catalog-bissell/default/dw0e2c398a/pwa-hi-res/Product-Images/4039/Breakout_All_P3152_4039_PowercleanFurFinder_RGB_1300x1300_transparent.png",
    was: "Amazon 3% ($184.89)", now: "bissell.com via Later 14% ($189.99, 4039, in stock; $5.10 more for the shopper, $26.60 a sale vs $5.55)",
  },
  // Lead 11-24 ~3:25 AM (owner rule, no ask): Walmart is cheaper or level AND pays more. Walmart Creator links made ~3:28 AM
  // (Black Friday elevated: home 9%, toys 6%); listings read ~3:22 AM, sold by Walmart, in stock.
  [amz("B0G4SR68GB")]: {
    href: "https://walmrt.us/4jpdmER", store: "store-walmart", commission: 6, price: 44.97, image: "https://i5.walmartimages.com/seo/Fisher-Price-Little-People-My-Mario-Adventure-Playset-Musical-Toddler-Toy-with-2-Figures_59d463a3-b5c1-4ee3-8fbd-4611ee792102.e64adef224c128646e70f33e498f1bb4.jpeg",
    was: "Amazon 3% ($44, 11-22)", now: "Walmart Creator 6% ($44.97, was $54.99; $2.70 a sale vs $1.32)",
  },
  // Owner 11-24 ~10:10 PM (via the lead): her Toniebox 2 Starter Set, Cloud Pink (Playtime Puppy, per Amazon's photo) went
  // to a dead Amazon page; "Find it at another store." Cloud Pink is sold nowhere we earn (read ~9:55-10:00 PM: tonies.com
  // $149.99 sold out; Walmart only Toniebox 1 from marketplace sellers; not at Target or Best Buy; Kohl's has Sky Blue and
  // Sunset Red only). She chose "Kohl's, Sky Blue or Sunset Red"; lead: Sunset Red. kohls.com prd-7838021 read ~10:10 PM:
  // Sunset Red $99.99 sale (reg. $149.99), pickup 2 in stock at Slidell, shipping "Not Available", so the line says pickup.
  // Later link made ~10:12 PM in her Later Creator dashboard (Create link, the Kohl's product URL with color=Sunset Red);
  // Kohl's via Later is 10.5% as on her other Kohl's picks. Kohl's photo, cut out.
  [amz("B0FJ2ZHPDY")]: {
    href: "https://mavely.app.link/iqXO1Sgtl8b", store: "store-kohls", commission: 10.5, price: 99.99, image: "https://media.kohlsimg.com/is/image/kohls/7838021_Sunset_Red",
    name: "tonies Playtime Puppy Toniebox 2 Starter Set, Sunset Red", line: "A screen-free story and music player. Kohl's store pickup only.",
    was: "Amazon 3% ($99.99, Cloud Pink; Amazon page dead 11-24)", now: "Kohl's via Later 10.5% ($99.99, reg. $149.99, Sunset Red; store pickup only; $10.50 a sale vs $3)",
  },
  [shopmy("p-107881822")]: {
    // Muck Boot's sitewide code rides on the card, as The Warming Store's code did before: TAKE25 (25% off) ended Nov 28;
    // since Nov 29 it is CYBER (20% off sitewide through Dec 6, src/content/giftGuideCodes.json; guides audit 12-01 B4).
    href: shopmy("p-110119003"), store: "store-muck-boot", commission: 16, price: 195, code: "CYBER", codeEnds: "2026-12-06", image: "https://cdn.shopify.com/s/files/1/0918/9123/7146/files/muck_men_arcticpro_acpoct_profile_32393.jpg",
    was: "The Warming Store via ShopMy 8% ($195)", now: "muckbootcompany.com via ShopMy 16% ($195, Mossy Oak Country DNA, 5 of 11 sizes in stock)",
  },
  // Lead 11-24 ~4:20 AM (owner rule, no ask): SCHEELS's Black Friday YETI sale (Later promotion "up to $100 off YETI", to Nov 30;
  // up to 30% off select colors only). Prices and colors read on scheels.com 11-24 ~4:43-4:47 AM (all "Shipped", free
  // shipping); the only sale color on these is Pace Purple. Later
  // links made ~4:48-4:51 AM in her Later account on the color's own scheels.com page; Scheels pays 7% on Later. Each is
  // about 30% cheaper for the shopper, so the cheaper store wins under the all-factors rule though $ per sale drops.
  // KEPT (the owner chose the color for a cover): Her's Camino 35 in Cape Taupe (her cover + top 10; Scheels has only Pace
  // Purple on sale at $112, Cape Taupe full price) and Him's camo Rambler 20 oz (his cover, "the camo yeti cup"; Scheels's
  // sale colors are Pace Purple $24.50 and Ridgeline $28, camo full price).
  [amz("B0F79VTVFQ")]: {
    href: "https://mavely.app.link/bZ5RqVnfk8b", store: "store-scheels", commission: 7, price: 59.5, image: "https://cdn.media.amplience.net/i/scheelspoc/88883061594",
    name: "YETI Daytrip 6L Lunch Bag, Pace Purple",
    was: "Amazon 3% ($85, Olive; $2.55 a sale)", now: "SCHEELS via Later 7% ($59.50, was $85, Pace Purple; cheaper AND $4.17 a sale; Tropical Pink $68)",
  },
  [shopmy("p-109001581")]: {
    href: "https://mavely.app.link/MYePdejfk8b", store: "store-scheels", commission: 7, price: 227.5, image: "https://cdn.media.amplience.net/i/scheelspoc/88883061560",
    was: "yeti.com via ShopMy 8% ($325, Olive/King Crab; $26 a sale)", now: "SCHEELS via Later 7% ($227.50, was $325, Pace Purple; $97.50 less for the shopper, $15.93 a sale)",
  },
  [shopmy("p-109004991")]: {
    href: "https://mavely.app.link/SGyD34lfk8b", store: "store-scheels", commission: 7, price: 175, image: "https://cdn.media.amplience.net/i/scheelspoc/88883061602",
    was: "Tractor Supply via ShopMy 8% ($270, Wetlands Camo; $21.60 a sale)", now: "SCHEELS via Later 7% ($175, was $250, Pace Purple; $95 less for the shopper, $12.25 a sale; Venom $200)",
  },
  [shopmy("p-109004058")]: {
    href: "https://mavely.app.link/3DJNEdpfk8b", store: "store-scheels", commission: 7, price: 38.5, image: "https://cdn.media.amplience.net/i/scheelspoc/88883061675",
    name: "YETI Sidekick Dry 3L Gear Case, Pace Purple",
    was: "yeti.com via ShopMy 8% ($55, Olive; $4.40 a sale)", now: "SCHEELS via Later 7% ($38.50, was $55, Pace Purple; $16.50 less for the shopper, $2.70 a sale)",
  },
};

/** A builder row after its 11-24 switch (unchanged when its link is not switched). */
export const rateSwitch1124 = (r) => {
  const s = RATE_SWITCHES_1124[r.href];
  if (!s) return r;
  const { was: _was, now: _now, price, ...rest } = s;
  return { ...r, ...rest, sortPrice: price, price, priceAt: OWNER_1124_PRICE_AT };
};

/**
 * HER MACY'S ADDS (owner ~2:05 and ~2:15 AM, screenshots from macys.com: "I want to add this monster truck air table. Robe,
 * shark and Clinique." / "These also."). Each is the exact Macy's product page, read 11-24 ~1:30 AM CT (Black Friday
 * prices; in stock), linked through her ShopMy at Macy's 16% (Later pays 14% there). Rows: [ShopMy pin, price, Macy's
 * photo, name, brand, store, type, commission %, line]. Store check: the robe is a Macy's exclusive; the Shark HV301 is
 * $99.99 here at 16% (Later sharkninja.com pays 8.4%); the Clinique trio is Macy's $21 at 16% (Ulta pays 13%).
 * The UGG set's $49.99 was a Macy's "TODAY ONLY" price (its timer showed 28 minutes left at ~1:31 AM CT); the daily
 * price check re-reads it.
 */
export const HER_MACYS_1124_ROWS = [
  ["110119763", 29.99, "https://slimages.macysassets.com/is/image/MCY/products/5/optimized/28618605_fpx.tif", "Hotel Collection Luxe Knit Robe, Ivory", "Hotel Collection", "store-macys", "robe", 16, "A plush knit robe from Macy's own hotel line."],
  ["110119787", 99.99, "https://slimages.macysassets.com/is/image/MCY/products/2/optimized/1783532_fpx.tif", "Shark Rocket Pet Corded Stick Vacuum, HV301", "Shark", "store-macys", "vacuum", 16, "A light stick vacuum that picks up pet hair fast."],
  // Macy's lists the set as a Pop Lip + Cheek Oil, an Almost Lipstick and a Quickliner for lips, all in Black Honey.
  ["110119843", 21, "https://slimages.macysassets.com/is/image/MCY/products/6/optimized/39005036_fpx.tif", "Clinique 3-Piece Black Honey Trio Gift Set", "Clinique", "store-macys", "makeup", 16, "Clinique's cult Black Honey shade in a lip trio."],
  ["110119860", 49.99, "https://slimages.macysassets.com/is/image/MCY/products/4/optimized/33262664_fpx.tif", "UGG Raegan 3-Piece Gift Set, Chestnut", "UGG", "store-macys", "gift-set", 16, "A cozy UGG throw, eye mask and case for travel."],
];

/** KIDS MACY'S ADDS (same screenshots and checks). Ages and girls/boys/everyone are in src/content/giftGuideKidsTags.json. */
export const KIDS_MACYS_1124_ROWS = [
  ["110119731", 24.99, "https://slimages.macysassets.com/is/image/MCY/products/1/optimized/39965411_fpx.tif", "Monster Jam Air Hockey Tabletop Game", "Forever Clever", "store-macys", "game", 16, "A tabletop air hockey game with Monster Jam trucks."],
  ["110119881", 32.49, "https://slimages.macysassets.com/is/image/MCY/products/5/optimized/36521135_fpx.tif", "Sharper Image 1:14 Scale Polaris General Off-Road RC Vehicle", "Sharper Image", "store-macys", "vehicle-toy", 16, "A camo remote-control side-by-side built for the yard."],
  ["110119923", 11.99, "https://slimages.macysassets.com/is/image/MCY/products/7/optimized/29531977_fpx.tif", "Discovery Kids Glow Lighted Tracing Tablet", "Discovery Kids", "store-macys", "art", 16, "A light-up tracing pad for drawing and coloring."],
  ["110119952", 24.99, "https://slimages.macysassets.com/is/image/MCY/products/9/optimized/33901459_fpx.tif", "Play-Doh Sizzlin' Grill Playset", "Play-Doh", "store-macys", "toy", 16, "A Play-Doh grill on a stand for pretend cookouts."],
  ["110119982", 43.99, "https://slimages.macysassets.com/is/image/MCY/products/0/optimized/34225830_fpx.tif", "Melissa & Doug Sort, Stock, Select Beauty Kiosk Play Set", "Melissa & Doug", "store-macys", "pretend-play", 16, "A wooden beauty shop kiosk with pretend makeup to sort."],
  ["110120034", 22.49, "https://slimages.macysassets.com/is/image/MCY/products/0/optimized/38191070_fpx.tif", "VTech Learn & Zoom 2-in-1 Three-Wheel Motorbike", "VTech", "store-macys", "ride-on", 16, "A toddler ride-on motorbike with lights and songs."],
  // Macy's sells each doll by hair color on one page; the photo shows the four.
  ["110120060", 31.99, "https://slimages.macysassets.com/is/image/MCY/products/8/optimized/40071418_fpx.tif", "Barbie Holiday Doll", "Barbie", "store-macys", "doll", 16, "This year's holiday Barbie in a red gown, in four hair colors."],
];

const macys = ([pin, price, image, name, brand, store, type, commission, line]) =>
  ({ name, brand, line, href: shopmy(`p-${pin}`), image, store, sortPrice: price, price, priceAt: OWNER_1124_PRICE_AT, commission, type });
/** A steal row (scripts/giftGuideSteals1124.mjs) carries its whole link, since the steals go through ShopMy and Walmart. */
const steal = ([href, price, image, name, brand, store, type, commission, line]) =>
  ({ name, brand, line, href, image, store, sortPrice: price, price, priceAt: OWNER_1124_PRICE_AT, commission, type });
/** Her Macy's adds, then the steals she ticked for the guide, then her 11-25 owner pick (priced 11-25). */
export const HER_ADDS_1124 = [...HER_MACYS_1124_ROWS.map(macys), ...HER_STEALS_1124_ROWS.map(steal), ...HER_OWNER_1125_ROWS.map((r) => ({ ...steal(r), priceAt: "2026-11-25" })), ...HER_OWNER_1126_ROWS.map((r) => ({ ...steal(r), priceAt: PRICE_AT_1126 })), ...HER_TRENDING_1126_ROWS.map((r) => ({ ...steal(r), priceAt: PRICE_AT_1126 }))];
/** The steals she ticked for Him (him1121Picks's last rows). */
export const HIM_ADDS_1124 = [...HIM_STEALS_1124_ROWS.map(steal), ...HIM_OWNER_1126_ROWS.map((r) => ({ ...steal(r), priceAt: PRICE_AT_1126 }))];
export const KIDS_ADDS_1124 = [...KIDS_MACYS_1124_ROWS.map(macys), ...KIDS_STEALS_1124_ROWS.map(steal), ...KIDS_OWNER_1126_ROWS.map((r) => ({ ...steal(r), priceAt: PRICE_AT_1126 })), ...KIDS_TRENDING_1126_ROWS.map((r) => ({ ...steal(r), priceAt: PRICE_AT_1126 }))];

/** Store photos for the switches and adds, cut out (Apple Vision) into public/gift-guides/cutouts: photo URL -> file. */
export const CUTOUTS_1124 = [
  ["https://media.kohlsimg.com/is/image/kohls/7838021_Sunset_Red", "tonies-playtime-puppy-toniebox-2-sunset-red-kohls-12fca2.webp"],
  ["https://media.ulta.com/i/ulta/2656433", "shark-chillpill-purple-ulta-bd9778.webp"],
  ["https://media.ulta.com/i/ulta/2615650", "elf-glow-reviver-lip-oil-honey-talks-ulta-913bce.webp"],
  ["https://cdn.shopify.com/s/files/1/0375/3269/6635/files/Web_PNG_Square-The_Adventure_To-Go_Food_Jar_18OZ_-_Frost_-_Front.png", "stanley-adventure-to-go-food-jar-18oz-frost-9746c2.webp"],
  ["https://cdn.shopify.com/s/files/1/0661/2251/4520/files/83475_OpenA_0553_R.png", "elf-lip-exfoliator-brown-sugar-ff2811.webp"],
  ["https://cdn.shopify.com/s/files/1/2826/2250/files/01_SDJ_PPage_DTC_BB_BC_75ML_OVERHEAD_RGB_1452X1452_7c2cc7d8-2ea3-4724-b7b5-f0120fb14919.jpg", "sol-de-janeiro-bum-bum-cream-75ml-0e40c3.webp"],
  ["https://media.columbia.com/i/columbia/2070981_126_f_tt", "columbia-ratchet-strap-snapback-sea-salt-cb7f25.webp"],
  ["https://media.columbia.com/i/columbia/1476671_011_f_om", "columbia-steens-mountain-2-fleece-black-grill-0e8492.webp"],
  ["https://cdn.shopify.com/s/files/1/0918/9123/7146/files/muck_men_arcticpro_acpoct_profile_32393.jpg", "muck-arctic-pro-mossy-oak-country-dna-5d1b21.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/5/optimized/28618605_fpx.tif", "hotel-collection-luxe-knit-robe-ivory-macys-b247a6.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/2/optimized/1783532_fpx.tif", "shark-rocket-pet-hv301-macys-9abf2d.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/6/optimized/39005036_fpx.tif", "clinique-black-honey-trio-macys-2ec547.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/4/optimized/33262664_fpx.tif", "ugg-raegan-gift-set-chestnut-macys-14b9f3.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/1/optimized/39965411_fpx.tif", "monster-jam-air-hockey-macys-e5054b.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/5/optimized/36521135_fpx.tif", "sharper-image-polaris-general-rc-macys-a58217.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/7/optimized/29531977_fpx.tif", "discovery-kids-glow-tracing-tablet-macys-ed2fda.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/9/optimized/33901459_fpx.tif", "play-doh-sizzlin-grill-macys-506b95.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/0/optimized/34225830_fpx.tif", "melissa-doug-beauty-kiosk-macys-805953.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/0/optimized/38191070_fpx.tif", "vtech-learn-zoom-motorbike-macys-294df8.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/8/optimized/40071418_fpx.tif", "barbie-holiday-2026-macys-b7519b.webp"],
  ["https://www.bissell.com/dw/image/v2/BDKV_PRD/on/demandware.static/-/Sites-master-catalog-bissell/default/dwc952753b/pwa-hi-res/Product-Images/4075/4075_Hero.png", "bissell-little-green-mini-4075-beb909.webp"],
  ["https://www.bissell.com/dw/image/v2/BDKV_PRD/on/demandware.static/-/Sites-master-catalog-bissell/default/dw0e2c398a/pwa-hi-res/Product-Images/4039/Breakout_All_P3152_4039_PowercleanFurFinder_RGB_1300x1300_transparent.png", "bissell-furguard-4039-119517.webp"],
  ["https://i5.walmartimages.com/seo/Fisher-Price-Little-People-My-Mario-Adventure-Playset-Musical-Toddler-Toy-with-2-Figures_59d463a3-b5c1-4ee3-8fbd-4611ee792102.e64adef224c128646e70f33e498f1bb4.jpeg", "little-people-my-mario-playset-walmart-f1889e.webp"],
  ["https://i5.walmartimages.com/seo/GE-Profile-Opal-Mini-Nugget-Countertop-Ice-Maker-with-Descaler-36lb-Daily-Capacity-with-WIFI-Charcoal-Gray_d654d424-b612-4ab4-9b40-dd4601a73c1f.afe665b60cd90b79522d9dd708ee901a.jpeg", "ge-opal-mini-charcoal-walmart-ef2a74.webp"],
  ["https://cdn.media.amplience.net/i/scheelspoc/88883061560", "yeti-tundra-45-pace-purple-scheels-ef1ba2.webp"],
  ["https://cdn.media.amplience.net/i/scheelspoc/88883061602", "yeti-hopper-flip-12-pace-purple-scheels-29f3bf.webp"],
  ["https://cdn.media.amplience.net/i/scheelspoc/88883061594", "yeti-daytrip-6l-pace-purple-scheels-d117da.webp"],
  ["https://cdn.media.amplience.net/i/scheelspoc/88883061675", "yeti-sidekick-dry-3l-pace-purple-scheels-04ace4.webp"],
  ...STEALS_CUTOUTS_1124,
  ...TRENDING_CUTOUTS_1126,
];

/** Stores the 11-24 rows go to that the store list may not hold yet (key -> shown name). */
export const STORES_1124 = { "store-elf": "e.l.f. Cosmetics", "store-muck-boot": "Muck Boot", "store-bissell": "BISSELL", "store-kohls": "Kohl's", "store-scheels": "SCHEELS", "store-jcpenney": "JCPenney", "store-tonies": "tonies", "store-kate-spade-outlet": "Kate Spade Outlet" };
