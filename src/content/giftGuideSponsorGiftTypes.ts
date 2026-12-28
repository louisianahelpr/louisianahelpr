/**
 * The 25 Days sponsors guide's gift-type labels (owner 2026-11-22, consistency audit 1122 #9: "Show the gift type").
 * A sponsor row with no real value shows one short label IN THE PRICE SLOT, in the guides' "~$NN" position and style,
 * instead of a grey sub-line; a row with a captured price keeps its price. No dollar amount is ever made up.
 * One vocabulary, picked from each sponsor's lineup prize (src/content/sponsorPage.ts) and the tracker:
 *   - "Gift card": a gift card, gift certificate or shop credit;
 *   - "Experience": tickets, a stay, a cruise, a party, a membership or a month of classes;
 *   - "Photo session", "Classes", "Wellness sessions": what was one vague "Session" (fix queue 1203 Q3-11, V-544: a
 *     shopper could not tell a photo shoot from a yoga pass), split by each sponsor's lineup prize;
 *   - "Gift set": two or more items given together;
 *   - "Product": one item.
 * Keyed by the row's name in src/content/giftGuidePicks/25-days-sponsors.json. Guard:
 * src/test/giftGuideSponsorGiftType1122.test.tsx (every no-price row has a label; no label for a row that is gone).
 */
export const SPONSOR_GIFT_TYPE_LABELS = ["Gift card", "Experience", "Photo session", "Classes", "Wellness sessions", "Gift set", "Product"] as const;
export type SponsorGiftType = (typeof SPONSOR_GIFT_TYPE_LABELS)[number];

export const SPONSOR_GIFT_TYPES: Readonly<Record<string, SponsorGiftType>> = {
  // Louisiana Shops & Makers
  "The Fois": "Product", // a Fois Christmas sweater or the wooden Fois roux spoon
  "Cher Bebe Embroidery": "Gift set",
  "Wicks NOLA Candle Company": "Product",
  "Bake & Brush": "Gift card",
  "Let's Create LLC": "Product", // a permanent jewelry stainless steel bracelet (confirmed 11-22; guides audit 12-01 B15)
  "Birdwell's": "Gift card",
  "Monarch Books": "Gift set",
  "Tays Sweet Shop": "Gift card",
  "Breads and Sweets by Babs": "Gift card",
  "Mystic Forests Nursery": "Product",
  "Perfectly Planned Events": "Product",
  "Candle Bloom Confections": "Product",
  "Ethan's Closet Children's Boutique & Little Feet": "Gift card",
  "The Charmed Page Bookstore": "Gift card",
  "Wildcat Brothers Distilling": "Gift set",
  "Pixie Dust Biodegradable Glitter": "Experience",
  "Chattanooga Beard Co.": "Gift set",
  "Sweet Bee Organics": "Product",
  "CHIC by dmo": "Gift set",
  "Beaver's Abundance": "Gift card",
  "The Crab Man Plus": "Gift set",
  "Whimsies from Within": "Product",
  "Handmade By Hayli": "Gift set",
  "Bayou Grace Outfitters": "Product",
  "Accesorios Para Niñas": "Gift set",
  "Ty's Boutique Shop": "Product",
  "Proof & Pour Wax Co.": "Gift set",
  "Krazy Bull Kreations": "Gift card",
  "The Soft Life Collective": "Gift set",
  "Cajun Fiya": "Product",
  "Jaboom Baits": "Gift set",
  "Faith & Fire BBQ": "Gift set",
  "Tufted Artworks": "Product",
  "Basic Bee": "Gift set",
  // Louisiana Experiences & Events
  "Le Petit Théâtre: The Secret Garden": "Experience",
  "The AllWays Lounge & Cabaret Tote Bag": "Product",
  "Olivia Grace Photography": "Photo session",
  "Paddlewheeler Creole Queen": "Experience",
  "Suzi Marques Photography": "Photo session",
  "Tevin Lewis, District 2 Alderman": "Gift card",
  "Crabtrap Functional Fitness": "Experience",
  "Jessica Lanham Photography": "Gift card",
  "Ace Bungee Fitness": "Experience",
  "Cat 5 Fishing Charters": "Gift card",
  "God's Country RV Resort": "Experience",
  "Ripley's Crawfish": "Gift card",
  "Restore Hyper Wellness Mandeville": "Wellness sessions",
  "Celebration Station": "Experience",
  "Tree Frogs Adventure Park": "Experience",
  "Hello Darlin'": "Experience",
  "Wanderlust by Abby": "Experience",
  "GoodWolf Power Yoga": "Classes",
  "Hannahbelle Photography": "Photo session",
  "Tiffany Morton Cosmetic Tattooing": "Gift card",
  "Phyllis Guy Dance Center": "Experience",
  "Botanical Nail and Skin Studio": "Gift card",
  "Hair Fashion and Spa": "Gift card",
  "Playtopia Lafayette": "Experience",
  "Summar T. Photography": "Photo session",
  "HOTWORX Denham Springs": "Experience",
  "Grand Kyiv Ballet": "Experience",
  // National Brands
  "Felco F2 Pruning Shears": "Product",
  "Timeless Skin Care Skincare Package": "Gift set",
  "Texas Beard Company": "Gift set",
  "Everyday Dose": "Gift set",
  "Active Beauty": "Gift set",
  "RoseMae Eimear Creations": "Gift set",
  "Forgiven Hearts": "Gift card",
  "Dolly's Boutique": "Product",
  "BIME Beauty": "Gift set",
  Bashi: "Gift card",
  "Mary Kay": "Gift set",
  // 25 Days sync 2026-11-23 (placed on the Desktop tracker that day)
  "Artivism Dance Theatre": "Classes",
  "Victoria Nicole Fine Art Portraits": "Photo session",
  "Kart Ranch": "Gift card",
  "Adage Pilates Centre": "Classes",
  "SEEN": "Gift set",
  "Teleflora": "Gift card",
  // 25 Days sync 2026-11-26 (Cure Hydration credited as a sponsor, owner 11-26; Escape My Room + Fleurish Forever placed)
  "Cure Hydration": "Gift set",
  "Escape My Room": "Gift card",
  "Fleurish Forever": "Gift card",
  // 25 Days placements 2026-11-27 (Luminous Dec 13, Miss Claudia's Dec 15, Camellia Point Dec 18, Jubilant Dec 20; days never shown)
  "Luminous Advanced Aesthetics": "Gift card",
  "Miss Claudia's Vintage Clothing & Costumes": "Gift card",
  "Camellia Point Public House": "Gift card",
  "Jubilant Soapsetions": "Gift set",
  // 25 Days sync 2026-11-30 (lineup-1130: final bundles; days never shown)
  "HOTWORX Kenner": "Experience",
  "Haunted History Tours": "Gift card",
  "Blue Bayou Waterpark": "Experience",
  "21 Collective": "Product",
  "Gently Radiant Skin": "Gift set",
  Dansko: "Gift card",
  "Adagio Teas": "Gift set", // Frosty's Faves Sampler Set: six holiday loose-leaf blends (owner 12-01: sponsors guide only)
  // 25 Days 2026-12-01 (owner: one TABASCO hot sauce in each of 12 bundles; days never shown)
  TABASCO: "Product",
  // 25 Days 2026-12-14 (lineup-sync-1214): the tracker sponsors added to the lineup
  "Lost Bayou Ramblers": "Experience",
  "Dream Pairs": "Product",
  "Izzat": "Gift card",
  "Game On Social Hub": "Experience",
  "FUFU&GAGA": "Product",
  "Homsee": "Product",
  "The Blue Rose Catering and Cakes": "Gift card",
  "Bellyfire Studios": "Experience",
  "Jarrell Brothers Dairy": "Gift set",
  // Walk 12-1 (audit 12-1 #13): Wholy Matcha signed up Nov 30 (a $25 digital gift card)
  "Wholy Matcha": "Gift card",
  // Audit 12-27 PUB-07: the seven whose prize ran in the 25 days but who were still waiting off this page
  "Written on the River": "Gift set",
  "Megan Benoit's Closet": "Gift card",
  "Haylie Rudisill": "Product",
  "Sara Cormier Photography": "Photo session",
  "Barclell Photography": "Photo session",
  BonWellness: "Gift set",
  Xlear: "Gift set",
  // Audit 12-27 PUB-13: both shows are over (December 6 and 8), so no ticket price is shown
  "CMI Entertainment at The Strand Theatre A Christmas Carol": "Experience",
  "The Nutcracker with a Live Orchestra": "Experience",
};

/** The sponsors guide's label for a row with no price shown, or undefined (a row with a price, or any other guide). */
export const sponsorGiftType = (name: string): SponsorGiftType | undefined => (Object.prototype.hasOwnProperty.call(SPONSOR_GIFT_TYPES, name) ? SPONSOR_GIFT_TYPES[name] : undefined);
