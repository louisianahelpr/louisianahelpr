/**
 * SOLD OUT, HIDDEN UNTIL BACK (owner 2026-12-01 by pop-up, on the sold-out owner picks of the 12-01 price + stock sweep:
 * "Hide until back"). Each link below was read sold out on 2026-11-30/12-01 on the product's own plain page
 * (~/.lh-shots/price-sweep-1201/confirmed.json: needs-owner and swap rows; never one of our affiliate links).
 *
 * Hidden, never deleted: the row stays in its builder's rows (Her, Him/Kids, a theme's rows file, the Desktop research)
 * and only the page chunk leaves it out. The Her and Him/Kids builders, the themed guides' chunk (themeChunkPicks) and
 * the generator's final write (scripts/gift-guide-picks.mjs) drop these links, so the live chunk every installed app
 * reads (src/lib/liveGuideData.ts) loses them at once, with no app update. To bring one back when it is in stock again,
 * delete its line here and regenerate (the chunk writers: scripts/kids-theme-moves.mjs, themePicks1124, her1121Picks,
 * him1121Picks); the pick returns at its old place in the price order.
 *
 * "out": sold out, no exact in-stock option (or only a different color/size set the owner did not pick).
 * "swap": the same item is in stock in another size (Walmart); hidden until a walmrt.us link for that size is made the
 *   established way (Walmart Creator "get link"), then the swap replaces the link and the line comes off.
 * The list for the owner: ~/.lh-shots/price-sweep-1201/OWNER-SOLD-OUT.md.
 * Guard: src/test/giftGuideSoldOut1201.test.ts.
 */

export const SOLD_OUT_AT_1201 = "2026-12-01";

/** @type {Record<string, "out" | "swap">} exact link -> why it is hidden (with the guide#index it sat at on 12-01). */
export const SOLD_OUT_1201 = {
  // her#67 Good Molecules Caffeine Energizing Hydrogel Eye Patches (sold out): goodmolecules.com/s/good-molecules-caffeine-energizing-hydrogel-eye-patches-60ct: 60ct greyed out, 60ct 2-pack shows SOLD OUT with a back-in-stock for...
  "https://go.shopmy.us/p-109147619": "out",
  // her#81 Magic Puzzle Company The Festive Factory 1000-Piece Puzzle (sold out): target.com search "magic puzzle company festive factory": only Golden Goose, Spooky Shire, Drippy Trip ($14.99) listed; Festive Factory not available ...
  "https://mavely.app.link/Etc8x0jLk8b": "out",
  // her#82 Fantaslook Women's Two-Piece Lounge Set (sold out): walmart.com/ip/17045518366 (Black, L) OUT_OF_STOCK; Black is OOS in every size. Other colors of same set in stock at $19.99 (e.g. Beige L ip/17035770276,...
  "https://walmrt.us/4jgbfSw": "out",
  // her#117 Crocs Classic Cozzzy Slippers, Pink Milk (swap): walmart.com/ip/20790758007 (Pink Milk M6/W8) OUT_OF_STOCK; Pink Milk in stock in other sizes at $25.00, sold by Crocs Inc.
  "https://walmrt.us/4f01xT8": "swap",
  // her#170 Beekman 1802 Kindness Cafe 6-Piece Set (sold out): beekman1802.com/products/the-kindness-cafe-6pc-whipped-treats-gift-set: $43.20 (compare-at $72), available=false
  "https://go.shopmy.us/p-107965795": "out",
  // her#175 Toups and Co Travel Tallow Set (sold out): toupsandco.com/products/travel-tallow-set: available=false ($45, compare-at $55)
  "https://go.shopmy.us/p-108155377": "out",
  // her#226 Beis East To West Tote, Olive (sold out): beistravel.com sells only the Black and Maple East To West Totes. The Personalized East To West Tote listing has an Olive variant at $118, but it is m...
  "https://go.shopmy.us/p-103889854": "out",
  // her#255 Sleep Crown Classic Pillow, White Silk and Bamboo (sold out): sleepcrown.com/products/sleep-crown-classic-with-case: every variant available=false, including White Sopia Duet 50% Silk + 50% Bamboo at $289. The pi...
  "https://go.shopmy.us/p-109143437": "out",
  // him#54 Magnetic Wireless 10000mAh Power Bank (sold out): walmart.com/ip/16191501363 (Black 10000mAh) OUT_OF_STOCK at $23.99, seller BTOOTOS; only in-stock variant is Satin Black 5000mAh (different capacity, ...
  "https://walmrt.us/4kwPr7B": "out",
  // him#98 Smathers & Branson Wood Duck Decoy Bottle Opener (sold out): smathersandbranson.com/products/wood-duck-decoy-needlepoint-bottle-opener-antique-blue: Antique Blue $35, available=false
  "https://go.shopmy.us/p-108628348": "out",
  // him#150 Smathers & Branson LSU Flask (sold out): No plain LSU Flask in smathersandbranson.com search for 'LSU flask'. The lsu-needlepoint-flask and lsu-flask product URLs return 404. Only the Monogra...
  "https://go.shopmy.us/p-108628018": "out",
  // him#153 Smathers & Branson Upland Shoot Sunglass Strap (sold out): smathersandbranson.com/products/upland-shoot-sunglass-strap: $79.50, available=false
  "https://go.shopmy.us/p-108628379": "out",
  // him#165 Smathers & Branson LSU Driver Headcover (sold out): smathersandbranson.com/products/lsu-driver-headcover: Royal Purple/White Leather $110, available=false
  "https://go.shopmy.us/p-108628274": "out",
  // him#188 Smathers & Branson LSU Bi-Fold Wallet (sold out): smathersandbranson.com/products/lsu-needlepoint-bi-fold-wallet: LSU Wallet (Purple) $170, available=false. The Monogrammed LSU Wallet ($195) is a diff...
  "https://go.shopmy.us/p-108628276": "out",
  // kids#6 Grinch Toddler Pajama Set, Red (12M-5T) (swap): walmart.com/ip/20398568986 (Grinch red, 18M) OUT_OF_STOCK; same Grinch red set in stock 12M/2T/3T at $5.40, sold by Walmart.
  "https://walmrt.us/4zETfHG": "swap",
  // kids#11 Strawberry Shortcake Toddler Fleece Robe (12M-5T) (swap): walmart.com/ip/20398618096 (3T) OUT_OF_STOCK; same Strawberry Shortcake pink robe in stock 2T/18M/12M at $6.30, Walmart.
  "https://walmrt.us/4jaUUPc": "swap",
  // kids#12 Minnie Mouse Toddler Fleece Robe (12M-5T) (swap): walmart.com/ip/20335801879 (18M) OUT_OF_STOCK at $6.30 (not $12.98); Minnie pink robe in stock only in 12M at $6.30, Walmart.
  "https://walmrt.us/4jb5vcF": "swap",
  // kids#16 Hello Kitty Kids Pajama Set, Purple (4-16) (sold out): walmart.com/ip/20160254345 has no price/variant data (unpublished), OUT_OF_STOCK. No Hello Kitty purple variant exists in the listing; only Hello Kitt...
  "https://walmrt.us/4AaBwJk": "out",
  // kids#18 Frozen Kids Pajama Set (4-16) (sold out): walmart.com/ip/20160254339 OUT_OF_STOCK; Frozen blue is 0/3 sizes in stock.
  "https://walmrt.us/4eZnjGG": "out",
  // kids#24 Barbie Kids Pajama Set (4-16) (sold out): walmart.com/ip/20180056418 OUT_OF_STOCK; Barbie white is 0/2 sizes in stock.
  "https://walmrt.us/4tl8fZF": "out",
  // kids#27 Hello Kitty Toddler Girls Beanie and Gloves Set (sold out): walmart.com/ip/20493453524 OUT_OF_STOCK; Hello Kitty is the only variant of that design and it is out.
  "https://walmrt.us/4fqQX7K": "out",
  // kids#80 Skillmatics Aqua Puffs Animals (sold out): walmart.com/ip/19215805555 (31-piece) OUT_OF_STOCK, seller Skillmatics USA; only the 34-piece variant is in stock at $24.97 (different set).
  "https://walmrt.us/4B0fWqT": "out",
  // kids#111 UUGEE Advent Calendar, 24 Pull-Back Cars (sold out): walmart.com/ip/8367716510 OUT_OF_STOCK, seller UUGEE; no in-stock variant.
  "https://walmrt.us/4jcx3OU": "out",
  // kids#114 Disney Mickey Mouse Clubhouse Grill Set (sold out): jcpenney.com/p/x/ppr5008819397: inventory atp=false, sku-offering NotAvailable; price 21.24
  "https://mavely.app.link/VjBJoCXDl8b": "out",
  // kids#130 Sendida Kids Washable Makeup Kit, 54 Pieces (sold out): walmart.com/ip/379345756 OUT_OF_STOCK at $29.99, seller Sendida (3P).
  "https://walmrt.us/3Xx5Qzj": "out",
  // monster-jam#8 Monster Jam Toddler Boys Button-Down Work Shirt with Patches (12M-5T) (swap): walmart.com/ip/17786457707 (12M) OUT_OF_STOCK; same shirt in stock only in 18M at $3.98, Walmart.
  "https://walmrt.us/4jcFSs7": "swap",
  // monster-jam#26 Monster Jam Toddler Boys Graphic Crewneck Sweatshirt (12M-5T) (swap): walmart.com/ip/20438407515 (3T) OUT_OF_STOCK at $13.98; same collegiate-green sweatshirt in stock 12M/18M/2T at $13.98 (price also up from $6).
  "https://walmrt.us/4eTKGkR": "swap",
  // monster-jam#27 Monster Jam Toddler Pajama Set, 2-Piece (swap): walmart.com/ip/20197921107 (3T) OUT_OF_STOCK; same Monster Jam natural set in stock 18M/12M at $6.00, Walmart.
  "https://walmrt.us/4AQqOHY": "swap",
  // monster-jam#38 Monster Jam Toddler Boys Sweatshirt and Jogger Set (12M-5T) (sold out): walmart.com/ip/20380651015 OUT_OF_STOCK; Monster Jam Baltic is 0/6 sizes in stock (other in-stock colors are Paw Patrol/Frozen/Gabby, not Monster Jam)...
  "https://walmrt.us/4jA8RYe": "out",
  // monster-jam#39 Monster Jam Boys Short Sleeve Pajama Set, 2-Piece (4-12) (sold out): walmart.com/ip/19578900331 OUT_OF_STOCK; Monster Jam green out in every size.
  "https://walmrt.us/4j3ikWo": "out",
  // monster-jam#42 Monster Jam Dalmatian 1:64 Die-Cast Truck (sold out): walmart.com/ip/19641324157 OUT_OF_STOCK, seller ToyBurg.
  "https://walmrt.us/4ASmRCj": "out",
  // monster-jam#49 Monster Jam Toddler Plush Quarter-Zip Jacket (sold out): walmart.com/ip/20417263112 OUT_OF_STOCK at $6.99; Monster Jam green out in every size.
  "https://walmrt.us/4zEOBJE": "out",
  // monster-jam#52 Monster Jam Kids Slip-On Sneakers (toddler to big kid) (swap): walmart.com/ip/20646515557 (8 toddler) OUT_OF_STOCK; same sneaker in stock 7T, 1 and 2 little kid at $9.00, Walmart.
  "https://walmrt.us/4jb9tSG": "swap",
  // monster-jam#59 Monster Jam Boys Long Sleeve Pajama Set, 2-Piece (swap): walmart.com/ip/20379569933 (orange M8) OUT_OF_STOCK at $8.00; same orange set in stock XS 4/5 at $8.00, Walmart.
  "https://walmrt.us/4iUloWc": "swap",
  // monster-jam#82 Monster Jam Toddler Boys Tee and Shortalls Set (12M-5T) (swap): walmart.com/ip/19493457038 (jet black 12M) OUT_OF_STOCK at $8.99; same jet black set in stock 18M $12.59 and 5T $8.99.
  "https://walmrt.us/48DrEvG": "swap",
  // monster-jam#88 Monster Jam Scooby-Doo 1:64 Die-Cast Truck (sold out): walmart.com/ip/447291821 OUT_OF_STOCK, seller ToyBurg.
  "https://walmrt.us/4jbhgQx": "out",
  // monster-jam#92 Monster Jam Boys Sweatshirt and Joggers Set, 2-Piece (4-16) (swap): walmart.com/ip/20216570671 (sycamore L 10-12) OUT_OF_STOCK at $22.98; same sycamore set in stock XL 14-16 and S 6-7 at $22.98 (price also up from $14)...
  "https://walmrt.us/4jBKeKI": "swap",
  // monster-jam#121 Monster Jam Bakugan Dragonoid vs. Batman Trucks, 1:64 (sold out): walmart.com/ip/286497501 OUT_OF_STOCK, seller ToyBurg.
  "https://walmrt.us/4CoeT5s": "out",
  // monster-jam#137 Eurographics Monster Jam El Toro Loco 100-Piece Puzzle and Lunch Box (sold out): jcpenney.com/p/x/ppr5008568857: inventory atp=false, sku-offering NotAvailable; price 19.99
  "https://mavely.app.link/4IYMKV4Cl8b": "out",
  // monster-jam#226 Monster Jam Boys' Fleece Beanie with Ear Flaps (sold out): jcpenney.com/p/x/ppm6100035221: inventory atp=false, sku-offering NotAvailable; no price
  "https://mavely.app.link/fZOwJl7Cl8b": "out",
  // bluey#102 Bluey Toddler Girls Underwear, 7-Pack (sold out): Macy's ID 18390763: re-checked 12-01 ~2:05 AM CST via macys.com product data (available=false) on a fresh load; page shows 'This item is unavailable'
  "https://go.shopmy.us/p-110721922": "out",
  // bluey#117 Bluey Food Truck Transforming 7-Piece Playset (sold out): Macy's ID 23307121: re-checked 12-01 ~2:05 AM CST (available=false); 'This item is unavailable'
  "https://go.shopmy.us/p-110711960": "out",
  // bluey#137 Bluey Plush Hugger + Silk Touch Throw Set, 50 x 60 (sold out): walmart.com/ip/2739305834 OUT_OF_STOCK, seller THE NORTHWEST; no in-stock variant of that design.
  "https://walmrt.us/4ANcOhV": "out",
  // bluey#185 Bluey Bingo Chat Mates Talking Figure with Scooter (sold out): Macy's ID 23307127: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110721687": "out",
  // bluey#212 Bluey Fly Wheels Cruiser, 10 in Ride-On (sold out): Macy's ID 19086455: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110713081": "out",
  // bluey#240 Bluey Sing-Along Light-Up Keyboard (sold out): Macy's ID 26970765: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110713587": "out",
  // bluey#248 Bluey Shopping Cart Ride-On, Sound-Activated (sold out): Macy's ID 25854207: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110713276": "out",
  // bluey#251 VTech Bluey Road Trip Electronic Playset (sold out): Macy's ID 23377095: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110712634": "out",
  // bluey#276 Bluey Sister Hugs & Smiles 4-Piece Twin Quilt Set (sold out): walmart.com/ip/14663918129 OUT_OF_STOCK, seller Brand Store Direct LLC; no in-stock variant.
  "https://walmrt.us/3VfsITi": "out",
  // marvel#40 Spidey and Friends Toddler 3D Slippers (sold out): walmart.com/ip/20485707767 OUT_OF_STOCK; new Spider-Man design out in every size.
  "https://walmrt.us/48FVRtT": "out",
  // marvel#128, lego#72 LEGO Marvel Spider-Man Car vs. Venomized Wolverine (sold out): jcpenney.com/p/x/ppr5008701777: inventory atp=false, sku-offering NotAvailable; price 19.99
  "https://mavely.app.link/vDxHOixGl8b": "out",
  // marvel#193 eKids Spider-Man Kids' Digital Camera (sold out): Macy's ID 25049938: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110879722": "out",
  // marvel#214 eKids Spider-Man Bluetooth Kids' Headphones (sold out): Macy's ID 25276919: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110881359": "out",
  // marvel#292 Spider-Man My Rock Band 3-in-1 Electronic Drum Set (sold out): Macy's ID 28626417: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110881128": "out",
  // kpop-demon-hunters#31 HUNTR/X Girls' Collage Tee (White) (sold out): JCPenney ppr5008622338: product API returns 404 (page gone) on fresh check 12-01
  "https://mavely.app.link/svcdjvDGl8b": "out",
  // kpop-demon-hunters#117 KPop Demon Hunters Mini Bluetooth Karaoke Speaker + Mic (sold out): walmart.com/ip/19672519203 OUT_OF_STOCK, sold by Walmart.com.
  "https://walmrt.us/4CnARWr": "out",
  // kpop-demon-hunters#124 HUNTR/X Girls' Fleece Hoodie (Black) (sold out): JCPenney ppr5008740392: product API returns 404 (page gone) on fresh check 12-01
  "https://mavely.app.link/o4HcTjAGl8b": "out",
  // kpop-demon-hunters#142 KPop Demon Hunters Rumi, Zoey & Mira Friendship set (sold out): Macy's ID 28339039: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110921182": "out",
  // kpop-demon-hunters#157 KPop Demon Hunters Rumi Deluxe Fashion Doll (sold out): Macy's ID 27015095: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110918397": "out",
  // pokemon#130 Ravensburger Pokémon Labyrinth Board Game (sold out): walmart.com/ip/477652959 OUT_OF_STOCK, sold by Walmart.com.
  "https://walmrt.us/4jbMx5Q": "out",
  // minecraft#96, lego#71 LEGO Minecraft The Pale Garden (sold out): jcpenney.com/p/x/ppr5008701764: inventory atp=false, sku-offering NotAvailable; price 19.99
  "https://mavely.app.link/St66tW8Gl8b": "out",
  // minecraft#97 LEGO Minecraft The Warden Encounter (21274) (sold out): jcpenney.com/p/x/ppr5008701762: inventory atp=false, sku-offering NotAvailable; price 19.99
  "https://mavely.app.link/XhvsuerHl8b": "out",
  // minecraft#198 Minecraft Twisted Warden & Soul Corrupted Creeper (sold out): Macy's ID 27877955: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110916822": "out",
  // minecraft#211 Minecraft Dungeons Ultimate Edition (Nintendo Switch) (sold out): Macy's ID 15186840: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110918100": "out",
  // minecraft#216 LEGO Minecraft Wither Battle 21590 (sold out): Macy's ID 25839311: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110916687": "out",
  // hot-wheels#47 Hot Wheels Boys' Pom-Pom Beanie and Gloves Set (sold out): Macy's ID 27629114: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110867212": "out",
  // hot-wheels#54 Hot Wheels Boys Tank and Shorts Set, 2-Piece (2-6) (sold out): walmart.com/ip/15605312819 OUT_OF_STOCK, seller PatPat; blue set out in every size.
  "https://walmrt.us/4j00dSJ": "out",
  // hot-wheels#69 Hot Wheels City Croc Pizza Attack Playset (sold out): Macy's ID 27934360: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110866824": "out",
  // hot-wheels#73 Hot Wheels Scuderia Ferrari HP Formula 1 Hamilton (sold out): Macy's ID 28525630: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110864462": "out",
  // hot-wheels#124 Hot Wheels Advent Calendar with 10 Toy Vehicles (sold out): Macy's ID 27934393: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110865146": "out",
  // hot-wheels#131 Hot Wheels Rapid Launch & Loop Crank-Powered Playset (sold out): Macy's ID 27934358: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110865020": "out",
  // hot-wheels#132 Hot Wheels Spider-Man & Hulk Slam-Launch Track Set (sold out): Macy's ID 27934426: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110865253": "out",
  // hot-wheels#190 Hot Wheels Monster Trucks Tiger Shark Climber RC (sold out): Macy's ID 23113351: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110865330": "out",
  // lego#79 LEGO Creator 3-in-1 Retro Gaming Console (sold out): jcpenney.com/p/x/ppr5008701769: inventory atp=false, sku-offering NotAvailable; price 19.99
  "https://mavely.app.link/KdUQBFPHl8b": "out",
  // ROUND 2 (~/.lh-shots/price-sweep-1201/FIXES-r2.md, confirmed-r2.json; read 12-01).
  // her#44 Kitsch Hair Perfume, Warm Sugar (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B0DXWP12C8?tag=louisianahelpr-20": "out",
  // her#53 Kiehl's Ultimate Strength Hand Salve, 2.5 oz (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B00EKT4MCY?tag=louisianahelpr-20": "out",
  // her#60 Kiehl's Buttermask for Lips (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B07V5X4KDZ?tag=louisianahelpr-20": "out",
  // her#63 Lancôme Juicy Tubes Lip Gloss (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B08LHFXTX7?tag=louisianahelpr-20": "out",
  // her#68 Kiehl's Ultra Facial Cream, 0.95 oz (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B016Z69QF2?tag=louisianahelpr-20": "out",
  // her#73 Kitsch XL Microfiber Hair Towel Wrap (sold out; round 2): Linked page: no buy box, 'Currently unavailable/No featured offers'. Only other color in stock found: Blush Checkered B0DT1H4XTW at $30.37 (not our color/price)
  "https://www.amazon.com/dp/B0CDF7GJ4Y?tag=louisianahelpr-20": "out",
  // her#82 Lancôme Les Ô Juicy Hair and Body Mist, 3 oz (sold out; round 2): Fresh load: no buy box, only 'See All Buying Options' / no featured offers
  "https://www.amazon.com/dp/B0GQJPHLK7?tag=louisianahelpr-20": "out",
  // her#92 Lancôme Lip Idôle Butterglow Lip Balm (sold out; round 2): Fresh load: no buy box, only 'See All Buying Options'
  "https://www.amazon.com/dp/B0CTL1F8LW?tag=louisianahelpr-20": "out",
  // her#95 TULA Spresso Energizing Eye Balm (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B0C7LTPXBV?tag=louisianahelpr-20": "out",
  // her#98 Lancôme Idôle Eau de Parfum, 0.35 oz (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B092W4P1N9?tag=louisianahelpr-20": "out",
  // her#106 Talk About Good! Cookbook (sold out; round 2): Fresh load: no add-to-cart for new; only a single used copy ('Only 1 left')
  "https://www.amazon.com/dp/0935032029?tag=louisianahelpr-20": "out",
  // her#115 Lancôme La Vie Est Belle Very Cherry Eau de Parfum, 0.34 oz (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B0GQJRMLG4?tag=louisianahelpr-20": "out",
  // her#116 Lancôme La Vie Est Belle La Vie Vanille Nude Eau de Parfum, 0.34 oz (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B0F22N1MNV?tag=louisianahelpr-20": "out",
  // her#122 Sol de Janeiro Cheirosa Sol & Go Mini Perfume Mist (sold out; round 2): Rendered page 12-1: 'Currently unavailable. We don't know when or if this item will be back in stock.' (first fetch showed $36 with 'Only 2 left', which has since sold ou...
  "https://www.amazon.com/dp/B0H42QZ8BW?tag=louisianahelpr-20": "out",
  // her#125 Kiehl's Avocado Eye Treatment, 0.5 oz (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B000S97MAY?tag=louisianahelpr-20": "out",
  // her#126 nodpod Weighted Sleep Mask (sold out; round 2): Two fresh loads: no price, no add-to-cart/buy box
  "https://www.amazon.com/dp/B0B1RWJ4QJ?tag=louisianahelpr-20": "out",
  // her#136 Kiehl's Creme de Corps Dry Body Oil, 5.9 oz (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B077Y7CTR8?tag=louisianahelpr-20": "out",
  // her#137 Matador Global Travel Adapter (sold out; round 2): Two fresh loads: no price, no buy box
  "https://www.amazon.com/dp/B0F41DGFXT?tag=louisianahelpr-20": "out",
  // her#140 Lancôme Génifique Ultimate Recovery Serum (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B0DM3S16NM?tag=louisianahelpr-20": "out",
  // her#156 ZDEER GS5 Heated Gua Sha Tool (sold out; round 2): Two fresh loads: no price, no buy box
  "https://www.amazon.com/dp/B0FPCH9S11?tag=louisianahelpr-20": "out",
  // her#159 HydroJug Sport 32 oz Water Bottle, Mocha Tortoise (sold out; round 2): Linked 32 oz Mocha Tortoise child: no buy box. Only 20 oz siblings are in stock ($20.99-$25.49)
  "https://www.amazon.com/dp/B0HKYH5TF2?tag=louisianahelpr-20": "out",
  // her#162 Kiehl's Ultra Facial Moisturizer, 4.2 oz (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B002LK0GAQ?tag=louisianahelpr-20": "out",
  // her#163 TRUFF Chef Starter Kit, Set of 3 (sold out; round 2): Two fresh loads: no price, no buy box
  "https://www.amazon.com/dp/B0BGQT41ZZ?tag=louisianahelpr-20": "out",
  // her#166 Kiehl's Midnight Recovery Cloud Cream, 1.7 oz (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B0BJBT1WQJ?tag=louisianahelpr-20": "out",
  // her#213 Kiehl's Midnight Recovery Concentrate, 3.4 oz (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B00E1HJLEY?tag=louisianahelpr-20": "out",
  // her#246 Skylight Calendar 2, 15 in., White (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B0G618GK4S?tag=louisianahelpr-20": "out",
  // him#5 CRAFTSMAN Keychain Tape Measure, 6 ft (sold out; round 2): Fresh load: 'Currently unavailable', no featured offers, no buy box
  "https://www.amazon.com/dp/B0BM5XZFWM?tag=louisianahelpr-20": "out",
  // him#112 SITKA Mid Pro Trucker Hat (sold out; round 2): Linked child (Oak, One Size): no buy box, See All Buying Options only. None of the first 6 other colors had a buy box either
  "https://www.amazon.com/dp/B0CSJ4TC52?tag=louisianahelpr-20": "out",
  // him#131 Catch Co Mystery Tackle Box, Bass (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B09ZK1VTWG?tag=louisianahelpr-20": "out",
  // kids#94 Polly Pocket Dream Treat Unicorn Compact (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B0G441FJ3G?tag=louisianahelpr-20": "out",
  // kids#119 Owala FreeSip Kids Water Bottle, 16 oz (sold out; round 2): Linked 16 oz child: no buy box. The only in-stock options found are 32/40 oz adult bottles, which are not the same product
  "https://www.amazon.com/dp/B0CRC73JTS?tag=louisianahelpr-20": "out",
  // kids#143 Skillmatics Aqua Puffs Christmas Ornaments (sold out; round 2): Rendered page for the Christmas Ornaments child: 'Currently unavailable'. The $19.37 the flagger saw is the Animals variant
  "https://www.amazon.com/dp/B0HGX9TVW6?tag=louisianahelpr-20": "out",
};

/**
 * SOLD OUT BUT STILL SHOWN: ON ITS GUIDE'S COVER. These are sold out too, but each is drawn on its guide's cover, and a
 * cover shows only products its guide lists (owner 11-20, src/test/giftGuideCoversMatchGuide.test.ts). Each stays on the
 * page until its cover is redrawn without it; then its line moves up into SOLD_OUT_1201. Not filtered.
 */
export const SOLD_OUT_ON_COVER_1201 = {
  // monster-jam#14 Monster Jam Grave Digger Toddler Slippers (sold out): walmart.com/ip/20486954743 OUT_OF_STOCK at $7.32; Grave Digger slippers out in every size.
  "https://walmrt.us/4CcMa3A": "out",
  // bluey#307 Bluey's Light and Surprise Heeler House (21 in) (sold out): walmart.com/ip/19624208010 OUT_OF_STOCK ($172.56), sold by Walmart.com.
  "https://walmrt.us/4kzyQjC": "out",
  // marvel#56 Marvel Spider-Man Hero Mask (sold out): walmart.com/ip/632019930 OUT_OF_STOCK, sold by Walmart.com.
  "https://walmrt.us/4zCOhLt": "out",
  // kpop-demon-hunters#36 KPop Demon Hunters Girls Slippers (swap): walmart.com/ip/20234963776 (white 13/1 little kid) OUT_OF_STOCK at $5.00; same white slipper in stock 2/3 little kid, 4/5 and 6 big kid at $5.00, Walm...
  "https://walmrt.us/4AQxuWv": "swap",
  // kpop-demon-hunters#134 KPop Demon Hunters Zoey Fashion Doll (sold out): Macy's ID 27015089: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110918497": "out",
  // minecraft#165 Minecraft My Pet Creeper Interactive Toy (sold out): Macy's ID 27877954: re-checked 12-01 ~2:05 AM CST (available=false); unavailable
  "https://go.shopmy.us/p-110916346": "out",
  // ROUND 2: on the Kids cover.
  // kids#236 Toniebox 2, Sky Blue (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B0FJ3S78NR?tag=louisianahelpr-20": "out",
  // kids#264 Meta Quest 3S VR Headset, 256GB (sold out; round 2): Fresh load: no buy box, See All Buying Options only
  "https://www.amazon.com/dp/B0G4SCX27Q?tag=louisianahelpr-20": "out",
};

/** Whether a pick's link is sold out and hidden until it is back. */
export const soldOut1201 = (href) => Object.prototype.hasOwnProperty.call(SOLD_OUT_1201, String(href));

/** The rows (or picks) still on sale: every sold-out link left out, every other row kept in its order. */
export const onSale1201 = (rows) => rows.filter((r) => !soldOut1201(r?.href));
