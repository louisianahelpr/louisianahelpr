/**
 * Daily price re-checks for the owner's lists (For Her, For Him, For Kids): link -> { price, priceAt }. The daily price
 * job re-reads each pick's real product page (Desktop Link-library fill_prices.py fetcher; never go.shopmy.us, never
 * api.shopmy.us, never Amazon) and, when the price it reads EQUALS the price the pick already shows, appends the link
 * here with the check day. The builders (scripts/giftGuideHer1121.mjs her1121Picks, scripts/giftGuideHimKids1121.mjs
 * build) apply it last, so the page's "Prices as of" day moves forward without regenerating the guides (re-running
 * scripts/gift-guide-picks.mjs from the Desktop picks folder would undo hand edits); the committed picks JSON gets the
 * same priceAt by hand. A price that CHANGED is not a re-check: it is edited on its row. An entry whose price no longer
 * matches its pick is ignored here and fails src/test/giftGuidePriceRecheck1123.test.ts, so a stale entry never moves a
 * date. A newer day replaces the older one in place; one entry per link.
 */

/** @type {Record<string, { price: number, priceAt: string }>} */
export const PRICE_RECHECKS = {
  // 2026-11-23 (price-refresh-1123): 73 links re-read, every price unchanged. The product page read is beside each.
  // BaubleBar Mini 14K Gold Spaced Letter Custom Name Necklace: https://www.baublebar.com/products/mini-18k-gold-custom-spaced-letter-name-necklace
  // (re-read 11-23 PM, guides-under10: the page's own title is "Mini 14K Gold Spaced Letter Custom Name Necklace", metal
  // "14K Gold Plated Sterling Silver", $148; only its address says 18k, so the card's 14K name stays.)
  "https://go.shopmy.us/p-109205223": { price: 148, priceAt: "2026-11-24" },
  // Eberjey Gisele Slouchy PJ Set, Black/Ivory: https://eberjey.com/products/gisele-tencel-modal-slouchy-pj-set-black-ivory
  // (11-23 PM, guides-under10: store product data, $148 in every size)
  "https://go.shopmy.us/p-104580620": { price: 148, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // BaubleBar Mini Fine Line Custom Hair Brush, Magenta: https://www.baublebar.com/products/fine-line-mini-custom-hair-brush-magenta
  "https://go.shopmy.us/p-109289957": { price: 48, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // BURLEBO Cap: https://burlebo.com/products/burlebo-outdoors-cap
  "https://go.shopmy.us/p-109005373": { price: 28, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Burlebo Thermal Waffle Knit Hoodie: https://www.burlebo.com/products/thermal-hoodie-classic-deer-camo
  "https://go.shopmy.us/p-109005228": { price: 47.2, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // CALPAK Insulated Lunch Bag, Polka Dot: https://www.calpaktravel.com/products/insulated-lunch-bag?variant=40771037691962 (Polka Dot variant, store product data)
  "https://go.shopmy.us/p-109201389": { price: 38.4, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Camp Snap 2 Screen-Free Camera, Strawberry Splash: https://campsnapphoto.com/products/camp-snap-2
  "https://go.shopmy.us/p-104219842": { price: 59.99, priceAt: "2026-11-23" },
  // Crocs Dylan Platform Clog: https://www.crocs.com/p/dylan-platform-clog/209869.html?cid=2EY
  "https://go.shopmy.us/p-108985937": { price: 35, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Crown Affair The Silk Pillowcase: https://crownaffair.com/products/the-silk-pillowcase
  "https://go.shopmy.us/p-109200757": { price: 88, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // CrunchLabs The Crunchinator: https://www.crunchlabs.com/products/the-crunchinator
  "https://go.shopmy.us/p-109208209": { price: 34.99, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Duck Commander Youth Happy Tee, Cream: https://duckcommander.com/products/duck-commander-cream-youth-happy-tee
  "https://go.shopmy.us/p-109341055": { price: 19.99, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Esker The Bubble Soak: https://eskerbeauty.com/products/bubble-soak
  "https://go.shopmy.us/p-109207730": { price: 75, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Haydel's Bakery Christmas King Cake: https://www.goldbelly.com/restaurants/haydels-bakery/christmas-king-cake
  "https://go.shopmy.us/p-108155517": { price: 69.95, priceAt: "2026-11-24" },
  // Katie Kime New Orleans Toile Lucite Tray, Green: https://katiekime.com/products/new-orleans-lucite-tray
  "https://go.shopmy.us/p-108006579": { price: 58, priceAt: "2026-11-23" },
  // KREWE Olivier Sunglasses, Reed: https://www.krewe.com/products/olivier-reed-sunglasses
  "https://go.shopmy.us/p-109340844": { price: 255, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // L'OCCITANE Softening Almond Trio: https://www.ulta.com/p/softening-almond-trio-gift-set-pimprod2060959?sku=2661577
  "https://go.shopmy.us/p-109002206": { price: 59, priceAt: "2026-11-24" },
  // Lake Men's Flannel Pajama Pants, Dark Sea Windowpane: https://lakepajamas.com/products/dark-sea-cozy-windowpane-mens-flannel-pajama-pants
  "https://go.shopmy.us/p-104054474": { price: 108, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Lodge 6 Quart Essential Enamel Dutch Oven: https://www.lodgecastiron.com/products/6-quart-enamel-dutch-oven
  "https://go.shopmy.us/p-109340963": { price: 89.9, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Marley Lilly Personalized Waxed Canvas Small Cooler: https://www.marleylilly.com/products/personalized-waxed-canvas-small-cooler
  "https://go.shopmy.us/p-109208941": { price: 34.99, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Match South x Café Du Monde Warm Beignets Candle: https://matchsouth.com/products/warm-beignets-candle-cafe-du-monde-x-match-south
  "https://go.shopmy.us/p-107207657": { price: 49, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Mignon Faget Fleur de Lis Cufflinks: https://www.mignonfaget.com/men/cufflinks/fleur-de-lis-cufflinks-0824/
  "https://go.shopmy.us/p-109342284": { price: 184, priceAt: "2026-11-24" },
  // Mignon Faget Heirloom Fleur de Lis Pendant: https://www.mignonfaget.com/jewelry/pendants/heirloom-fleur-de-lis-pendant-7661/
  "https://go.shopmy.us/p-109341967": { price: 75, priceAt: "2026-11-24" },
  // Mignon Faget Oyster Large Earrings: https://www.mignonfaget.com/jewelry/earrings/oyster-large-earrings-1795/
  "https://go.shopmy.us/p-109342173": { price: 120, priceAt: "2026-11-24" },
  // OOFOS OOahh PLUS Slide, Chalk: https://www.oofos.com/products/womens-ooahh-plus-slide-sandal-chalk
  "https://go.shopmy.us/p-109202100": { price: 69.95, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // OOFOS OOcloog Limited Edition Clog, Nomad Leopard: https://www.oofos.com/products/womens-oocloog-limited-edition-clog-nomad-leopard
  "https://go.shopmy.us/p-109201629": { price: 89.95, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Patchology Rosé Fingers Renewing Hand Mask: https://www.dermstore.com/p/patchology-rose-fingers-renewing-hand-mask-54g/14014046/
  "https://go.shopmy.us/p-109205545": { price: 11, priceAt: "2026-11-24" },
  // Salt & Stone Hair & Body Spray: https://cosbar.com/products/saffron-cedar-body-mist-1
  "https://go.shopmy.us/p-109002459": { price: 45, priceAt: "2026-11-23" },
  // Slip Pure Silk Queen Zippered Pillowcase, Seabreeze: https://www.slip.com/products/seabreeze-queen-zippered-pillowcase
  "https://go.shopmy.us/p-109201186": { price: 84, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Camo Needlepoint Belt: https://duckhead.com/products/smathers-branson-camo-belt-camo
  "https://go.shopmy.us/p-108628518": { price: 195, priceAt: "2026-11-23" },
  // Smathers & Branson Duck Decoys Needlepoint Key Fob: https://smathersandbranson.com/products/duck-decoys-needlepoint-key-fob-antique-blue
  "https://go.shopmy.us/p-108628349": { price: 35, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Fish and Tackle Toiletry Bag: https://www.smathersandbranson.com/products/fish-and-tackle-pattern-toiletry-bag
  "https://go.shopmy.us/p-108108555": { price: 155, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Fishing Flies Coasters: https://smathersandbranson.com/products/fishing-flies-needlepoint-coaster-set
  "https://go.shopmy.us/p-108628457": { price: 158, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Home Sweet Home Needlepoint Valet Tray: https://www.smathersandbranson.com/products/home-sweet-home-needlepoint-valet-tray
  "https://go.shopmy.us/p-109200363": { price: 95, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson LSU Bi-Fold Wallet: https://smathersandbranson.com/products/lsu-needlepoint-bi-fold-wallet
  "https://go.shopmy.us/p-108628276": { price: 170, priceAt: "2026-11-23" },
  // Smathers & Branson LSU Bottle Opener: https://smathersandbranson.com/products/lsu-needlepoint-bottle-opener
  "https://go.shopmy.us/p-108628309": { price: 35, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson LSU Card Wallet: https://smathersandbranson.com/products/lsu-needlepoint-card-wallet
  "https://go.shopmy.us/p-108628318": { price: 65, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson LSU Cufflinks: https://smathersandbranson.com/products/lsu-needlepoint-cufflinks
  "https://go.shopmy.us/p-108628296": { price: 75, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson LSU Driver Headcover: https://smathersandbranson.com/products/lsu-driver-headcover
  "https://go.shopmy.us/p-108628274": { price: 110, priceAt: "2026-11-23" },
  // Smathers & Branson LSU Flask: https://smathersandbranson.com/products/lsu-needlepoint-flask-purple
  "https://go.shopmy.us/p-108628018": { price: 75, priceAt: "2026-11-23" },
  // Smathers & Branson LSU Toiletry Bag: https://smathersandbranson.com/products/lsu-needlepoint-toiletry-bag
  "https://go.shopmy.us/p-108628280": { price: 155, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Mallard Can Cooler: https://www.smathersandbranson.com/products/mallard-needlepoint-can-cooler-classic-navy
  "https://go.shopmy.us/p-108108365": { price: 35, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Monogrammed Coasters: https://smathersandbranson.com/products/monogrammed-coasters
  "https://go.shopmy.us/p-108628052": { price: 183, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Monogrammed Key Fob: https://smathersandbranson.com/products/monogrammed-key-fob
  "https://go.shopmy.us/p-108628047": { price: 50, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Monogrammed Valet Tray: https://smathersandbranson.com/products/monogrammed-valet-tray
  "https://go.shopmy.us/p-108628058": { price: 115, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Monogrammed Wallet, Hunter Green: https://smathersandbranson.com/products/monogrammed-wallet
  "https://go.shopmy.us/p-109208695": { price: 195, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Rainbow Trout Tervis Tumbler: https://smathersandbranson.com/products/rainbow-trout-tumbler
  "https://go.shopmy.us/p-108628554": { price: 49.5, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Redfish Bottle Opener: https://smathersandbranson.com/products/redfish-needlepoint-needlepoint-bottle-opener-dark-navy
  "https://go.shopmy.us/p-108628535": { price: 35, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Redfish Key Fob: https://smathersandbranson.com/products/redfish-needlepoint-key-fob-dark-navy
  "https://go.shopmy.us/p-108628533": { price: 35, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Upland Shoot Can Cooler: https://smathersandbranson.com/products/upland-shoot-needlepoint-can-cooler
  "https://go.shopmy.us/p-108628411": { price: 35, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Upland Shoot Card Wallet: https://smathersandbranson.com/products/upland-shoot-needlepoint-credit-card-wallet
  "https://go.shopmy.us/p-108628421": { price: 65, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Upland Shoot Key Fob: https://smathersandbranson.com/products/upland-shoot-needlepoint-key-fob
  "https://go.shopmy.us/p-108628429": { price: 35, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Upland Shoot Sunglass Strap: https://smathersandbranson.com/products/upland-shoot-sunglass-strap
  "https://go.shopmy.us/p-108628379": { price: 79.5, priceAt: "2026-11-23" },
  // Smathers & Branson Upland Shoot Tervis Tumbler: https://smathersandbranson.com/products/upland-shoot-needlepoint-tervis-tumbler
  "https://go.shopmy.us/p-108628432": { price: 49.5, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Smathers & Branson Wood Duck Decoy Bottle Opener: https://smathersandbranson.com/products/wood-duck-decoy-needlepoint-bottle-opener-antique-blue
  "https://go.shopmy.us/p-108628348": { price: 35, priceAt: "2026-11-23" },
  // Smathers & Branson World's Best Dad Tervis Tumbler: https://smathersandbranson.com/products/worlds-best-dad-tervis-tumbler-with-lid
  "https://go.shopmy.us/p-108104267": { price: 54, priceAt: "2026-11-23" },
  // Therabody Theragun Mini: https://www.ulta.com/p/theragun-mini-3rd-generation-portable-massage-gun-pimprod2053315?sku=2647331
  "https://go.shopmy.us/p-107903671": { price: 154.99, priceAt: "2026-11-24" },
  // Toups and Co Baby Essentials Set: https://toupsandco.com/products/baby-essentials-set
  "https://go.shopmy.us/p-109341153": { price: 43, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // Turtlebox Original Gen 3 Speaker: https://www.onwardreserve.com/products/turtlebox-gen-3-speaker-tan
  "https://go.shopmy.us/p-108999848": { price: 430, priceAt: "2026-11-24" },
  // Turtlebox Ranger Speaker: https://www.onwardreserve.com/products/turtlebox-ranger-tan
  "https://go.shopmy.us/p-108736312": { price: 250, priceAt: "2026-11-23" },
  // UGG Scuffette II Slipper, Chestnut: https://www.zappos.com/product/107219/color/888138
  "https://go.shopmy.us/p-104053242": { price: 99.95, priceAt: "2026-11-24" },
  // XTRATUF Ankle Deck Boot: https://xtratuf.com/products/22734
  "https://www.anrdoezrs.net/click-101930553-15735628?url=https%3A%2F%2Fxtratuf.com%2Fproducts%2F22734": { price: 115, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // XTRATUF Big Kids Ankle Deck Boot, White and Blue: https://xtratuf.com/products/xkab100y
  "https://www.anrdoezrs.net/click-101930553-15735628?url=https%3A%2F%2Fxtratuf.com%2Fproducts%2Fxkab100y": { price: 44.99, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // XTRATUF Mossy Oak Bottomland Ankle Deck Boot: https://xtratuf.com/products/xmabmob
  "https://www.anrdoezrs.net/click-101930553-15735628?url=https%3A%2F%2Fxtratuf.com%2Fproducts%2Fxmabmob": { price: 125, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // XTRATUF Women's Camp Fleece Lined Ankle Deck Boot, Bone White/Dark Olive: https://xtratuf.com/products/xwadbc10
  "https://www.anrdoezrs.net/click-101930553-15735628?url=https%3A%2F%2Fxtratuf.com%2Fproducts%2Fxwadbc10": { price: 130, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // YETI Crossroads 22L Backpack, Alpine Brown: https://yeti.com/bags/backpacks/18060131468.html
  "https://go.shopmy.us/p-107838580": { price: 160, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // YETI Crossroads Duffel Bag, 60L: https://www.yeti.com/bags/duffels/26010000331.html
  "https://go.shopmy.us/p-109003951": { price: 200, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // YETI Crossroads Luggage: https://www.yeti.com/bags/luggage/26010000370.html
  "https://go.shopmy.us/p-109003793": { price: 280, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // YETI LoadOut GoBox 30 Gear Case: https://www.yeti.com/cases-storage/hard-cases/26010000539.html
  "https://go.shopmy.us/p-109003412": { price: 250, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // YETI Panga Waterproof Duffel: https://www.yeti.com/bags/duffels/26010000231.html
  "https://go.shopmy.us/p-109003630": { price: 400, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // YETI Rambler 12 oz Colster Can Insulator: https://www.yeti.com/drinkware/barware/21071508953.html
  "https://go.shopmy.us/p-109004254": { price: 25, priceAt: "2026-11-24" },
  // YETI Rambler 20 oz Tumbler, Upland: https://www.yeti.com/drinkware/tumblers/21071509313.html
  "https://go.shopmy.us/p-109004159": { price: 40, priceAt: "2026-12-01" }, // re-read 12-01 at the same price (12-01 sweep)
  // 2026-12-01 (the 12-01 price + stock sweep, ~/.lh-shots/price-sweep-1201/results-*.jsonl; guides audit 12-01 A1-1): each
  // link read on its own store page on 12-01, in stock, at exactly the price the pick shows.
  // her#9 Real Techniques Miracle Complexion Sponge (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48IWrXV": { price: 5.47, priceAt: "2026-12-01" },
  // her#10 Good Molecules Yerba Mate Wake Up Eye Gel (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4B412QA": { price: 5.97, priceAt: "2026-12-01" },
  // her#11 e.l.f. Lip Exfoliator, Brown Sugar (12-01 sweep, other): elfcosmetics.com Lip Exfoliator $6 (search listing, select shade)
  "https://mavely.app.link/TptnXLe0j8b": { price: 6, priceAt: "2026-12-01" },
  // her#20 No Boundaries Women's Fleece Joggers (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/49hvnz1": { price: 8, priceAt: "2026-12-01" },
  // her#23 lululemon Mini Everywhere Belt Bag Keychain (12-01 sweep, shopmy-r2): shop.lululemon.com Mini Everywhere Belt Bag Keychain $9 (reg $18)
  "https://go.shopmy.us/p-110137387": { price: 9, priceAt: "2026-12-01" },
  // her#24 lululemon Logo Bead Hair Ties, 3 Pack (12-01 sweep, shopmy-r2): shop.lululemon.com Logo Bead Hair Ties 3 Pack $9 (reg $20)
  "https://go.shopmy.us/p-110137457": { price: 9, priceAt: "2026-12-01" },
  // her#29 L'Oréal Paris EverPure Glossing Lamination Hair Mask (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/49o49XC": { price: 9.97, priceAt: "2026-12-01" },
  // her#35 Jade Leaf Matcha Traditional Starter Set (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4AazGbn": { price: 11.24, priceAt: "2026-12-01" },
  // her#36 BERANMEY Cozy Platform Fuzzy Slippers (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4zFKs8B": { price: 11.79, priceAt: "2026-12-01" },
  // her#38 Scoop Women's Scubaknit Wide Leg Pants (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zHKVqA": { price: 12, priceAt: "2026-12-01" },
  // her#41 Dash Mini Waffle Maker, Red (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4f4hqba": { price: 12.99, priceAt: "2026-12-01" },
  // her#82 Glow Recipe Glass Balm Lip Treatment (12-01 sweep, shopmyA): glowrecipe.com Glass Balm $22
  "https://go.shopmy.us/p-103880845": { price: 22, priceAt: "2026-12-01" },
  // her#86 Stanley Adventure To-Go Food Jar, 18 oz, Frost (12-01 sweep, shopmyA): stanley1913.com Adventure To-Go Food Jar 18oz Frost $22.50
  "https://go.shopmy.us/p-110117645": { price: 22.5, priceAt: "2026-12-01" },
  // her#88 CRZ YOGA Butterluxe Y Back Sports Bra (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4fYnkec": { price: 23.8, priceAt: "2026-12-01" },
  // her#93 EADEM Le Chouchou Lip Balm, Boba Bounce (12-01 sweep, shopmyA): eadem.co Le Chouchou Boba Bounce $24 in stock
  "https://go.shopmy.us/p-109144450": { price: 24, priceAt: "2026-12-01" },
  // her#94 Big Chill Women's Quilted Puffer Coat with Faux Fur Hood (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/49fAVtS": { price: 24.99, priceAt: "2026-12-01" },
  // her#96 Naturium Multi-Peptide Advanced Serum (12-01 sweep, shopmyA): naturium.com $25
  "https://go.shopmy.us/p-103878765": { price: 25, priceAt: "2026-12-01" },
  // her#107 TATCHA Kissu Lip Mask (12-01 sweep, shopmyA): tatcha.com Kissu Lip Mask $29
  "https://go.shopmy.us/p-108732256": { price: 29, priceAt: "2026-12-01" },
  // her#108 Kate Spade Lucy Wristlet, Black (12-01 sweep, shopmy-r2): katespadeoutlet.com Lucy Wristlet $29 (+extra 10% off at checkout)
  "https://go.shopmy.us/p-110137572": { price: 29, priceAt: "2026-12-01" },
  // her#114 The Sleepy Tie Heatless Curler (12-01 sweep, shopmyA): thesleepytie.com $29.99
  "https://go.shopmy.us/p-109150422": { price: 29.99, priceAt: "2026-12-01" },
  // her#117 Lemme Sleep Gummies (12-01 sweep, shopmyA): lemmelive.com Sleep Gummies $30
  "https://go.shopmy.us/p-109147879": { price: 30, priceAt: "2026-12-01" },
  // her#118 Astercook 15-Piece Knife Set with Block (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4CjLauH": { price: 31.99, priceAt: "2026-12-01" },
  // her#126 Emi Jay Big Effing Clip, Doe (12-01 sweep, shopmyA): emijay.com Big Effing Clip Doe $36
  "https://go.shopmy.us/p-109151082": { price: 36, priceAt: "2026-12-01" },
  // her#128 Foton Breezy Blanket Candle (12-01 sweep, shopmy-r2): fotoncandle.com Breezy Blanket Line-dried Laundry $36.99
  "https://go.shopmy.us/p-109158379": { price: 36.99, priceAt: "2026-12-01" },
  // her#130 lululemon Everywhere Belt Bag 1L, Black (12-01 sweep, shopmy-r2): shop.lululemon.com Everywhere Belt Bag 1L $38
  "https://go.shopmy.us/p-103882819": { price: 38, priceAt: "2026-12-01" },
  // her#137 HEYDUDE Austin Lift Platform Mule (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4jl6N50": { price: 39.99, priceAt: "2026-12-01" },
  // her#154 Stoney Clover Lane x '47 Saints Clean Up Hat (12-01 sweep, shopmyA): stoneycloverlane.com SCL x 47 Saints Cross Cursive Clean Up $55
  "https://go.shopmy.us/p-109342469": { price: 55, priceAt: "2026-12-01" },
  // her#156 EADEM New Classics Set (12-01 sweep, shopmyA): eadem.co New Classics Set $58 (cmp $73)
  "https://go.shopmy.us/p-109155269": { price: 58, priceAt: "2026-12-01" },
  // her#159 Crown Affair The Towel, White (12-01 sweep, shopmyA): crownaffair.com The Towel $59
  "https://go.shopmy.us/p-109143698": { price: 59, priceAt: "2026-12-01" },
  // her#176 BISSELL Little Green Mini Portable Carpet Cleaner (12-01 sweep, other): bissell.com Little Green Mini Portable Carpet & Upholstery Cleaner current price $79.99
  "https://mavely.app.link/SSVg1LN9j8b": { price: 79.99, priceAt: "2026-12-01" },
  // her#191 RetroAudio 10-in-1 Vintage Record Player, Red (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4j3rR1c": { price: 99.89, priceAt: "2026-12-01" },
  // her#193 Case-Mate Jelly Tote Bag, Navy (12-01 sweep, shopmyA): case-mate.com Jelly Tote Classic, navy variants $80-100 (Something Navy Twilly $100)
  "https://go.shopmy.us/p-103784739": { price: 100, priceAt: "2026-12-01" },
  // her#198 Lake Pima Short-Long Set, Hydrangea (12-01 sweep, shopmyA): lakepajamas.com Pima Short-Long Set Hydrangea $124
  "https://go.shopmy.us/p-103889077": { price: 124, priceAt: "2026-12-01" },
  // her#215 BISSELL PowerClean FurGuard Cordless Stick Vacuum (12-01 sweep, other): bissell.com PowerClean FurGuard Cordless Stick Vacuum current price $189.99
  "https://mavely.app.link/68WdqBM9j8b": { price: 189.99, priceAt: "2026-12-01" },
  // her#219 Bose QuietComfort Ultra Earbuds, 2nd Gen (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tC2gjp": { price: 229, priceAt: "2026-12-01" },
  // her#225 CurrentBody LED Red Light Therapy Face Mask (12-01 sweep, shopmyA): currentbody.com LED Face Mask Series 2 $469.99
  "https://go.shopmy.us/p-108605514": { price: 469.99, priceAt: "2026-12-01" },
  // him#0 HotHands Hand Warmers, 3 Pairs (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VrsYi6": { price: 2.74, priceAt: "2026-12-01" },
  // him#1 Nite Ize S-Biner Dual Carabiner, Size 2, Black (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zMiMi7": { price: 2.97, priceAt: "2026-12-01" },
  // him#5 Berkley PowerBait Power Worms, 7 in., Tequila Sunrise (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zN9HWg": { price: 4.81, priceAt: "2026-12-01" },
  // him#7 Scent Killer Gold Antiperspirant (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zRVWWv": { price: 5.37, priceAt: "2026-12-01" },
  // him#12 Scent-A-Way MAX Body Wash (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4A19OxW": { price: 7.59, priceAt: "2026-12-01" },
  // him#22 The Grinch Men's 12 Days of Socks (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3XKh0AM": { price: 10, priceAt: "2026-12-01" },
  // him#23 Wildlife Research Scent Killer Gold Laundry Detergent, 32 oz (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zNTD6U": { price: 11.97, priceAt: "2026-12-01" },
  // him#55 Levi's Men's Reversible Casual Jeans Belt (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zPl4gq": { price: 22, priceAt: "2026-12-01" },
  // him#56 Columbia Ratchet Strap Snapback Hat (12-01 sweep, other): columbia.com Ratchet Strap Snapback $22.50
  "https://mavely.app.link/rBTVe27Zj8b": { price: 22.5, priceAt: "2026-12-01" },
  // him#57 Callaway Supersoft Golf Balls, 1 Dozen (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48JGrF9": { price: 22.5, priceAt: "2026-12-01" },
  // him#62 Thermacell Fuel-ZoneGuard Extreme Mosquito Repeller, Green (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4B6OurH": { price: 23.88, priceAt: "2026-12-01" },
  // him#68 Crocs Classic Cozzzy Slipper (12-01 sweep, shopmyA): crocs.com Cozzzy Slipper $25
  "https://go.shopmy.us/p-110135239": { price: 25, priceAt: "2026-12-01" },
  // him#98 Smathers & Branson LSU Fairisle Ornament (12-01 sweep, shopmyA): S&B LSU Fairisle Ornament Purple $35
  "https://go.shopmy.us/p-108628311": { price: 35, priceAt: "2026-12-01" },
  // him#104 Columbia Men's Steens Mountain 2.0 Full Zip Fleece Jacket (12-01 sweep, other): columbia.com Steens Mountain 2.0 Full Zip Fleece Jacket $39.00
  "https://mavely.app.link/LP97ij8Zj8b": { price: 39, priceAt: "2026-12-01" },
  // him#117 Smathers & Branson Mallard Tervis Tumbler (12-01 sweep, shopmyA): S&B Mallard Tervis $49.50
  "https://go.shopmy.us/p-108101578": { price: 49.5, priceAt: "2026-12-01" },
  // him#119 Rush Creek 12-Rod Rolling Rod Rack (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4lks4OQ": { price: 49.99, priceAt: "2026-12-01" },
  // him#128 HOTO Car Vacuum (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4Ag0040": { price: 59.99, priceAt: "2026-12-01" },
  // him#133 Smathers & Branson World's Best Dad Needlepoint Card Wallet (12-01 sweep, shopmyA): S&B World's Best Dad Card Wallet $65
  "https://go.shopmy.us/p-108101625": { price: 65, priceAt: "2026-12-01" },
  // him#144 Toups and Co Men's Grooming Set (12-01 sweep, shopmyA): toupsandco.com Mens Grooming Set $80
  "https://go.shopmy.us/p-108155418": { price: 80, priceAt: "2026-12-01" },
  // him#158 KastKing Royale Legend Patriot Fishing Rod (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/48TMxmj": { price: 111.99, priceAt: "2026-12-01" },
  // him#165 L.L.Bean Men's Waterfowl Sweater (12-01 sweep, shopmyA): llbean.com Mens Waterfowl Sweater $130
  "https://go.shopmy.us/p-108094779": { price: 130, priceAt: "2026-12-01" },
  // him#167 Lake Men's Pima Sleep Shorts Set, True Navy (12-01 sweep, shopmyA): lakepajamas.com Mens Pima Sleep Shorts Set True Navy $138
  "https://go.shopmy.us/p-103892269": { price: 138, priceAt: "2026-12-01" },
  // him#180 GE Profile Opal Mini Nugget Ice Maker (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zZkihX": { price: 179, priceAt: "2026-12-01" },
  // him#191 Bose QuietComfort Headphones, 2nd Gen (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4j4nOla": { price: 219, priceAt: "2026-12-01" },
  // kids#0 Ms. Rachel Baby Girls Tee and Shorts Set (0-9M) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4ANUqp7": { price: 3.38, priceAt: "2026-12-01" },
  // kids#1 PAW Patrol Toddler Pajama Set (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3Vfu4xm": { price: 4.5, priceAt: "2026-12-01" },
  // kids#3 SpongeBob Toddler Pajama Set (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4eUyq3F": { price: 5.4, priceAt: "2026-12-01" },
  // kids#4 Disney Princess Toddler Pajama Set, Pink (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4lc3orK": { price: 5.4, priceAt: "2026-12-01" },
  // kids#5 Disney Princess Toddler One-Piece Sleeper (2T-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4kzGB9d": { price: 5.4, priceAt: "2026-12-01" },
  // kids#7 Care Bears Toddler One-Piece Sleeper (2T-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zGPOjQ": { price: 5.4, priceAt: "2026-12-01" },
  // kids#8 Minnie Mouse Toddler One-Piece Sleeper (2T-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48I4xQr": { price: 5.4, priceAt: "2026-12-01" },
  // kids#10 Grinch Toddler Fleece Robe (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4jBxIKf": { price: 6.3, priceAt: "2026-12-01" },
  // kids#15 Super Mario Kids Pajama Set, Purple (4-16) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4A7xCkw": { price: 7, priceAt: "2026-12-01" },
  // kids#16 Super Mario Kids Pajama Set, Blue (4-16) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AQzIVE": { price: 7, priceAt: "2026-12-01" },
  // kids#17 Hello Kitty Kids Pajama Set, Red (4-16) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tlQ2eK": { price: 7, priceAt: "2026-12-01" },
  // kids#20 Jurassic World Kids Pajama Set (4-16) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3Vg2vDU": { price: 7, priceAt: "2026-12-01" },
  // kids#21 Sonic Kids Pajama Set (4-16) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tfD9Tf": { price: 7, priceAt: "2026-12-01" },
  // kids#22 Teenage Mutant Ninja Turtles Kids Pajama Set (4-16) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3Vj4Kqe": { price: 7, priceAt: "2026-12-01" },
  // kids#23 Toy Story Kids Pajama Set (4-16) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tgDB3I": { price: 7, priceAt: "2026-12-01" },
  // kids#25 Lilo & Stitch Toddler Girls Beanie and Gloves Set (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4jb5wgJ": { price: 7, priceAt: "2026-12-01" },
  // kids#28 Toy Story Toddler Coat-Top Pajama Set (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4eVQ07i": { price: 7.19, priceAt: "2026-12-01" },
  // kids#29 PAW Patrol Toddler Coat-Top Pajama Set (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AXpPpv": { price: 7.19, priceAt: "2026-12-01" },
  // kids#30 Hello Kitty Toddler Coat-Top Pajama Set (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4iW9on6": { price: 7.19, priceAt: "2026-12-01" },
  // kids#31 Strawberry Shortcake Toddler Coat-Top Pajama Set (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48Ej3ZE": { price: 7.19, priceAt: "2026-12-01" },
  // kids#32 Mickey Mouse Toddler Coat-Top Pajama Set (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4j1P1VH": { price: 7.19, priceAt: "2026-12-01" },
  // kids#33 Tonka Toddler Coat-Top Pajama Set (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VHakCW": { price: 7.19, priceAt: "2026-12-01" },
  // kids#35 Safari Ltd. Energy Ball Science Toy (12-01 sweep, other): JCPenney ppm6100024378 (id) ORIGINAL reg 7.63; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/WHKsiknGl8b": { price: 7.63, priceAt: "2026-12-01" },
  // kids#36 Ms. Rachel Talk With Me Phone (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48Tw9SO": { price: 7.77, priceAt: "2026-12-01" },
  // kids#38 Play-Doh Fun Factory Starter Set (12-01 sweep, other): JCPenney ppr5008551588 (id) SALE reg 10.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/nz2t3xiGl8b": { price: 7.99, priceAt: "2026-12-01" },
  // kids#45 Bandai Movie Monster Series Chibi Godzilla Figure (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4A8gR8F": { price: 9.59, priceAt: "2026-12-01" },
  // kids#49 Kanoodle Brain Teaser Puzzle Game (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VhAV9B": { price: 9.99, priceAt: "2026-12-01" },
  // kids#51 Minnie Mouse Toddler Patriotic Tee (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4j9FpqC": { price: 10, priceAt: "2026-12-01" },
  // kids#52 Barbie Snowboarder Doll with Color-Change Snowboard (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/49hrhqI": { price: 10, priceAt: "2026-12-01" },
  // kids#53 Barbie Malibu Camping Doll Set with Puppy (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4fr3Uys": { price: 10, priceAt: "2026-12-01" },
  // kids#55 NERF Elite 2.0 Commander RD-6 Blaster (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CubG4B": { price: 10.88, priceAt: "2026-12-01" },
  // kids#56 Disney Eeyore Mini Bean Bag Plush (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4ku91Bo": { price: 11.04, priceAt: "2026-12-01" },
  // kids#60 Spike the Fine Motor Hedgehog (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4kCpCTE": { price: 11.97, priceAt: "2026-12-01" },
  // kids#61 Stitch Toddler Patriotic Tee (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4jamQm7": { price: 11.97, priceAt: "2026-12-01" },
  // kids#64 Carson BugView Bug Catcher with 5x Magnifier (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4CqoeKf": { price: 11.99, priceAt: "2026-12-01" },
  // kids#68 Minnie Mouse Toddler Coat-Top Pajama Set (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4fPIaMM": { price: 12.98, priceAt: "2026-12-01" },
  // kids#69 Disney Princess Toddler Coat-Top Pajama Set (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tjUhqV": { price: 12.98, priceAt: "2026-12-01" },
  // kids#70 Barbie Toddler Coat-Top Pajama Set, Pink (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4lbUIl6": { price: 12.98, priceAt: "2026-12-01" },
  // kids#72 Toy Story Toddler Patriotic Tee (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4A1HtrP": { price: 14, priceAt: "2026-12-01" },
  // kids#73 Mickey Mouse Toddler Patriotic Tee (12M-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/3X7CzuU": { price: 14, priceAt: "2026-12-01" },
  // kids#81 Banzai Kids Inflatable Mega Boxing Gloves (12-01 sweep, other): JCPenney ppr5007752327 (id) ORIGINAL reg 14.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/wY4lB4nGl8b": { price: 14.99, priceAt: "2026-12-01" },
  // kids#82 FunMagic Magnetic Tiles Building Set (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4tiOeD6": { price: 14.99, priceAt: "2026-12-01" },
  // kids#85 Barbie Toddler Coat-Top Pajama Set (2T-5T) (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4eWzgNd": { price: 15.99, priceAt: "2026-12-01" },
  // kids#90 Kinetic Sand Squish N' Create Set (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4jJEw8H": { price: 16.89, priceAt: "2026-12-01" },
  // kids#115 What Do You Meme Color Stack Board Game (12-01 sweep, other): JCPenney ppr5008745357 (id) SALE reg 35.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/C7qabzgGl8b": { price: 19.99, priceAt: "2026-12-01" },
  // kids#117 Disney Mickey Mouse Fishing Set (12-01 sweep, other): JCPenney ppr5008232656 (id) CLEARANCE reg 40.0; atp=True; Unavailable for Pickup / Available for Shipping
  "https://mavely.app.link/fd1RVunGl8b": { price: 19.99, priceAt: "2026-12-01" },
  // kids#122 Disney Minnie Mouse Cell Phone Toy Playset (12-01 sweep, other): JCPenney ppr5008542862 (id) ORIGINAL reg 20.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/F0aXA3iGl8b": { price: 20, priceAt: "2026-12-01" },
  // kids#129 The Elf on the Shelf Advent Calendar Story and Activity Collection (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zIzr6p": { price: 21.56, priceAt: "2026-12-01" },
  // kids#142 GBruno Toddler Learning Tablet (12-01 sweep, other): JCPenney ppm6100132572 (id) ORIGINAL reg 28.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/zDsVGZpGl8b": { price: 22.99, priceAt: "2026-12-01" },
  // kids#143 Crocs Kids' Classic Clog (12-01 sweep, shopmyA): crocs.com Kids Classic Clog $23
  "https://go.shopmy.us/p-110135306": { price: 23, priceAt: "2026-12-01" },
  // kids#158 Crocs Kids' Classic Cozzzy Slipper (12-01 sweep, shopmyA): crocs.com Kids Cozzzy Slipper $25
  "https://go.shopmy.us/p-110137252": { price: 25, priceAt: "2026-12-01" },
  // kids#166 Tickle Me Elmo Giggle Max (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tC21ov": { price: 29.97, priceAt: "2026-12-01" },
  // kids#194 Beast Kingdom Dynamic 8ction Heroes DC The Flash Figure (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4B0cOLP": { price: 43.99, priceAt: "2026-12-01" },
  // kids#195 Fisher-Price Little People My Mario Adventure Playset (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4jpdmER": { price: 44.97, priceAt: "2026-12-01" },
  // kids#200 PAW Patrol Dino Movie Megasaurus Vehicle (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4kDcnCb": { price: 49.97, priceAt: "2026-12-01" },
  // kids#201 Primal Hatch Megalodon Hatching Egg (12-01 sweep, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/49pR6oy": { price: 49.97, priceAt: "2026-12-01" },
  // kids#230 Gskyer Telescope (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4zRW7RF": { price: 86.99, priceAt: "2026-12-01" },
  // kids#238 Costway 6V Kids Ride-On Train with Track (12-01 sweep, other): JCPenney ppm6100050868 (id) SALE reg 309.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/Qw4Y2djGl8b": { price: 99.99, priceAt: "2026-12-01" },
  // kids#239 Madame Alexander 19" Newborn Nursery Baby Doll, Little Sweetheart (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4krstyF": { price: 104.99, priceAt: "2026-12-01" },
  // kids#240 Usagi Yojimbo x TMNT Leonardo 7" Action Figures, Summer Edition (1 of 750) (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4ja2TvF": { price: 112.5, priceAt: "2026-12-01" },
  // kids#241 Madame Alexander 8" Library Chic Collectible Doll (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4kxFTcw": { price: 116.87, priceAt: "2026-12-01" },
  // kids#244 Segway Ninebot C2 Go Kids Scooter (12-01 sweep, walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4tv0IYD": { price: 127.49, priceAt: "2026-12-01" },
  // kids#250 Costway 24V Kids Ride-On Electric ATV (12-01 sweep, other): JCPenney ppm6100050834 (id) SALE reg 349.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/FFeATSiGl8b": { price: 149.99, priceAt: "2026-12-01" },
  // her Crocs Classic Cozzzy Slippers, Pink Milk (guides audit 12-01 A1-1): the in-stock size's link 4joeVlg is item
  // 20912820216 (~/.lh-shots/covers-swaps-1201/links.txt), read 12-01 on walmart.com/ip/20912820216 at $25.00, sold by
  // Crocs Inc. (~/.lh-shots/price-sweep-1201/OWNER-SOLD-OUT.md, Walmart size swaps), so it is not an 11-26 price.
  "https://walmrt.us/4joeVlg": { price: 25, priceAt: "2026-12-01" },
};

/** The as-of day a pick shows: the re-check day when one lists this link at this exact price and is newer, else `priceAt`. */
export function recheckedPriceAt(href, price, priceAt) {
  const r = PRICE_RECHECKS[href];
  if (!r || r.price !== price || typeof priceAt !== "string" || r.priceAt <= priceAt) return priceAt;
  return r.priceAt;
}
