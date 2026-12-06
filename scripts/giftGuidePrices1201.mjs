/**
 * PRICES THAT CHANGED, 12-01 (the overnight guide price + stock sweep, ~/.lh-shots/price-sweep-1201/FIXES.md and
 * confirmed.json, 312 verified rows). Each price below was read 2026-11-30/12-01 on the product's own plain page (the
 * store's product JSON or page: jcpenney.com, macys.com, walmart.com/ip/<id>, target.com, the brand's own Shopify .js;
 * never one of our affiliate links), in stock, and differs from the guide's price. Only rows on a LIVE guide are here
 * (Her, Him, Kids, the themed kids guides, 25 Days sponsors); the ended Sam's Club Black Friday page and the retired
 * guides (healthcare, work-life ...) are left as they are. A sale price is the posted price, never a code price.
 *
 * link -> the price read (exact cents; the card shows it rounded, src/lib/pickPriceShown.mjs shownDollars). The Her and
 * Him/Kids builders (scripts/giftGuideHer1121.mjs, scripts/giftGuideHimKids1121.mjs), the themed guides' chunk
 * (scripts/giftGuideThemePicks.mjs themeChunkPicks) and the generator's final write (scripts/gift-guide-picks.mjs) apply
 * it before the cheapest-first rank, so a pick moves to the price section its new price reads, dated PRICES_AT_1201.
 * It wins over the 11-26 price (scripts/giftGuidePrices1126.mjs) and the 11-29 Walmart price (giftGuideWalmart1129.mjs).
 * Sold-out owner picks are NOT here: they wait on the owner (~/.lh-shots/price-sweep-1201/OWNER-SOLD-OUT.md).
 *
 * TWO MORE KINDS OF ENTRY (guides audit 12-01, packet A1; ~/.lh-shots/guides-audit-1201/FINDINGS.md), applied the same way:
 *  - A1-2, a 12-01 read the sweep left "ok" because it moved less than $3 and 10%: the posted price read on the card's own
 *    store (the Amazon /dp page, Walmart Creator productLookup of the linked item, JCPenney/Kohl's/Macy's by product id),
 *    in stock, so the card shows today's price and sits in its right price section.
 *  - A1-1, a 12-01 read that EQUALS the guide's price: the same price, so only the day moves to PRICES_AT_1201 and the
 *    page's "Prices as of" note and FAQ (src/lib/guideQa.mjs) stop saying Nov 21/24 for a price read on Dec 1. Her, Him and
 *    Kids store links go in scripts/giftGuidePriceRecheck.mjs instead; their Amazon links (the re-check list takes none) and
 *    every theme and 25 Days sponsor link come here, since the theme chunk (themeChunkPicks) reads only this list.
 *  Left out (they need a live read first, by the read lanes): a read a verifier rejected, a read of a different listing
 *  (a Walmart name match whose item id is not the linked one, a JCPenney name match), a read on a store other than the
 *  card's, a third-party Walmart seller's new price (owner question X1), a "from $" or price-range read.
 * Guard: src/test/giftGuidePrices1201.test.ts.
 */

export const PRICES_AT_1201 = "2026-12-01";

/** @type {Record<string, number>} exact link -> the price read 12-01 (with the guide#index it sat at on 12-01). */
export const PRICES_1201 = {
  // her#22 Loritta Long Plaid Winter Scarf (was 8.96): I loaded the clean amazon.com/dp/B0C246HFWN page (no tag) again on Dec 1. It shows priceToPay $12.99 (priceAmount 12.99) and 'In Stock', and the selected color is R-khaki...
  "https://www.amazon.com/dp/B0C246HFWN?tag=louisianahelpr-20": 12.99,
  // her#63 Kitsch Cherry Print Oversized Satin Bonnet (was 17.6): mykitsch.com/products/cherry-print-oversized-satin-bonnet: $22, available, no compare-at price
  "https://go.shopmy.us/p-111497791": 22,
  // her#66 STIL Lined Journal, Dark Chocolate Croc (was 18): stilclassics.com/products/lined-journal-dark-chocolate-croc: $14 (compare-at $18), available
  "https://go.shopmy.us/p-109153960": 14,
  // her#108 STIL Travel Case, Beige Croc (was 24): stilclassics.com/products/travel-case-beige-croc: $20 (compare-at $24), available
  "https://go.shopmy.us/p-109153910": 20,
  // her#138 Beautyrest Ultrasoft Plush Heated Throw, Gray Fairisle (was 29.99): jcpenney.com/p/x/ppr5008785573: $44.99 orig 150.0, in stock, code JCPTREAT $31.49
  "https://mavely.app.link/n2955rKik8b": 44.99,
  // her#166 Nest Grapefruit Wall Diffuser Set (was 42): nestnewyork.com/products/grapefruit-wall-diffuser-set: $54, available. The $42 price is the bare Wall Diffuser device, a different product
  "https://go.shopmy.us/p-109152557": 54,
  // her#173 STIL A5 Binder, Onyx Croc (was 44): stilclassics.com/products/croc-a5-planner-binder-6-ring-onyx: $38 (compare-at $44). Gold hardware in stock, Silver sold out
  "https://go.shopmy.us/p-109153811": 38,
  // her#194 Camp Snap 2 Screen-Free Camera, Chestnut (was 59.99): campsnapphoto.com/products/camp-snap-2: Chestnut Brown $69.99, available
  "https://go.shopmy.us/p-109140863": 69.99,
  // her#209 Drowsy Sleep in the City Silk Sleep Mask (was 89): drowsysleepco.com/products/silk-sleeping-mask-black-jade-sleep-city: Sleep and the City $60 (compare-at $85), available. Pink versions also $60
  "https://go.shopmy.us/p-109149968": 60,
  // her#220 UGG Scuffette II Slipper, Chestnut (was 99.95): ugg.com/women-slippers/scuffette-ii/1106872.html: Chestnut selected, $69.99 (regular $100), sizes 5-12 shown. The site banner says the Cyber sale ends tonight, so the pri...
  "https://go.shopmy.us/p-104053242": 69.99,
  // her#223 Stanley All Day Julienne Midi Cooler, Cream (was 105): stanley1913.com/products/the-all-day-julienne-midi-cooler-20-can-12-qt-11-3-l: Cream variant $84 (compare-at $140), available
  "https://go.shopmy.us/p-108831058": 84,
  // her#224 CASABREWS CM5418 Espresso Machine (was 111.99): walmart.com/ip/20071509983 IN_STOCK $139.99, seller CASABREWS (3P brand store).
  "https://walmrt.us/49mAZbj": 139.99,
  // her#233 L.L.Bean Signature Original Cotton Rollneck Sweater, Cream Dog (was 130): llbean.com/llb/shop/128763: Cream Dog color selected, 'was $130.00 now $84.99', Add to Bag shown
  "https://go.shopmy.us/p-107936513": 84.99,
  // her#244 Hatch Restore 3, Putty (was 169.99): hatch.co/restore: Restore 3, Putty color offered, 'Now 25% off', $127.50 (original $169.99), Add to Cart shown
  "https://go.shopmy.us/p-108613500": 127.5,
  // him#118 Duck Commander Camo Max Mallard Hen Duck Call (was 44.99): duckcommander.com/products/camo-max-duck-call: $49.99, available, one variant only (double-reed mallard finishing call). Same product, so the brand-site price is $5 highe...
  "https://go.shopmy.us/p-107895486": 49.99,
  // him#139 Duck Commander Phil Robertson Pro Series Duck Call (was 64.99): duckcommander.com/products/phil-robertson-pro-series-oak-duck-call: $73.99, available (Black Acrylic version is $79.99)
  "https://go.shopmy.us/p-107895312": 73.99,
  // him#171 ORARAER Biometric Gun Safe (was 120.02): walmart.com/ip/19462711518 (Red) IN_STOCK $139.99, seller Oraraer. llc (3P).
  // him#206 Solo Stove Bonfire Fire Pit with Stand (was 299.99): solostove.com/us/en-us/p/bonfire-plus-stand: Bonfire 19.5in + Stand Bundle, Stainless, sale $249.99 (original $299.99), Add to Cart shown. Likely a holiday sale price
  "https://go.shopmy.us/p-107850277": 249.99,
  // kids#52 Barbie Skipper Babysitters Inc. Stroller Playset (was 10): walmart.com/ip/17797505706 IN_STOCK $24.90, buy box 3P 'Click and Easy'.
  // kids#53 Barbie Skipper Babysitters Inc. Bathtub Playset (was 10): walmart.com/ip/17797655278 IN_STOCK $21.88 sold by Walmart.com.
  "https://walmrt.us/4kBxapN": 21.88,
  // kids#54 Barbie Dream Besties Weekend Getaway Teresa Doll (was 10): walmart.com/ip/18959412579 IN_STOCK $21.88 sold by Walmart.com.
  "https://walmrt.us/3VPDWOv": 21.88,
  // kids#55 Barbie Dream Besties Weekend Getaway Malibu Doll (was 10): walmart.com/ip/18987607837 IN_STOCK $21.88 sold by Walmart.com.
  "https://walmrt.us/3X6iWU1": 21.88,
  // kids#56 Barbie Ice Cream Shop Playset (was 10): walmart.com/ip/320737977 IN_STOCK $21.88, now sold by Walmart.com (not RGT GROUP) on two fresh loads.
  "https://walmrt.us/48BMjAa": 21.88,
  // kids#57 Barbie Baby Doctor Playset (was 10): walmart.com/ip/17675201845 IN_STOCK $19.99 sold by Walmart.com.
  "https://walmrt.us/4AaKztP": 19.99,
  // kids#58 Barbie Newborn Pets Playset with Color-Change Puppies (was 10): walmart.com/ip/282037680 IN_STOCK $21.88 (was $26.99), now sold by Walmart.com on two fresh loads.
  "https://walmrt.us/4jeOSgi": 21.88,
  // kids#59 Barbie A Touch of Magic Malibu Doll with 2 Fantasy Pets (was 10): walmart.com/ip/5309881409 IN_STOCK $21.88, now sold by Walmart.com (lane saw $32.26 DeepDiscount) on two fresh loads.
  "https://walmrt.us/4zGSMVq": 21.88,
  // kids#62 Barbie Stroll & Play Pups Playset (was 10): walmart.com/ip/815252947 IN_STOCK $21.88, seller RGT GROUP (3P).
  // kids#72 Toy Story Jessie Toddler Girls Beanie and Gloves Set (was 11.98): walmart.com/ip/20187555500 IN_STOCK $7.00 sold by Walmart.com (cheaper).
  "https://walmrt.us/4jhFZmp": 7,
  // kids#73 Toy Story Toddler Girls Beanie and Gloves Set (was 11.98): walmart.com/ip/20122651246 IN_STOCK $7.00 sold by Walmart.com (cheaper).
  "https://walmrt.us/4j8cZ03": 7,
  // kids#78 Cute Farm Animal Dumpling Advent Calendar (was 12.61): walmart.com/ip/21029016434 IN_STOCK $6.62, seller Larkuu (cheaper).
  "https://walmrt.us/4fSzHIL": 6.62,
  // kids#85 Christmas Dumpling Advent Calendar (was 13.97): walmart.com/ip/21078922408 IN_STOCK $9.87, seller ssshy (cheaper).
  "https://walmrt.us/4CpL44Q": 9.87,
  // kids#95 Learning Resources A to Z Mini Foods (was 14.99): jcpenney.com/p/x/ppr5008757332: $19.99 orig 25.0, in stock
  "https://mavely.app.link/1aPI2KWDl8b": 19.99,
  // kids#97 Discovery Kids Spy Goggles (was 14.99): jcpenney.com/p/x/ppr5008807329: $19.99 orig 30.0, in stock, code JCPTREAT $17.99
  "https://mavely.app.link/e3OCqrXDl8b": 19.99,
  // kids#98 Learning Resources Lock and Key Clubhouse (was 14.99): jcpenney.com/p/x/ppr5008757331: $19.99 orig 25.0, in stock
  "https://mavely.app.link/lAc8De1Dl8b": 19.99,
  // kids#99 Sharper Image 2-Piece Remote Control Cars (was 14.99): jcpenney.com/p/x/ppr5008807351: $19.99 orig 35.0, in stock, code JCPTREAT $17.99
  "https://mavely.app.link/kzmOaJgGl8b": 19.99,
  // kids#109 Disney Minnie Mouse 9-Piece Shopping Playset (was 16.8): jcpenney.com/p/x/ppr5008546698: $20.40 orig 24.0, in stock
  "https://mavely.app.link/LUeIqlYDl8b": 20.4,
  // kids#113 Shashibo Shape Shifting Box (was 17.49): walmart.com/ip/5101895278 IN_STOCK $24.99, seller Fun In Motion Toys. Title now 'Shashibo DODECA Magnetic Puzzle Cube' but description is the standard Shashibo (36 magnet...
  "https://walmrt.us/4jIGg30": 24.99,
  // kids#115 Disney Talking Minnie Mouse Clubhouse Plush (was 17.5): jcpenney.com/p/x/ppr5008450298: $21.25 orig 25.0, in stock
  "https://mavely.app.link/7QubVC0Dl8b": 21.25,
  // kids#136 Discovery Kids 24-Piece Magnetic Tiles (was 19.99): jcpenney.com/p/x/ppr5007275541: $24.99 orig 42.0, in stock, code JCPTREAT $22.49
  "https://mavely.app.link/5mhK5l0Dl8b": 24.99,
  // kids#137 Discovery Kids Bright Doodles LCD Art Tablet (was 19.99): jcpenney.com/p/x/ppr5008499523: $24.99 orig 30.0, in stock, code JCPTREAT $22.49
  "https://mavely.app.link/phkEti2Dl8b": 24.99,
  // kids#138 Retro Arcade Desktop Pool Table Game (was 19.99): jcpenney.com/p/x/ppr5008738140: $29.99 orig 50.0, in stock, code JCPTREAT $26.99
  "https://mavely.app.link/2hIOUY0Dl8b": 29.99,
  // kids#139 Retro Arcade Desktop Foosball Game (was 19.99): jcpenney.com/p/x/ppr5008738139: $29.99 orig 50.0, in stock, code JCPTREAT $26.99
  "https://mavely.app.link/fnOhMEpGl8b": 29.99,
  // kids#140 Retro Arcade Duck Shooting Gallery Game (was 19.99): jcpenney.com/p/x/ppr5008738137: $29.99 orig 50.0, in stock, code JCPTREAT $26.99
  "https://mavely.app.link/5QNqNo1Dl8b": 29.99,
  // kids#141 Sharper Image Flip Stunt Rally RC Car (was 19.99): jcpenney.com/p/x/ppr5008279405: $24.99 orig 40.0, in stock, code JCPTREAT $22.49
  "https://mavely.app.link/6EGA1T1Dl8b": 24.99,
  // kids#145 Supreme Silent Sports Basketball (was 19.99): jcpenney.com/p/x/ppr5008575837: $24.99 orig 40.0, in stock, code JCPTREAT $22.49
  "https://mavely.app.link/YY7h4vrGl8b": 24.99,
  // kids#155 Disney Fabulous Fashion Minnie Mouse Doll (was 21): jcpenney.com/p/x/ppr5008352983: $25.50 orig 30.0, in stock
  "https://mavely.app.link/yS22DLlGl8b": 25.5,
  // kids#174 Discovery Mindblown Bionic Hand DIY Hydraulic Kit (was 24.99): jcpenney.com/p/x/ppr5008499526: $29.99 orig 40.0, in stock, code JCPTREAT $26.99
  "https://mavely.app.link/1fbvugXDl8b": 29.99,
  // kids#175 Discovery Mindblown DIY Arm Blaster (was 24.99): jcpenney.com/p/x/ppr5008807325: $29.99 orig 50.0, in stock, code JCPTREAT $26.99
  "https://mavely.app.link/kn5OcRrGl8b": 29.99,
  // kids#177 Merry Merry Bingo Table Game (was 24.99): jcpenney.com/p/x/ppr5008739336: $29.99 orig 50.0, in stock, code JCPTREAT $26.99
  "https://mavely.app.link/repxKInGl8b": 29.99,
  // kids#178 Discovery Kids Magnetic Tiles, 24 Pieces with Triangles (was 24.99): jcpenney.com/p/x/ppr5007920359: $29.99 orig 40.0, in stock, code JCPTREAT $26.99
  "https://mavely.app.link/ZL7PwlrGl8b": 29.99,
  // kids#184 Crayola Light Up Tracing Pad (was 27.28): walmart.com/ip/284028483 IN_STOCK $16.49 (was $27.28) sold by Walmart.com.
  "https://walmrt.us/4kIA4ZW": 16.49,
  // kids#191 Discovery Mindblown Planetarium Projector (was 29.99): jcpenney.com/p/x/ppr5008807323: $34.99 orig 65.0, in stock, code JCPTREAT $31.49
  "https://mavely.app.link/YteYEJ1Dl8b": 34.99,
  // kids#195 JitteryGit Glow-in-the-Dark Construktor Track Set, 194 Pieces (was 31.99): jcpenney.com/p/x/ppm6100083944: $39.99 orig 39.99, in stock
  "https://mavely.app.link/9VRXk5kGl8b": 39.99,
  // kids#202 Discovery Kids 11-Piece Light Designer Drawing Kit (was 34.99): jcpenney.com/p/x/ppr5008807318: $39.99 orig 70.0, in stock, code JCPTREAT $35.99
  "https://mavely.app.link/ZxaYRVXDl8b": 39.99,
  // kids#206 Discovery Mindblown Glow Roll Marble Run (was 39.99): jcpenney.com/p/x/ppr5008807327: $49.99 orig 75.0, in stock, code JCPTREAT $44.99
  "https://mavely.app.link/Vd9SWHiGl8b": 49.99,
  // kids#207 Discovery Mindblown DIY Model Hybrid Engine Kit (was 39.99): jcpenney.com/p/x/ppr5008807322: $49.99 orig 75.0, in stock, code JCPTREAT $44.99
  "https://mavely.app.link/4u6AoErGl8b": 49.99,
  // kids#221 Discovery RC Smoke Breathing Dragon (was 49.99): jcpenney.com/p/x/ppr5007994625: $59.99 orig 79.0, in stock, code JCPTREAT $53.99
  "https://mavely.app.link/8OJevqlGl8b": 59.99,
  // kids#222 Sharper Image Remote Control Robots, 2-Pack (was 49.99): jcpenney.com/p/x/ppr5008807339: $59.99 orig 90.0, in stock, code JCPTREAT $53.99
  "https://mavely.app.link/Cx8yzTnGl8b": 59.99,
  // kids#232 SUGIFT Adjustable Kids Punching Bag Set with Gloves (was 68.99): jcpenney.com/p/x/ppm6100072946: $57.99 orig 115.99, in stock
  "https://mavely.app.link/hRAxiBlGl8b": 57.99,
  // monster-jam#86, hot-wheels#57 Hot Wheels Monster Trucks Snake Slam Takedown Playset (was 12.99): walmart.com/ip/16892664326 IN_STOCK $19.97 sold by Walmart.com.
  "https://walmrt.us/4tnY5YA": 19.97,
  // monster-jam#91 Monster Jam Boys Long Sleeve Windbreaker Jacket (4-12) (was 14): walmart.com/ip/19546623223 (ultimate grey size 8) IN_STOCK $26.98 sold by Walmart.com.
  "https://walmrt.us/4Apucd7": 26.98,
  // monster-jam#112 Toddler Boys Monster Jam Fleece 2-pc. Pant Set (was 15.99): jcpenney.com/p/x/ppr5008751648: $28.99 orig 42.0, in stock, code JCPTREAT $20.29
  "https://mavely.app.link/DTCqFOcDl8b": 28.99,
  // monster-jam#113 Monster Jam Toddler Boys Button-Front Flannel Pajama Set, 2-Piece (was 16): jcpenney.com/p/x/ppr5008783793: $24.00 orig 40.0, in stock, code JCPTREAT $16.80
  "https://mavely.app.link/vJEzQbdDl8b": 24,
  // monster-jam#125 Toddler Boys Monster Jam Crew Neck Long Sleeve 4-pc. Pajama Set (was 18.4): jcpenney.com/p/x/ppr5008769235: $27.60 orig 46.0, in stock, code JCPTREAT $19.32
  "https://mavely.app.link/szTgsDcDl8b": 27.6,
  // monster-jam#156 Toddler Boys Monster Jam Jersey 3-pc. Pant Set (was 21.99): jcpenney.com/p/x/ppr5008748567: $38.99 orig 56.0, in stock, code JCPTREAT $27.29
  "https://mavely.app.link/nKC7iDdDl8b": 38.99,
  // monster-jam#220 Monster Jam Grave Digger Fleece Zip-Up Hoodie (was 32.99): walmart.com/ip/18241356356 (size 5) IN_STOCK $29.41, seller imagikids; diff $3.58 just over the $3.30 threshold.
  "https://walmrt.us/4jhuFqp": 29.41,
  // monster-jam#240 Monster Jam Peanuts Snoopy Halloween Edition 1:64 Truck (Limited Editi (was 39.99): walmart.com/ip/21232118767 IN_STOCK $48.99, seller Beantothebag (3P).
  // bluey#14 Tattle Tales Bluey Board Book (Walmart exclusive) (was 5): walmart.com/ip/15993024479 IN_STOCK $8.97 sold by Walmart.com.
  "https://walmrt.us/4A5gWKa": 8.97,
  // bluey#34 Bluey Girls Underwear, 7-Pack (4-8) (was 6): walmart.com/ip/915047154 (size 6) IN_STOCK $9.98 sold by Walmart.com.
  "https://walmrt.us/4ClNzVt": 9.98,
  // bluey#64 Bluey Toddler Girls' Fuzzy Pullover Sweater (was 7.99): jcpenney.com/p/x/ppr5008751675: $13.99 orig 20.0, in stock, code JCPTREAT $9.79
  "https://mavely.app.link/ldDsJjtGl8b": 13.99,
  // bluey#88 LEGO Bluey Grannies with Bingo and Bluey (was 9.99): walmart.com/ip/18658671523 IN_STOCK $14.97 sold by Walmart.com.
  "https://walmrt.us/4Cl3JhT": 14.97,
  // bluey#101 Bluey Sleepover Figure 5-Piece Set (was 10.29): Target A-94988124 'Bluey Figure 4pk : The Sleepover' $13.59, in stock (pickup + ship). This is the same listing we link, but Target calls it a 4pk and our name says 5-pie...
  "https://go.shopmy.us/p-110935766": 13.59,
  // bluey#156, lego#59 LEGO Bluey Beach & Family Car Trip (was 15): walmart.com/ip/13998857261 IN_STOCK $29.99, seller T.Superstore (3P reseller).
  // bluey#158 Bluey Toddler Girls' Sparkle Nightgown (was 15.2): jcpenney.com/p/x/ppr5008714629: $22.80 orig 38.0, in stock, code JCPTREAT $15.96
  "https://mavely.app.link/7PFT0wtGl8b": 22.8,
  // bluey#159 Crayola Scribble Scrubbie Bluey Poolside Playset (was 15.59): Target A-94878234 $9.35 reg $15.59, banner says '$6.24 off ends today', so it may go back to $15.59 tomorrow; ships (checked 12-01 ~1:45 AM CST)
  "https://go.shopmy.us/p-110937458": 9.35,
  // bluey#162 Bluey Toddler Girls' Fleece Hoodie and Flare Pant Set (was 15.99): jcpenney.com/p/x/ppr5008757395: $28.99 orig 42.0, in stock, code JCPTREAT $20.29
  "https://mavely.app.link/Wq2MyzsGl8b": 28.99,
  // bluey#163 Bluey Toddler Boys' Fleece Hoodie and Jogger Set (was 15.99): jcpenney.com/p/x/ppr5008757402: $28.99 orig 42.0, in stock, code JCPTREAT $20.29
  "https://mavely.app.link/3OQ7O0sGl8b": 28.99,
  // bluey#169 Bluey Blind Box 24-Piece Holiday Advent Calendar (was 16.24): Macy's ID 27130772: live $9.99 (sale, still labeled Cyber Monday Deal; reg $24.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110721664": 9.99,
  // bluey#173 Bluey Toddler Girls' Fleece 3-Piece Pant Set (Lavender) (was 16.99): jcpenney.com/p/x/ppr5008757387: $29.99 orig 44.0, in stock, code JCPTREAT $20.99
  "https://mavely.app.link/AOSDBXrGl8b": 29.99,
  // bluey#175 Bluey Happy Times Sherpa Throw (was 16.99): jcpenney.com/p/x/ppr5008424199: $23.99 orig 41.0, in stock, code JCPTREAT $16.79
  "https://mavely.app.link/npAxN5uGl8b": 23.99,
  // bluey#177 Bluey Adventure Plane with Pilot Bluey (was 17.09): walmart.com/ip/18852202250 IN_STOCK $24.97 sold by Walmart.com.
  "https://walmrt.us/4AVkyyH": 24.97,
  // bluey#183 Bluey Bingo's Fire Truck Playset, 4-Piece (was 18.74): Macy's ID 17480388: live $14.99 (sale; reg $24.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110712775": 14.99,
  // bluey#184 Bluey Dump Truck Playset, 6-Piece (was 18.74): Macy's ID 20784858: live $14.99 (sale; reg $24.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110713749": 14.99,
  // bluey#186 Bluey Shopping Basket with Food, 10-Piece Playset (was 18.74): Macy's ID 27130774: live $14.99 (sale; reg $24.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110721856": 14.99,
  // bluey#201 Bluey Toddler Girls Character Print Pajama Set (was 19.99): Macy's ID 27495785: live $24.99 (sale; reg $48.00), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110721887": 24.99,
  // bluey#206 Bluey Police Car with Police Man (was 20.24): Macy's ID 25808131: live $16.19 (sale; reg $26.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110713205": 16.19,
  // bluey#210 Bluey Toddler Girls' 3-Piece Legging Set with Faux Fur Vest (was 20.99): jcpenney.com/p/x/ppr5008792644: $36.99 orig 54.0, in stock, code JCPTREAT $25.89
  "https://mavely.app.link/xv9lZhsGl8b": 36.99,
  // bluey#217 Pillow Pets Bluey Plush (was 22.39): walmart.com/ip/1977517179 IN_STOCK $31.99, seller CW Marketing (3P).
  // bluey#218 Bluey Cuddle and Care Baby Bluey Plush (was 22.49): Macy's ID 23307124: live $17.99 (sale; reg $29.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110712527": 17.99,
  // bluey#232 Bluey and Bingo Toddler Girls' Light-Up Sneakers (was 24.99): jcpenney.com/p/x/ppr5008479822: $34.99 orig 45.0, in stock, code JCPTREAT $24.49
  "https://mavely.app.link/o4yZSIsGl8b": 34.99,
  // bluey#233 Bluey Toddler Girls' Glitter Mary Jane Shoes (was 24.99): jcpenney.com/p/x/ppr5008724043: $34.99 orig 45.0, in stock, code JCPTREAT $24.49
  "https://mavely.app.link/FsaPAYtGl8b": 34.99,
  // bluey#236 Guess Who? Bluey Edition (was 24.99): Macy's ID 25804376: live $17.49 (sale; reg $24.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110721717": 17.49,
  // bluey#239 Bluey Ice Cream Adventure Playset (was 26.24): Macy's ID 26970763: live $20.99 (sale; reg $34.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110713337": 20.99,
  // bluey#252 Bluey Jet with Opening Cabin, 8-Piece Playset (was 29.99): Macy's ID 27130770: live $23.99 (sale; reg $39.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110712701": 23.99,
  // bluey#254 Bluey's Happy Snaps (Nintendo Switch) (was 29.99): Target A-1010809638 $39.99, in stock (checked 12-01 ~1:45 AM CST)
  "https://go.shopmy.us/p-110934895": 39.99,
  // bluey#271 Bluey Fuzzies Mega Collector Pack (Target exclusive) (was 34.99): Target A-94988123 $24.49 sale, reg $34.99, in stock (checked 12-01 ~1:45 AM CST)
  "https://go.shopmy.us/p-110936998": 24.49,
  // bluey#274 GUND Bedtime Bluey 13 in Plush (was 36.75): Macy's ID 27005840: live $49.00, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110721700": 49,
  // bluey#275 Build-A-Bear Micro Mini Beans Bluey Plush 6-Pack (was 36.99): walmart.com/ip/17967012605 now IN_STOCK $15.76 sold by Walmart.com (lane saw OOS; cheaper than ours).
  "https://walmrt.us/4jAMMZt": 15.76,
  // bluey#278 Bluey 4-Piece Toddler Bed Blanket Set (was 39.74): walmart.com/ip/5247598811 IN_STOCK $52.96, seller Brand Store Direct LLC (3P).
  // bluey#281 Bluey Interactive Get Well Plush (Target exclusive) (was 39.99): Target A-94988119 $27.99 sale, reg $39.99; ships (out of stock only at the Lafayette store) (checked 12-01 ~1:45 AM CST)
  "https://go.shopmy.us/p-110935171": 27.99,
  // bluey#285 Bluey Fly Wheels 15 in Cruiser (was 41.99): Macy's ID 25854209: live $35.99 (sale; reg $59.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110713827": 35.99,
  // bluey#288 LeapFrog LeapStart Bluey Book Bundle (was 44.99): Macy's ID 23377096: live $35.99 (sale; reg $44.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110721712": 35.99,
  // bluey#291 Bluey's Ultimate Beach Cabin Playset (was 49.99): Target A-87822658 $34.99 sale, reg $49.99, in stock (checked 12-01 ~1:45 AM CST)
  "https://go.shopmy.us/p-110935573": 34.99,
  // bluey#295 Bluey Grannies Car Foot-to-Floor Ride-On (was 67.18): walmart.com/ip/14287224876 IN_STOCK $89.00 sold by Walmart.com.
  "https://walmrt.us/4jdD7XF": 89,
  // bluey#296 Bluey Ultimate Lights & Sounds Playhouse with Muffin (was 69.99): Target A-89960145 $34.99 sale, reg $69.99; ships (checked 12-01 ~1:45 AM CST)
  "https://go.shopmy.us/p-110935457": 34.99,
  // marvel#103 Spider-Man Flying Figure IR Helicopter (was 13.99): Macy's ID 10138070: live $9.99 (sale; reg $19.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110879290": 9.99,
  // marvel#123 Marvel Spider-Man Plush Action Figure (was 15.4): jcpenney.com/p/x/ppr5008060751: $18.70 orig 22.0, in stock
  "https://mavely.app.link/H4YaGaqGl8b": 18.7,
  // marvel#131 Spider-Man Toddler Boys' Fleece Hoodie and Jogger Set (was 15.99): jcpenney.com/p/x/ppr5008688208: $28.99 orig 42.0, in stock, code JCPTREAT $20.29
  "https://mavely.app.link/D1PRGQyGl8b": 28.99,
  // marvel#135 Spider-Man Girls' Fleece Hoodie (was 16): jcpenney.com/p/x/ppr5008735449: $20.00 orig 40.0, in stock
  "https://mavely.app.link/8YrGGFzGl8b": 20,
  // marvel#141 Spidey and His Amazing Friends Mini Tabletop Golf (was 17.49): Macy's ID 25371583: live $12.49 (sale; reg $24.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110877357": 12.49,
  // marvel#148 Spider-Man Toddler Boys' Plush Robe (was 18.4): jcpenney.com/p/x/ppr5008699713: $23.00 orig 46.0, in stock
  "https://mavely.app.link/nQc4h2zGl8b": 23,
  // marvel#152 Spider-Man Kids' Plush Robe (Navy) (was 19.2): jcpenney.com/p/x/ppr5008699714: $24.00 orig 48.0, in stock
  "https://mavely.app.link/NHxpK4wGl8b": 24,
  // marvel#167 tonies Spidey and His Amazing Friends Audio Figure (was 19.99): Macy's ID 16673618: live $14.99 (sale; reg $19.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110879820": 14.99,
  // marvel#174 Spider-Man Kids' Embroidered Fleece Zip Hoodie (was 20): jcpenney.com/p/x/ppr5008540750: $24.00 orig 40.0, in stock
  "https://mavely.app.link/k120b5vGl8b": 24,
  // marvel#195 Spider-Man Kids' Varsity Bomber Jacket (was 24): jcpenney.com/p/x/ppr5008702265: $28.80 orig 48.0, in stock
  "https://mavely.app.link/1ltrtKxGl8b": 28.8,
  // marvel#209 Spider-Man Boys' Fleece Pullover and Jogger Set (Cream and Red) (was 25): jcpenney.com/p/x/ppr5008707046: $30.00 orig 50.0, in stock
  "https://mavely.app.link/pUCXGbyGl8b": 30,
  // marvel#216 Spider-Man Boys' Sweatshirt and Jeans Set (Cream) (was 27.5): jcpenney.com/p/x/ppr5008671531: $33.00 orig 55.0, in stock
  "https://mavely.app.link/7IyrPXxGl8b": 33,
  // marvel#245 Spider-Man Boys' Dress-Up Costume with Mask (was 35): jcpenney.com/p/x/ppr5008061359: $42.50 orig 50.0, in stock
  "https://mavely.app.link/dLDyawzGl8b": 42.5,
  // marvel#295 Spidey ImaginAir 6V Ride-On Bumper Car (was 104): walmart.com/ip/14989805608 IN_STOCK $88.00 sold by Walmart.com (cheaper).
  "https://walmrt.us/4zFWJtA": 88,
  // kpop-demon-hunters#43 4D Build KPop Demon Hunters HUNTR/X Chibi 3D Puzzle (was 9.08): walmart.com/ip/19614574067 IN_STOCK $12.91 sold by Walmart.com.
  "https://walmrt.us/4lbbCjP": 12.91,
  // kpop-demon-hunters#54 HUNTR/X Girls' Oversized Tee (Pink) (was 10): jcpenney.com/p/x/ppr5008803067: $16.00 orig 20.0, in stock, code JCPTREAT $11.20
  "https://mavely.app.link/LrmRcXBGl8b": 16,
  // kpop-demon-hunters#55 Rumi Girls' Oversized Tee (Purple) (was 10): jcpenney.com/p/x/ppr5008672395: $16.00 orig 20.0, in stock, code JCPTREAT $11.20
  "https://mavely.app.link/GjWV2cDGl8b": 16,
  // kpop-demon-hunters#56 Mira Girls' Oversized Tee (Pink) (was 10): jcpenney.com/p/x/ppr5008672396: $16.00 orig 20.0, in stock, code JCPTREAT $11.20
  "https://mavely.app.link/yeHe2DDGl8b": 16,
  // kpop-demon-hunters#57 HUNTR/X Girls' Long Sleeve Oversized Tee (Natural) (was 10): jcpenney.com/p/x/ppr5008803104: $16.00 orig 20.0, in stock, code JCPTREAT $11.20
  "https://mavely.app.link/CrczpNDGl8b": 16,
  // kpop-demon-hunters#58 Zoey Girls' Oversized Tee (Black) (was 10): jcpenney.com/p/x/ppr5008672397: $16.00 orig 20.0, in stock, code JCPTREAT $11.20
  "https://mavely.app.link/SiWJ7VDGl8b": 16,
  // kpop-demon-hunters#59 Saja Boys Girls' Heart Tee (Pink) (was 10): jcpenney.com/p/x/ppr5008672398: $16.00 orig 20.0, in stock, code JCPTREAT $11.20
  "https://mavely.app.link/2obtOgEGl8b": 16,
  // kpop-demon-hunters#96 HUNTR/X Girls' V-Neck Jersey Tee (Purple) (was 15): jcpenney.com/p/x/ppr5008803045: $24.00 orig 30.0, in stock, code JCPTREAT $16.80
  "https://mavely.app.link/2FpbQBAGl8b": 24,
  // kpop-demon-hunters#97 Rumi Girls' V-Neck Jersey Tee (Lavender) (was 15): jcpenney.com/p/x/ppr5008786131: $24.00 orig 30.0, in stock, code JCPTREAT $16.80
  "https://mavely.app.link/LmMoVMAGl8b": 24,
  // kpop-demon-hunters#98 KPop Demon Hunters Girls' Coat-Top Pajama Set (Black) (was 16.8): jcpenney.com/p/x/ppr5008745523: $25.20 orig 42.0, in stock, code JCPTREAT $17.64
  "https://mavely.app.link/KzrBimDGl8b": 25.2,
  // kpop-demon-hunters#116 KPop Demon Hunters Rumi 6-inch Action Figure (was 19.97): walmart.com/ip/19611262873 IN_STOCK $49.99, seller Lifelivedwell (3P reseller).
  // kpop-demon-hunters#125 HUNTR/X Girls' Star Fleece Sweatshirt (Pink) (was 19.99): jcpenney.com/p/x/ppr5008803084: $29.99 orig 40.0, in stock, code JCPTREAT $20.99
  "https://mavely.app.link/biHU0sAGl8b": 29.99,
  // kpop-demon-hunters#126 KPop Demon Hunters Girls' Sketch Fleece Sweatshirt (Pink) (was 19.99): jcpenney.com/p/x/ppr5008672400: $29.99 orig 40.0, in stock, code JCPTREAT $20.99
  "https://mavely.app.link/gTsc2vBGl8b": 29.99,
  // kpop-demon-hunters#127 HUNTR/X Girls' Wide-Leg Fleece Pants (Pink) (was 19.99): jcpenney.com/p/x/ppr5008803095: $29.99 orig 40.0, in stock, code JCPTREAT $20.99
  "https://mavely.app.link/YdY4V3CGl8b": 29.99,
  // pokemon#37 Pikachu Boys' Layered Long Sleeve Tee (Blue) (was 9.99): jcpenney.com/p/x/ppr5008679949: $14.99 orig 24.0, in stock, code JCPTREAT $10.49
  "https://mavely.app.link/rJHTApEGl8b": 14.99,
  // pokemon#44 Pokémon Boys' Oversized Tee (Black) (was 10): jcpenney.com/p/x/ppr5008677354: $15.00 orig 20.0, in stock, code JCPTREAT $10.50
  "https://mavely.app.link/hofFkwFGl8b": 15,
  // pokemon#45 Ceaco Pokémon 10-in-1 Puzzle Multipack (was 10): walmart.com/ip/19171467382 IN_STOCK $5.00 sold by Walmart.com (cheaper).
  "https://walmrt.us/3VdEayz": 5,
  // pokemon#68 Hallmark Pokémon Sylveon Figural Ornament (was 14.99): walmart.com/ip/16035861991 IN_STOCK $9.50 sold by Walmart.com (cheaper).
  "https://walmrt.us/4Cunvry": 9.5,
  // pokemon#69 Pikachu Boys' Football Jersey Tee (Navy) (was 15): jcpenney.com/p/x/ppr5008757435: $22.50 orig 30.0, in stock, code JCPTREAT $15.75
  "https://mavely.app.link/aXHgjkFGl8b": 22.5,
  // pokemon#106 Pikachu Boys' Fleece Hoodie (Beige) (was 19.99): jcpenney.com/p/x/ppr5008708261: $29.99 orig 40.0, in stock, code JCPTREAT $20.99
  "https://mavely.app.link/LGR2w0EGl8b": 29.99,
  // pokemon#131 Pokémon Festive Calendar (DK advent book) (was 29.99): walmart.com/ip/3202744959 IN_STOCK $38.73, seller RAREWAVES-USA (3P).
  // pokemon#173 LEGO Pokémon SMART Play: Charizard vs. Jolteon Ultimate Battle (was 120): walmart.com/ip/18658969592 IN_STOCK $96.00 sold by Walmart.com (cheaper).
  "https://walmrt.us/3VLH8e4": 96,
  // minecraft#47 Minecraft Boys' Creeper Hooded Layered Tee (was 9.99): jcpenney.com/p/x/ppr5008681365: $14.99 orig 24.0, in stock, code JCPTREAT $10.49
  "https://mavely.app.link/vgqsgdNGl8b": 14.99,
  // minecraft#57 Minecraft Boys' Oversized Creeper Tee (Charcoal) (was 10): jcpenney.com/p/x/ppr5008678247: $15.00 orig 20.0, in stock, code JCPTREAT $10.50
  "https://mavely.app.link/mHklVs7Gl8b": 15,
  // minecraft#58 Minecraft Dungeons II Boys' Oversized Tee (Teal) (was 10): jcpenney.com/p/x/ppr5008681368: $15.00 orig 20.0, in stock, code JCPTREAT $10.50
  "https://mavely.app.link/to6W3fpHl8b": 15,
  // minecraft#82 Minecraft Pixel Spyglass Toy (was 13.59): Macy's ID 26088480: live $10.19 (sale; reg $16.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110917761": 10.19,
  // minecraft#94 Minecraft Boys' Football Jersey Tee (Navy) (was 15): jcpenney.com/p/x/ppr5008757432: $22.50 orig 30.0, in stock, code JCPTREAT $15.75
  "https://mavely.app.link/4wBbhc8Gl8b": 22.5,
  // minecraft#104 Minecraft Boys' Creeper Coat-Top Pajama Set (was 16.8): jcpenney.com/p/x/ppr5008779576: $25.20 orig 42.0, in stock, code JCPTREAT $17.64
  "https://mavely.app.link/H3kwrmrHl8b": 25.2,
  // minecraft#115 Minecraft Boys' Creeper Plush Robe (was 19.2): jcpenney.com/p/x/ppr5008769236: $28.80 orig 48.0, in stock, code JCPTREAT $20.16
  "https://mavely.app.link/R6KOhOoHl8b": 28.8,
  // minecraft#126 Minecraft Boys' Survive Fleece Hoodie (Grey) (was 19.99): jcpenney.com/p/x/ppr5008704586: $29.99 orig 40.0, in stock, code JCPTREAT $20.99
  "https://mavely.app.link/5uhyiONGl8b": 29.99,
  // minecraft#127 Minecraft Dungeons II Boys' Fleece Hoodie (Black) (was 19.99): jcpenney.com/p/x/ppr5008681364: $29.99 orig 40.0, in stock, code JCPTREAT $20.99
  "https://mavely.app.link/ln8PoF7Gl8b": 29.99,
  // minecraft#128 Minecraft Boys' Creeper Zip Hoodie (Green) (was 19.99): jcpenney.com/p/x/ppr5008703413: $31.99 orig 42.0, in stock, code JCPTREAT $22.39
  "https://mavely.app.link/m4C8BP7Gl8b": 31.99,
  // minecraft#140 Minecraft The Creaking 8-inch Lights and Sounds figure (was 21.59): Macy's ID 26088493: live $16.19 (sale; reg $26.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110917418": 16.19,
  // minecraft#171 Epic Threads Boys' Creeper Survivor Mod Hooded B (was 27.20): Macy's ID 27710861: page shows $23.80 Cyber Monday Deal (reg $68.00), in stock, re-checked 12-01 ~2:05 AM CST (diff $3.40, just over threshold)
  "https://go.shopmy.us/p-110917627": 23.8,
  // minecraft#173 Minecraft Chicken Jockey Action Figure 2-Pack (was 27.99): Macy's ID 27877957: live $23.99 (sale; reg $39.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110917076": 23.99,
  // minecraft#197 Minecraft Ender Dragon Dragon's Breath Attack (was 35.99): Macy's ID 26088479: live $26.99 (sale; reg $44.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110916270": 26.99,
  // hot-wheels#21 Hot Wheels Toddler Boy Long Sleeve Graphic Crewneck (12M-5T) (was 6): walmart.com/ip/20383372727 IN_STOCK $13.98 (all sizes $13.98) sold by Walmart.com.
  "https://walmrt.us/3VeiD8W": 13.98,
  // hot-wheels#25 Hot Wheels Toddler Boys' Camo Sweatshirt (was 6.99): jcpenney.com/p/x/ppr5008746808: $12.99 orig 18.0, in stock, code JCPTREAT $9.09
  "https://mavely.app.link/6S5aSRrHl8b": 12.99,
  // hot-wheels#37 Hot Wheels Kids' Beanie and Gloves Set (was 8.8): jcpenney.com/p/x/ppr5008774715: $15.40 orig 22.0, in stock, code JCPTREAT $10.78
  "https://mavely.app.link/dEgQC4tHl8b": 15.4,
  // hot-wheels#42 Hot Wheels 30-Car Tire Carrying Case (was 9.99): jcpenney.com/p/x/ppr5008832256: $14.99 orig 20.0, in stock
  "https://mavely.app.link/ewvErNwHl8b": 14.99,
  // hot-wheels#56 Hot Wheels Toddler Boys' Race Ace Sweatshirt (Blue) (was 11.99): jcpenney.com/p/x/ppr5008661041: $17.99 orig 24.0, in stock, code JCPTREAT $12.59
  "https://mavely.app.link/vPVvYlwHl8b": 17.99,
  // hot-wheels#58 Hot Wheels Toddler Boys' Checkered Fleece Hoodie (was 12.99): jcpenney.com/p/x/ppr5008746807: $19.99 orig 26.0, in stock, code JCPTREAT $13.99
  "https://mavely.app.link/jEY2furHl8b": 19.99,
  // hot-wheels#90 Hot Wheels Boys' Monster Truck Pajama Set (was 16): jcpenney.com/p/x/ppr5008719554: $24.00 orig 40.0, in stock, code JCPTREAT $16.80
  "https://mavely.app.link/gbqkkxuHl8b": 24,
  // hot-wheels#92 Hot Wheels Toddler Boys' Tee and Checkered Pant Set (was 16.99): jcpenney.com/p/x/ppr5008661046: $24.99 orig 34.0, in stock, code JCPTREAT $17.49
  "https://mavely.app.link/nfUVohsHl8b": 24.99,
  // hot-wheels#93 Hot Wheels Toddler Boys' Go Big Graphic Tee (was 16.99): Macy's ID 21842439: live $21.99, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110868180": 21.99,
  // hot-wheels#94 Hot Wheels Big Boys' Truck Graphic Tee (was 16.99): Macy's ID 22012139: live $21.99, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110872852": 21.99,
  // hot-wheels#98 Hot Wheels Boys' Boxer Briefs, 4-Pack (was 17.25): jcpenney.com/p/x/ppr5008775515: $20.70 orig 23.0, in stock, code JCPTREAT $14.49
  "https://mavely.app.link/ohrM4DtHl8b": 20.7,
  // hot-wheels#101 Hot Wheels Big Boys' Stickers Graphic Tee (was 17.99): Macy's ID 22012141: live $21.99, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110867445": 21.99,
  // hot-wheels#102 Hot Wheels Toddler Boys' Truck Graphic Tee (was 17.99): Macy's ID 22012130: live $21.99, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110867507": 21.99,
  // hot-wheels#103 Hot Wheels Toddler Boys' America Cars Graphic Tee (was 17.99): Macy's ID 26579112: live $24.99, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110868258": 24.99,
  // hot-wheels#104 Hot Wheels Toddler Boys' USA Stripes Graphic Tee (was 17.99): Macy's ID 26579111: live $24.99, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110872793": 24.99,
  // hot-wheels#105 Hot Wheels Toddler Boys' Stickers Graphic Tee (was 17.99): Macy's ID 22012132: live $21.99, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110873017": 21.99,
  // hot-wheels#125 Hot Wheels Toddler Boys' 3-Piece Fleece Set (Red) (was 21.99): jcpenney.com/p/x/ppr5008777560: $38.99 orig 56.0, in stock, code JCPTREAT $27.29
  "https://mavely.app.link/aqZ1qCrHl8b": 38.99,
  // hot-wheels#126 Hot Wheels Toddler Boys' 3-Piece Puffer Vest Set (was 21.99): jcpenney.com/p/x/ppr5008748572: $38.99 orig 56.0, in stock, code JCPTREAT $27.29
  "https://mavely.app.link/pEllBKsHl8b": 38.99,
  // hot-wheels#153 Hot Wheels Buzz Lightyear's Star Command Adventure (was 26.59): Macy's ID 26088502: live $19.99 (sale; reg $37.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110873431": 19.99,
  // hot-wheels#154 Hot Wheels Monster Trucks Mutant Chaos Wreckin' set (was 26.59): Macy's ID 27934422: live $22.79 (sale; reg $37.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110865496": 22.79,
  // hot-wheels#160 Hot Wheels Mario Wheelie Motocross RC (was 27.49): Macy's ID 25839257: live $32.99 (sale; reg $54.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110865574": 32.99,
  // hot-wheels#168 Hot Wheels Toddler Light-Up Sneakers (was 29.74): Macy's ID 26725912: live $34.99, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110868307": 34.99,
  // hot-wheels#169 Hot Wheels Monster Trucks Toddler Light-Up Sneakers (was 29.74): Macy's ID 26639068: live $34.99, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110875308": 34.99,
  // hot-wheels#199 Hot Wheels 1968 Heritage Backpack (was 49.49): jcpenney.com/p/x/ppr5008797113: $54.99 orig 115.0, in stock, code JCPTREAT $49.49 (our price equals the with-code price)
  "https://mavely.app.link/6a0Rw9xHl8b": 54.99,
  // hot-wheels#204 Hot Wheels Monster Trucks Great Bite All-Terrain RC (was 51.99): Macy's ID 27934421: live $38.99 (sale; reg $64.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110867059": 38.99,
  // hot-wheels#206 Hot Wheels Formula 1 Downhill Circuit Race Track (was 53.99): Macy's ID 27934403: live $44.99 (sale; reg $80.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110865199": 44.99,
  // cars#53 Cars Toddler Boys' Coat-Top Pajama Set (was 14.4): jcpenney.com/p/x/ppr5008699707: $18.00 orig 36.0, in stock
  "https://mavely.app.link/qvHrzzCHl8b": 18,
  // cars#59 Cars Mack Hauler 13-Inch Transporter Truck (was 14.99): Macy's ID 17479830: back in stock (Low Stock) at $10.79 Cyber Monday Deal (reg $17.99), re-checked 12-01 ~2:05 AM CST; first sweep saw it unavailable
  "https://go.shopmy.us/p-110875458": 10.79,
  // cars#84 Lightning McQueen Big Boys' Graphic Tee (was 16.99): Macy's ID 20273406: live $21.99, in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110875691": 21.99,
  // cars#102 Lightning McQueen Kids' Embroidered Fleece Zip Hoodie (was 20): jcpenney.com/p/x/ppr5008540752: $24.00 orig 40.0, in stock
  "https://mavely.app.link/yoXw8nAHl8b": 24,
  // cars#109 Lightning McQueen Kids' Varsity Bomber Jacket (was 24): jcpenney.com/p/x/ppr5008702267: $28.80 orig 48.0, in stock
  "https://mavely.app.link/RkEsMHBHl8b": 28.8,
  // cars#120 Lightning McQueen Kids' Fleece Sweatshirt and Jogger Set (was 25): jcpenney.com/p/x/ppr5008751946: $30.00 orig 50.0, in stock
  "https://mavely.app.link/mcQPdhBHl8b": 30,
  // cars#137 Lightning McQueen Toddler Boys' Hooded Puffer Jacket (was 29.99): Macy's ID 27024836: page shows $24.99 Cyber Monday Deal (reg $80.00), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110875630": 24.99,
  // cars#146 Cars Mini Racers Die-Cast Vehicles Set (was 34.99): Macy's ID 25839236: live $29.99 (sale; reg $49.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110875410": 29.99,
  // cars#151 tonies Cars Lightning McQueen & Mater Audio Figures (was 39.99): Macy's ID 19489663: live $29.99 (sale; reg $39.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110876041": 29.99,
  // cars#154 Cars Action Scene Lightning McQueen with Sound Effects (was 43.19): Macy's ID 27711086: live $32.39 (sale; reg $53.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110875500": 32.39,
  // cars#164 tonies Cars and Toy Story Audio Figurines, 4-Pack (was 79.99): Macy's ID 19489655: live $59.99 (sale; reg $79.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110882190": 59.99,
  // melissa-and-doug#182 Melissa & Doug Swirl & Serve Ice Cream Play Set (was 24.74): Macy's ID 27836945: live $19.79 (sale; reg $32.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110717334": 19.79,
  // melissa-and-doug#238 Melissa & Doug Stamp & Sort Mailbox Play Set (was 37.49): Macy's ID 27836946: live $29.99 (sale; reg $49.99), in stock, re-checked 12-01 ~2:05 AM CST
  "https://go.shopmy.us/p-110716219": 29.99,
  // lego#70 LEGO Harry Potter Hagrid & Harry's Privet Drive Escape (was 15.99): jcpenney.com/p/x/ppr5008701778: $19.99 orig 25.0, in stock
  "https://mavely.app.link/vpn1QhOHl8b": 19.99,
  // lego#73 LEGO Friends Heartlake City Ice Cream Truck (was 15.99): jcpenney.com/p/x/ppr5008701770: $19.99 orig 25.0, in stock
  "https://mavely.app.link/wJ8FaMOHl8b": 19.99,
  // lego#74 LEGO City Police Prisoner Transport Van (was 15.99): jcpenney.com/p/x/ppr5008701773: $19.99 orig 25.0, in stock
  "https://mavely.app.link/3skHc6QHl8b": 19.99,
  // lego#75 LEGO City Burger Truck (was 15.99): jcpenney.com/p/x/ppr5008701772: $19.99 orig 25.0, in stock
  "https://mavely.app.link/LzIWOzRHl8b": 19.99,
  // lego#76 LEGO Friends Heartlake City Bunny Hotel (was 15.99): jcpenney.com/p/x/ppr5008701771: $19.99 orig 25.0, in stock
  "https://mavely.app.link/9QWMwNRHl8b": 19.99,
  // lego#78 LEGO City Fries Food Truck (was 15.99): jcpenney.com/p/x/ppr5008701774: $19.99 orig 25.0, in stock
  "https://mavely.app.link/W89F4cSHl8b": 19.99,
  // lego#81 LEGO Creator 3-in-1 Flatbed Truck with Helicopter (was 15.99): jcpenney.com/p/x/ppr5008701765: $19.99 orig 25.0, in stock
  "https://mavely.app.link/foQBvcCCl8b": 19.99,
  // lego#82 LEGO Creator 3-in-1 Retro Camera (was 15.99): jcpenney.com/p/x/ppr5008701766: $19.99 orig 25.0, in stock
  "https://mavely.app.link/jcWmT8PHl8b": 19.99,
  // lego#83 LEGO Star Wars Grogu's Homestead (was 15.99): jcpenney.com/p/x/ppr5008701776: $19.99 orig 25.0, in stock
  "https://mavely.app.link/PcXCm3RHl8b": 19.99,
  // 25-days-sponsors#1 Crew Dog LSU Landscape Embroidered Crewneck (was 102): crew-dog.com/products/lsu-landscape-embroidered-crewneck .js: $76.50 sale (compare-at $102), all 30 variants available
  "https://crew-dog.com/products/lsu-landscape-embroidered-crewneck": 76.5,
  // 25-days-sponsors#99 Manta PRO Sleep Mask (was 72): mantasleep.com/products/manta-sleep-mask-pro .js: Classic/Carbon Black $85, Pink Spark $89, all available, no compare-at
  "https://mantasleep.com/": 85,
  // ROUND 2 (~/.lh-shots/price-sweep-1201/FIXES-r2.md, confirmed-r2.json; mostly amazon.com/dp/<ASIN> pages, read 12-01).
  // her#33 Maybelline Mascara Holiday Gift Set (was 10.99; round 2): Fresh load 12-1: $14.99 (list $20.00), In Stock, ships and sold by Amazon
  "https://www.amazon.com/dp/B0HJ9ZJ8KM?tag=louisianahelpr-20": 14.99,
  // her#50 Candle Warmer Lamp with Timer and Dimmer, Amber (was 14.99; round 2): Fresh load: $18.99, 01 Amber, In Stock, Funistree-US/FBA
  "https://www.amazon.com/dp/B0DWMNVVQV?tag=louisianahelpr-20": 18.99,
  // her#51 Kitsch Satin Pillowcase With Zipper (was 15.19; round 2): Linked child (Standard/Queen 1 Pack, Champagne) loaded with th=1: $19.59, Kitsch LLC/FBA
  "https://www.amazon.com/dp/B0CCWSGSCT?tag=louisianahelpr-20": 19.59,
  // her#52 Scrub Mommy Dual-Sided Sponges, 5 Count (was 15.19; round 2): Fresh load: $19.99, 5 Count, buy box present
  "https://www.amazon.com/dp/B0DN245D58?tag=louisianahelpr-20": 19.99,
  // her#69 Hobo Bag, Small Everyday Purse (was 18.56; round 2): Fresh load: $21.84, Compact 28cm Chocolate Brown, In Stock
  "https://www.amazon.com/dp/B0G6CR9TGW?tag=louisianahelpr-20": 21.84,
  // her#72 Estée Lauder Bronze Goddess Eau de Parfum, 0.34 oz (was 19.20; round 2): Fresh load: $22.40 (list $27), 0.34 oz, sold by Amazon
  "https://www.amazon.com/dp/B0FTHLKL42?tag=louisianahelpr-20": 22.4,
  // her#75 Too Faced Pillow Balm Lip Treatment (was 19.60; round 2): Fresh load: $15.68 (list $28), In Stock, sold by Amazon
  "https://www.amazon.com/dp/B083PXLPHC?tag=louisianahelpr-20": 15.68,
  // her#79 Anua Salmon DNA PDRN Glow Essential Starter Kit (was 20.00; round 2): Fresh load: $25.00, In Stock, Anua/FBA
  "https://www.amazon.com/dp/B0FSJQ3KJT?tag=louisianahelpr-20": 25,
  // her#86, him#60 Anker Nano Power Bank, 5,000mAh, 22.5W (was 21.99; round 2): Fresh load: $29.98, Black, In Stock, AnkerDirect/FBA
  "https://www.amazon.com/dp/B0C6XK77HJ?tag=louisianahelpr-20": 29.98,
  // her#93 She's Birdie Personal Safety Alarm (was 22.46; round 2): Fresh load: $29.94, Charcoal Black, In Stock, sold by She's Birdie
  "https://www.amazon.com/dp/B0F5K3B4Q7?tag=louisianahelpr-20": 29.94,
  // her#99 Lancôme Idôle Peach 'N Roses Eau de Parfum, 0.34 oz (was 23.80; round 2): Fresh load: $34.00, 0.34 oz, In Stock, Lancôme/FBA
  "https://www.amazon.com/dp/B0G319B1CR?tag=louisianahelpr-20": 34,
  // her#100 Clinique Happy Eau de Parfum, 0.34 oz (was 23.80; round 2): Fresh load: $19.04 (list $34), sold by Amazon
  "https://www.amazon.com/dp/B00PWVIQKI?tag=louisianahelpr-20": 19.04,
  // her#104 Dae Cactus Fruit 3-in-1 Styling Cream (was 24.00; round 2): Fresh load: $29.70, 5 oz, In Stock, Dae Hair/FBA
  "https://www.amazon.com/dp/B0BLWTQ7JC?tag=louisianahelpr-20": 29.7,
  // her#107 Magnolia Table, Volume 1 (Joanna Gaines) (was 24.98; round 2): Fresh load: $21.58, In Stock, sold by Amazon (diff $3.40 > $3)
  "https://www.amazon.com/dp/006282015X?tag=louisianahelpr-20": 21.58,
  // her#108 HydroJug Everyday Tumbler 14 oz, Brown Leopard (was 24.99; round 2): Fresh load: $21.24, 14 oz Brown Leopard, HydroJug/FBA
  "https://www.amazon.com/dp/B0FXYGCYK6?tag=louisianahelpr-20": 21.24,
  // her#109 OCOOPA Dual-Sided Rechargeable Hand Warmers, 2-Pack, Black (was 24.99; round 2): Linked child loads as color 'Green Pine Boughs' at $29.99 In Stock; no Black option found in the variation list, so the name's color may need updating too
  "https://www.amazon.com/dp/B0FHHG23TP?tag=louisianahelpr-20": 29.99,
  // her#114 Lancôme La Vie Est Belle L'Elixir Eau de Parfum (was 25.20; round 2): Fresh load: $36.00, Lancôme/FBA
  "https://www.amazon.com/dp/B0DBVZX9YH?tag=louisianahelpr-20": 36,
  // her#119 JEIBKOUY Oversized Camo Hoodie, Maple Leaf (was 26.39; round 2): Linked child (Large, Light Grey; title 'Y2k Maple' camo hoodie) $32.99, In stock, sold by CHICILY
  "https://www.amazon.com/dp/B0FFMJMB6K?tag=louisianahelpr-20": 32.99,
  // her#135 Estée Lauder Youth-Dew Eau de Parfum (was 31.50; round 2): Fresh load: $45.00, In Stock, sold by Amazon
  "https://www.amazon.com/dp/B0012RSTIA?tag=louisianahelpr-20": 45,
  // her#139 Bedsure Bubble Faux Fur Christmas Throw Blanket (was 32.48; round 2): Linked child (Non-Heated 50x60) $37.99 (list $39.99), Bedsure/FBA
  "https://www.amazon.com/dp/B0F5N7S36V?tag=louisianahelpr-20": 37.99,
  // her#142 Anoumcy Leopard Barrel Joggers (round 2, $38.99): moved to SWAPS_1201 below (guides audit 12-01 A1-4), since
  // the linked child loads as Khaki Green-camo and the leopard child B0HPNN1XMS reads the same $38.99, in stock.
  // her#145 Kiehl's Richly Whipped Body Butter (was 34.30; round 2): Fresh load: $49.00, In Stock, sold by Kiehl's
  "https://www.amazon.com/dp/B0H9ZVR21B?tag=louisianahelpr-20": 49,
  // her#158 HydroJug Traveler 32 oz Water Bottle, French Vanilla (was 39.99; round 2): Linked child loads as 32 oz 'American Honey' at $23.99 (list $39.99), HydroJug/FBA; no French Vanilla in the variation list, so the color name may need updating
  "https://www.amazon.com/dp/B0H2FQ5FV1?tag=louisianahelpr-20": 23.99,
  // her#161 Summer Fridays Jet Lag Duo Gift Set (was 40.00; round 2): Fresh load: $50.00, In Stock, Summer Fridays
  "https://www.amazon.com/dp/B0HB6Z65TX?tag=louisianahelpr-20": 50,
  // her#165 Lancôme La Vie Est Belle Scented Body Lotion, 6.7 oz (was 43.40; round 2): Fresh load: $62.00, In Stock, Lancôme/FBA
  "https://www.amazon.com/dp/B06X9DFBNK?tag=louisianahelpr-20": 62,
  // her#175 Estée Lauder White Linen Eau de Parfum, 2 oz (was 51.00; round 2): Fresh load: $59.50 (list $85), sold by Amazon
  "https://www.amazon.com/dp/B00IMU2IPA?tag=louisianahelpr-20": 59.5,
  // her#178 Pura 4 Smart Fragrance Diffuser Starter Set (was 54.58; round 2): Fresh load: $77.97, In Stock, Pattern/FBA
  "https://www.amazon.com/dp/B0CSV71DJV?tag=louisianahelpr-20": 77.97,
  // her#181 Summer Fridays Vanilla Lip Trio Gift Set (was 56.10; round 2): Fresh load: $66.00, In Stock, Summer Fridays
  "https://www.amazon.com/dp/B0HB6KB3BW?tag=louisianahelpr-20": 66,
  // her#189 Estée Lauder Pleasures Eau de Parfum (was 63.00; round 2): Two fresh loads 12-1: $90.00 (no discount), In Stock, sold by Amazon. The flagger saw $50.40, which looks like an expired sale; it differs from ours either way
  "https://www.amazon.com/dp/B005IQ866G?tag=louisianahelpr-20": 90,
  // her#198 Downoop Hot Towel Dispenser Warmer, White (was 73.94; round 2): Fresh load: $86.99, White, Downoop/FBA
  "https://www.amazon.com/dp/B0H69TGK2F?tag=louisianahelpr-20": 86.99,
  // her#210 Littmann Classic III Stethoscope, Chocolate and Copper (was 91.82; round 2): Fresh load: $112.38 (list $125.70), Chocolate, In Stock, sold by Amazon
  "https://www.amazon.com/dp/B00PCQW4P6?tag=louisianahelpr-20": 112.38,
  // her#212 Lancôme La Vie Est Belle Rose Extraordinaire Eau de Parfum, 1.7 oz (was 95.90; round 2): Fresh load: $137.00, 1.7 oz, In Stock, Lancôme/FBA
  "https://www.amazon.com/dp/B0CS4LRHHS?tag=louisianahelpr-20": 137,
  // her#219 Marc Jacobs Daisy Love Eau de Toilette, 1.7 oz (was 112.00; round 2): Fresh load: $97.00 (list $112), 1.7 oz, In Stock, sold by Amazon
  "https://www.amazon.com/dp/B07CDF1RVV?tag=louisianahelpr-20": 97,
  // her#225 Kindle Paperwhite 16GB, Black (was 129.99; round 2): Rendered page: Kindle Paperwhite 16GB (2024) Black, $195.99 (list $199.99), ships and sold by Amazon, 'Without Kindle+' option. Not a bundle. Page notes a newer model exi...
  "https://www.amazon.com/dp/B0CFPJYX7P?tag=louisianahelpr-20": 195.99,
  // her#239 HOKA Bondi 9 Sneakers (was 175; round 2): hoka.com search 'bondi 9': Women's and Men's Bondi 9 $175 crossed out, now $140 (20% off), 26 colors
  "https://go.shopmy.us/p-107887741": 140,
  // him#6 HME 3-Color Camo Face Paint Stick (was 4.66; round 2): Fresh load: $7.99, In Stock, sold by Amazon
  "https://www.amazon.com/dp/B06XFQNM8J?tag=louisianahelpr-20": 7.99,
  // him#10 Gerber Shard 7-in-1 Keychain Tool, Black (was 5.59; round 2): Fresh load: $9.49, In Stock, sold by Amazon
  "https://www.amazon.com/dp/B002ZK45IQ?tag=louisianahelpr-20": 9.49,
  // him#13 Super Universal Socket Tool (was 6.64; round 2): Fresh load: $12.99, In Stock, Vistopia/FBA
  "https://www.amazon.com/dp/B087G6TGJL?tag=louisianahelpr-20": 12.99,
  // him#22 COOFANDY Men's V-Neck Tee (was 9.49; round 2): Linked child (XL Khaki) $16.99 (list $19.99), In Stock
  "https://www.amazon.com/dp/B0G72KN8BL?tag=louisianahelpr-20": 16.99,
  // him#33 PLUSINNO Wall Mount Rod Holder (was 14.21; round 2): Fresh load: $20.59, In Stock, Rotex US/FBA
  "https://www.amazon.com/dp/B09P176CP2?tag=louisianahelpr-20": 20.59,
  // him#39 Ontel Battery Daddy Organizer with Tester (was 15.99; round 2): Fresh load: $19.99, sold by Amazon
  "https://www.amazon.com/dp/B089F9YDFC?tag=louisianahelpr-20": 19.99,
  // him#44 Hanes Men's Undershirt Pack (was 17.98; round 2): Linked child (Large, Black/Grey/Blue) $23.98, In Stock, sold by Amazon
  "https://www.amazon.com/dp/B086KY66PH?tag=louisianahelpr-20": 23.98,
  // him#52 Amazon Fire TV Stick 4K (newest model) (was 19.99; round 2): Two fresh loads: $58.79 (list $59.99), In Stock, sold by Amazon, title 'Amazon Fire TV Stick 4K (newest model)'. No bundle selected
  "https://www.amazon.com/dp/B0G4XRP464?tag=louisianahelpr-20": 58.79,
  // him#57 Fishing Lures Gift Box (was 21.24; round 2): Fresh load: $29.43, In Stock
  "https://www.amazon.com/dp/B0DJ2MRZTT?tag=louisianahelpr-20": 29.43,
  // him#58 Telescoping Magnetic Pickup Tool Set (was 21.42; round 2): Fresh load: $27.99, In Stock, KOOPOOL/FBA
  "https://www.amazon.com/dp/B0C2C28CVL?tag=louisianahelpr-20": 27.99,
  // him#62 Wrangler Authentics Fleece Quarter Zip (was 22.18; round 2): Linked child (XL Light Heather Gray) $28.36, In Stock, sold by Amazon
  "https://www.amazon.com/dp/B01L0KQTIK?tag=louisianahelpr-20": 28.36,
  // him#65 UUP Heavy Duty Roll Up Tool Bag (was 22.78; round 2): Fresh load: $28.99, In Stock
  "https://www.amazon.com/dp/B0C1HKXK3D?tag=louisianahelpr-20": 28.99,
  // him#69 KastKing Polarized Sunglasses (was 23.99; round 2): Fresh load: $28.49 (list $29.99), KastKing/FBA
  "https://www.amazon.com/dp/B09NVWQJTR?tag=louisianahelpr-20": 28.49,
  // him#76 Wood Phone Docking Station (was 26.79; round 2): Fresh load: $30.21, In Stock, TESLYAR/FBA
  "https://www.amazon.com/dp/B09PNKKS78?tag=louisianahelpr-20": 30.21,
  // him#77 Palmetto Wood Shop Engraved Pocket Knife (was 26.95; round 2): Fresh load: $23.47, In Stock
  "https://www.amazon.com/dp/B06VX42986?tag=louisianahelpr-20": 23.47,
  // him#79 Burlebo Go To Performance Tee (was 27.20; round 2): Linked child (Large Classic Deer Camo) $32.00
  "https://www.amazon.com/dp/B0FZN2ZCFL?tag=louisianahelpr-20": 32,
  // him#80 FINICO Rechargeable LED Headlamp (was 27.69; round 2): Fresh load: $35.99, In Stock
  "https://www.amazon.com/dp/B0DLGSQJYN?tag=louisianahelpr-20": 35.99,
  // him#84 Legendary Whitetails Buck Camp Flannel (was 28.58; round 2): Linked child (Army) $36.99, sold by Amazon
  "https://www.amazon.com/dp/B01KTULYO6?tag=louisianahelpr-20": 36.99,
  // him#85 Clinique For Men Oil-Free Moisturizer (was 29.40; round 2): Fresh load: $23.52 (list $42), In Stock, sold by Amazon
  "https://www.amazon.com/dp/B00IPWN1LK?tag=louisianahelpr-20": 23.52,
  // him#93 Rest EZ BBQ Meat Resting Blanket (was 34.99; round 2): Fresh load: $28.45, Tan, Only 3 left in stock
  "https://www.amazon.com/dp/B0CVNMW9MX?tag=louisianahelpr-20": 28.45,
  // him#104 '47 New Orleans Saints Clean Up Hat (was 37.99; round 2): Fresh load: $33.99 (list $39.99), In Stock
  "https://www.amazon.com/dp/B0HG3RLK77?tag=louisianahelpr-20": 33.99,
  // him#110 Wontolf Car Wash Kit with Foam Gun (was 40.79; round 2): Fresh load: $45.99 (list $50.99), In Stock, FBA
  "https://www.amazon.com/dp/B0FKN7JH1D?tag=louisianahelpr-20": 45.99,
  // him#114 HEYDUDE Wally (was 44.99; round 2): Link is the parent; it defaults to size 7 at $120.19 (third-party seller). Canvas Brown sizes 8 (B0F2KGS5DX) and 9 (B0F2K99Y7H) are $49.86 in stock; size 12 is $112.37
  "https://www.amazon.com/dp/B0F2K9B696?tag=louisianahelpr-20": 49.86,
  // him#118 10x42 Binoculars (was 47.49; round 2): Fresh load: $54.99 (list $59.99), In Stock
  "https://www.amazon.com/dp/B0F8VBPLN7?tag=louisianahelpr-20": 54.99,
  // him#119 Catch Co Mystery Tackle Box, Catch All (was 47.99; round 2): Fresh load: $59.99, In Stock, Catch Co/FBA
  "https://www.amazon.com/dp/B08HSH1ZCZ?tag=louisianahelpr-20": 59.99,
  // him#124 HOTO EdgeFlow Electric Box Cutter (was 49.99; round 2): Fresh load: $54.99 (list $69.99), In Stock (diff $5.00, just over the 10% line)
  "https://www.amazon.com/dp/B0FN3P492D?tag=louisianahelpr-20": 54.99,
  // him#130 Plano Weekend Tackle Bag (was 54.99; round 2): Fresh load: $48.95 (list $54.99), Moss, In Stock, sold by Amazon
  "https://www.amazon.com/dp/B0D1DWQ54L?tag=louisianahelpr-20": 48.95,
  // him#132 MANSCAPED The Handyman Face Shaver (was 55.99; round 2): Fresh load: $79.99, In Stock, Manscaped/FBA
  "https://www.amazon.com/dp/B0C9LKH31T?tag=louisianahelpr-20": 79.99,
  // him#133 Hunting Range Finder, 1700 Yards (was 56.99; round 2): Fresh load: $89.99, In Stock
  "https://www.amazon.com/dp/B0FYVZYD6F?tag=louisianahelpr-20": 89.99,
  // him#136 Heated Vest with Battery Pack (was 62.99; round 2): Linked child (Large Black) $69.99 (list $91.99), In Stock
  "https://www.amazon.com/dp/B08GPQGY76?tag=louisianahelpr-20": 69.99,
  // him#140 Underwater Fishing Light, 100W (was 67.98; round 2): Fresh load: $75.98, In Stock
  "https://www.amazon.com/dp/B0DFM99JMJ?tag=louisianahelpr-20": 75.98,
  // him#141 Backyard Golf Net, 10 x 7 ft (was 68.39; round 2): Fresh load: $85.49, In Stock
  "https://www.amazon.com/dp/B0GM83DQ33?tag=louisianahelpr-20": 85.49,
  // him#148 MANSCAPED The Lawn Mower 5.0 (was 76.99; round 2): Fresh load: $109.99, In Stock, Manscaped/FBA
  "https://www.amazon.com/dp/B0CDNQ62ML?tag=louisianahelpr-20": 109.99,
  // him#150 ThermoMaven Wireless Meat Thermometer (was 79.99; round 2): Fresh load: $99.99, In Stock
  "https://www.amazon.com/dp/B0D1TMFTPN?tag=louisianahelpr-20": 99.99,
  // him#154 OLIGHT ArkPro Flashlight (was 87.99; round 2): Fresh load: $108.99, In Stock, Olight Direct
  "https://www.amazon.com/dp/B0H6SC835C?tag=louisianahelpr-20": 108.99,
  // him#165 WOZEL Spotting Scope with Tripod (was 116.99; round 2): Fresh load: $149.99, In Stock
  "https://www.amazon.com/dp/B0CJJCZ7T9?tag=louisianahelpr-20": 149.99,
  // him#174 Apple AirPods Pro 3 (was 149.00; round 2): Second fresh load: $179.00 (list $249), sold by Amazon
  "https://www.amazon.com/dp/B0FQFB8FMG?tag=louisianahelpr-20": 179,
  // kids#68 YOOLIFE Sling Bag (was 13.76; round 2): Fresh load: $17.99, In Stock
  "https://www.amazon.com/dp/B0H4V6PMJH?tag=louisianahelpr-20": 17.99,
  // kids#86 Amazmic Kids Karaoke Microphone (was 16.24; round 2): Fresh load: $19.99, In Stock
  "https://www.amazon.com/dp/B08GJP4HHB?tag=louisianahelpr-20": 19.99,
  // kids#91 YEEHAO Kids Digital Camera (was 17.79; round 2): Fresh load: $23.99, In Stock
  "https://www.amazon.com/dp/B0D6RMZ3D1?tag=louisianahelpr-20": 23.99,
  // kids#126 GUI GUI Mega Slime Haul (was 20.99; round 2): Back in stock on fresh load: $27.43 (list $29.99), sold by Amazon
  "https://www.amazon.com/dp/B0G497FGT6?tag=louisianahelpr-20": 27.43,
  // kids#131 Angel Dear American Ducks Short Sleeve Loungewear Set (was 21.6; round 2): angeldear.com American Ducks - Short Sleeve Loungewear Set $32.40 (compare $36), available. Our $21.60 equals the American Ducks Long Sleeve Bodysuit price, so it may be ...
  "https://go.shopmy.us/p-108100673": 32.4,
  // kids#149 Kids Smart Watch, Ages 5-12 (was 24.68; round 2): Fresh load: $31.99, In Stock
  "https://www.amazon.com/dp/B0BP7JJWHC?tag=louisianahelpr-20": 31.99,
  // kids#163 Colored Organics Truck Bath Toys (was 25.5; round 2): coloredorganics.com /products/truck-bath-toys $30.00, available, not on sale
  "https://go.shopmy.us/p-108632257": 30,
  // kids#166 Baby's 1st Christmas Toy & Gifting Tote (was 27; round 2): shopbitsandbows.com (bitsandbows.com redirects there) Baby's 1st Christmas Toy & Gifting Tote $36.00, available
  "https://go.shopmy.us/p-108632481": 36,
  // kids#167 Tender Leaf Toys Rocket Construction (was 27.99; round 2): tenderleaftoys.com /products/rocket-construction $31.99, available
  "https://go.shopmy.us/p-108632392": 31.99,
  // kids#171 TOSY Light Up Flying Disc (was 29.99; round 2): Fresh load: $33.24 (list $39.99), In Stock
  "https://www.amazon.com/dp/B0C9JLBY6V?tag=louisianahelpr-20": 33.24,
  // kids#172 PlanToys Dancing Alligator Pull Toy (was 29.99; round 2): plantoys.com /products/dancing-alligator $35.99, available
  "https://go.shopmy.us/p-108632104": 35.99,
  // kids#184 Bitzee Disney Digital Pet (was 32.95; round 2): Fresh load: $36.26, In Stock, sold by Amazon (diff $3.31, just over the line)
  "https://www.amazon.com/dp/B0CSJQHF6W?tag=louisianahelpr-20": 36.26,
  // kids#185 Kids Instant Print Camera (was 33.99; round 2): Fresh load: $39.99, In Stock
  "https://www.amazon.com/dp/B0C6DXY5KC?tag=louisianahelpr-20": 39.99,
  // kids#186 MAGNA-TILES Classic 32 Piece Set (was 34.99; round 2): Fresh load: $49.99, Only 2 left, third-party seller
  "https://www.amazon.com/dp/B000CBSNKQ?tag=louisianahelpr-20": 49.99,
  // kids#191 Light Up Dance Mat (was 37.99; round 2): Fresh load: $49.99, In Stock
  "https://www.amazon.com/dp/B0B4JXZJYY?tag=louisianahelpr-20": 49.99,
  // kids#192 Outerstuff New Orleans Saints Youth Game Day Jersey (was 37.99; round 2): $26.59 for every size checked (8, 10-12, 14-16, 18-20), list $44.99, In Stock
  "https://www.amazon.com/dp/B0CCBMLJM5?tag=louisianahelpr-20": 26.59,
  // kids#195 Kids Sensory Spinning Chair (was 42.49; round 2): Fresh load: $49.99, sold by Amazon
  "https://www.amazon.com/dp/B0DTQ6TQ66?tag=louisianahelpr-20": 49.99,
  // kids#201 Karaoke Machine with 2 Wireless Mics (was 45.89; round 2): Fresh load: $54.14, 2 Mics, In Stock
  "https://www.amazon.com/dp/B0D1VJMSQG?tag=louisianahelpr-20": 54.14,
  // kids#206 Kids Hammock Chair with Cup Holder (was 49.99; round 2): Fresh load: $59.99 (list $69.99), In Stock
  "https://www.amazon.com/dp/B0F1N2MPND?tag=louisianahelpr-20": 59.99,
  // monster-jam#76 Monster Truck Glow-in-the-Dark Throw Blanket (was 13.59; round 2): Fresh load: $16.99, size 40x50 in (a blanket; the title is keyword-stuffed 'Boys Truck Car Toys'), In Stock
  "https://www.amazon.com/dp/B0CS669R3H?tag=louisianahelpr-20": 16.99,
  // monster-jam#78 Monster Jam Break Out Pop-Up Hamper (Grave Digger + Megalodon) (was 14.00; round 2): Fresh load: $17.95, In Stock, Jay Franco hamper
  "https://www.amazon.com/dp/B08S7SS4XZ?tag=louisianahelpr-20": 17.95,
  // monster-jam#97 Get Trend Monster Jam Trucks Fleece Throw, 51x59 (was 16.67; round 2): Fresh load: $23.95, In Stock, GetTrend/FBA
  "https://www.amazon.com/dp/B0H9RSPVHQ?tag=louisianahelpr-20": 23.95,
  // monster-jam#114 Jay Franco Monster Jam Grave Digger Plush Throw, 46x60 (was 19.54; round 2): Fresh load: $25.91, 46x60, buy box present
  "https://www.amazon.com/dp/B07T2NVV99?tag=louisianahelpr-20": 25.91,
  // monster-jam#116, marvel#153 Monster Jam Marvel Spider-Man vs. Black Panther 1:64 2-Pack (was 19.96; round 2): Fresh load: $24.70, buy box present
  "https://www.amazon.com/dp/B0D9KVG4H9?tag=louisianahelpr-20": 24.7,
  // monster-jam#141 Monster Jam All-Over Print Backpack 16 in (Grave Digger, Zombie, Dragon, Megalodon) (was 22.92; round 2): Fresh load: $37.45 (list $44.95), In Stock. Title is 'INTIMO Monster Jam Trucks Dragon...' (INTIMO licensed all-over-print backpack); the photo was not compared
  "https://www.amazon.com/dp/B09BDJDGVX?tag=louisianahelpr-20": 37.45,
  // monster-jam#172 Jay Franco Monster Jam Kids Sheet Set (was 26.58; round 2): Fresh load: $31.91, 4 Piece Full, In Stock
  "https://www.amazon.com/dp/B08MV9CJ5R?tag=louisianahelpr-20": 31.91,
  // monster-jam#201 Monster Jam Ultimate Arena Playmat, 2 Trucks + 20 Accessories, 1:64 (Amazon exclusive) (was 31.49; round 2): Fresh load: $48.11, sold by Amazon
  "https://www.amazon.com/dp/B09NLD198Z?tag=louisianahelpr-20": 48.11,
  // monster-jam#203 Monster Jam Megalodon Plush Pillow Buddy, 16 in (was 31.99; round 2): Fresh load: $35.88, Blue Megalodon, In Stock
  "https://www.amazon.com/dp/B092DVC9X3?tag=louisianahelpr-20": 35.88,
  // monster-jam#221 Hot Wheels City Ultimate Dual Dragon Transporter + 2 Cars (was 38.49; round 2): Fresh load: $68.99, In Stock, sold by Amazon
  "https://www.amazon.com/dp/B0DQY6WXQK?tag=louisianahelpr-20": 68.99,
  // monster-jam#246 Monster Jam Full Comforter Set, 5-Piece (Black) (was 54.98; round 2): Fresh load: $72.31, Full Black, In Stock
  "https://www.amazon.com/dp/B08MV9LFT6?tag=louisianahelpr-20": 72.31,
  // bluey#161 Bluey Toddler Girls' Ruffle Top and Legging Set (was 15.99; round 2): Fresh load of jcpenney.com/p/bluey/ppr5008676040 on 12-1: 'Toddler Girls Knit 2-pc. Bluey Legging Set' (sweatshirt with ruffled hem plus flared leggings, the same product...
  "https://mavely.app.link/ykT738rGl8b": 27.99,
  // minecraft#29 Minecraft Boys' Slipper Socks (was 8; round 2): Fresh load of jcpenney.com/p/minecraft/ppr5008749878 on 12-1: 'Boys 1 Pair Minecraft Slipper Socks' is $12 on sale (40% off $20). With code JCPTREAT it is $8.40, so our $...
  "https://mavely.app.link/4BIPIzpHl8b": 12,
  // minecraft#34 Slimygloop Gelli Gels Minecraft Creeper Squishy (was 8.99; round 2): Fresh load: $20.09 (list $21.99), In Stock, sold by Amazon
  "https://www.amazon.com/dp/B0GZ4ZZ4QS?tag=louisianahelpr-20": 20.09,
  // lego#324 LEGO City Lava Land Roller Coaster Park (was 174.98; round 2): Fresh load: $99.95, sold by Amazon
  "https://www.amazon.com/dp/B0G2T1VN17?tag=louisianahelpr-20": 99.95,
  // WALMART SIZE SWAPS (covers-swaps-1201): the linked size sold out, so the row moved to a new walmrt.us link for the same
  // item in an in-stock size (made in Walmart Creator, header-checked to its walmart.com/ip id); the size in stock reads:
  // monster-jam#26 Monster Jam Toddler Boys Graphic Crewneck Sweatshirt (was 6): collegiate green 2T walmart.com/ip/20438854311 $13.98
  "https://walmrt.us/4tvUbwJ": 13.98,
  // monster-jam#59 Monster Jam Boys Long Sleeve Pajama Set (was 10): orange XS 4/5 walmart.com/ip/20411507840 $8.00
  "https://walmrt.us/3XCgDs0": 8,
  // monster-jam#82 Monster Jam Toddler Boys Tee and Shortalls Set (was 12): jet black 18M walmart.com/ip/19464300155 $12.59
  "https://walmrt.us/4f3WjWv": 12.59,
  // monster-jam#92 Monster Jam Boys Sweatshirt and Joggers Set (was 14): sycamore S 6-7 walmart.com/ip/20199274504 $22.98
  "https://walmrt.us/4B07NTf": 22.98,
  // kpop-demon-hunters#36 KPop Demon Hunters Girls Slippers (was 8): white 2/3 little kid walmart.com/ip/20233415982 $5.00
  "https://walmrt.us/3Xjzyru": 5,
  // A1-2 (guides audit 12-01): THE 12-01 READS THE SWEEP LEFT "ok" (under its $3 and 10% line). Posted price, in stock,
  // read on the card's own store page (~/.lh-shots/price-sweep-1201/results-*.jsonl; file named on each line).
  // bluey#10 Colgate Kids Bluey Extra Soft Toothbrushes, 2-Pack (was 3.96; A1-2, read 12-01, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VfsKKU": 4.16,
  // bluey#41 Bluey Toddler Girls' Best Friends Long Sleeve Tee (Lilac) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008759208 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/VNa82cnGl8b": 8,
  // bluey#42 Bluey Toddler Boys' I'll Show You How I Dance Long Sleeve Tee (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008776607 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/7SlfvPrGl8b": 8,
  // bluey#43 Bluey and Bingo Toddler Girls' Christmas Long Sleeve Tee (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008740399 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/o0ohDqsGl8b": 8,
  // bluey#72 Bluey Toddler Girls' Ankle Socks, 6-Pair (Pastel) (was 9; A1-2, read 12-01, other): JCPenney ppr5008785461 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/TdZMUwrGl8b": 10.2,
  // bluey#73 Bluey Girls' Crew Socks, 5-Pair (was 9; A1-2, read 12-01, other): JCPenney ppr5008732537 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/BPbJPFrGl8b": 10.2,
  // bluey#74 Bluey Toddler Girls' Ankle Socks, 6-Pair (Pink and Mint) (was 9; A1-2, read 12-01, other): JCPenney ppr5008785457 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/IJaACRsGl8b": 10.2,
  // bluey#75 Bluey Girls' No Show Socks, 6-Pair (was 9; A1-2, read 12-01, other): JCPenney ppr5008732541 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/xGIVYKtGl8b": 10.2,
  // bluey#99 Bluey Girls Winter Hat and Gloves Set (was 10; A1-2, read 12-01, shopmyBC): Kohl's prd-8148878 search card: $12.00 Sale; $7.20 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110723068": 12,
  // bluey#100 Bluey Toddler Boys Heidi Beanie and Mitten Set (was 10; A1-2, read 12-01, shopmyBC): Macy's ID 27629110
  "https://go.shopmy.us/p-110721864": 12.5,
  // bluey#101 Bluey Girls' Fuzzy Crew Socks, 3-Pair (was 10.5; A1-2, read 12-01, other): JCPenney ppr5008732546 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/CfLBPcuGl8b": 11.9,
  // bluey#102 Bluey Toddler Girl Pom Pom Hat and Mittens Set (was 10.8; A1-2, read 12-01, other): Kohl's prd-8640562 sale $9.00 (reg $18.0); 1/1 offers in stock
  "https://mavely.app.link/1ksxxkEDl8b": 9,
  // bluey#103 Bluey Toddler Boys Hat and Mittens Set (was 10.8; A1-2, read 12-01, shopmyBC): Kohl's prd-8154801 search card: $9.00 Sale; $5.40 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722915": 9,
  // bluey#108 Bluey Toddler Boys Briefs, 7-Pack (was 11.2; A1-2, read 12-01, shopmyBC): Macy's ID 18390761
  "https://go.shopmy.us/p-110721929": 14,
  // bluey#117 VTech Bluey Ring Ring Phone (was 12.74; A1-2, read 12-01, shopmyBC): Macy's ID 23377078
  "https://go.shopmy.us/p-110712560": 10.19,
  // bluey#157 Bluey: Awesome Advent Calendar Book Bundle (was 14.99; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #5300815432; sold by Walmart
  "https://walmrt.us/4iZ5IB4": 12.74,
  // bluey#170 Bluey and Bingo Stars Throw Blanket (was 16.99; A1-2, read 12-01, other): Kohl's prd-8470370 sale $19.99 (reg $21.99); 1/1 offers in stock
  "https://mavely.app.link/12sKbAEDl8b": 19.99,
  // bluey#172 Bluey Deluxe Activity Art Set with Metal Case (was 17.42; A1-2, read 12-01, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48EhECm": 17.98,
  // bluey#173 Bluey Bingo Rope Storage Bin (was 17.49; A1-2, read 12-01, shopmyBC): Kohl's prd-8502954 search card: $19.99 Sale; $11.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722441": 19.99,
  // bluey#174 Bluey Rope Storage Bin (was 17.49; A1-2, read 12-01, shopmyBC): Kohl's prd-8502955 search card: $19.99 Sale; $11.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722454": 19.99,
  // bluey#178 Bluey Girls Holiday Pajama Set (4-8) (was 17.99; A1-2, read 12-01, shopmyBC): Macy's ID 27495786; some sizes out of stock
  "https://go.shopmy.us/p-110721904": 19.99,
  // bluey#201 VTech Bluey's Book of Games (was 20.99; A1-2, read 12-01, other): Kohl's prd-5804943 sale $19.59 (reg $27.99); 1/1 offers in stock
  "https://mavely.app.link/9umRm3yDl8b": 19.59,
  // bluey#202 Bluey Swim Time Mechanical Ride-On (was 20.99; A1-2, read 12-01, shopmyBC): Macy's ID 27130647
  "https://go.shopmy.us/p-110713668": 17.99,
  // bluey#216 Bluey 12-Piece Wooden Tradies Belt Playset (was 24.49; A1-2, read 12-01, shopmyBC): Kohl's prd-8756723 search card: $26.24 Sale
  "https://go.shopmy.us/p-110722628": 26.24,
  // bluey#228 Bluey 18-Piece Wooden Doctor Vehicle Playset (was 25.89; A1-2, read 12-01, other): Kohl's prd-8756705 sale $27.74 (reg $36.99); 1/1 offers in stock
  "https://mavely.app.link/Is47nYpFl8b": 27.74,
  // bluey#231 Bluey 37-Piece Wooden Granny Mobile Playset (was 26.59; A1-2, read 12-01, other): Kohl's prd-8756715 sale $28.49 (reg $37.99); 1/1 offers in stock
  "https://mavely.app.link/BeJbEzFDl8b": 28.49,
  // bluey#232 Bluey 31-Piece Wooden Camping Playset (was 26.59; A1-2, read 12-01, other): Kohl's prd-8756704 sale $28.49 (reg $37.99); 1/1 offers in stock
  "https://mavely.app.link/SRxwVNFDl8b": 28.49,
  // bluey#245 Bluey Toddler Boys Retro Jogger Sneakers (was 29.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8266312 search card: $31.99 Sale; $19.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722686": 31.99,
  // bluey#246 Bluey and Bingo Toddler Girls Light-Up Runner Shoes (was 29.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8266313 search card: $31.99 Sale; $19.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722694": 31.99,
  // bluey#247 Bluey Toddler Girls Glitter Court Sneakers (was 29.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8266317 search card: $31.99 Sale; $19.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722705": 31.99,
  // bluey#248 Bluey Light-Up Kids EVA Runner Sneakers (was 29.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8096989 search card: $31.99 Sale; $19.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722719": 31.99,
  // bluey#250 Bluey 11-Piece Wooden Shopping Trolley Playset (was 30.09; A1-2, read 12-01, shopmyBC): Kohl's prd-8756721 search card: $32.24 Sale
  "https://go.shopmy.us/p-110722412": 32.24,
  // bluey#251 Bluey 22-Piece Wooden Tabletop Mechanic Workshop Playset (was 31.49; A1-2, read 12-01, shopmyBC): Kohl's prd-8756722 search card: $33.74 Sale
  "https://go.shopmy.us/p-110718555": 33.74,
  // cars#2 Cars 3 Die-Cast Single (styles vary) (was 5.24; A1-2, read 12-01, shopmyBC): Kohl's prd-8648427 search card: $6.99 price
  "https://go.shopmy.us/p-110725162": 6.99,
  // cars#8 Ultimate Sticker Book: Disney Pixar Cars 3 (was 6.1; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #55480372; sold by Walmart
  "https://walmrt.us/4jA91Pb": 5.79,
  // cars#14 Lightning McQueen Boys' I Am Speed Tee (Grey) (was 7.99; A1-2, read 12-01, other): JCPenney ppr5008666138 (id) SALE reg 15.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/FVtRzVzHl8b": 8,
  // cars#15 Cars Boys' Racers Stripe Tee (Grey) (was 7.99; A1-2, read 12-01, other): JCPenney ppr5008724860 (id) SALE reg 15.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/mKEKBOAHl8b": 8,
  // cars#18 Lightning McQueen Boys' Slip-On Slippers (was 8; A1-2, read 12-01, other): JCPenney ppr5008775713 (id) SALE reg 20.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/yZ2EftDHl8b": 10,
  // cars#22 Lightning McQueen Toddler Boys' Jumping Beans Tee (was 8.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8339762 search card: $10.99 Reg; $6.59 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110725240": 10.99,
  // cars#23 Lightning McQueen Toddler Boys' Long Sleeve Tee (was 8.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8094361 search card: $10.99 Reg; $6.59 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110725676": 10.99,
  // cars#25 Cars Toddler Boys' Gloves, 3-Pack (was 9.6; A1-2, read 12-01, shopmyBC): Kohl's prd-8154798 search card: $8.00 Sale; $4.80 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110725621": 8,
  // cars#29 Lightning McQueen Boys' Jumping Beans Tee (was 9.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8303702 search card: $12.99 Reg; $7.79 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110725311": 12.99,
  // cars#34 Cars Boys' Fuzzy Slipper Socks with 3D Wheels (was 10; A1-2, read 12-01, shopmyBC): Kohl's prd-8364078 search card: $12.00 Sale; $7.20 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110725183": 12,
  // cars#35 Cars Toddler Boys' Beanie and Mittens Set (was 10; A1-2, read 12-01, shopmyBC): Macy's ID 27629111
  "https://go.shopmy.us/p-110876156": 12.5,
  // cars#38 Lightning McQueen Toddler Hat and Mittens Set (was 10.8; A1-2, read 12-01, shopmyBC): Kohl's prd-8640634 search card: $9.00 Sale; $5.40 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110725000": 9,
  // cars#45 Lightning McQueen Boys' Jersey Tee (Red) (was 12.5; A1-2, read 12-01, other): JCPenney ppr5008702259 (id) SALE reg 25.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/nJ5KrbDHl8b": 15,
  // cars#46 Lightning McQueen Toddler Boys' Sweatshirt (was 12.5; A1-2, read 12-01, other): JCPenney ppr5008759823 (id) SALE reg 25.0; atp=True; Unavailable for Pickup / Available for Shipping
  "https://mavely.app.link/TnHzGKDHl8b": 15,
  // cars#83 Cars Boys' Screen-Printed Crewneck Sweatshirt (Epic Threads, 12M-5T) (was 17.6; A1-2, read 12-01, shopmyBC): Macy's ID 27710843
  "https://go.shopmy.us/p-110875908": 15.4,
  // cars#86 Lightning McQueen Speedway Full-Zip Hoodie (Epic Threads, 12M-5T) (was 18.4; A1-2, read 12-01, shopmyBC): Macy's ID 27720198
  "https://go.shopmy.us/p-110875838": 16.1,
  // cars#106 Lightning McQueen Champ Varsity Jacket (Epic Threads, 12M-5T) (was 22.4; A1-2, read 12-01, shopmyBC): Macy's ID 27804503
  "https://go.shopmy.us/p-110875977": 19.6,
  // cars#107 Lightning McQueen Kids' Slippers (Toddler / Little Kid) (was 23.39; A1-2, read 12-01, shopmyBC): Kohl's prd-8024549 search card: $25.99 price
  "https://go.shopmy.us/p-110725371": 25.99,
  // cars#111 Cars Toddler Boys' I Am Speed Top and Pants Set (Epic Threads) (was 24; A1-2, read 12-01, shopmyBC): Macy's ID 27720052
  "https://go.shopmy.us/p-110875542": 21,
  // cars#138 Cars Toddler Boys' Low Court Sneakers (was 29.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8276936 search card: $31.99 Sale; $19.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110725356": 31.99,
  // her#0 SHINE Women's Holiday Crew Socks, Santa (was 1.99; A1-2, read 12-01, other): Kohl's prd-3840392 sale $3.99 (reg $6.0); 9/18 offers in stock
  "https://mavely.app.link/vRv8iAthk8b": 3.99,
  // her#5 Gold Bond Healing Hand Cream, 3 oz (was 3.98; A1-2, read 12-01, amazon): title: Gold Bond Healing Hand Cream, 3 Oz., With Aloe
  "https://www.amazon.com/dp/B00A8S6HM4?tag=louisianahelpr-20": 2.79,
  // her#13 Kitsch Cherry Blossom Dermaplaners, 6 Pack (was 6.3; A1-2, read 12-01, shopmyA): mykitsch.com Cherry Blossom Dermaplaners 6pc $9 (sale ended)
  // her#14 YUDSUD High Waisted Leggings (was 6.64; A1-2, read 12-01, amazon): title: High Waisted Leggings for Women - Tummy Control Yoga Pants for Workout Running Athletic Wo
  "https://www.amazon.com/dp/B0D3L9BYFZ?tag=louisianahelpr-20": 7.99,
  // her#16 Joyspun Women's Velour Sleep Pants (was 7; A1-2, read 12-01, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4fsKWaE": 9.98,
  // her#17 Tree Hut Vanilla Shea Sugar Scrub, 18 oz (was 7.49; A1-2, read 12-01, amazon): title: Tree Hut Vanilla Body Scrub, Exfoliating Sugar Scrub, Vegan, 18 Oz
  "https://www.amazon.com/dp/B0BX2TZZWG?tag=louisianahelpr-20": 6.29,
  // her#19 North Pole Trading Co. Holiday Velvet Plush Throw, Trees (was 7.99; A1-2, read 12-01, other): JCPenney ppr5008781027 (id) SALE reg 30.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/wb8BXrxck8b": 9,
  // her#25 Lancôme Lash Idôle Flutter Extension Mascara (was 9.6; A1-2, read 12-01, amazon): title: Lancôme Lash Idôle Flutter Extension Lash-Lengthening Mascara - Black
  "https://www.amazon.com/dp/B0DNLC5T7S?tag=louisianahelpr-20": 8,
  // her#26 Lancôme Monsieur Big Mascara (was 9.6; A1-2, read 12-01, amazon): title: Lancôme Monsieur Big Volume Mascara - Volumizing Mascara - Black
  "https://www.amazon.com/dp/B074G4J1KK?tag=louisianahelpr-20": 8,
  // her#34 Too Faced Better Than Sex Volumizing Mascara (was 11.2; A1-2, read 12-01, amazon-r2): title: Too Faced Better Than Sex Volumizing Mascara | D; avail: Y: In Stock d
  "https://www.amazon.com/dp/B00DNGVPZW?tag=louisianahelpr-20": 8.96,
  // her#39 Gaoye Round Blue Light Glasses, Tea Leopard (was 12.74; A1-2, read 12-01, amazon-r2): title: Gaoye Round Blue Light Blocking Glasses; avail: Y: In Stock d
  "https://www.amazon.com/dp/B07XL9MFZQ?tag=louisianahelpr-20": 15.51,
  // her#44 Estée Lauder Advanced Night Repair Serum (was 14; A1-2, read 12-01, amazon-r2): title: Est e Lauder Advanced Night Repair Face Serum Sy; avail: Y: In Stock d
  "https://www.amazon.com/dp/B08P541DPH?tag=louisianahelpr-20": 11.2,
  // her#47 CFUNIQ Personalized Hanging Toiletry Bag (was 14.98; A1-2, read 12-01, amazon-r2): title: Personalized Hanging Toiletry Bag, Monogram Stri; avail: Y: In Stock d
  "https://www.amazon.com/dp/B0HKS18NW2?tag=louisianahelpr-20": 15.98,
  // her#51 Striped Paper Gift Bags with Ribbon Handles (was 15.99; A1-2, read 12-01, amazon-r2): title: Vitalizart Striped Paper Gift Bags With Ribbon H; avail: Y: In Stock d
  "https://www.amazon.com/dp/B0H2CSG4SZ?tag=louisianahelpr-20": 15.19,
  // her#52 Totally Bamboo Louisiana Map Cutting Board (was 15.99; A1-2, read 12-01, amazon-r2): title: Totally Bamboo A Slice of Life Louisiana Engrave; avail: Y: In Stock d
  "https://www.amazon.com/dp/B07QDPPH7Z?tag=louisianahelpr-20": 18.99,
  // her#54 Clinique Chubby Stick Tinted Lip Balm (was 16.06; A1-2, read 12-01, amazon-r2): title: Clinique Chubby Stick Tinted Lip Colour Balm | W; avail: Y:In Stock
  "https://www.amazon.com/dp/B0FZXN4HN9?tag=louisianahelpr-20": 14.56,
  // her#55 Clinique Moisture Surge Lip Hydro-Plump Treatment (was 16.8; A1-2, read 12-01, amazon-r2): price down by $3.36; title: Clinique Moisture Surge Lip Hydro-Plump Treatmen; avail: Y:In Stock
  "https://www.amazon.com/dp/B07Q6J2C9C?tag=louisianahelpr-20": 13.44,
  // her#59 STIL Monogram Keychain, Plum (was 18; A1-2, read 12-01, shopmyA): stilclassics.com Monogram Keychain Plum $15 (cmp $18)
  "https://go.shopmy.us/p-109153848": 15,
  // her#65 Estée Lauder Beautiful Magnolia Eau de Parfum, 0.34 oz (was 19.2; A1-2, read 12-01, amazon-r2): title: Est e Lauder Beautiful Magnolia Eau de Parfum Sp; avail: Y:In Stock
  "https://www.amazon.com/dp/B0D6L6TWJC?tag=louisianahelpr-20": 17.92,
  // her#70 Personalized Striped Monogram Makeup Pouch (was 19.99; A1-2, read 12-01, amazon-r2): title: Personalized Embroidered Name Makeup Bag, Custom; avail: Y:In stock
  "https://www.amazon.com/dp/B0HKQYLRBB?tag=louisianahelpr-20": 18.99,
  // her#76 Too Faced Born This Way Natural Nudes Mini Eyeshadow Palette (was 21; A1-2, read 12-01, amazon-r2): price down by $4.20; title: Too Faced Born This Way Natural Nu; avail: Y
  "https://www.amazon.com/dp/B0D19JDZJS?tag=louisianahelpr-20": 16.8,
  // her#80 Personalized Embroidered Toiletry Bag, Green and Pink (was 21.99; A1-2, read 12-01, amazon-r2): title: Personalized Embroidered Toiletry; avail: Y
  "https://www.amazon.com/dp/B0H9L8Z1DY?tag=louisianahelpr-20": 20.89,
  // her#81 Le Creuset Stoneware Mini Round Cocotte, 8 oz, Cerise (was 21.99; A1-2, read 12-01, amazon-r2): title: Le Creuset Stoneware Mini Round Co; avail: Y
  "https://www.amazon.com/dp/B00023IT5S?tag=louisianahelpr-20": 21.95,
  // her#89 Clinique Happy Body Spritz, 4.2 oz (was 23.8; A1-2, read 12-01, amazon-r2): price down by $4.76; title: Clinique Happy Body Spritz, 4.2 Fl; avail: Y
  "https://www.amazon.com/dp/B0DFDSRCHY?tag=louisianahelpr-20": 19.04,
  // her#100 Bobbi Brown Pot Rouge for Lips and Cheeks (was 25.2; A1-2, read 12-01, amazon-r2): price down by $5.04; title: Bobbi Brown Pot Rouge | Multi-Use Cream Blush an; avail: Y
  "https://www.amazon.com/dp/B007GOQYR6?tag=louisianahelpr-20": 20.16,
  // her#102 Oversized Mockneck Striped Sweatshirt, Pink (was 26.39; A1-2, read 12-01, amazon-r2): title: Women s Oversized Mockneck Sweatsh; avail: Y:ATC
  "https://www.amazon.com/dp/B0G4M22BQL?tag=louisianahelpr-20": 25.99,
  // her#135 ReachMe Womens Sherpa Zip Up Hoodie Jacket, Lavender (was 38.99; A1-2, read 12-01, amazon-r2): title: ReachMe Womens Sherpa Jacket Overs; avail: Y:ATC
  "https://www.amazon.com/dp/B0BGS3L9XS?tag=louisianahelpr-20": 35.99,
  // her#139 Striped PVC Personalized Makeup Bag (was 42.99; A1-2, read 12-01, amazon-r2): title: Large Capacity Striped PVC Makeup; avail: Y:Usually ships within 6 to 7 days
  "https://www.amazon.com/dp/B0H3YXW87L?tag=louisianahelpr-20": 40.99,
  // her#151 Estée Lauder Beautiful Eau de Parfum, 1 oz (was 51; A1-2, read 12-01, amazon-r2): title: Est e Lauder Beautiful Eau de Parf; avail: Y
  "https://www.amazon.com/dp/B0009OAIBI?tag=louisianahelpr-20": 47.6,
  // her#153 Café Du Monde Beignet and Coffee Gift Box (was 54.99; A1-2, read 12-01, amazon-r2): title: Cafe Du Monde Beignet and Coffee G; avail: Y
  "https://www.amazon.com/dp/B0915PDW38?tag=louisianahelpr-20": 53.89,
  // her#155 Astercook 21-Piece Pots and Pans Set (was 56.98; A1-2, read 12-01, amazon-r2): title: Astercook 21 Pcs Pots and Pans Set; avail: Y
  "https://www.amazon.com/dp/B0F2937DQQ?tag=louisianahelpr-20": 56.99,
  // her#220 Ozlo Sleepbuds 2 (was 237; A1-2, read 12-01, amazon-r2): title: Ozlo Sleepbuds 2 - Sleep Earbuds,; avail: Y:ATC
  "https://www.amazon.com/dp/B0GZSMBDYZ?tag=louisianahelpr-20": 249,
  // her#222 Braun Silk-expert Pro 5 IPL (was 279.99; A1-2, read 12-01, amazon-r2): title: Braun IPL, Silk Expert Pro 5, IPL; avail: Y
  "https://www.amazon.com/dp/B07WYY6KKC?tag=louisianahelpr-20": 299.99,
  // him#8 Duke Cannon Lump of Coal Big Brick of Soap, 10 oz (was 6.39; A1-2, read 12-01, amazon-r2): title: Duke Cannon Lump of Coal Big Brick; avail: Y:ATC
  "https://www.amazon.com/dp/B0HDDLPQV5?tag=louisianahelpr-20": 9,
  // him#9 PULIDIKI Car Cleaning Gel (was 6.45; A1-2, read 12-01, amazon-r2): title: PULIDIKI Car Cleaning Gel Car Clea; avail: Y
  "https://www.amazon.com/dp/B081T7N948?tag=louisianahelpr-20": 6.98,
  // him#13 Damaged Screw Extractor Set (was 7.62; A1-2, read 12-01, amazon-r2): title: Damaged Screw Extractor Set,Christ; avail: Y
  "https://www.amazon.com/dp/B0BTNT4225?tag=louisianahelpr-20": 8.88,
  // him#14 Microfiber Fishing Towels with Clip, 3 Pack (was 7.63; A1-2, read 12-01, amazon-r2): title: 3 Pack Microfiber Fishing Towels w; avail: Y
  "https://www.amazon.com/dp/B0FJ77VP99?tag=louisianahelpr-20": 9.99,
  // him#16 MINKINH Nail Clipper Set (was 8.48; A1-2, read 12-01, amazon-r2): title: Manicure Set Nail Clippers Set Ped; avail: Y
  "https://www.amazon.com/dp/B09N1B6LL3?tag=louisianahelpr-20": 9.48,
  // him#18 Jack Black Intense Therapy Lip Balm SPF 25 (was 8.5; A1-2, read 12-01, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zPd5A8": 10,
  // him#20 Gun Cleaning Patches and Supplies (was 9.99; A1-2, read 12-01, amazon-r2): title: Gun Cleaning Supplies - Gun Cleani; avail: Y
  "https://www.amazon.com/dp/B08L12KVMB?tag=louisianahelpr-20": 9.45,
  // him#24 SIMIYA Merino Wool Socks, 5 Pairs (was 12.33; A1-2, read 12-01, amazon-r2): title: SIMIYA 5 Pairs Merino Wool Socks f; avail: Y:ATC
  "https://www.amazon.com/dp/B0CBS4F96J?tag=louisianahelpr-20": 14.99,
  // him#25 Reaction Tackle Braided Fishing Line (was 12.73; A1-2, read 12-01, amazon-r2): title: Reaction Tackle Braided Fishing Li; avail: Y:Only 7 left in stock
  "https://www.amazon.com/dp/B07MGSCM3M?tag=louisianahelpr-20": 14.83,
  // him#28 Lucky Fishing Socks, Size 7-13 (was 12.99; A1-2, read 12-01, amazon-r2): title: Lucky Fishing Socks Cotton Size 7-; avail: Y:ATC
  "https://www.amazon.com/dp/B0FR98X1DZ?tag=louisianahelpr-20": 13.99,
  // him#30 Smith's PP1 Pocket Pal Knife Sharpener (was 14.02; A1-2, read 12-01, amazon-r2): title: Smith 39 s PP1 Pocket Pal Knife S; avail: Y
  "https://www.amazon.com/dp/B000O8OTNC?tag=louisianahelpr-20": 13.97,
  // him#32 RAK Magnetic Wristband for Tools (was 14.99; A1-2, read 12-01, amazon-r2): title: RAK Magnetic Wristband for Tools,; avail: Y
  "https://www.amazon.com/dp/B01HRCU3SW?tag=louisianahelpr-20": 17.99,
  // him#33 Zippo Classic Brushed Chrome Lighter (was 15.71; A1-2, read 12-01, amazon-r2): title: Zippo Classic Brushed Chrome Pocke; avail: Y
  "https://www.amazon.com/dp/B001E5FLT0?tag=louisianahelpr-20": 13.66,
  // him#37 Mossy Oak Fixed Blade Hunting Knife Set (was 16.14; A1-2, read 12-01, amazon-r2): title: MOSSY OAK Fixed Blade Hunting Knif; avail: Y
  "https://www.amazon.com/dp/B018NKHBZU?tag=louisianahelpr-20": 18.04,
  // him#40 KastKing Floating Landing Net (was 17.59; A1-2, read 12-01, amazon-r2): title: KastKing Pontus Floating Fishing L; avail: Y
  "https://www.amazon.com/dp/B0BNHWJKTL?tag=louisianahelpr-20": 18.89,
  // him#43 Talk About Good II: A Toast to Cajun Food (was 18.6; A1-2, read 12-01, amazon-r2): title: Talk About Good II: A Toast to Caj; avail: Y
  "https://www.amazon.com/dp/0935032509?tag=louisianahelpr-20": 19.95,
  // him#44 Sidomma Fishing Tool Set (was 18.99; A1-2, read 12-01, amazon-r2): title: Pro Fishing Gear and Equipment Too; avail: Y
  "https://www.amazon.com/dp/B0DTDJH158?tag=louisianahelpr-20": 19.99,
  // him#45 HUK Short Sleeve Performance Fishing Tee (was 19.6; A1-2, read 12-01, amazon-r2): title: HUK Men 39 s Short Sleeve Perform; avail: Y:ATC
  "https://www.amazon.com/dp/B0FHMYC386?tag=louisianahelpr-20": 16.63,
  // him#46 CEYOMUR Trail Camera (was 19.94; A1-2, read 12-01, amazon-r2): title: CEYOMUR Trail Camera, 36MP HD Trai; avail: Y
  "https://www.amazon.com/dp/B09F2KFVGC?tag=louisianahelpr-20": 20.99,
  // him#51 KastKing Blowbak Fishing Sling Bag (was 20.24; A1-2, read 12-01, amazon-r2): title: KastKing Blowbak Fishing Sling Bag; avail: Y:Only 1 left in stock
  "https://www.amazon.com/dp/B08X6K53VX?tag=louisianahelpr-20": 22.99,
  // him#53 Eddie Bauer Soft Reversible Throw (was 21; A1-2, read 12-01, amazon-r2): title: Eddie Bauer - Soft Reversible Thro; avail: Y
  "https://www.amazon.com/dp/B0DC1W9XV4?tag=louisianahelpr-20": 23.99,
  // him#54 Wrangler Sherpa Throw Blanket (was 21.99; A1-2, read 12-01, amazon-r2): title: Wrangler - Sherpa Throw Blanket fo; avail: Y
  "https://www.amazon.com/dp/B0DC22HBR3?tag=louisianahelpr-20": 20.29,
  // him#59 Clinique For Men Post-Shave Soother (was 23.1; A1-2, read 12-01, amazon-r2): price down by $4.62; title: Clinique For Men Post-Shave Soothe; avail: Y
  "https://www.amazon.com/dp/B00P4WVQNE?tag=louisianahelpr-20": 18.48,
  // him#64 KastKing SteelStream Fishing Tool Kit (was 23.99; A1-2, read 12-01, amazon-r2): title: KastKing SteelStream 6pc Fishing T; avail: Y
  "https://www.amazon.com/dp/B0CNCYJHG5?tag=louisianahelpr-20": 25.58,
  // him#71 Duck Calls, 5 Pack (was 27.99; A1-2, read 12-01, amazon-r2): title: 5 Pack Duck Calls Set for Hunting,; avail: Y
  "https://www.amazon.com/dp/B0FHW66Z48?tag=louisianahelpr-20": 28.99,
  // him#76 HOTO Pocket Laser Measuring Tool (was 28.46; A1-2, read 12-01, amazon-r2): title: HOTO Pocket-Size Laser Measuring T; avail: Y
  "https://www.amazon.com/dp/B09156YD8P?tag=louisianahelpr-20": 29.99,
  // him#82 Tony Chachere's Seasoning Blends Variety, 6 Count (was 30.79; A1-2, read 12-01, amazon-r2): title: Tony Chachere 39 s Seasoning Blen; avail: Y
  "https://www.amazon.com/dp/B09GCYJ8RM?tag=louisianahelpr-20": 32.33,
  // him#85 HOOEY Outfitters Mallard Cap (was 32.94; A1-2, read 12-01, amazon-r2): title: HOOEY Outfitters Mallard Cap | 5-P; avail: Y:ATC
  "https://www.amazon.com/dp/B0HCVK9JTC?tag=louisianahelpr-20": 32.93,
  // him#86 HOSHANHO Fillet Knife (was 32.99; A1-2, read 12-01, amazon-r2): title: HOSHANHO Fillet Knife 7 Inch, Supe; avail: Y
  "https://www.amazon.com/dp/B0CKMF6GPZ?tag=louisianahelpr-20": 34.79,
  // him#88 Legendary Whitetails Long Sleeve Henley (was 34.01; A1-2, read 12-01, amazon-r2): title: Legendary Whitetails Men s Henley; avail: Y:ATC
  "https://www.amazon.com/dp/B015541VKI?tag=louisianahelpr-20": 34.99,
  // him#89 KOACKL Propane Torch Gun (was 34.19; A1-2, read 12-01, amazon-r2): title: 25.8 34 CSA Propane Torch Gun 24; avail: Y:ATC
  "https://www.amazon.com/dp/B0FPWMZZF5?tag=louisianahelpr-20": 32.48,
  // him#108 HUK Pursuit Fishing Shirt (was 41.94; A1-2, read 12-01, amazon-r2): title: HUK Mens Pursuit Pattern Crew Slee; avail: Y
  "https://www.amazon.com/dp/B0CPHY1VZL?tag=louisianahelpr-20": 41.87,
  // him#112 Klola Large Magnetic Gun Cleaning Mat with Parts Tray (was 45.99; A1-2, read 12-01, amazon-r2): title: Rifle Shotgun Cleaning Mat - Large; avail: Y:ATC
  "https://www.amazon.com/dp/B0CHVWCSQ8?tag=louisianahelpr-20": 42.99,
  // him#122 Cutluxe Carving Knife Set (was 50.29; A1-2, read 12-01, amazon-r2): title: Cutluxe Carving Knife Set, Brisket; avail: Y
  "https://www.amazon.com/dp/B0CB6MR12S?tag=louisianahelpr-20": 47.49,
  // him#123 Smathers & Branson World's Best Dad Tervis Tumbler (was 54; A1-2, read 12-01, shopmyA): S&B Worlds Best Dad Tervis now $49.50 (ours $54)
  "https://go.shopmy.us/p-108104267": 49.5,
  // him#134 Betts Old Salt Premium Cast Net, 4 ft (was 69.44; A1-2, read 12-01, amazon-r2): title: Betts Old Salt Premium Cast Net fo; avail: Y:Only 15 left in stock
  "https://www.amazon.com/dp/B00144CM2U?tag=louisianahelpr-20": 67.68,
  // him#147 TIDEWE 270 See Through Ground Blind (was 85.49; A1-2, read 12-01, amazon-r2): title: TIDEWE Hunting Ground Blind, 270; avail: Y:ATC
  "https://www.amazon.com/dp/B099ZXRRF8?tag=louisianahelpr-20": 89.99,
  // him#149 Sperry Authentic Original Boat Shoe (was 89.6; A1-2, read 12-01, amazon-r2): title: Sperry Men 39 s Authentic Origina; avail: Y:ATC
  "https://www.amazon.com/dp/B0DGZ45WB2?tag=louisianahelpr-20": 88.7,
  // him#161 Bayou Classic 7419 3-Gallon Cast Iron Jambalaya Pot (was 115.08; A1-2, read 12-01, amazon-r2): title: Bayou Classic 7419 3-gal Cast Iron; avail: Y
  "https://www.amazon.com/dp/B0000BXHL5?tag=louisianahelpr-20": 119.88,
  // him#169 Condition 1 16 in. Pistol Case (was 148.49; A1-2, read 12-01, amazon-r2): title: Condition 1 16 34 Pistol Case, M; avail: Y:ATC
  "https://www.amazon.com/dp/B0FL2Y8B9V?tag=louisianahelpr-20": 140.24,
  // him#172 On Men's Cloud 6 Sneakers (was 154.23; A1-2, read 12-01, amazon-r2): title: On Men 39 s Cloud 6 Sneakers; avail: Y:ATC
  "https://www.amazon.com/dp/B0D31TCLN2?tag=louisianahelpr-20": 155.19,
  // him#198 Gozney Arc Lite Propane Pizza Oven (was 349; A1-2, read 12-01, amazon-r2): title: Gozney Arc Lite Propane Outdoor Pi; avail: Y
  "https://www.amazon.com/dp/B0GCGGWC1M?tag=louisianahelpr-20": 349.99,
  // hot-wheels#19 Hot Wheels Pull-Back Speeders Car (styles vary) (was 5.99; A1-2, read 12-01, shopmyBC): Kohl's prd-7297785 search card: $7.99 price
  "https://go.shopmy.us/p-110724160": 7.99,
  // hot-wheels#24 Hot Wheels Toddler Boys' Long Sleeve Tee (Grey) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008776610 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/YG20u9rHl8b": 8,
  // hot-wheels#25 Hot Wheels Toddler Boys' Race to Win Tee (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008776605 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/h49hcqvHl8b": 8,
  // hot-wheels#37 Hot Wheels Boys' Jumping Beans Graphic Tee (was 9.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8388803 search card: $12.99 Reg; $7.79 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110723804": 12.99,
  // hot-wheels#38 Hot Wheels Boys' Jumping Beans Checkered Flag Long Sleeve Tee (was 9.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8186074 search card: $12.99 Reg; $7.79 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110724279": 12.99,
  // hot-wheels#41 Hot Wheels Boys' Fuzzy Babba Slipper Socks (was 10; A1-2, read 12-01, shopmyBC): Kohl's prd-8364075 search card: $12.00 Sale; $7.20 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110724149": 12,
  // hot-wheels#42 Hot Wheels Boys' Flame Hat and Gloves Set (was 10; A1-2, read 12-01, shopmyBC): Kohl's prd-8309030 search card: $12.00 Sale; $7.20 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110724266": 12,
  // hot-wheels#63 Hot Wheels Racing Formula 1 Grid Start Track Set with 2 Cars (was 14.99; A1-2, read 12-01, shopmyBC): Macy's ID 27934440
  "https://go.shopmy.us/p-110873359": 16.19,
  // hot-wheels#70 Hot Wheels Stunt Tracks Jump Circuit Speedway Track Set (was 14.99; A1-2, read 12-01, shopmyBC): Macy's ID 27934359
  "https://go.shopmy.us/p-110866997": 13.19,
  // hot-wheels#79 Hot Wheels City Shark Chomp Beach Playset & 1:64 Scale Die-Cast Toy Car (was 15.01; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #16878213151; sold by Walmart
  "https://walmrt.us/4tiT4QX": 15.05,
  // hot-wheels#85 Hot Wheels Leading the Way Throw Blanket (was 16.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8418433 search card: $19.99 Sale; $11.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110723833": 19.99,
  // hot-wheels#147 Hot Wheels Monster Trucks Toddler Boys' Sneakers (Grey) (was 26.99; A1-2, read 12-01, shopmyBC): Macy's ID 26615000; some sizes out of stock
  "https://go.shopmy.us/p-110875352": 29.99,
  // kids#39 Cra-Z-Art Grinch Slime Bucket (was 7.99; A1-2, read 12-01, other): JCPenney ppr5008809633 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/F3147OpGl8b": 9.99,
  // kids#41 Petite Rouge: A Cajun Red Riding Hood (was 8.38; A1-2, read 12-01, amazon-r2): title: Petite Rouge Picture Puffins; avail: Y
  "https://www.amazon.com/dp/0142500704?tag=louisianahelpr-20": 5.59,
  // kids#44 QUOKKA 30-Piece Kids Jigsaw Puzzle (was 8.99; A1-2, read 12-01, other): JCPenney ppm6100020584 (id) ORIGINAL reg 9.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/7hnOQCcGl8b": 9.99,
  // kids#57 Would You Rather Book for Kids (was 11.63; A1-2, read 12-01, amazon-r2): title: Would You Rather Book For Kids - 3; avail: Y
  "https://www.amazon.com/dp/B09GXDQ122?tag=louisianahelpr-20": 11.57,
  // kids#59 Handmade Hamster Squishy Toy (was 11.89; A1-2, read 12-01, amazon-r2): title: Hamster Squishy Toy, Cute Stress R; avail: Y
  "https://www.amazon.com/dp/B0DTJWSVWG?tag=louisianahelpr-20": 13.29,
  // kids#62 Taba Squishies Fidget Toys, 3 Pack (was 11.98; A1-2, read 12-01, amazon-r2): title: 3Pcs Taba Squishies Fidget Toys, S; avail: Y
  "https://www.amazon.com/dp/B0GT16T874?tag=louisianahelpr-20": 14.98,
  // kids#67 Cupkin Christmas Sticker Book with Coloring Pages (was 12.73; A1-2, read 12-01, amazon-r2): title: Cupkin Christmas Sticker Book 8; avail: Y
  "https://www.amazon.com/dp/B0D5ZN2YL8?tag=louisianahelpr-20": 14.23,
  // kids#74 UNO Show 'em No Mercy Card Game in Tin (was 14.28; A1-2, read 12-01, amazon-r2): title: Mattel Games UNO Show em No Mercy; avail: Y
  "https://www.amazon.com/dp/B0CBT2N7N1?tag=louisianahelpr-20": 14.46,
  // kids#77 Glitter Tattoo Kit for Kids (was 14.99; A1-2, read 12-01, amazon-r2): title: Glitter Tattoo Kit for Kids - Glit; avail: Y
  "https://www.amazon.com/dp/B0CDN1M1FY?tag=louisianahelpr-20": 15.99,
  // kids#86 Piggy Bank ATM for Kids (was 16.14; A1-2, read 12-01, amazon-r2): title: Refasy Piggy Bank Cash Coin Can AT; avail: Y:ATC
  "https://www.amazon.com/dp/B08199W8C1?tag=louisianahelpr-20": 17.99,
  // kids#95 Paint Vortex Spin Art Machine (was 18.74; A1-2, read 12-01, amazon-r2): title: Paint Vortex Spin Art Machine - Ch; avail: Y
  "https://www.amazon.com/dp/B0CJYKM4FT?tag=louisianahelpr-20": 19.99,
  // kids#96 5-in-1 Voice Changer for Kids (was 18.74; A1-2, read 12-01, amazon-r2): title: 5 In 1 Voice Changer for Kids - Ch; avail: Y
  "https://www.amazon.com/dp/B0CHX4W2HH?tag=louisianahelpr-20": 19.99,
  // kids#98 Kinglucky Mini Karaoke Machine for Kids (was 18.98; A1-2, read 12-01, amazon-r2): title: Kinglucky Mini Karaoke Machine for; avail: Y
  "https://www.amazon.com/dp/B0DCVF7YNW?tag=louisianahelpr-20": 18.99,
  // kids#99 Rechargeable Handheld Game Cube (was 18.99; A1-2, read 12-01, amazon-r2): title: Rechargeable Handheld Cube with Ga; avail: Y:ATC
  "https://www.amazon.com/dp/B0CFDW7GNB?tag=louisianahelpr-20": 19.99,
  // kids#100 Ankle Skip Ball with Counter (was 18.99; A1-2, read 12-01, amazon-r2): title: Flooyes Skip Ball for Kids, Ankle; avail: Y
  "https://www.amazon.com/dp/B0DCW1YDYG?tag=louisianahelpr-20": 19.99,
  // kids#108 Wild Republic Cuddlekins Brown Pelican, 12" (was 19.99; A1-2, read 12-01, amazon-r2): title: Wild Republic Cuddlekins Brown Pel; avail: Y
  "https://www.amazon.com/dp/B0792C316R?tag=louisianahelpr-20": 19.98,
  // kids#127 CreateOn Crayola Holiday Glitter Magnetic Tiles (was 21.21; A1-2, read 12-01, amazon-r2): title: CreateOn Crayola Holiday Glitter M; avail: Y
  "https://www.amazon.com/dp/B0DB9JTTJQ?tag=louisianahelpr-20": 18.99,
  // kids#130 Hatchimals Alive Rainbow Hatchery (was 21.84; A1-2, read 12-01, amazon-r2): title: Hatchimals Alive Rainbow Hatchery,; avail: Y
  "https://www.amazon.com/dp/B0CSP7M219?tag=louisianahelpr-20": 21.86,
  // kids#144 Magic Gel Water Pets Kit (was 23.73; A1-2, read 12-01, amazon-r2): title: Magic Gel Water Pets Kit - Christm; avail: Y
  "https://www.amazon.com/dp/B0DDLZV8YM?tag=louisianahelpr-20": 24.99,
  // kids#150 Stomp Rocket Ultra LED (was 24.99; A1-2, read 12-01, amazon-r2): title: Stomp Rocket Ultra LED, High-Flyin; avail: Y
  "https://www.amazon.com/dp/B00FFJZ010?tag=louisianahelpr-20": 23.74,
  // kids#159 Kids Handheld Digital Microscope (was 25.49; A1-2, read 12-01, amazon-r2): title: 1000X Handheld Digital Microscope; avail: Y
  "https://www.amazon.com/dp/B0FFSSWTB6?tag=louisianahelpr-20": 26.99,
  // kids#208 Little King LSU Tigers 2-Piece Cheer Dress (was 50.95; A1-2, read 12-01, amazon-r2): title: Little King NCAA Toddler Youth Gir; avail: Y:ATC
  "https://www.amazon.com/dp/B074YZWKMB?tag=louisianahelpr-20": 50.61,
  // kids#253 Bluey Light and Surprise Heeler House (was 169.17; A1-2, read 12-01, amazon-r2): title: Bluey Light and Surprise Heeler Ho; avail: Y:ATC
  "https://www.amazon.com/dp/B0G3RKYTMS?tag=louisianahelpr-20": 172.56,
  // kpop-demon-hunters#15 Men's & Big Men's Huntrix Graphic Jersey (was 5.19; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #19889351968; sold by Walmart
  "https://walmrt.us/4AM2k2m": 5.17,
  // kpop-demon-hunters#26 HUNTR/X Girls' Star Tee (Light Blue) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008735108 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/0sWlW4AGl8b": 8,
  // kpop-demon-hunters#27 HUNTR/X Girls' Graphic Tee (Gray) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008735111 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/CTmgOhBGl8b": 8,
  // kpop-demon-hunters#28 HUNTR/X Girls' Heart Tee (Pink) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008792726 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/cBFbOaCGl8b": 8,
  // kpop-demon-hunters#29 Derpy Boys' Graphic Tee (Charcoal) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008703400 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/3w6bQoCGl8b": 8,
  // kpop-demon-hunters#30 HUNTR/X Girls' Photo Tee (Black) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008746116 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/jwuDwCCGl8b": 8,
  // kpop-demon-hunters#31 Derpy Girls' Graphic Tee (White) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008712304 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/BgUwtQCGl8b": 8,
  // kpop-demon-hunters#37 Kpop Demon Hunters Women's Derpy 3D Slipper (was 8; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #20168851356; sold by Walmart
  "https://walmrt.us/4eXZFu6": 5,
  // kpop-demon-hunters#48 KPop Demon Hunters Group Sketch Girls' Graphic Tee (was 9.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8561346 search card: $12.99 Reg; $7.79 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110905374": 12.99,
  // kpop-demon-hunters#65 Funko Pop! KPop Demon Hunters Glow-in-the-Dark Derpy with Sussie (was 12.74; A1-2, read 12-01, shopmyBC): Macy's ID 26867053
  "https://go.shopmy.us/p-110921369": 14.99,
  // kpop-demon-hunters#66 Funko Pop! KPop Demon Hunters Rumi (was 12.74; A1-2, read 12-01, shopmyBC): Macy's ID 26867052
  "https://go.shopmy.us/p-110921447": 14.99,
  // kpop-demon-hunters#98 KPop Demon Hunters Huntr/x Throw Blanket (was 16.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8456371 search card: $19.99 Sale; $11.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110899326": 19.99,
  // kpop-demon-hunters#101 4D Build KPop Demon Hunters Rumi Ramen Cup 3D Puzzle, 138 Pieces (was 17.99; A1-2, read 12-01, shopmyBC): Macy's ID 27144683
  "https://go.shopmy.us/p-110921275": 19.99,
  // kpop-demon-hunters#111 Little People Collector KPop Demon Hunters HUNTR/X 3-Figure Set (was 19.79; A1-2, read 12-01, shopmyBC): Macy's ID 27015101
  "https://go.shopmy.us/p-110921098": 21.99,
  // lego#4 LEGO Minifigures Shrek Series Mystery Box (was 4.99; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #18839271940; sold by Walmart
  "https://walmrt.us/4iS1FFa": 4.97,
  // lego#26 LEGO Boys' Crew Socks, 5-Pair (was 9; A1-2, read 12-01, other): JCPenney ppr5008730039 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/Zcx8efPHl8b": 10.8,
  // lego#32 LEGO Creator 3-in-1 Cute Hamster with a Flower (was 9.97; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #17066851877; sold by Walmart
  "https://walmrt.us/4zLm8lI": 7.15,
  // lego#50 LEGO Lotus Flowers (was 12.99; A1-2, read 12-01, other): JCPenney ppr5008575852 (id) SALE reg 20.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/GIwXCVMHl8b": 14.99,
  // lego#68 LEGO Disney Moana Village House & Boat (was 15.99; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #18703607773; sold by Walmart
  "https://walmrt.us/4zLICTI": 13.99,
  // lego#154 LEGO Friends Animal Vet Clinic (was 28.49; A1-2, read 12-01, other): Kohl's prd-7811863 reg $29.99 (reg $29.99); 1/1 offers in stock
  "https://mavely.app.link/rnv4a40zl8b": 29.99,
  // lego#156 LEGO Creator 3-in-1 Art Fashion Bag (was 28.49; A1-2, read 12-01, other): Kohl's prd-8386157 reg $29.99 (reg $29.99); 1/1 offers in stock
  "https://mavely.app.link/1jIwxPeAl8b": 29.99,
  // lego#157 LEGO Creator 3-in-1 Floral Perfume Bottle (was 28.49; A1-2, read 12-01, other): Kohl's prd-8386134 reg $29.99 (reg $29.99); 1/1 offers in stock
  "https://mavely.app.link/eJVyAnfAl8b": 29.99,
  // lego#165 LEGO Technic Fast and Furious Toyota Supra MK4 (was 30; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #6930753633; sold by Walmart
  "https://walmrt.us/4eZmBt0": 32.54,
  // lego#177 LEGO Star Wars Cobb Vanth's Speeder (was 33.24; A1-2, read 12-01, other): Kohl's prd-7811867 reg $34.99 (reg $34.99); 1/1 offers in stock
  "https://mavely.app.link/en2bCQjAl8b": 34.99,
  // lego#196 LEGO City Cement Mixer Truck (was 37.99; A1-2, read 12-01, other): Kohl's prd-7811757 reg $39.99 (reg $39.99); 1/1 offers in stock
  "https://mavely.app.link/nLidzClAl8b": 39.99,
  // lego#197 LEGO Friends Unicorn Dream Cafe (was 37.99; A1-2, read 12-01, other): Kohl's prd-7811854 reg $39.99 (reg $39.99); 1/1 offers in stock
  "https://mavely.app.link/z3Z4JJoAl8b": 39.99,
  // lego#216 LEGO Wednesday Backpack (was 42.74; A1-2, read 12-01, other): Kohl's prd-8383247 reg $44.99 (reg $44.99); 1/1 offers in stock
  "https://mavely.app.link/UT6bTkqAl8b": 44.99,
  // lego#222 LEGO Disney Frozen Olaf & Bruni's Picnic Fun (was 47.49; A1-2, read 12-01, other): Kohl's prd-7811902 reg $49.99 (reg $49.99); 1/1 offers in stock
  "https://mavely.app.link/5iLOjVqAl8b": 49.99,
  // lego#223 LEGO Toy Story 5 Blaze's Horse Ranch (was 47.49; A1-2, read 12-01, other): Kohl's prd-8125137 reg $49.99 (reg $49.99); 1/1 offers in stock
  "https://mavely.app.link/VWWdShtAl8b": 49.99,
  // lego#225 LEGO Creator 3-in-1 Music Decor Piano (was 47.49; A1-2, read 12-01, other): Kohl's prd-8386158 reg $49.99 (reg $49.99); 1/1 offers in stock
  "https://mavely.app.link/XPQ8nAtAl8b": 49.99,
  // lego#226 LEGO Creator 3-in-1 Beautiful Dolphins (was 47.49; A1-2, read 12-01, other): Kohl's prd-7811949 reg $49.99 (reg $49.99); 1/1 offers in stock
  "https://mavely.app.link/BM9DrStAl8b": 49.99,
  // lego#227, marvel#263 LEGO Marvel Spider-Man Prison Transport Chase (was 47.49; A1-2, read 12-01, other): Kohl's prd-8082536 reg $49.99 (reg $49.99); 1/1 offers in stock
  "https://mavely.app.link/Yj7n2auAl8b": 49.99,
  // lego#250, marvel#271 LEGO Marvel Ravager Jumpsuit Groot (was 56.99; A1-2, read 12-01, other): Kohl's prd-7811893 reg $59.99 (reg $59.99); 1/1 offers in stock
  "https://mavely.app.link/8IS7VFYAl8b": 59.99,
  // lego#251 LEGO Animal Crossing Timmy & Tommy's Fun Day Out (was 56.99; A1-2, read 12-01, other): Kohl's prd-8386127 reg $59.99 (reg $59.99); 1/1 offers in stock
  "https://mavely.app.link/DJJlrUYAl8b": 59.99,
  // lego#253 LEGO Botanicals Bouquet of Roses (was 56.99; A1-2, read 12-01, other): Kohl's prd-6727928 LEGO Icons Bouquet of Roses 10328 reg $59.99 in stock (name-matched)
  "https://mavely.app.link/iAAMPyZAl8b": 59.99,
  // lego#260 LEGO Friends Koala Habitat & Care Center (was 61.74; A1-2, read 12-01, other): Kohl's prd-8386232 reg $64.99 (reg $64.99); 1/1 offers in stock
  "https://mavely.app.link/sRTgXQZAl8b": 64.99,
  // lego#262 LEGO City Airport Fire Truck (was 66.49; A1-2, read 12-01, other): Kohl's prd-7811759 reg $69.99 (reg $69.99); 1/1 offers in stock
  "https://mavely.app.link/nMsdSb4Al8b": 69.99,
  // lego#263, minecraft#216 LEGO Minecraft The Ender Dragon (was 66.49; A1-2, read 12-01, other): Kohl's prd-8386191 reg $69.99 (reg $69.99); 1/1 offers in stock
  "https://mavely.app.link/71KqNw4Al8b": 69.99,
  // lego#274 LEGO ONE PIECE Dorry vs. Brogy (was 75.99; A1-2, read 12-01, other): Kohl's prd-8386182 reg $79.99 (reg $79.99); 1/1 offers in stock
  "https://mavely.app.link/J2iY9rrCl8b": 79.99,
  // lego#275 LEGO Star Wars SMART Play: Millennium Falcon Starship (was 79.95; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #17118305635; sold by Walmart
  "https://walmrt.us/4j26Bc3": 79.99,
  // lego#280 LEGO Ferrari F2004 & Michael Schumacher (was 85.49; A1-2, read 12-01, other): Kohl's prd-7945593 LEGO Icons Ferrari F2004 & Michael Schumacher 11375 reg $89.99 in stock
  "https://mavely.app.link/cgxIkgsCl8b": 89.99,
  // lego#286 LEGO Creator 3-in-1 Iconic Ferris Wheel (was 94.99; A1-2, read 12-01, other): Kohl's prd-8386137 reg $99.99 (reg $99.99); 1/1 offers in stock
  "https://mavely.app.link/HFKTjUsCl8b": 99.99,
  // lego#288 LEGO Harry Potter Hogwarts Herbology Plants (was 94.99; A1-2, read 12-01, other): Kohl's prd-8386141 reg $99.99 (reg $99.99); 1/1 offers in stock
  "https://mavely.app.link/w6OinrtCl8b": 99.99,
  // lego#299 LEGO Creator 3-in-1 Iconic Pirate Ship (was 109.99; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #18682011353; sold by Walmart
  "https://walmrt.us/4j1tMmO": 109.95,
  // lego#306 LEGO Shrek, Donkey & Puss in Boots (was 123.49; A1-2, read 12-01, other): Kohl's prd-8386163 reg $129.99 (reg $129.99); 1/1 offers in stock
  "https://mavely.app.link/ZoCHXNvCl8b": 129.99,
  // lego#307 LEGO The Lord of the Rings Balrog Book Nook (was 123.49; A1-2, read 12-01, other): Kohl's prd-7599288 LEGO Icons LOTR Balrog Book Nook 10367 reg $129.99 in stock
  "https://mavely.app.link/rXEhyjwCl8b": 129.99,
  // lego#311 LEGO DUPLO Town Big Interactive Community Train (was 132.99; A1-2, read 12-01, other): Kohl's prd-7378522 reg $139.99 (reg $139.99); 1/1 offers in stock
  "https://mavely.app.link/L9WKr9wCl8b": 139.99,
  // lego#317 LEGO Technic Porsche 911 GT3 R (was 142.49; A1-2, read 12-01, other): Kohl's prd-7811969 reg $149.99 (reg $149.99); 1/1 offers in stock
  "https://mavely.app.link/6JYLKiyCl8b": 149.99,
  // lego#322 LEGO Harry Potter Diagon Alley Wizarding Shops (was 159.99; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #6778851791; sold by Walmart
  "https://walmrt.us/4ASRuaW": 165,
  // lego#326 LEGO Architecture Tower Bridge (was 332.49; A1-2, read 12-01, other): Kohl's prd-8386196 reg $349.99 (reg $349.99); 1/1 offers in stock
  "https://mavely.app.link/OZHsuZzCl8b": 349.99,
  // marvel#28 Spider-Man Toddler Boys' Holiday Long Sleeve Tee (Red) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008740406 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/6qdEsNvGl8b": 8,
  // marvel#35 Spider-Man Boys' Web Swing Tee (Purple) (was 7.99; A1-2, read 12-01, other): JCPenney ppr5008666142 (id) SALE reg 15.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/f7NZNWvGl8b": 8,
  // marvel#36 Amazing Spider-Man Boys' Comic Tee (Cream) (was 7.99; A1-2, read 12-01, other): JCPenney ppr5008724869 (id) SALE reg 15.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/RrUp4dwGl8b": 8,
  // marvel#37 Spider-Man Boys' Holiday Tee (Green) (was 7.99; A1-2, read 12-01, other): JCPenney ppr5008794350 (id) SALE reg 15.0; atp=True; Unavailable for Pickup / Available for Shipping
  "https://mavely.app.link/b4QZDpwGl8b": 8,
  // marvel#45 Marvel Spidey and His Amazing Friends Captain America: Steve Rogers Action Figure (was 8.99; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #15345418380; sold by Walmart
  "https://walmrt.us/4zJcbFh": 8.39,
  // marvel#65 Marvel Boys' Jumping Beans Avengers Long Sleeve Tee (4-12) (was 9.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8186060 search card: $12.99 Reg; $7.79 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110876923": 12.99,
  // marvel#83 Spider-Man Boys' Football Jersey Tee (Black) (was 12.5; A1-2, read 12-01, other): JCPenney ppr5008702255 (id) SALE reg 25.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/lZJoN4yGl8b": 15,
  // marvel#84 VTech Iron Man and His Awesome Friends Learning Watch (was 12.74; A1-2, read 12-01, shopmyBC): Macy's ID 26970770
  "https://go.shopmy.us/p-110882574": 10.19,
  // marvel#120 Spider-Man Sinister Six Kids' Baseball Cap (Macy's exclusive) (was 15; A1-2, read 12-01, shopmyBC): Macy's ID 26714681
  "https://go.shopmy.us/p-110876328": 12.5,
  // marvel#137 Marvel Spider-Man Plush Talker (was 17.5; A1-2, read 12-01, other): JCPenney ppr5008060751 (id) SALE reg 22.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/LfPe4kqGl8b": 18.7,
  // marvel#147 Marvel Avengers Boys' Group Tee (6-20) (was 19.79; A1-2, read 12-01, shopmyBC): Kohl's prd-3768083 search card: $21.99 Reg; $13.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110870174": 21.99,
  // marvel#148 Marvel Avengers Assemble Iron Man Tech Boys' Tee (6-20) (was 19.79; A1-2, read 12-01, shopmyBC): Kohl's prd-5171672 search card: $21.99 Reg; $13.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110870315": 21.99,
  // marvel#149 Marvel The Avengers Colorful Action Boys' Tee (6-20) (was 19.79; A1-2, read 12-01, shopmyBC): Kohl's prd-5108686 search card: $21.99 Reg; $13.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110870869": 21.99,
  // marvel#150 Marvel Starters Boys' Graphic Tee (6-20) (was 19.79; A1-2, read 12-01, shopmyBC): Kohl's prd-3768022 search card: $21.99 Reg; $13.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110872885": 21.99,
  // marvel#151 Marvel Retro Avengers Comic Panel Boys' Tee (8-20) (was 19.79; A1-2, read 12-01, shopmyBC): Kohl's prd-4552949 search card: $21.99 Reg; $13.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110873006": 21.99,
  // melissa-and-doug#2 Melissa & Doug Water WOW! Fairy Tale Pad (was 6.29; A1-2, read 12-01, shopmyBC): Kohl's prd-4568598 search card: $8.99 price
  "https://go.shopmy.us/p-110720214": 8.99,
  // melissa-and-doug#4 Melissa & Doug On the Go Water Wow! Dinosaurs (was 7.97; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #833198144; sold by Walmart
  "https://walmrt.us/4tfBQnj": 8.23,
  // melissa-and-doug#6 Melissa & Doug Sticker WOW! Dog Sticker Stamper and Activity Pad (was 8.47; A1-2, read 12-01, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VH99Dw": 8.15,
  // melissa-and-doug#7 Melissa & Doug Farm Wooden Cube Puzzle (was 8.7; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #24621020; sold by Walmart
  "https://walmrt.us/4thXG9M": 9.32,
  // melissa-and-doug#17 Melissa & Doug Flip to Win Travel Memory Game (was 9.97; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #19505049; sold by Walmart
  "https://walmrt.us/48Gehe5": 10.04,
  // melissa-and-doug#22 Melissa & Doug Forest Friends Touch & Feel Wooden Puzzle (was 9.99; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #17344416749; sold by Walmart
  "https://walmrt.us/4jekB1g": 8.79,
  // melissa-and-doug#32 Melissa & Doug Seaside Sidekicks Sand Baking Set (was 11.32; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #19503788; sold by Walmart
  "https://walmrt.us/4A1GVlL": 11.38,
  // melissa-and-doug#46 Melissa & Doug Food Groups (was 12.56; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #33359756; sold by Walmart
  "https://walmrt.us/4iY3HVM": 12.51,
  // melissa-and-doug#50 Melissa & Doug Created by Me! Favorite Things Craft Kit (was 12.89; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #50389667; sold by Walmart
  "https://walmrt.us/4A5hPT0": 11.06,
  // melissa-and-doug#60 Melissa & Doug Magnetic Wand Number Maze (was 13.49; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #19519962; sold by Walmart
  "https://walmrt.us/4ComEIN": 12.79,
  // melissa-and-doug#63 Melissa & Doug Deluxe Tool Belt Set (was 13.99; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #50374356; sold by Walmart
  "https://walmrt.us/48B2PR1": 14.16,
  // melissa-and-doug#64 Melissa & Doug Ms. Rachel Wooden Phonics Alphabet Sound Puzzle (was 14.67; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #9601915832; sold by Walmart
  "https://walmrt.us/4Ac3mow": 14.3,
  // melissa-and-doug#69 Melissa & Doug Pretend First Aid Set (was 14.97; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #15187774682; sold by Walmart
  "https://walmrt.us/49dVerD": 14.99,
  // melissa-and-doug#81 Melissa & Doug Water WOW! Take-Along Multi-Activity Drawing Set (was 15.72; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #15352750930; sold by Walmart
  "https://walmrt.us/4tDxarT": 13.99,
  // melissa-and-doug#106 Melissa & Doug Deluxe Pounding Bench Wooden Toy (was 17.49; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #49056840; sold by Walmart
  "https://walmrt.us/4kuSTj5": 19.97,
  // melissa-and-doug#108 Melissa & Doug School Time! Classroom Play Set Game (was 17.58; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #50378774; sold by Walmart
  "https://walmrt.us/4l8WCmz": 15.99,
  // melissa-and-doug#111 Melissa & Doug Burrow Bunny Stuffed Animal (was 18.52; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #24895674; sold by Walmart
  "https://walmrt.us/4tlPEg7": 17.4,
  // melissa-and-doug#143 Melissa & Doug Cutting Fruit Set (was 20.73; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #17387056; sold by Walmart
  "https://walmrt.us/4Cexe50": 21.65,
  // melissa-and-doug#164 Melissa & Doug Stainless Steel Pots and Pans (was 22.99; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #47424510; sold by Walmart
  "https://walmrt.us/3WQ0Cyu": 19.99,
  // melissa-and-doug#267 Melissa & Doug Giant Elephant (was 56.49; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #29591833; sold by Walmart
  "https://walmrt.us/4iW8UgM": 53.49,
  // minecraft#15 Minecraft Boys' Tisss the Season Tee (Red) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008746132 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/RHuf5pNGl8b": 8,
  // minecraft#16 Minecraft Boys' Creeper Tee (Green) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008442369 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/RthuQBNGl8b": 8,
  // minecraft#17 Minecraft Dungeons II Boys' Tee (Navy) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008711906 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/zWOBwz8Gl8b": 8,
  // minecraft#27 Minecraft Boys' Game Over Graphic Tee (8-20) (was 7.99; A1-2, read 12-01, shopmyBC): Kohl's prd-6850071 search card: $9.99 Sale; $5.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110888362": 9.99,
  // minecraft#31 Epic Threads Boys' Just Keep Digging Minecraft Tee (Macy's exclusive) (was 8.8; A1-2, read 12-01, shopmyBC): Macy's ID 27710862
  "https://go.shopmy.us/p-110916979": 7.7,
  // minecraft#32 Epic Threads Boys' Minecraft Bad Mobs Tee (Macy's exclusive) (was 8.8; A1-2, read 12-01, shopmyBC): Macy's ID 26647029; some sizes out of stock
  "https://go.shopmy.us/p-110917338": 7.7,
  // minecraft#33 Minecraft Boys' Ankle Socks, 6-Pair (was 9; A1-2, read 12-01, other): JCPenney ppr5008730034 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/GouopWoHl8b": 10.8,
  // minecraft#34 Minecraft Boys' No Show Socks, 6-Pair (was 9; A1-2, read 12-01, other): JCPenney ppr5008730012 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/gGD1MJpHl8b": 10.8,
  // minecraft#35 Minecraft Boys' Crew Socks, 5-Pair (was 9; A1-2, read 12-01, other): JCPenney ppr5008730018 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/Hi9zxOqHl8b": 10.8,
  // minecraft#45 Minecraft Game Over Creeper Jumping Beans Long Sleeve Tee (was 9.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8186064 search card: $12.99 Reg; $7.79 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110888593": 12.99,
  // minecraft#46 Minecraft Boys' Jumping Beans Graphic Tee (4-12) (was 9.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8388812 search card: $12.99 Reg; $7.79 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110889862": 12.99,
  // minecraft#54 Minecraft Creeper Boys' Beanie and Gloves Set (was 10; A1-2, read 12-01, shopmyBC): Kohl's prd-8150076 search card: $12.00 Sale; $7.20 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110886124": 12,
  // minecraft#58 Minecraft Boys' Fuzzy Crew Socks, 3-Pair (was 10.5; A1-2, read 12-01, other): JCPenney ppr5008730055 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/vWMH4WqHl8b": 12.6,
  // minecraft#181 Minecraft Youth Boys' Lace-Up Sneakers (was 29.99; A1-2, read 12-01, shopmyBC): Kohl's prd-7526591 search card: $31.99 Sale; $19.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110891168": 31.99,
  // minecraft#189 LEGO Minecraft First Night Adventure 21593 (was 33.24; A1-2, read 12-01, shopmyBC): Kohl's prd-8386194 search card: $34.99 price
  "https://go.shopmy.us/p-110890062": 34.99,
  // minecraft#190 Minecraft Little Kid Boys' High Top Sneakers (was 33.74; A1-2, read 12-01, shopmyBC): Kohl's prd-8266316 search card: $35.99 Sale; $21.59 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110888115": 35.99,
  // minecraft#192 Minecraft Chunky Boys' Athletic Sneakers (was 33.74; A1-2, read 12-01, shopmyBC): Kohl's prd-8266322 search card: $35.99 Sale; $21.59 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110890168": 35.99,
  // monster-jam#0 Monster Jam Mini 1:87 Mystery Truck Blind Bag (was 2.64; A1-2, read 12-01, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AV89ea": 2.77,
  // monster-jam#12 Monster Jam Grave Digger Toddler Boys Button Shirt (12M-5T) (was 4.51; A1-2, read 12-01, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4j3T7MT": 4.45,
  // monster-jam#23 Green Monster Truck Christmas Gift Bag, 13 in (was 5.59; A1-2, read 12-01, amazon-r2): title: Loveinside 13 34 Large Christmas; avail: Y
  "https://www.amazon.com/dp/B0H1R7DFJP?tag=louisianahelpr-20": 6.9,
  // monster-jam#28 Toddler Boys Crew Neck Short Sleeve Regular Fit Monster Jam Graphic T-Shirt (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008611148 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/EeFfRNbDl8b": 8,
  // monster-jam#29 Toddler Boys Round Neck Long Sleeve Regular Fit Monster Jam Graphic T-Shirt (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008759212 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/zUXTrpdDl8b": 8,
  // monster-jam#30 Toddler Boys Crew Neck Long Sleeve Regular Fit Monster Jam Graphic T-Shirt (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008740408 (id) SALE reg 14.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/mPDWfNdDl8b": 8,
  // monster-jam#45 Boys 6 Pair Monster Jam Quarter Ankle Socks (was 9; A1-2, read 12-01, other): JCPenney ppr5008730028 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/I9RigebDl8b": 10.8,
  // monster-jam#46 Toddler Boys 6 Pair Monster Jam Quarter Ankle Socks (was 9; A1-2, read 12-01, other): JCPenney ppr5008730070 (id) SALE reg 12.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/nPom3scDl8b": 10.8,
  // monster-jam#52 Jay Franco Monster Jam Reversible Pillowcase 20x30 (Grave Digger / Megalodon) (was 9.99; A1-2, read 12-01, amazon-r2): title: Jay Franco Monster Jam Reversible; avail: Y
  "https://www.amazon.com/dp/B09L5GB21R?tag=louisianahelpr-20": 9.97,
  // monster-jam#65 Kurt Adler Monster Jam Grave Digger Ornament (for personalization) (was 11.05; A1-2, read 12-01, amazon-r2): title: Monster Jam Grave Digger Ornament; avail: Y
  "https://www.amazon.com/dp/B071RT8R5B?tag=louisianahelpr-20": 9.13,
  // monster-jam#71 Holographic Monster Truck Christmas Wrapping Paper, Green (17 in x 33 ft) (was 11.86; A1-2, read 12-01, amazon-r2): title: Yarcony Monster Truck Christmas Wr; avail: Y:ATC
  "https://www.amazon.com/dp/B0H2VRLSNP?tag=louisianahelpr-20": 12.56,
  // monster-jam#80 Monster Jam Boys Windbreaker Jacket (4-12) (was 13; A1-2, read 12-01, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4jACbh9": 13.5,
  // monster-jam#83 Monster Jam: Gear It Up! Sound Board Book (10 truck sounds) (was 14.38; A1-2, read 12-01, walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zDmqe4": 13.84,
  // monster-jam#88 Fast Forward Monster Jam Zombie Backpack (was 14.98; A1-2, read 12-01, amazon-r2): title: Fast Forward Monster Jam Backpack; avail: Y
  "https://www.amazon.com/dp/B0FVMRS81R?tag=louisianahelpr-20": 16.98,
  // monster-jam#94 Monster Jam Marvel Hulk RC Monster Truck, 1:24 (was 15; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #18516106663; sold by Walmart
  "https://walmrt.us/4zKy1Z5": 13.19,
  // monster-jam#134 Monster Jam Grave Digger Kids Hooded Towel Bath Wrap, Green (was 20.39; A1-2, read 12-01, amazon-r2): title: Monster Jam Grave Digger Kids Hood; avail: Y
  "https://www.amazon.com/dp/B0G76GR2FL?tag=louisianahelpr-20": 22.92,
  // monster-jam#153 Kurt Adler Monster Jam Miniature Ornament Set, 5-Piece (was 23.97; A1-2, read 12-01, amazon-r2): title: Kurt Adler Monster Jam Miniature; avail: Y:ATC
  "https://www.amazon.com/dp/B0BVXVRH65?tag=louisianahelpr-20": 23.95,
  // monster-jam#169 Sunny Side Up Monster Jam Grave Digger Plush Throw, 46x60 (was 24.99; A1-2, read 12-01, amazon-r2): title: Sunny Side Up Monster Jam Plush Th; avail: Y:ATC
  "https://www.amazon.com/dp/B0CSVG8RNX?tag=louisianahelpr-20": 25.43,
  // monster-jam#210 Jay Franco Monster Jam Duvet Cover Set, 3-Piece (was 32.99; A1-2, read 12-01, amazon-r2): title: Jay Franco Duvet Cover Set 3 Pie; avail: Y
  "https://www.amazon.com/dp/B0DPNLXNX3?tag=louisianahelpr-20": 32.91,
  // numberblocks#7 Numberblocks Number Fun Phone (was 10.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8429535 search card: $8.24 Sale
  "https://go.shopmy.us/p-110724465": 8.24,
  // pokemon#10 Pokémon Boys' Holiday Starters Tee (Red) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008743989 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/Nd7CnyEGl8b": 8,
  // pokemon#11 Pokémon Boys' Pikachu and Starters Tee (Navy) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008120714 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/Ku1MqHEGl8b": 8,
  // pokemon#12 Pokémon Boys' Gotta Catch 'Em All Tee (Red) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008757408 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/Z4MOuQEGl8b": 8,
  // pokemon#13 Pikachu and Eevee Girls' Tee (Pink) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008672375 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/LjhlGaFGl8b": 8,
  // pokemon#14 Pikachu Kanto Region Girls' Tee (White) (was 6.99; A1-2, read 12-01, other): JCPenney ppr5008712311 (id) SALE reg 16.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/fOVh4ZFGl8b": 8,
  // pokemon#21 Boys Pokémon Pikachu Catch 'Em All Graphic Tee (was 7.99; A1-2, read 12-01, shopmyBC): Kohl's prd-6177692 search card: $9.99 Sale; $5.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110704378": 9.99,
  // pokemon#23 Boys Pokémon Kanto Starters Graphic Tee (was 7.99; A1-2, read 12-01, shopmyBC): Kohl's prd-7001994 search card: $9.99 Sale; $5.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110705451": 9.99,
  // pokemon#24 Boys Pokémon Poké Ball Pikachu Tee (was 7.99; A1-2, read 12-01, shopmyBC): Kohl's prd-7348127 search card: $9.99 Sale; $5.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110705646": 9.99,
  // pokemon#25 Boys Pokémon Gengar Ghost Type Graphic Tee (was 7.99; A1-2, read 12-01, shopmyBC): Kohl's prd-7070046 search card: $9.99 Sale; $5.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110706646": 9.99,
  // pokemon#35 Jumping Beans Boys Pikachu Kanto Long-Sleeve Tee (was 9.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8186070 search card: $12.99 Reg; $7.79 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110703468": 12.99,
  // pokemon#36 Jumping Beans Boys Pokémon Graphic Tee (was 9.99; A1-2, read 12-01, shopmyBC): Kohl's prd-7627589 search card: $12.99 Reg; $7.79 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110703562": 12.99,
  // pokemon#37 Jumping Beans Boys Pikachu Graphic Tee (was 9.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8329142 search card: $12.99 Reg; $7.79 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110704098": 12.99,
  // pokemon#41 Boys Pokémon Pikachu Knit Winter Hat and Gloves Set (was 10; A1-2, read 12-01, shopmyBC): Kohl's prd-8185710 search card: $12.00 Sale; $7.20 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110703120": 12,
  // pokemon#44 Boys Pokémon Fuzzy Babba 3D Slipper Socks (was 10; A1-2, read 12-01, shopmyBC): Kohl's prd-8364073 search card: $12.00 Sale; $7.20 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110705579": 12,
  // pokemon#66 LEGO Pokemon SMART Play: Jigglypuff Concert (was 14.99; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #18682061654; sold by Walmart
  "https://walmrt.us/4Aa7DJ8": 12,
  // pokemon#84 Pokémon Battle Stripes Throw Blanket (was 16.99; A1-2, read 12-01, shopmyBC): Kohl's prd-8470374 search card: $19.99 Sale; $11.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110705156": 19.99,
  // pokemon#116 Pokemon Charizard Plush, 12 in (was 24.97; A1-2, read 12-01, walmart): Walmart Creator productLookup; name-matched item #14604174290; sold by Walmart
  "https://walmrt.us/3WYNTcN": 23.74,
  // pokemon#123 Boys Pokémon Christmas Tree Fun Long-Sleeve Tee (was 26.99; A1-2, read 12-01, shopmyBC): Kohl's prd-6778296 search card: $29.99 Reg; $17.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110705843": 29.99,
  // pokemon#161 OppoSuits Men's Pokémon Shirt (was 56.99; A1-2, read 12-01, shopmyBC): Kohl's prd-6094324 search card: $59.99 Reg; $35.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110707261": 59.99,
  // A1-1 (guides audit 12-01): SAME PRICE, READ 12-01. Each read equals the guide's price, so the price stays and only
  // its day moves to PRICES_AT_1201 (the guide#index and the day it carried before are on each line).
  // 25-days-sponsors#0 Faulk's GS-12 Duck & Goose Call Gift Set (same price, was dated 2026-11-21; other-r2): GS-12 Gift Set Duck and Goose Calls with Lanyard $79.95, Add to Cart
  "https://www.faulkcalls.com/product-page/duck-goose-set": 79.95,
  // 25-days-sponsors#3 Cajun Belle Studio Swamp Lotus Tea Print (same price, was dated 2026-11-21; other-r2): SWAMP LOTUS TEA PRINT $75.00, Add to Cart
  "https://www.rozlecompte.com/product-page/swamp-lotus-tea-print": 75,
  // 25-days-sponsors#36 CMI Entertainment at The Strand Theatre A Christmas Carol (same price, was dated 2026-11-21; other-r2): Strand: tickets $61/$51/$41 incl fees, Sun Dec 6 2026 3 PM, Buy Tickets live
  "https://thestrandtheatre.com/shows/season-42-a-christmas-carol/": 41,
  // 25-days-sponsors#38 The Nutcracker with a Live Orchestra (same price, was dated 2026-11-21; other-r2): Strand: tickets $134.81/$107.41/$85.49/$62.47 incl fees, Tue Dec 8 2026 7 PM, Buy Tickets live
  "https://thestrandtheatre.com/shows/world-ballet-company-nutcracker-with-a-live-orchestra/": 62.47,
  // 25-days-sponsors#41 Rip Van Winkle Gardens House Tours (same price, was dated 2026-11-21; other-r2): House tours: adults $14, seniors $12, kids 6-17 $8
  "https://www.ripvanwinklegardens.com/": 14,
  // 25-days-sponsors#42 The Strand Theatre 3 Redneck Tenors (same price, was dated 2026-11-21; other-r2): Strand: tickets $51/$41/$36, student $26 (incl fees), Buy Tickets live
  "https://thestrandtheatre.com/shows/season-42-3-redneck-tenors/": 36,
  // 25-days-sponsors#82 homerunPET Pet-Friendly Space Heater (same price, was dated 2026-11-21; other): homerunpet.com Pet-Friendly Space Heater PH20 $55 available
  "https://homerunpet.com/": 55,
  // 25-days-sponsors#86 BostonMints Dot Rose Lip Gloss (same price, was dated 2026-11-21; other): bostonmints.com 'Dot Rose Lip Gloss by BostonMints™' 1/1 variants available
  "https://bostonmints.com/products/dot-rose-lip-gloss-by-bostonmints%E2%84%A2": 23.95,
  // 25-days-sponsors#88 OYU Botanica Winter Radiance Duo (same price, was dated 2026-11-21; other): oyubotanica.com Winter Radiance Duo $34.99 available
  "https://www.oyubotanica.com/": 34.99,
  // 25-days-sponsors#89 Rock Bottom Golf Gift Card (same price, was dated 2026-11-22; other-r2): RockBottomGolf.com $50 Gift Card page live, $50.00
  "https://www.rockbottomgolf.com/gift-cards/traditional/rockbottomgolf-com-50-gift-card/": 50,
  // 25-days-sponsors#92 Mind The Skin Signal Pre-Flare Patch (same price, was dated 2026-11-21; other): mindtheskinlabs.com 'Signal Patch' 1/1 variants available
  "https://mindtheskinlabs.com/products/signal-pre-flare-8-hydrogel-patches": 28,
  // 25-days-sponsors#94 CLM Creations GentleStyle Brush (same price, was dated 2026-11-21; other): gentlestylebrush.com GentleStyle Brush $17.95 available
  "https://gentlestylebrush.com/": 17.95,
  // 25-days-sponsors#95 Criquet Del Campo Performance Players Shirt, Blue (same price, was dated 2026-11-21; other): criquetshirts.com 'Del Campo - Performance Players Shirt - Smiley Face - Blue' 5/5 variants available
  "https://criquetshirts.com/products/del-campo-performance-players-shirt-smiley-face-blue": 114,
  // 25-days-sponsors#96 IDRA Wellness Body Lotion (same price, was dated 2026-11-21; other): idrawellness.com 'Body Lotion – Moisturizing Care for Your Skin' 1/1 variants available
  "https://idrawellness.com/products/body-lotion": 28,
  // 25-days-sponsors#97 aosu IndoorCam P1 Pro (same price, was dated 2026-11-21; other): www.aosulife.com 'IndoorCam P1 Pro' 1/1 variants available
  "https://www.aosulife.com/products/indoorcam-p1-pro": 49.99,
  // 25-days-sponsors#101 Deming Delights Hand-Poured Soy Candle (same price, was dated 2026-11-21; other-r2): Hand-poured soy candles all $20.00 with Add to Cart
  "https://www.demingdelights.com/": 20,
  // 25-days-sponsors#102 Sky & Sol Tallow Magnesium Night Balm (same price, was dated 2026-11-21; other): skyandsol.co 'Sky and Sol Tallow Magnesium Night Balm (Copy)' 1/1 variants available
  "https://skyandsol.co/products/sky-and-sol-tallow-magnesium-night-balm-copy": 55.99,
  // 25-days-sponsors#103 CatLady Box Chasing Sunbeams Box (same price, was dated 2026-11-21; other): catlady.com 'Single Past Box: Chasing Sunbeams Box' 9/9 variants available
  "https://catlady.com/products/single-past-box-chasing-sunbeams-box": 49.99,
  // 25-days-sponsors#104 LMNT Variety Pack (same price, was dated 2026-11-21; other-r2): drinklmnt.com/products/lmnt-recharge-variety-pack one-time $22 (subscribe $20)
  "https://drinklmnt.com/": 22,
  // 25-days-sponsors#105 Saranoni Patterned Faux Fur Throw Blanket (same price, was dated 2026-11-21; other): saranoni.com 'PATTERNED FAUX FUR THROW BLANKETS' 20/22 variants available
  "https://saranoni.com/products/patterned-faux-fur-throw-blanket": 125.1,
  // 25-days-sponsors#107 Salty Cat Cat Treat Bundle (same price, was dated 2026-11-21; other-r2): saltycat.com homepage: "chill out, 12 pack (48 tubes)" $24.00 (also chicken treats 24 packs $22); bundle value matches
  "https://saltycat.com/": 24,
  // bluey#2 Bluey Jumbo Coloring Book, 64 Pages (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4eVOxOk": 1,
  // bluey#9 Bluey Lip Gloss Set, 4-Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tlOkKr": 3.47,
  // bluey#13 Bluey Flavored Lip Balm Set, 8-Count (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4l8kTt0": 5,
  // bluey#17 Bluey Toddler One-Piece Sleeper, Blue (2T-5T) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #16940663671; sold by Walmart
  "https://walmrt.us/4ASkhfU": 5.4,
  // bluey#18 Bluey: Jingle Bells Sing-Along Book (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zHj5e6": 5.71,
  // bluey#19 Bluey Toddler Pajama Set, 2-Piece (12M-5T) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VHA424": 5.84,
  // bluey#21 Colgate Kids Bluey Battery Toothbrush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VlsAld": 5.96,
  // bluey#22 Bluey Biscuits Mini Plush with Backpack Clip (styles vary) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4j3AOHG": 5.97,
  // bluey#23 Bluey & Friends Figure (styles vary) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48DCtOk": 5.97,
  // bluey#24 Bluey Character Headband (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CkHyIG": 5.97,
  // bluey#26 Where's Bluey? Search-and-Find Book (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4fqUFye": 5.98,
  // bluey#39 The First Years Bluey Sip & See Toddler Water Bottle (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4jxCKIF": 6.79,
  // bluey#40 Bluey Boys No Show Socks, 6-Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zMByWX": 6.98,
  // bluey#50 Bluey Little Library 4-Book Box Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48GARmM": 7.05,
  // bluey#54 Bluey Mini Racers (styles vary) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3Vj3P9g": 7.42,
  // bluey#55 Bluey Hide & Seek Game (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4eXkdmx": 7.49,
  // bluey#56 Bluey Beauty Set, 9 Pieces (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4A7wayA": 7.56,
  // bluey#58 Bluey 8 in Plush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4eUuNuq": 7.88,
  // bluey#59 Bluey Family and Friends 8 in Plush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AdbS6U": 7.88,
  // bluey#60 Bluey Girls Holiday Cozy Crew Socks, 3-Pack Gift Box (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zRx0yA": 7.98,
  // bluey#61 Bluey Velvet Christmas Stocking with Reindeer Antlers, 20 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zKMUKJ": 7.98,
  // bluey#64 Zak Designs Bluey 16 oz Kids Water Bottle (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4A8IazR": 8.49,
  // bluey#65 Bluey Toddler Girls' 2-Piece Swimsuit (same price, was dated 2026-11-24; other): JCPenney ppr5008698361 (id) CLEARANCE reg 34.0; atp=True; Unavailable for Pickup / Available for Shipping
  "https://mavely.app.link/gquQHRuGl8b": 8.49,
  // bluey#66 VTech Bluey Wackadoo Watch (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48I3AHR": 8.89,
  // bluey#80 Bluey Family Figure 4-Pack (Bluey, Bingo, Mum, Dad) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CmnJRi": 9.56,
  // bluey#81 Bluey 5-in-1 Creativity Tub (same price, was dated 2026-11-24; other): Kohl's prd-8277754 sale $9.74 (reg $12.99); 1/1 offers in stock
  "https://mavely.app.link/2klRwiBDl8b": 9.74,
  // bluey#82 Bluey Bathtime Book (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5355587688; sold by Walmart
  "https://walmrt.us/4jD2zHi": 9.74,
  // bluey#83 Bluey Kids Bath Towel, 27 x 54 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CupyMj": 9.88,
  // bluey#85 Spot It! Bluey Card Game (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AIdjd2": 9.97,
  // bluey#88 Bluey Dragon Mum and Horse Figure Set (same price, was dated 2026-11-24; other): Kohl's prd-8436060 reg $9.99 (reg $9.99); 1/1 offers in stock
  "https://mavely.app.link/U3QJWIADl8b": 9.99,
  // bluey#89 Bluey Granny Car and Janet Figure Set (same price, was dated 2026-11-24; other): Kohl's prd-8451962 reg $9.99 (reg $9.99); 1/1 offers in stock
  "https://mavely.app.link/iNMvN7EDl8b": 9.99,
  // bluey#98 Bluey Boys Comfort Clog Sandals (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4ChOoip": 10,
  // bluey#104 Bluey: Family Fun! Activity Book with LCD Screen (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CCu8Iq": 10.94,
  // bluey#105 Bluey Wood Puzzles, 6-Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3UMIMfa": 10.97,
  // bluey#106 Bluey Toddler Girls Underwear, 6-Pack (2T-4T) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4Aa3chw": 10.98,
  // bluey#109 Bluey Hide and Seek Interactive Figure (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8470364 search card: $11.24 Sale
  "https://go.shopmy.us/p-110722417": 11.24,
  // bluey#112 Bluey: Oooh, Shiny! Flashlight Sound Book (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #1507311217; sold by Walmart
  "https://walmrt.us/3Vafffx": 11.54,
  // bluey#113 Bluey Here Come the Grannies 4 Figures (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4A5rRDD": 11.99,
  // bluey#115 Bluey Talking 13 in Plush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3UMHDUU": 12.58,
  // bluey#120 Zak Designs Bluey 10 oz Mini Cruiser Tumbler (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4fqPFcU": 12.78,
  // bluey#123 Play-Doh Bluey Make 'n Mash Costumes Playset, 11 Cans (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4teO1Rj": 12.97,
  // bluey#124 Bluey Electronic Harmonica and Songbook (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15332422544; sold by Walmart
  "https://walmrt.us/4Aed4Ha": 12.97,
  // bluey#125 Bluey 12.5 in Metal Christmas Wreath (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48CKwLi": 12.97,
  // bluey#128 Bluey Tote Bag Prefilled Gift Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4APV59D": 12.99,
  // bluey#129 Bluey Rusty and Dusty Cricket Figure Set (same price, was dated 2026-11-24; other): Kohl's prd-8022024 reg $12.99 (reg $12.99); 1/1 offers in stock
  "https://mavely.app.link/wNYsu2FDl8b": 12.99,
  // bluey#135 Bluey Kids Hooded Towel (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4A6sey5": 13.84,
  // bluey#136 Bluey Family Kids Throw Blanket, 46 x 60 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AP2Ix3": 13.97,
  // bluey#140 Bluey Cozy Time Bath Set, 6 Pieces (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zERMRG": 14.68,
  // bluey#143 Bluey Magical Asparagus Wand with Sounds (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AP2GFr": 14.97,
  // bluey#144 Bluey Family Road Trip Play Vehicle with Chilli (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3XLE0PQ": 14.97,
  // bluey#145 Bluey Talking Bingo 12 in Plush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4t9zSVx": 14.97,
  // bluey#146 Bluey Talking Muffin 11-inch Plush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14140811410; sold by Walmart
  "https://walmrt.us/3X31lMP": 14.97,
  // bluey#148 Bluey Toddler Boys Slippers (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3UVQNhT": 14.98,
  // bluey#149 Bluey Toy Music Player with Bluey and Bingo (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3Vj3tPY": 14.99,
  // bluey#156 KIDdesigns Bluey My First Sing-Along Remote (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-6815621 search card: $14.99 price
  "https://go.shopmy.us/p-110722641": 14.99,
  // bluey#160 Bluey Bingo and Turtleboy Playground Mini Playset (same price, was dated 2026-11-24; other): Kohl's prd-8022407 reg $15.99 (reg $15.99); 1/1 offers in stock
  "https://mavely.app.link/9SUZIlFDl8b": 15.99,
  // bluey#162 Bluey Studio Collection Surprise Blaster Bluey Figure (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8021697 search card: $15.99 price
  "https://go.shopmy.us/p-110722516": 15.99,
  // bluey#163 Bluey Let's Play Chef Juice Bar Playset (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8022408 search card: $15.99 price
  "https://go.shopmy.us/p-110722587": 15.99,
  // bluey#167 Bluey Toddler Boys Happy Tee and Shorts Set (same price, was dated 2026-11-24; shopmyBC): Macy's ID 26647018
  "https://go.shopmy.us/p-110721914": 16.73,
  // bluey#168 Bluey Toddler Girls 3D Slippers (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/49e6C6O": 16.98,
  // bluey#171 Bluey Toddler Boy Holiday 3-Piece Pajama Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8189004 search card: $17.00 Sale; $10.20 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722861": 17,
  // bluey#179 Bluey Bingo Plush Hugger and Silk Touch Throw Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #16587910357; sold by 3rd-party seller
  "https://walmrt.us/4l5dafi": 18.99,
  // bluey#181 Bluey Boys Graphic Tee 3-Pack (2T-7) (same price, was dated 2026-11-24; shopmyBC): Macy's ID 24967696
  "https://go.shopmy.us/p-110721881": 19.93,
  // bluey#182 VTech Bluey Claw Game & Go (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4j67eA4": 19.97,
  // bluey#183 VTech Bluey Dance Mode Chattermax (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14154455043; sold by Walmart
  "https://walmrt.us/4jfjTAS": 19.97,
  // bluey#185 Bluey's Here Come the Grannies Game (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/49cJ7Lt": 19.97,
  // bluey#187 Bluey Fuzzies Deluxe Figure Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8416354 search card: $19.99 price
  "https://go.shopmy.us/p-110722678": 19.99,
  // bluey#188 LEGO Bluey School with Rusty and Bluey (11221) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18658721078; sold by Walmart
  "https://walmrt.us/48C4khR": 19.99,
  // bluey#199 Animated Musical Dancing Santa Bluey (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3V9f3gz": 20.97,
  // bluey#203 KIDdesigns Bluey Walkie Talkies (same price, was dated 2026-11-24; other): Kohl's prd-6347185 reg $21.99 (reg $21.99); 1/1 offers in stock
  "https://mavely.app.link/bOdr1NGDl8b": 21.99,
  // bluey#204 Bluey Role-Play Cash Register (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8015316 search card: $21.99 price
  "https://go.shopmy.us/p-110722462": 21.99,
  // bluey#209 Bluey Bouncy About Hooded Silk Touch Throw, 40 x 50 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4A1w0IQ": 22.99,
  // bluey#210 tonies Bluey Listen & Go Carrying Case for Toniebox (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20585109952; sold by 3rd-party seller
  "https://walmrt.us/4A2xiDq": 22.99,
  // bluey#211 Bluey Toddler Boy Rain Boots with Handles (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7528471 search card: $23.97 Sale; $14.38 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722817": 23.97,
  // bluey#213 Bluey Bingo Toddler Boys Court Sneakers (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7872220 search card: $23.99 Clearance; $14.39 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722727": 23.99,
  // bluey#219 Bluey Family Dress Up Fun 8-Pack Figures (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VfsJqk": 24.97,
  // bluey#220 Bluey Pop-Up Play House Tent (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4fSyUrg": 24.97,
  // bluey#221 Jumbo Bluey Plush, 27.5 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tkZxuG": 24.97,
  // bluey#222 Jumbo Bingo Plush, 24.5 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4eYGOit": 24.97,
  // bluey#226 tonies Bluey Play All Day Game (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8378663 search card: $24.99 price
  "https://go.shopmy.us/p-110722436": 24.99,
  // bluey#227 Best Friend Bluey 10-Inch Articulated Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5512368315; sold by 3rd-party seller
  "https://walmrt.us/4j2ZrUX": 25.55,
  // bluey#230 Bluey Toddler Girls Fleece Sweatshirt and Plaid Skirt Set (same price, was dated 2026-11-24; shopmyBC): Macy's ID 19657764
  "https://go.shopmy.us/p-110721935": 26.5,
  // bluey#233 Bluey x Caboodles Multi-Piece Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15910065964; sold by Walmart
  "https://walmrt.us/3VQMULo": 27.98,
  // bluey#234 VTech Bluey Hooray Drum Set (same price, was dated 2026-11-24; other): Kohl's prd-7124889 reg $27.99 (reg $27.99); 1/1 offers in stock
  "https://mavely.app.link/iRefHzGDl8b": 27.99,
  // bluey#253 Bluey Toddler Girls Fleece Hoodie and Leggings Set (same price, was dated 2026-11-24; shopmyBC): Macy's ID 19899151
  "https://go.shopmy.us/p-110721872": 31.5,
  // bluey#254, lego#166 LEGO DUPLO Bluey Pizza Girls with Muffin and Bluey 10469 (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; name-matched item #18656951660; sold by Walmart
  "https://walmrt.us/4CCua30": 31.95,
  // bluey#257 Bingo Wearable Hooded Blanket (same price, was dated 2026-11-24; other): JCPenney ppr5008677358 (id) ORIGINAL reg 33.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/enapZpuGl8b": 33,
  // bluey#258 Bluey Wearable Hooded Blanket (same price, was dated 2026-11-24; other): JCPenney ppr5008677357 (id) ORIGINAL reg 33.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/GGLbCFuGl8b": 33,
  // bluey#259 Bluey 3-Piece Toddler Bed Set with Tote (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tkZkrd": 33.97,
  // bluey#261 Bluey's Celebration Home Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48zv02H": 34.97,
  // bluey#269 Bluey Toddler Cosplay Hooded Coverall (same price, was dated 2026-11-24; shopmyBC): Macy's ID 19801172
  "https://go.shopmy.us/p-110721895": 36,
  // bluey#272 Bluey Muffin's Home Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4A2sNsv": 39.97,
  // bluey#273 Bluey 18-Piece Ice Cream Party Playset (same price, was dated 2026-11-24; other): Kohl's prd-8416355 reg $39.99 (reg $39.99); 1/1 offers in stock
  "https://mavely.app.link/jv3U0tDDl8b": 39.99,
  // bluey#275 Bluey Draw and Play Desk by Delta Children (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5340424234; sold by Walmart
  "https://walmrt.us/4CsA8U4": 39.99,
  // bluey#276 Bluey Playtime Floor Potty Trainer with Sound (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7065497 search card: $39.99 price
  "https://go.shopmy.us/p-110722593": 39.99,
  // bluey#281 tonies Bluey Tonies 3-Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zGOnBY": 49.94,
  // bluey#282 tonies Bluey Imagination and Creative Play 3-Figure Set (same price, was dated 2026-11-24; shopmyBC): Macy's ID 27115183
  // bluey#285 Bluey B is for Balloon Slumber Bag (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8145898 search card: $54.99 price
  "https://go.shopmy.us/p-110722653": 54.99,
  // bluey#287 Bluey and Bingo Toddler Bedding Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-6361042 search card: $79.99 Reg; $47.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110722560": 79.99,
  // bluey#288 Dynacraft Bluey 12 in Bike with Training Wheels (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AP6k2b": 88,
  // bluey#290 Bluey Jumbo 30 in Pillow Pet (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4jBLn4X": 89.99,
  // bluey#291 Bluey 6V Ride-On Car with Sounds (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AW74To": 98,
  // bluey#293 tonies Toniebox 2 with Bluey, Sky Blue (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4A2aHXH": 99.97,
  // bluey#294 Delta Children Bluey Toddler Bed with Tent (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8030155 search card: $99.99 price
  "https://go.shopmy.us/p-110722540": 99.99,
  // bluey#296 Bluey 6V Ride-On Jeep (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7465044 search card: $119.99 price
  "https://go.shopmy.us/p-110722432": 119.99,
  // cars#1 Cars Whitewalls Lightning McQueen 1:55 Die-Cast Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17595467322; sold by Walmart
  "https://walmrt.us/4A8ILBz": 4.94,
  // cars#24 Disney Pixar Cars: I'm Ready to Read Sound Book (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5312664178; sold by Walmart
  "https://walmrt.us/4AbPdb4": 9.37,
  // cars#28 Kohl's Cares Lightning McQueen Large Plush (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7629987 search card: $9.99 price
  "https://go.shopmy.us/p-110725029": 9.99,
  // cars#33 Lightning McQueen Kids' Faux Fur Ear Muffs (same price, was dated 2026-11-24; other): JCPenney ppr5008779408 (id) SALE reg 20.0; atp=True; Unavailable for Pickup / Available for Shipping
  "https://mavely.app.link/VigK1bEHl8b": 10,
  // cars#36 Cars Lightning McQueen Toy Storytime Theater Press & Play Disney's (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #47199145; sold by Walmart
  "https://walmrt.us/4eUz5SH": 10.43,
  // cars#43 Disney Store Cars Insulated Lunch Box (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20850053729; sold by 3rd-party seller
  "https://walmrt.us/4kvJjwk": 11.99,
  // cars#44 Lightning McQueen Toddler Boys Chunky Sneakers (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20387817300; sold by Walmart
  "https://walmrt.us/3UWBsO5": 12,
  // cars#48 Cars Kids Throw Blanket, 46 x 60 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18290904188; sold by Walmart
  "https://walmrt.us/4trRD2I": 12.97,
  // cars#52 Cars NASCAR Die-Cast 2-Pack with Accessories (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15243263024; sold by Walmart
  "https://walmrt.us/4jgIpBG": 13.97,
  // cars#55 Cars Track Talkers Lightning McQueen Talking Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #997494103; sold by Walmart
  "https://walmrt.us/3UNtg2E": 14.88,
  // cars#56 Cars Track Talkers Mater Talking Tow Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #204602191; sold by Walmart
  "https://walmrt.us/3V9b6Zh": 14.88,
  // cars#57 Disney Cars Lightning McQueen Boys Hooded Sweatshirt Toddler Pullover Racing Hero Print (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20609112498; sold by 3rd-party seller
  "https://walmrt.us/49lbtDf": 14.89,
  // cars#60 Projectables Cars LED Night Light (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #38324918; sold by Walmart
  "https://walmrt.us/4zLAItb": 14.99,
  // cars#66 Disney Cars Deluxe Poster Paint & Color Book (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #16741404834; sold by Walmart
  "https://walmrt.us/4je9eXe": 14.99,
  // cars#70 Lightning McQueen Kids' Hat, Scarf and Gloves Set (same price, was dated 2026-11-24; other): JCPenney ppr5008779399 (id) SALE reg 30.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/KbW5F8BHl8b": 15,
  // cars#71 Disney Pixar Cars on the Road: 12 Board Books (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2483740505; sold by Walmart
  "https://walmrt.us/4jcNQ4m": 15.83,
  // cars#72 Disney Store Lightning McQueen & Francesco Bernoulli Die Cast Twin Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #21059163496; sold by 3rd-party seller
  "https://walmrt.us/4zDHzov": 15.98,
  // cars#73 Disney Store Lightning McQueen & Chick Hicks Die Cast Twin Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #21076117404; sold by 3rd-party seller
  "https://walmrt.us/4l49N8o": 15.98,
  // cars#74 Disney Store Lightning McQueen & Jackson Storm Die Cast Twin Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #21049550124; sold by 3rd-party seller
  "https://walmrt.us/4jcTwLI": 15.98,
  // cars#75 Cars Piston Cup Stunting Speedway Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #16888365358; sold by Walmart
  "https://walmrt.us/4jA951n": 15.99,
  // cars#79 Cars Toddler Boys' Tee and Shorts 4-Piece Set (same price, was dated 2026-11-24; shopmyBC): Macy's ID 26459519; some sizes out of stock
  "https://go.shopmy.us/p-110876094": 16.73,
  // cars#98 tonies Cars Lightning McQueen from Disney Pixar Audio Toy Figurine (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #840046878; sold by 3rd-party seller
  "https://walmrt.us/4A9872j": 19.99,
  // cars#102 Lightning McQueen Medium Plush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20309612828; sold by 3rd-party seller
  "https://walmrt.us/4zIcdx4": 22,
  // cars#105, lego#106 LEGO Speed Champions Lightning McQueen (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17115356372; sold by Walmart
  "https://walmrt.us/3UWBpSp": 22.39,
  // cars#109 Lightning McQueen Kids' Tee (White) (same price, was dated 2026-11-24; other): JCPenney ppr5008435526 (id) ORIGINAL reg 24.0; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/mRyMXSDHl8b": 24,
  // cars#110 Lightning McQueen Toddler Boys' Tee (Red) (same price, was dated 2026-11-24; other): JCPenney ppr5008689110 (id) ORIGINAL reg 24.0; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/zbn7tvEHl8b": 24,
  // cars#121 Cars 3: Driven to Win (Nintendo Switch) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #882792617; sold by 3rd-party seller
  "https://walmrt.us/4lcuLC1": 26.88,
  // cars#122 Disney Store Cars Die Cast Vehicle Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #21063061527; sold by 3rd-party seller
  "https://walmrt.us/3XLFZ6K": 26.98,
  // cars#123 Disney Store Cars 3 Die Cast Vehicle Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #21070168585; sold by 3rd-party seller
  "https://walmrt.us/4A5iRhQ": 26.98,
  // cars#133 Disney Store Lightning McQueen Remote Control Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20388404568; sold by 3rd-party seller
  "https://walmrt.us/49lbtTL": 29.99,
  // cars#134 Disney Store Lightning McQueen Lights and Sounds Glow Wand (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #21067403016; sold by 3rd-party seller
  "https://walmrt.us/4Ah5xHp": 29.99,
  // cars#135 Hallmark Keepsake Cars 2 15th Anniversary Lightning McQueen Ornament (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8421145 search card: $29.99 price
  "https://go.shopmy.us/p-110725399": 29.99,
  // cars#140 Cars Kids' Fleece-Lined Quilted Jacket (same price, was dated 2026-11-24; other): JCPenney ppr5008723908 (id) SALE reg 60.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/10Ped2CHl8b": 30,
  // cars#141 Lightning McQueen Boys' Slip-On Canvas Shoes (same price, was dated 2026-11-24; shopmyBC): Macy's ID 27608311
  "https://go.shopmy.us/p-110875732": 31.49,
  // cars#146 Lightning McQueen Wearable Hooded Blanket (same price, was dated 2026-11-24; other): JCPenney ppr5008791926 (id) ORIGINAL reg 33.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/cpDYICDHl8b": 33,
  // cars#149 Disney Store Lightning McQueen Mechanic Shop & Launcher Play Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #21153813220; sold by 3rd-party seller
  "https://walmrt.us/4iYMGuB": 34.99,
  // cars#153 Cars Global Racers Cup Comforter (same price, was dated 2026-11-24; other): JCPenney ppr5008791925 (id) ORIGINAL reg 40.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/DifuamEHl8b": 40,
  // cars#154 Cars Winter 5-Pack: Sarge, Mater, Doc Hudson, Sally & Lightning McQueen Die-Cast Cars (same price, was dated 2026-11-25; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4ANUiGe": 41.99,
  // cars#159 Cars 3 Lightning McQueen Light & Sound Ride-On (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #430598873; sold by Walmart
  "https://walmrt.us/3XMZ0pp": 52.98,
  // cars#160 Cars Radiator Springs 4-Piece Toddler Bedding Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #1899300597; sold by Walmart
  "https://walmrt.us/4jBH7lZ": 52.99,
  // cars#163 Kiddieland Lightning McQueen 4-Wheel Balance Ride-On (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20842660072; sold by 3rd-party seller
  "https://walmrt.us/4j87WN9": 59.99,
  // cars#170 Disney/Pixar Cars Lightning McQueen Twin Bed by Delta Children (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #29765487; sold by Walmart
  "https://walmrt.us/4j1PnM0": 259,
  // cars#171 Disney/Pixar Cars Lightning McQueen Toddler-To-Twin Bed with Toy Box by Delta Children (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #46435681; sold by Walmart
  "https://walmrt.us/4tDycEh": 419.99,
  // her#3 Sally Hansen Insta-Dri Nail Polish, Just In Wine (same price, was dated 2026-11-23; amazon): title: Sally Hansen Insta-Dri Nail Color 423 Just In Wine - 0.31 fl oz 423 Just In Wine
  "https://www.amazon.com/dp/B079FV8PLK?tag=louisianahelpr-20": 3.17,
  // her#12 Pilot G2 Gel Pens, Black, 4 Pack (same price, was dated 2026-11-26; amazon): title: PILOT G2 Premium Gel Pens, Fine Point 0.7mm, Black Ink, 4-Pack
  "https://www.amazon.com/dp/B0030F32L6?tag=louisianahelpr-20": 6.16,
  // her#15 Corissy Personalized Leather Travel Jewelry Box with Name and Birth Flower (same price, was dated 2026-11-23; amazon): title: Personalized Jewelry Box for Women, Custom Travel Jewelry Case with Name and Birth Flower,
  "https://www.amazon.com/dp/B0B2WL4CSB?tag=louisianahelpr-20": 6.97,
  // her#18 Yoosteel Birthstone Bracelet (same price, was dated 2026-11-21; amazon): title: Yoosteel Birthstone Bracelets for Girls Kids Women,Stocking Stuffers Gifts
  "https://www.amazon.com/dp/B0FDKC619F?tag=louisianahelpr-20": 7.99,
  // her#21 Cleverfy Shower Steamers, 6-Pack (same price, was dated 2026-11-23; amazon): title: Cleverfy Shower Steamers, Stocking Stuffers for Women and Men, 6 Pack
  "https://www.amazon.com/dp/B07L5QGF38?tag=louisianahelpr-20": 8.49,
  // her#27 Kiehl's Lip Balm #1, 0.5 oz (same price, was dated 2026-11-23; amazon): title: Kiehl's - Lip Balm #1 - Moisturizing Lip Treatment - 0.5 fl oz
  "https://www.amazon.com/dp/B00GSH0KR2?tag=louisianahelpr-20": 9.8,
  // her#28 Mont Bleu Crystal Glass Nail Files, Set of 3 in Pouch (same price, was dated 2026-11-23; amazon): title: Glass Nail File - Mont Bleu Premium Set of 3 Crystal Nail Files in Pouch - Handmade Gifts 
  "https://www.amazon.com/dp/B01N9B27XA?tag=louisianahelpr-20": 9.95,
  // her#30 eos Vanilla Cashmere Holiday Gift Set (same price, was dated 2026-11-21; amazon): title: eos Vanilla Cashmere Holiday Gift Set, Body Lotion Mini + Lip Butter Duo
  "https://www.amazon.com/dp/B0CWRFQCWF?tag=louisianahelpr-20": 10,
  // her#37 Personalized Embroidered Canvas Tote Bag (same price, was dated 2026-11-21; amazon-r2): title: Personalized Embroidered Canvas Bag for Women, T; avail: Y: div id sh
  "https://www.amazon.com/dp/B0FKN7FGPY?tag=louisianahelpr-20": 11.99,
  // her#45 Community Coffee Southern Pecan Praline K-Cup Pods, 24 Count (same price, was dated 2026-11-22; amazon-r2): title: Community Coffee Southern Pecan Praline Flavored; avail: Y: In Stock d
  "https://www.amazon.com/dp/B0886YWV65?tag=louisianahelpr-20": 14.69,
  // her#46 Personalized Lizard Leather Initial Card Holder (same price, was dated 2026-11-22; amazon-r2): title: Personalized Gold Silver Initial letters Credit; avail: Y: In Stock
  "https://www.amazon.com/dp/B0G3948RG8?tag=louisianahelpr-20": 14.8,
  // her#50 Personalized Croc Makeup Bag, Burgundy (same price, was dated 2026-11-22; amazon-r2): title: Personalized Makeup Bag for Women, Custom Name E; avail: Y: In stock Us
  "https://www.amazon.com/dp/B0HN76TWQ2?tag=louisianahelpr-20": 15.99,
  // her#56 The Let Them Theory by Mel Robbins (hardcover) (same price, was dated 2026-11-23; amazon-r2): title: The Let Them Theory: A Life-Changing Tool That M; avail: Y:In Stock
  "https://www.amazon.com/dp/1401971369?tag=louisianahelpr-20": 17.05,
  // her#57 Personalized Monogram Scallop Gift Tags (same price, was dated 2026-11-22; amazon-r2): title: Personalized Monogram Scallop Gift Tags, Holiday; avail: Y:In Stock
  "https://www.amazon.com/dp/B0FXBBD5GS?tag=louisianahelpr-20": 17.5,
  // her#58 Just a Few Things I Love About You, Mom (same price, was dated 2026-11-22; amazon-r2): title: Just A Few Things I Love About You Mom; avail: Y:In Stock
  "https://www.amazon.com/dp/B0GSMJTZJJ?tag=louisianahelpr-20": 17.99,
  // her#67 Estée Lauder Glimmer Eau de Parfum, 0.34 oz (same price, was dated 2026-11-24; amazon-r2): title: Est e Lauder Glimmer Eau de Parfum Spray with No; avail: Y:In Stock
  "https://www.amazon.com/dp/B0GZ8BDMHS?tag=louisianahelpr-20": 19.6,
  // her#71 Carhartt Women's Rib Knit Beanie, Stone Brown (same price, was dated 2026-11-23; amazon-r2): title: Carhartt Women 39 s Rib Knit Beanie; avail: Y:ATC
  "https://www.amazon.com/dp/B0GXGV6FRN?tag=louisianahelpr-20": 19.99,
  // her#74 Old World Christmas Pelican Glass Ornament (same price, was dated 2026-11-22; amazon-r2): title: Old World Christmas Pelican Glass; avail: Y
  "https://www.amazon.com/dp/B002CMXGRI?tag=louisianahelpr-20": 20.99,
  // her#87 Capri Blue Volcano Car Diffuser + Refills (same price, was dated 2026-11-23; amazon-r2): title: Capri Blue Volcano Fragranced Car; avail: Y
  "https://www.amazon.com/dp/B09X55PDB7?tag=louisianahelpr-20": 23,
  // her#91 Summer Fridays Tinted Lip Butter Balm (same price, was dated 2026-11-22; amazon-r2): title: Summer Fridays Lip Butter Balm - M; avail: Y
  "https://www.amazon.com/dp/B0BYP81HN8?tag=louisianahelpr-20": 24,
  // her#92 Summer Fridays Jet Lag Hydrating Eye Patches (same price, was dated 2026-11-21; amazon-r2): title: Summer Fridays Jet Lag Hydrating E; avail: Y
  "https://www.amazon.com/dp/B0F19YY96Z?tag=louisianahelpr-20": 24,
  // her#101 Clinique My Happy Fragrance Spray, 0.5 oz (same price, was dated 2026-11-24; amazon-r2): title: Clinique My Happy Fragrance Spray | Cocoa amp; avail: Y
  "https://www.amazon.com/dp/B096CFPBLY?tag=louisianahelpr-20": 25.9,
  // her#103 Puffer Vest for Women, Gray (same price, was dated 2026-11-22; amazon-r2): title: Puffer Vest for Women 39 s Outerw; avail: Y:ATC
  "https://www.amazon.com/dp/B0D92375JB?tag=louisianahelpr-20": 26.99,
  // her#104 Sampeel Two Piece Lounge Set, Brown Stripe (same price, was dated 2026-11-21; amazon-r2): title: Sampeel Two Piece Set for Women Su; avail: Y:ATC
  "https://www.amazon.com/dp/B0GT3W5DQL?tag=louisianahelpr-20": 27.99,
  // her#105 CRZ YOGA Butterluxe Wide Leg Pants with Pockets (same price, was dated 2026-11-22; amazon-r2): title: CRZ YOGA Butterluxe Wide Leg Pants; avail: Y:ATC
  "https://www.amazon.com/dp/B0CHMS3PVZ?tag=louisianahelpr-20": 27.99,
  // her#111 Lemon Grace Personalized Note Cards (same price, was dated 2026-11-22; amazon-r2): title: Personalized Stationery, Blue amp; avail: Y
  "https://www.amazon.com/dp/B0D1X4PNFD?tag=louisianahelpr-20": 29.95,
  // her#122 Summer Fridays Jet Lag Essentials Mini Set (same price, was dated 2026-11-24; amazon-r2): title: Summer Fridays Jet Lag Essentials; avail: Y
  "https://www.amazon.com/dp/B0DY1WSW83?tag=louisianahelpr-20": 34,
  // her#123 Kiehl's Creme de Corps Whipped Body Butter, 8 oz (same price, was dated 2026-11-24; amazon): no guide price on file; title: Kiehl's - Creme de Corps Whipped Body Butter - Moisturizes - 8 oz
  "https://www.amazon.com/dp/B004EHOTJS?tag=louisianahelpr-20": 34.3,
  // her#125 Clinique Happy Body Cream, 6.7 oz (same price, was dated 2026-11-24; amazon-r2): title: Clinique Happy Body Cream, 6.7 Fl; avail: Y
  "https://www.amazon.com/dp/B000P20PU8?tag=louisianahelpr-20": 35.7,
  // her#142 Lancôme La Vie Est Belle Eau de Parfum Mini Set, 4 x 0.13 oz (same price, was dated 2026-11-24; amazon-r2): title: Lanc me La Vie Est Belle Eau de Pa; avail: Y:ATC
  "https://www.amazon.com/dp/B0HFQ324TF?tag=louisianahelpr-20": 45,
  // her#144 Clinique Happy Heart Eau de Parfum, 1 oz (same price, was dated 2026-11-24; amazon-r2): title: Clinique Happy Heart Eau de Parfum| Notes; avail: Y
  "https://www.amazon.com/dp/B07KWM3JXN?tag=louisianahelpr-20": 46.9,
  // her#146 Trendy Queen Mock Neck 2 Piece Sweat Set (same price, was dated 2026-11-21; amazon-r2): title: Trendy Queen Women 39 s Mock Neck; avail: Y:ATC
  "https://www.amazon.com/dp/B0H2D9Q7CV?tag=louisianahelpr-20": 48.99,
  // her#165 Kérastase Elixir Ultime L'Huile Originale Hair Oil (same price, was dated 2026-11-22; amazon-r2): title: Kerastase Elixir Ultime Refillable; avail: Y
  "https://www.amazon.com/dp/B0D2LV7DHF?tag=louisianahelpr-20": 64,
  // her#166 Bobbi Brown Beach Eau de Parfum, 1.7 oz (same price, was dated 2026-11-24; amazon-r2): title: Bobbi Brown Beach Eau de Parfum | Light, Summer-; avail: Y
  "https://www.amazon.com/dp/B0081KINZK?tag=louisianahelpr-20": 65.1,
  // her#168 The Ridge 20W Magnetic Power Bank (same price, was dated 2026-11-22; amazon-r2): title: Ridge 20W Magnetic Power Bank Batt; avail: Y
  "https://www.amazon.com/dp/B0DWHDM15Q?tag=louisianahelpr-20": 69,
  // her#190 Lancôme La Vie Est Belle Rose Perfume and Eyeshadow Palette Gift Set (same price, was dated 2026-11-24; amazon-r2): title: Lanc me Women 39 s Floral Perfume; avail: Y
  "https://www.amazon.com/dp/B0GQ14CTW7?tag=louisianahelpr-20": 99,
  // her#195 Marshall Emberton III Bluetooth Speaker, Cream (same price, was dated 2026-11-21; amazon-r2): title: Marshall Emberton III Portable Blu; avail: Y
  "https://www.amazon.com/dp/B0DT1CZ58V?tag=louisianahelpr-20": 119.99,
  // her#218 eto Wine Decanter and Preserver, Stainless (same price, was dated 2026-11-22; amazon-r2): title: wine decanter in Stainless: mirror; avail: Y:ATC
  "https://www.amazon.com/dp/B0GP2R8TBS?tag=louisianahelpr-20": 199,
  // him#2 Rain-X Windshield Treatment, 3.5 oz Spray (same price, was dated 2026-11-23; amazon-r2): title: RAIN-X WINDSHIELD TREATMENT-3.5 OZ; avail: Y
  "https://www.amazon.com/dp/B000WNED08?tag=louisianahelpr-20": 3.26,
  // him#4 Nite Ize Original Gear Tie, 2-Pack (same price, was dated 2026-11-23; amazon-r2): title: Nite IZE Original Gear Tie 2 Pack; avail: Y
  "https://www.amazon.com/dp/B004MMEHKQ?tag=louisianahelpr-20": 3.68,
  // him#6 Strike King Redfish Magic Saltwater Spinnerbait (same price, was dated 2026-11-23; amazon-r2): title: Strike King Redfish Magic Saltwate; avail: Y
  "https://www.amazon.com/dp/B003CTQ4U6?tag=louisianahelpr-20": 4.97,
  // him#10 Zatarain's Crawfish, Shrimp & Crab Boil, 4.5 lb (same price, was dated 2026-11-22; amazon-r2): title: Zatarain 39 s Crawfish, Shrimp a; avail: Y
  "https://www.amazon.com/dp/B07GG7K5SD?tag=louisianahelpr-20": 6.68,
  // him#26 Weber Rapidfire Compact Chimney Starter (same price, was dated 2026-11-23; amazon-r2): title: Weber Rapidfire Compact Chimney S; avail: Y
  "https://www.amazon.com/dp/B009IH0ICG?tag=louisianahelpr-20": 12.98,
  // him#29 Bear Paws Original Meat Claws, Black (same price, was dated 2026-11-26; amazon-r2): title: Bear Paws Original Meat Claws amp; avail: Y
  "https://www.amazon.com/dp/B003IWI66W?tag=louisianahelpr-20": 13.99,
  // him#31 Eddie Bauer Sherpa Throw (same price, was dated 2026-11-21; amazon-r2): title: Eddie Bauer - Sherpa Reverse Throw; avail: Y
  "https://www.amazon.com/dp/B00NA83RQI?tag=louisianahelpr-20": 14.32,
  // him#34 Mossy Oak CLP Gun Cleaning Oil (same price, was dated 2026-11-21; amazon-r2): title: Mossy Oak CLP Gun Cleaning Oil | A; avail: Y
  "https://www.amazon.com/dp/B091ZJP26G?tag=louisianahelpr-20": 15.99,
  // him#38 DUDE Wipes MentHOLE XXtreme (same price, was dated 2026-11-21; amazon-r2): title: DUDE Wipes MentHOLE XXtreme Adult; avail: Y
  "https://www.amazon.com/dp/B0GFFLR222?tag=louisianahelpr-20": 16.98,
  // him#41 Just a Few Things I Love About You, Dad (same price, was dated 2026-11-22; amazon-r2): title: Just A Few Things I Love About You; avail: Y
  "https://www.amazon.com/dp/B0GWXJ3PYM?tag=louisianahelpr-20": 17.99,
  // him#47 Carhartt Knit Watch Cap Beanie (same price, was dated 2026-11-21; amazon-r2): title: Carhartt Men 39 s Iconic A18 Watc; avail: Y:ATC
  "https://www.amazon.com/dp/B01C3LW5JC?tag=louisianahelpr-20": 19.99,
  // him#49 JLab Go Air Pop+ Earbuds, Black (same price, was dated 2026-11-23; amazon-r2): title: JLab Go Air Pop Earbuds, Dual Con; avail: Y
  "https://www.amazon.com/dp/B0CXGXT6W8?tag=louisianahelpr-20": 19.99,
  // him#58 Carhartt Zippered Travel Kit (same price, was dated 2026-11-21; amazon-r2): title: Carhartt Classic Zippered Travel K; avail: Y:ATC
  "https://www.amazon.com/dp/B0CVSG8L9Q?tag=louisianahelpr-20": 22.99,
  // him#69 Rolling Grill Basket Grilling Accessory (same price, was dated 2026-11-21; amazon-r2): title: Rolling Grill Basket, Grilling Acc; avail: Y
  "https://www.amazon.com/dp/B0CGX3ZGBK?tag=louisianahelpr-20": 25.99,
  // him#70 HOTO Electric Screwdriver Kit (same price, was dated 2026-11-21; amazon-r2): title: HOTO 25-Piece Upgraded Electric Sc; avail: Y:ATC
  "https://www.amazon.com/dp/B0BLMQ8BXB?tag=louisianahelpr-20": 27.06,
  // him#84 Carhartt Oil Tan Leather Passcase Wallet (same price, was dated 2026-11-21; amazon-r2): title: Carhartt Oil Tan Leather Passcase; avail: Y:Available to ship in 1-2 days
  "https://www.amazon.com/dp/B0FYR14JVY?tag=louisianahelpr-20": 32.23,
  // him#90 Rural Cloth We Hunt Mallards Cap (same price, was dated 2026-11-21; amazon-r2): title: America We Hunt Mallards Adjustabl; avail: Y:ATC
  "https://www.amazon.com/dp/B0FP3KY1N1?tag=louisianahelpr-20": 34.64,
  // him#105 Bayou Classic 42-Inch Stainless Stir Paddle (same price, was dated 2026-11-22; amazon-r2): title: Bayou Classic 1042 42-in Stainless; avail: Y
  "https://www.amazon.com/dp/B000FTUTL6?tag=louisianahelpr-20": 39.2,
  // him#109 Banded Soft Shell Insulated Handwarmer, Realtree Legacy (same price, was dated 2026-11-21; amazon-r2): title: Banded Soft Shell Insulated Handwa; avail: Y
  "https://www.amazon.com/dp/B0D8ZXGJ3L?tag=louisianahelpr-20": 43.99,
  // him#110 Carhartt K288 Logo Sweatshirt (same price, was dated 2026-11-21; amazon-r2): title: Carhartt Men 39 s Iconic K288 Log; avail: Y:ATC
  "https://www.amazon.com/dp/B08BG8RQHG?tag=louisianahelpr-20": 44.99,
  // him#129 XELFLY Waterproof Fishing Backpack (same price, was dated 2026-11-21; amazon-r2): title: XELFLY Waterproof Fishing Backpack; avail: Y
  "https://www.amazon.com/dp/B0CQ47S1S2?tag=louisianahelpr-20": 59.99,
  // him#135 ONNAIS Iron PRO Biometric Gun Safe (same price, was dated 2026-11-21; amazon-r2): title: ONNAIS Iron PRO Biometric Fingerpr; avail: Y
  "https://www.amazon.com/dp/B0CNKB7KGG?tag=louisianahelpr-20": 69.98,
  // him#137 Carhartt Paxton Quarter Zip Sweatshirt (same price, was dated 2026-11-21; amazon-r2): title: Carhartt Men 39 s Paxton 1 4-Zip; avail: Y:ATC
  "https://www.amazon.com/dp/B00FXPT15C?tag=louisianahelpr-20": 69.99,
  // him#138 MVP PRO Houndstooth Cabretta Golf Gloves, Black (Men's 2-Pack) (same price, was dated 2026-11-21; amazon-r2): title: PRO Houndstooth Cabretta Golf Glov; avail: Y:Only 18 left in stock
  "https://www.amazon.com/dp/B0D9PX9RBD?tag=louisianahelpr-20": 70,
  // him#142 Apple AirTag 4 Pack (same price, was dated 2026-11-22; amazon-r2): title: Apple AirTag 2nd Generation - 4; avail: Y
  "https://www.amazon.com/dp/B0GJTXVN9Z?tag=louisianahelpr-20": 79,
  // him#145 RTIC Soft Cooler (same price, was dated 2026-11-21; amazon-r2): title: RTIC 20 Can Ultra-Tough Soft Coole; avail: Y
  "https://www.amazon.com/dp/B07DXFFZPT?tag=louisianahelpr-20": 84.15,
  // him#148 MUCK Chore Cool Tall Boot (same price, was dated 2026-11-21; amazon-r2): title: MUCK Men 39 s Chore Cool Tall Boo; avail: Y:ATC
  "https://www.amazon.com/dp/B00AQG9MGG?tag=louisianahelpr-20": 88.92,
  // him#163 LaCrosse Burly Air Grip 18 in. Boots (same price, was dated 2026-11-21; amazon-r2): title: LaCrosse Burly Air Grip 18 34 Me; avail: Y:ATC
  "https://www.amazon.com/dp/B002OSXDTG?tag=louisianahelpr-20": 129.95,
  // him#166 HOTO 25-Piece Tool Kit with Drill (same price, was dated 2026-11-21; amazon-r2): title: HOTO 25PCS Household Tool Kit with; avail: Y
  "https://www.amazon.com/dp/B0FWRPFVF6?tag=louisianahelpr-20": 135.99,
  // him#182 Blink Frontier XR+ Camera (same price, was dated 2026-11-21; amazon-r2): title: Blink Frontier XR all-new . Blin; avail: Y:Pre-order now.
  "https://www.amazon.com/dp/B0GZ4Y3GNX?tag=louisianahelpr-20": 179.99,
  // him#186 Garmin Forerunner 165 Running Smartwatch (same price, was dated 2026-11-22; amazon-r2): title: Garmin Forerunner 165, Running Sm; avail: Y
  "https://www.amazon.com/dp/B0CT3SGHXL?tag=louisianahelpr-20": 191.99,
  // hot-wheels#0 Hot Wheels Mystery Models Surprise Toy Car or Truck in 1:64 Scale (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #32803180; sold by Walmart
  "https://walmrt.us/4jnnP3E": 1.28,
  // hot-wheels#1 Hot Wheels 1:64 Scale Basic Toy Car or Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #34253677; sold by Walmart
  "https://walmrt.us/4jcTvaC": 1.28,
  // hot-wheels#5 Hot Wheels Track Creator Straight Track Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15094111600; sold by Walmart
  "https://walmrt.us/4A7yfuo": 3.42,
  // hot-wheels#6 Hot Wheels Themed Automotive Vehicle 1:64 Scale Die-Cast Toy Car or Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #499041464; sold by Walmart
  "https://walmrt.us/4A8JYJ9": 3.47,
  // hot-wheels#11 Hot Wheels Monster Truck with Crushable Car (styles vary) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #527577128; sold by Walmart
  "https://walmrt.us/4zHiTM8": 3.88,
  // hot-wheels#12 Hot Wheels Monster Trucks Selection of 1:64 Scale Collectible Die-Cast Toy Trucks (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #119902155; sold by Walmart
  "https://walmrt.us/4j1y6ma": 3.88,
  // hot-wheels#14 Hot Wheels Color Shifters Car (changes color in water) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #34632753; sold by Walmart
  "https://walmrt.us/49gWGti": 4.88,
  // hot-wheels#16 Hot Wheels 5-Pack of Die-Cast Cars (styles vary) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2536583; sold by Walmart
  "https://walmrt.us/3X3AdNF": 5.62,
  // hot-wheels#23 Hot Wheels Monster Trucks Die-Cast 1:64 Scale Toy Truck that Glows in the Dark (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13722570897; sold by Walmart
  "https://walmrt.us/4trXjK4": 6.97,
  // hot-wheels#29 Hot Wheels Monster Trucks Demolition Doubles (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5176639874; sold by Walmart
  "https://walmrt.us/4A2uIgH": 7.74,
  // hot-wheels#30 Hot Wheels Boulevard Premium Die-Cast Car & Truck Play Vehicle in 1:64 Scale (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #472991875; sold by Walmart
  "https://walmrt.us/4lc3X4Q": 7.94,
  // hot-wheels#35 Hot Wheels Set of 8 Basic Toy Cars & Trucks in 1:64 Scale Including 1 Exclusive Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2815856124; sold by Walmart
  "https://walmrt.us/4AbVaEW": 9.79,
  // hot-wheels#36 Hot Wheels Toddler Boys' Short Pajama Set (same price, was dated 2026-11-24; other): JCPenney ppr5008714928 (id) CLEARANCE reg 40.0; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/3nbE7QvHl8b": 9.99,
  // hot-wheels#45 Hot Wheels Monster Trucks Oversized Die-Cast Toy Truck in 1:24 Scale (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #842440131; sold by Walmart
  "https://walmrt.us/4j3Cscw": 10.88,
  // hot-wheels#46 Hallmark Hot Wheels Monster Trucks Mega-Wrex Ornament (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #16024217193; sold by Walmart
  "https://walmrt.us/3VdeGBr": 10.98,
  // hot-wheels#47 Worlds Smallest SNOOPY Red Baron Peanuts Hot Wheels Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #16757153482; sold by Walmart
  "https://walmrt.us/4zMDr5Z": 10.99,
  // hot-wheels#52 Hot Wheels Kids Fleece Throw Blanket, 46 x 60 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18283314484; sold by Walmart
  "https://walmrt.us/4Cl7AvB": 13.97,
  // hot-wheels#57 Hot Wheels Boys Graphic Hoodie (5-12Y) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4A5Ji7m": 14.24,
  // hot-wheels#58 Hot Wheels Stunt Tracks Power Launch Champion Track Set & 1:64 Scale Die-Cast Toy Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19677920411; sold by Walmart
  "https://walmrt.us/4zCOgar": 14.39,
  // hot-wheels#60 Hot Wheels Boys Racecar T-Shirt and Shorts Set, 2-Piece (2-6) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4tk3pMj": 14.89,
  // hot-wheels#62 Hot Wheels Mystery Cars, 4-Pack (same price, was dated 2026-11-24; other): JCPenney ppm6100174155 (id) SALE reg 24.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/7iqfatzHl8b": 14.99,
  // hot-wheels#64 Hot Wheels City Super Fire Station Rescue Playset (same price, was dated 2026-11-24; shopmyBC): Macy's ID 25839246
  "https://go.shopmy.us/p-110866911": 14.99,
  // hot-wheels#66 Hot Wheels Mercedes-AMG PETRONAS Formula 1 Antonelli & Russell Die-Cast 2-Pack (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28525625
  "https://go.shopmy.us/p-110865075": 14.99,
  // hot-wheels#67 Hot Wheels Oracle Red Bull Racing Formula 1 Verstappen & Tsunoda Die-Cast 2-Pack (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28525627
  "https://go.shopmy.us/p-110865443": 14.99,
  // hot-wheels#68 Hot Wheels Aston Martin Aramco Formula 1 Alonso & Stroll Die-Cast 2-Pack (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28525631
  "https://go.shopmy.us/p-110865644": 14.99,
  // hot-wheels#69 Hot Wheels Visa Cash App Racing Bulls Formula 1 Hadjar & Lawson Die-Cast 2-Pack (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28525626
  "https://go.shopmy.us/p-110865709": 14.99,
  // hot-wheels#71 Hot Wheels Atlassian Williams Racing Formula 1 Sainz & Albon Die-Cast 2-Pack (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28525629
  "https://go.shopmy.us/p-110867104": 14.99,
  // hot-wheels#72 Hot Wheels MoneyGram Haas Formula 1 Bearman & Ocon Die-Cast 2-Pack (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28525628
  "https://go.shopmy.us/p-110867154": 14.99,
  // hot-wheels#81 Hot Wheels Toddler Boys Quarter Zip and Pants Set, 2-Piece (12M-5T) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tkBAUe": 15.98,
  // hot-wheels#83 Hot Wheels Boys Tie-Dye Hoodie (5-12Y) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4tfVVtX": 16.14,
  // hot-wheels#97 Hot Wheels Race Team Kids Tri-Fold Wallet (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28160487
  "https://go.shopmy.us/p-110872466": 19.79,
  // hot-wheels#99 Hot Wheels City Gorilla Slam Attack Playset & Toy Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19685317243; sold by Walmart
  "https://walmrt.us/4jb0DG1": 19.97,
  // hot-wheels#100 Hot Wheels Monster Trucks Crocodile Crash Challenge Playset & 1:64 Scale Mega-Wrex Toy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17409167753; sold by Walmart
  "https://walmrt.us/4eWzTq3": 19.97,
  // hot-wheels#117 Hot Wheels Big Boys' Go Big Graphic Tee (same price, was dated 2026-11-24; shopmyBC): Macy's ID 21843945
  "https://go.shopmy.us/p-110873271": 21.99,
  // hot-wheels#121 Hot Wheels RC Rodger Dodger, 1:16 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18574464488; sold by Walmart
  "https://walmrt.us/4j7JKdN": 22.99,
  // hot-wheels#123 Hot Wheels City Mega Loop Car Wash Playset & 1 Hot Wheels Color Shifters Vehicle in 1:64 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18553703703; sold by Walmart
  "https://walmrt.us/3WVSn3W": 23.99,
  // hot-wheels#126 Hot Wheels Whip Around Raceway Track Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5063980813; sold by Walmart
  "https://walmrt.us/4zKyt9J": 24.88,
  // hot-wheels#132 Hot Wheels Toddler Boys' Clogs (same price, was dated 2026-11-24; other): JCPenney ppr5008538349 (id) ORIGINAL reg 24.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/0kwTdexHl8b": 24.99,
  // hot-wheels#134 Hot Wheels Boys' Monster Truck Grids Graphic Tee (8-20) (same price, was dated 2026-11-24; shopmyBC): Macy's ID 27680875
  "https://go.shopmy.us/p-110872513": 24.99,
  // hot-wheels#135 Hot Wheels Toddler Boys' Monster Trucks Graphic Tee (same price, was dated 2026-11-24; shopmyBC): Macy's ID 27680900
  "https://go.shopmy.us/p-110872617": 24.99,
  // hot-wheels#137 Hot Wheels Toddler Boys' Big Actions Big Wheels Graphic Tee (same price, was dated 2026-11-24; shopmyBC): Macy's ID 27680899
  "https://go.shopmy.us/p-110872915": 24.99,
  // hot-wheels#139 Hot Wheels All-Over Print 16-Inch Backpack (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8623321 search card: $24.99 price
  "https://go.shopmy.us/p-110724331": 24.99,
  // hot-wheels#145 Hot Wheels Auto Lift Expressway Track and Cars Playset (Kohl's exclusive) (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-5092239 search card: $26.49 Sale
  "https://go.shopmy.us/p-110723622": 26.49,
  // hot-wheels#148 Hot Wheels Turbo Blaze Kids Belt Bag (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28042081
  "https://go.shopmy.us/p-110868031": 26.99,
  // hot-wheels#149 Hot Wheels Race Team Kids Belt Bag (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28042083
  "https://go.shopmy.us/p-110881990": 26.99,
  // hot-wheels#150 Hot Wheels Off the Track Crossbody Belt Bag with Toy Car Slots (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28644094
  "https://go.shopmy.us/p-110868374": 26.99,
  // hot-wheels#151 Hot Wheels Stunt Tracks Rapid Launch Cyclone Track Set & 1:64 Scale Die-Cast Toy Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #16867403027; sold by Walmart
  "https://walmrt.us/4tnQjxJ": 27.88,
  // hot-wheels#153 Hot Wheels Boys' Pajama Shirt and Pants (same price, was dated 2026-11-24; shopmyBC): Macy's ID 21537317
  "https://go.shopmy.us/p-110867848": 28,
  // hot-wheels#154 Hot Wheels City Tunnel Twist Car Wash Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4AaeBxK": 29.04,
  // hot-wheels#155 Hot Wheels Classic '68 Kids Sling Bag (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28042085
  "https://go.shopmy.us/p-110867366": 29.69,
  // hot-wheels#156 Hot Wheels Turbo Blaze Kids Sling Bag (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28042084
  "https://go.shopmy.us/p-110867703": 29.69,
  // hot-wheels#157 Hot Wheels Off the Track Kids Sling Bag (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28042082
  "https://go.shopmy.us/p-110882090": 29.69,
  // hot-wheels#159 Hot Wheels Monster Trucks Toddler Sneakers (same price, was dated 2026-11-24; other): JCPenney ppr5008603557 (id) ORIGINAL reg 29.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/2fTkMIxHl8b": 29.99,
  // hot-wheels#161 Hot Wheels Boys' Classic '68 Belt Bag with Toy Car Slots (same price, was dated 2026-11-24; shopmyBC): Macy's ID 29426079
  "https://go.shopmy.us/p-110873234": 29.99,
  // hot-wheels#165 Fisher-Price Little People Hot Wheels Spiral Stunt Speedway (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7064575 search card: $31.49 Sale
  "https://go.shopmy.us/p-110723718": 31.49,
  // hot-wheels#169 Hot Wheels Boys' Race Team Crossbody Sling Bag (same price, was dated 2026-11-24; shopmyBC): Macy's ID 29426078
  "https://go.shopmy.us/p-110872692": 32.99,
  // hot-wheels#170 Tara Toy ZipBin Hot Wheels Racetrack Playmat and Car Ramp (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7079907 search card: $33.99 price
  "https://go.shopmy.us/p-110723785": 33.99,
  // hot-wheels#171 Tara Toy ZipBin Hot Wheels Wheelie Track Pack (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7079910 search card: $33.99 price
  "https://go.shopmy.us/p-110723963": 33.99,
  // hot-wheels#172 Hot Wheels Action Power Shift Motorized Raceway Track Playset with Booster & 5 Cars (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #510311734; sold by Walmart
  "https://walmrt.us/4kADVYN": 34.97,
  // hot-wheels#173 Hot Wheels Monster Trucks Toddler Light-Up Sneakers (same price, was dated 2026-11-24; other): JCPenney ppr5008603553 (id) ORIGINAL reg 34.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/IQ9FCdtHl8b": 34.99,
  // hot-wheels#176 Hot Wheels 5-Piece Backpack Set (same price, was dated 2026-11-24; other): JCPenney ppr5008639672 (id) ORIGINAL reg 35.0; atp=True; Unavailable for Pickup / Available for Shipping
  "https://mavely.app.link/mE57XzyHl8b": 35,
  // hot-wheels#178 Tara Toy ZipBin Hot Wheels 300-Car Storage Cube (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7079909 search card: $35.99 price
  "https://go.shopmy.us/p-110724122": 35.99,
  // hot-wheels#185 Hot Wheels City Ultra Shark Car Wash with Color Reveal Toy Car in 1:64 Scale (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5347596941; sold by Walmart
  "https://walmrt.us/4lh9JSG": 39,
  // hot-wheels#186 Hot Wheels Boys' Racing Hooded Puffer Jacket (same price, was dated 2026-11-24; other): JCPenney ppm6100099898 (id) SALE reg 83.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/RGABD2yHl8b": 39.98,
  // hot-wheels#192 Hot Wheels Bilingual Learning Laptop, 124 Activities (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28700874
  "https://go.shopmy.us/p-110867262": 44.99,
  // hot-wheels#197 Little Tikes Classic Racing Tire Toy Chest (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #45913278; sold by Walmart
  "https://walmrt.us/4jhapVH": 51.99,
  // hot-wheels#207 Hot Wheels City Ultimate T-Rex Garage (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20067254414; sold by Walmart
  "https://walmrt.us/49jwgXO": 111.9,
  // hot-wheels#208 Hot Wheels 6V Convertible Ride-On Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17827023333; sold by Walmart
  "https://walmrt.us/4kAlgfU": 129.99,
  // kids#37 Christmas Joke Book for Kids (same price, was dated 2026-11-21; amazon-r2): title: Kids Christmas Gifts: Christmas Jo; avail: Y
  "https://www.amazon.com/dp/B0FVX689L4?tag=louisianahelpr-20": 7.99,
  // kids#47 Crunchy Butter Squishy Toy (same price, was dated 2026-11-21; amazon-r2): title: Crunchy Butter Squishy, Soft Squee; avail: Y
  "https://www.amazon.com/dp/B0H9ZZGK8W?tag=louisianahelpr-20": 9.98,
  // kids#48 JoyCat Christmas Paint with Water Books (same price, was dated 2026-11-21; amazon-r2): title: JoyCat Paint with Water Coloring B; avail: Y
  "https://www.amazon.com/dp/B0FG2Z88P7?tag=louisianahelpr-20": 9.99,
  // kids#65 Crocs Jibbitz Rainbow 5-Pack Shoe Charms (same price, was dated 2026-11-23; amazon-r2): title: Crocs Jibbitz 5-Pack Trendy Shoe C; avail: Y:ATC
  "https://www.amazon.com/dp/B0831R88S6?tag=louisianahelpr-20": 12,
  // kids#78 Crazy Aaron's Thinking Putty, Glam Jam (same price, was dated 2026-11-23; amazon-r2): title: Crazy Aaron 39 s - Glam Jam - 4; avail: Y:ATC
  "https://www.amazon.com/dp/B0HHL1768V?tag=louisianahelpr-20": 14.99,
  // kids#79 Rubik's Cube 3x3 Magnetic Speed Cube (same price, was dated 2026-11-23; amazon-r2): title: Rubik 39 s Cube 3x3 Magnetic Spee; avail: Y
  "https://www.amazon.com/dp/B0CSYGLWN5?tag=louisianahelpr-20": 14.99,
  // kids#91 Boon Pipes Bath Toy Set (same price, was dated 2026-11-23; amazon-r2): title: Boon Pipes Toddler Bath Toys - Bat; avail: Y
  "https://www.amazon.com/dp/B082PZND3V?tag=louisianahelpr-20": 16.99,
  // kids#93 Play-Doh Kitchen Creations Noodle Party (same price, was dated 2026-11-23; amazon-r2): title: Play-Doh Kitchen Creations Noodle; avail: Y:Only 1 left in stock
  "https://www.amazon.com/dp/B07ZYCKR15?tag=louisianahelpr-20": 17.99,
  // kids#94 Green Toys Dump Truck, Yellow and Red (same price, was dated 2026-11-23; amazon-r2): title: Green Toys Dump Truck in Yellow an; avail: Y
  "https://www.amazon.com/dp/B001Q3KU9Q?tag=louisianahelpr-20": 17.99,
  // kids#102 The Cajun Night Before Christmas, 50th Anniversary Edition (same price, was dated 2026-11-22; amazon-r2): title: Cajun Night Before Christmas 50th; avail: Y
  "https://www.amazon.com/dp/1455627143?tag=louisianahelpr-20": 19.8,
  // kids#104 Clovis Crawfish and His Friends, 60th Anniversary Edition (same price, was dated 2026-11-22; amazon-r2): title: Clovis Crawfish and His Friends Si; avail: Y
  "https://www.amazon.com/dp/1455625639?tag=louisianahelpr-20": 19.95,
  // kids#147 Video Walkie Talkies, 2 Pack (same price, was dated 2026-11-21; amazon-r2): title: Video Walkie Talkies for Kids, Han; avail: Y:ATC
  "https://www.amazon.com/dp/B0FXX575KP?tag=louisianahelpr-20": 24.69,
  // kids#151 Bleacher Creatures LSU Mike the Tiger 10" Plush (same price, was dated 2026-11-22; amazon-r2): title: Bleacher Creatures LSU Mike The Ti; avail: Y
  "https://www.amazon.com/dp/B08GVN1J37?tag=louisianahelpr-20": 24.99,
  // kids#161 JLab JBuddies Studio 2 Wireless Kids Headphones (same price, was dated 2026-11-21; amazon-r2): title: JLab, JBuddies Studio 2, Kids Head; avail: Y
  "https://www.amazon.com/dp/B0D3WSFX3L?tag=louisianahelpr-20": 26.56,
  // kids#215 Soccer Bot Indoor Soccer Game (same price, was dated 2026-11-21; amazon-r2): title: Soccer Bot - Ultimate Indoor Socce; avail: Y:ATC
  "https://www.amazon.com/dp/B0CJG3CV9P?tag=louisianahelpr-20": 59.99,
  // kids#249 American Girl Disney Frozen Elsa 18-inch Doll (same price, was dated 2026-11-22; amazon-r2): title: American Girl, Disney Frozen Elsa,; avail: Y:ATC
  "https://www.amazon.com/dp/B0GWKJG2XR?tag=louisianahelpr-20": 145,
  // kids#257 Nintendo Switch Lite (same price, was dated 2026-11-21; amazon-r2): title: Nintendo Switch Lite - Turquoise; avail: Y:ATC
  "https://www.amazon.com/dp/B07V4GCFP9?tag=louisianahelpr-20": 229,
  // kids#259 Segway Ninebot E2 Plus II Electric Scooter (same price, was dated 2026-11-21; amazon-r2): title: Segway Ninebot E2 Plus II Electric; avail: Y
  "https://www.amazon.com/dp/B0F62SVY89?tag=louisianahelpr-20": 271.68,
  // kids#262 Apple iPad 11-inch (A16, 128GB, Wi-Fi) (same price, was dated 2026-11-24; amazon-r2): title: Apple iPad 11-inch: A16 chip, 11-i; avail: Y:ATC
  "https://www.amazon.com/dp/B0DZ77D5HL?tag=louisianahelpr-20": 379,
  // kids#264 Nintendo Switch 2 (same price, was dated 2026-11-21; amazon-r2): title: Nintendo Switch 2 System; avail: Y
  "https://www.amazon.com/dp/B0F3GWXLTS?tag=louisianahelpr-20": 499,
  // kpop-demon-hunters#3 Crayola KPop Demon Hunters Colorable Fuzzy Stickers (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8298213 search card: $4.26 Sale
  "https://go.shopmy.us/p-110906789": 4.26,
  // kpop-demon-hunters#8 KPop Demon Hunters 5ct Multicolor Party Favor Bracelets (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19976119899; sold by Walmart
  "https://walmrt.us/4zESBKg": 4.62,
  // kpop-demon-hunters#13 KPop Demon Hunters Huntr/x Closed-Back Slippers (unisex) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48FVwaB": 5,
  // kpop-demon-hunters#14 For the Fans! KPop Demon Hunters Official Storybook (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VicGIi": 5,
  // kpop-demon-hunters#22 KPop Demon Hunters Mini Keychain Doll (1 character) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19572568462; sold by Walmart
  "https://walmrt.us/4AQz4rc": 6.48,
  // kpop-demon-hunters#23 KPop Demon Hunters Sparkle Bracelets, 4-Piece (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8261417 search card: $6.74 Sale
  "https://go.shopmy.us/p-110904715": 6.74,
  // kpop-demon-hunters#24 KPop Demon Hunters 1000 Sticker Collection (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8261421 search card: $6.74 Sale
  "https://go.shopmy.us/p-110907116": 6.74,
  // kpop-demon-hunters#39 KPop Demon Hunters Little Golden Book (Ultimate Fan Edition) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4j9Ubxp": 8.82,
  // kpop-demon-hunters#40 KPop Demon Hunters 4-inch Figure (styles vary) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19549458705; sold by Walmart
  "https://walmrt.us/4zLmiJQ": 8.99,
  // kpop-demon-hunters#43 KPop Demon Hunters 75+ Piece Fashion Sketch Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8261419 search card: $9.74 Sale
  "https://go.shopmy.us/p-110907346": 9.74,
  // kpop-demon-hunters#45 KPop Demon Hunters Women's Huntrix Tee (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20065924150; sold by Walmart
  "https://walmrt.us/4tgjLpa": 9.98,
  // kpop-demon-hunters#55 Furby Furblets KPop Demon Hunters Saja Boy Demon (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8405078 search card: $11.24 Sale
  "https://go.shopmy.us/p-110907204": 11.24,
  // kpop-demon-hunters#57 KPop Demon Hunters Official Sticker Book (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4eTGIZB": 11.76,
  // kpop-demon-hunters#58 KPop Demon Hunters: the Official Poster Book (Paperback) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18175202015; sold by Walmart
  "https://walmrt.us/4A5Q6BF": 11.76,
  // kpop-demon-hunters#64 KPop Demon Hunters DIY Bag Charm Kit (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8342416 search card: $12.74 Sale
  "https://go.shopmy.us/p-110904807": 12.74,
  // kpop-demon-hunters#68 Gui Gui x KPop Demon Hunters Mira Slime Kit (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19011558401; sold by Walmart
  "https://walmrt.us/4tlZe2E": 12.97,
  // kpop-demon-hunters#69 KPop Demon Hunters Girls Pajama Set, 2-Piece (6-12) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4kzYG78": 12.98,
  // kpop-demon-hunters#70 KPop Demon Hunters Girls Huntrix Jersey Tee (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19623311776; sold by Walmart
  "https://walmrt.us/4AaAPjc": 12.98,
  // kpop-demon-hunters#71 KPop Demon Hunters Derpy Tiger Plush Backpack, 12.5 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4fohxOU": 12.98,
  // kpop-demon-hunters#75 KPop Demon Hunters Kids Throw, Rise As One (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4j2Bk7q": 13.97,
  // kpop-demon-hunters#77 KPop Demon Hunters 1000+ Piece Ultimate Accessory Studio (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8342419 search card: $14.24 Sale
  "https://go.shopmy.us/p-110905537": 14.24,
  // kpop-demon-hunters#78 KPop Demon Hunters Expressions Panels Girls' Long Sleeve Tee (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8287155 search card: $14.39 Sale; $8.63 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110908269": 14.39,
  // kpop-demon-hunters#80 KPop Demon Hunters Soundtrack (Netflix Film) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20236758142; sold by Walmart
  "https://walmrt.us/4thXw2a": 14.97,
  // kpop-demon-hunters#83 Nerf KPop Demon Hunters Mira's Curved Moon Sword (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8340811 search card: $14.99 Sale
  "https://go.shopmy.us/p-110915646": 14.99,
  // kpop-demon-hunters#84 KPop Demon Hunters Kids' Derpy Beaded Bracelets, 2-Piece (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28944176
  "https://go.shopmy.us/p-110921505": 14.99,
  // kpop-demon-hunters#96 KPop Demon Hunters Derpy Pillow Buddy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4j9x7yX": 16.97,
  // kpop-demon-hunters#97 KPop Demon Hunters Girls Hoodie (6-12) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4ja5fee": 16.98,
  // kpop-demon-hunters#106 Cool Maker KPop Demon Hunters Heishi Bracelet Kit (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8281628 search card: $18.74 Sale
  "https://go.shopmy.us/p-110903409": 18.74,
  // kpop-demon-hunters#107 Cool Maker KPop Demon Hunters Shimmer Foil Tattoos Kit (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8281627 search card: $18.74 Sale
  "https://go.shopmy.us/p-110903693": 18.74,
  // kpop-demon-hunters#108 KPop Demon Hunters 100+ Piece Fashion Design Studio (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8342417 search card: $18.74 Sale
  "https://go.shopmy.us/p-110904639": 18.74,
  // kpop-demon-hunters#110 Monopoly KPop Demon Hunters (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8405077 search card: $18.74 Sale
  "https://go.shopmy.us/p-110901255": 18.74,
  // kpop-demon-hunters#112 KPop Demon Hunters Derpy Tiger Plush, 12 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tgGmBY": 19.98,
  // kpop-demon-hunters#113 4D Build KPop Demon Hunters Derpy Tiger Model Kit (same price, was dated 2026-11-24; other): JCPenney ppr5008731820 (id) SALE reg 25.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/6jprp7DGl8b": 19.99,
  // kpop-demon-hunters#119 KPop Demon Hunters For the Fans Girls' Fleece Sweatshirt (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8205303 search card: $20.99 Sale; $12.59 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110904925": 20.99,
  // kpop-demon-hunters#121 KPop Demon Hunters Bluetooth Karaoke Microphone (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8320687 search card: $22.49 Sale
  "https://go.shopmy.us/p-110901142": 22.49,
  // kpop-demon-hunters#123 Huntrix Trio Kids 3-Piece Twin Sheet Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18160008822; sold by Walmart
  "https://walmrt.us/3VJpBDi": 22.86,
  // kpop-demon-hunters#125 KPop Demon Hunters Heart Portraits Tee and Glitter Skirt Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8287154 search card: $23.99 Sale; $14.39 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110903792": 23.99,
  // kpop-demon-hunters#126 KPop Demon Hunters Ramyeon Panels Girls' Ruffle Dress (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8287153 search card: $23.99 Sale; $14.39 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110903891": 23.99,
  // kpop-demon-hunters#131 Squishmallows KPop Demon Hunters Derpy, 16 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tfZEHK": 24.97,
  // kpop-demon-hunters#134 KPop Demon Hunters Saja Boys Jinu Fashion Doll (Soda Pop look) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CnAw5U": 26.97,
  // kpop-demon-hunters#140 KPop Demon Hunters Gold-Tone Jewelry Advent Calendar, 12-Piece (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28943600
  "https://go.shopmy.us/p-110918596": 30,
  // kpop-demon-hunters#145 Bitzee KPop Demon Hunters Interactive Digital Pet (same price, was dated 2026-11-24; shopmyBC): Macy's ID 27144684
  "https://go.shopmy.us/p-110921018": 34.99,
  // kpop-demon-hunters#147 KPop Demon Hunters For the Fans Girls' Hoodie and Flare Pants Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8287150 search card: $35.99 Sale; $21.59 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110900595": 35.99,
  // kpop-demon-hunters#148 KPop Demon Hunters Ramyeon Panels Girls' Fleece Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8287152 search card: $35.99 Sale; $21.59 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110899604": 35.99,
  // kpop-demon-hunters#154 Yoto Player + KPop Demon Hunters Bundle (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4CjqW48": 116.22,
  // lego#15 LEGO Technic Mighty Machines (same price, was dated 2026-11-24; other): Kohl's prd-8386150 reg $4.99 (reg $4.99); 1/1 offers in stock
  "https://mavely.app.link/V4sOAbUzl8b": 4.99,
  // lego#24 LEGO Botanicals Sunflowers (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3XM9nd6": 8.99,
  // lego#29 LEGO Botanicals Daisies (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17091312501; sold by Walmart
  "https://walmrt.us/4AMMQew": 9.89,
  // lego#43 LEGO Harry Potter Hogwarts Castle: Sorting Hat Ceremony (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17062021510; sold by Walmart
  "https://walmrt.us/49eZjf8": 11.89,
  // lego#45 LEGO Star Wars Clone Shock Trooper Mech (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17058824840; sold by Walmart
  "https://walmrt.us/4ku8fV0": 11.99,
  // lego#46 LEGO Star Wars Grogu Key Light (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #8478362605; sold by 3rd-party seller
  "https://walmrt.us/3XpqT6P": 12.38,
  // lego#61 LEGO Minecraft The Warden Encounter (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14004565559; sold by Walmart
  "https://walmrt.us/4zGENyO": 15.95,
  // lego#77 LEGO Botanicals Happy Plants (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13987768177; sold by Walmart
  "https://walmrt.us/3X4olLj": 18.35,
  // lego#80 LEGO Star Wars Death Trooper & Night Trooper Battle Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13998907958; sold by Walmart
  "https://walmrt.us/4zJveiR": 18.39,
  // lego#85, marvel#152 LEGO Marvel Spider-Man vs. Sandman (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17095707291; sold by Walmart
  "https://walmrt.us/4fqPDBO": 19.95,
  // lego#88 LEGO DUPLO My First Number Train (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #242295350; sold by Walmart
  "https://walmrt.us/49dUpPz": 19.98,
  // lego#102 LEGO Speed Champions Porsche 911 GT3 RS Super Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13965221285; sold by Walmart
  "https://walmrt.us/4iW8KpG": 21.55,
  // lego#104 LEGO Speed Champions Dodge Challenger SRT Hellcat Sports Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13951851286; sold by Walmart
  "https://walmrt.us/4lbhCsP": 21.59,
  // lego#105 LEGO Speed Champions Bugatti Vision Gran Turismo Hyper Sports Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17116314856; sold by Walmart
  "https://walmrt.us/49k1k9S": 22.35,
  // lego#108 LEGO Speed Champions Time Machine from Back to the Future (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17096102439; sold by Walmart
  "https://walmrt.us/4zGOZYi": 22.39,
  // lego#111 LEGO Speed Champions Ferrari SF90 XX Stradale Sports Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17097718521; sold by Walmart
  "https://walmrt.us/4eYbYql": 22.98,
  // lego#114 LEGO Botanicals Mini Orchid (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #6780503071; sold by Walmart
  "https://walmrt.us/4zLFzKV": 23.95,
  // lego#115 LEGO Botanicals Petite Sunny Bouquet Flower Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #373459955; sold by Walmart
  "https://walmrt.us/3XLExRQ": 23.95,
  // lego#116 LEGO Editions Lionel Messi Soccer Highlights (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18110453401; sold by Walmart
  "https://walmrt.us/4zESvSU": 23.95,
  // lego#125 LEGO City F1 Pit Stop & Pit Crew with Ferrari Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #6775450912; sold by Walmart
  "https://walmrt.us/4kuSIEr": 23.99,
  // lego#129 LEGO Speed Champions The Fast and The Furious Toyota Supra MK4 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18646122160; sold by Walmart
  "https://walmrt.us/4A0XMoh": 23.99,
  // lego#139 LEGO Star Wars: The Skywalker Saga (Nintendo Switch) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #182278850; sold by Walmart
  "https://walmrt.us/3XpqUaT": 24.88,
  // lego#145 LEGO DC The Batman Batmobile (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17096552309; sold by Walmart
  "https://walmrt.us/48KSUZ4": 25.49,
  // lego#167, minecraft#185 LEGO Minecraft The Creeper (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13998807437; sold by Walmart
  "https://walmrt.us/4ePQewS": 31.95,
  // lego#171 Klutz LEGO Chain Reactions (same price, was dated 2026-11-24; other): JCPenney ppr5007241585 (id) ORIGINAL reg 32.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/GmjSpVRHl8b": 32.99,
  // lego#180 Klutz LEGO Gadgets (same price, was dated 2026-11-24; other): JCPenney ppr5007987199 (id) ORIGINAL reg 34.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/PMSXtPNHl8b": 34.99,
  // lego#181 Klutz LEGO Gear Bots (same price, was dated 2026-11-24; other): JCPenney ppr5008315682 (id) ORIGINAL reg 34.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/TVj9TBQHl8b": 34.99,
  // lego#185 LEGO Star Wars SMART Play: AT-ST Attack on Endor (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17097163698; sold by Walmart
  "https://walmrt.us/3XLEzsW": 34.99,
  // lego#208, marvel#249 LEGO Marvel Captain America vs. Thanos (same price, was dated 2026-11-24; other): Kohl's prd-7599253 reg $39.99 (reg $39.99); 1/1 offers in stock
  "https://mavely.app.link/9iWvDqpAl8b": 39.99,
  // lego#229 LEGO Disney Pixar Kevin & Dug (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17048223276; sold by Walmart
  "https://walmrt.us/4jamdcf": 47.95,
  // lego#230 LEGO Botanicals Pretty Pink Flower Bouquet (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #6774810032; sold by Walmart
  "https://walmrt.us/3VlszxF": 47.99,
  // lego#242 LEGO Technic Ford Bronco (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13981354492; sold by Walmart
  "https://walmrt.us/4AY48Wh": 51.99,
  // lego#243 LEGO Technic Ferrari FXX K (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13960273432; sold by Walmart
  "https://walmrt.us/4AWdguz": 51.99,
  // lego#245 LEGO Star Wars SMART Play Darth Vader's TIE Fighter (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17048173586; sold by Walmart
  "https://walmrt.us/4zMBw1h": 55.95,
  // lego#246 LEGO Botanicals Hibiscus Flower (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13986753909; sold by Walmart
  "https://walmrt.us/3VPIXqi": 55.95,
  // lego#254 LEGO Super Mario Game Boy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15108809186; sold by Walmart
  "https://walmrt.us/4A6sb5n": 59.95,
  // lego#258 LEGO Technic 1966 Ford GT40 MKII Race Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17058874692; sold by Walmart
  "https://walmrt.us/4eRYnRl": 59.99,
  // lego#259 LEGO Star Wars New Republic X-Wing Starfighter (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17503966161; sold by Walmart
  "https://walmrt.us/3XN5C7a": 60,
  // lego#264 LEGO Disney & Pixar Wall-E & EVE (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14678059222; sold by Walmart
  "https://walmrt.us/48EpD2c": 67.89,
  // lego#265 LEGO Star Wars: A New Hope Millennium Falcon 25th Anniversary (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #3474788564; sold by Walmart
  "https://walmrt.us/4j2JE8B": 67.99,
  // lego#276 LEGO Botanicals Woodland Mushrooms (same price, was dated 2026-11-24; other): Kohl's prd-8377715 reg $79.99 (reg $79.99); 1/1 offers in stock
  "https://mavely.app.link/Mc31r0rCl8b": 79.99,
  // lego#278 LEGO Star Wars R2-D2 Brick Built Droid Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #3182911327; sold by Walmart
  "https://walmrt.us/4ClAAmX": 79.99,
  // lego#285 LEGO Ideas Peanuts Snoopy's Doghouse (same price, was dated 2026-11-24; other): Kohl's prd-8386199 reg $89.99 (reg $89.99); 1/1 offers in stock
  "https://mavely.app.link/I0u7QBsCl8b": 89.99,
  // lego#292 LEGO Disney Princess Market Adventure (same price, was dated 2026-11-24; other): JCPenney ppr5008394088 (id) ORIGINAL reg 99.99; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/hgm7HnNHl8b": 99.99,
  // lego#297 LEGO NINJAGO The Dragon of Life (same price, was dated 2026-11-24; other): Kohl's prd-7811933 reg $109.99 (reg $109.99); 1/1 offers in stock
  "https://mavely.app.link/AycO5KuCl8b": 109.99,
  // lego#300 LEGO Jurassic World Dinosaur Fossils Triceratops (same price, was dated 2026-11-24; other): Kohl's prd-8386149 reg $109.99 (reg $109.99); 1/1 offers in stock
  "https://mavely.app.link/h0M4phvCl8b": 109.99,
  // lego#302 LEGO Technic 2 Fast 2 Furious Nissan Skyline GT-R (R34) Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13978102449; sold by Walmart
  "https://walmrt.us/3VMqvyT": 111.99,
  // lego#304 LEGO City Passenger Airplane (same price, was dated 2026-11-24; other): Kohl's prd-6472735 reg $119.99 (reg $119.99); 1/1 offers in stock
  "https://mavely.app.link/CXxZMwvCl8b": 119.99,
  // lego#310 LEGO City Dump Truck & Front End Loader (same price, was dated 2026-11-24; other): Kohl's prd-8386202 reg $129.99 (reg $129.99); 1/1 offers in stock
  "https://mavely.app.link/A88IkSwCl8b": 129.99,
  // lego#313 LEGO Harry Potter Hogwarts Castle and Grounds (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2627335972; sold by Walmart
  "https://walmrt.us/4ClNXDD": 136.99,
  // lego#314 LEGO Star Wars: The Mandalorian and Grogu The Razor Crest (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18331452251; sold by Walmart
  "https://walmrt.us/4ClUfD3": 139.99,
  // lego#320 LEGO Disney Winnie the Pooh (same price, was dated 2026-11-24; other): Kohl's prd-7945591 reg $149.99 (reg $149.99); 1/1 offers in stock
  "https://mavely.app.link/KV5bN2yCl8b": 149.99,
  // marvel#4 Spidey Boys' Tee (Orange) (same price, was dated 2026-11-24; other): JCPenney ppr5008724853 (id) CLEARANCE reg 15.0; atp=True; Unavailable for Pickup / Available for Shipping
  "https://mavely.app.link/cRXCAywGl8b": 3.99,
  // marvel#9 Spiderman Kid's Sunglasses and Wallet 2-Piece Set, Red and Blue (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5750022563; sold by Walmart
  "https://walmrt.us/4j3sUwA": 4.98,
  // marvel#15 Little Golden Book: The Amazing Spider-Man (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4Cmp9eA": 5.57,
  // marvel#16 The Lost Web-Shooter! (Marvel Spidey and His Amazing Friends) (Hardcover) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5432307620; sold by Walmart
  "https://walmrt.us/4jhGrRD": 5.58,
  // marvel#17 Spider-Man Toddler Boys Graphic Hockey Jersey with Long Sleeves (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19427874372; sold by Walmart
  "https://walmrt.us/4jAla6S": 5.83,
  // marvel#18 Marvel Doorables Spider-Man Collection Capsule (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18666508633; sold by Walmart
  "https://walmrt.us/4fUqvnd": 5.97,
  // marvel#20 Miles Morales Untangles a Web (book) (same price, was dated 2026-11-24; shopmyBC): Macy's ID 19876457
  "https://go.shopmy.us/p-110882406": 5.99,
  // marvel#26 Marvel The Avengers Jumping Beans Baby and Toddler Tee (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8018567 search card: $6.59 Clearance; $3.95 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110870985": 6.59,
  // marvel#32 Zak Designs Spidey and His Amazing Friends 16 oz Water Bottle (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tirEKR": 7.86,
  // marvel#33 Oral-B Kids Toothbrush, Battery Toothbrush featuring Marvel's Spiderman (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #1660304630; sold by Walmart
  "https://walmrt.us/48EjFhU": 7.97,
  // marvel#34 Spidey and His Amazing Friends Giant Matching Game (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tkZxL1": 7.97,
  // marvel#41 Spider-Man Titan Series 11.5 in Action Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3XLhhU1": 8.29,
  // marvel#42 Marvel Spider-Man Jolly Spidey Kids Decorative Pillow (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20061701875; sold by Walmart
  "https://walmrt.us/4ARwJMI": 8.57,
  // marvel#44 Marvel Spider-Man Flying Action Slime for Kids (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20147702845; sold by Walmart
  "https://walmrt.us/4CnwESC": 8.97,
  // marvel#47 Shakespeare Spider-Man Kids Tackle Play Box (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CtBIFd": 9.27,
  // marvel#48 Marvel Spider man LCD Watch with Side Flashlight (SPD4747WM) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #573522355; sold by Walmart
  "https://walmrt.us/4jcTDXE": 9.48,
  // marvel#49 Marvel Spider-Man Unisex Child Red and Blue LCD Watch, SPD4955WM (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #16093253284; sold by Walmart
  "https://walmrt.us/4BejMgr": 9.48,
  // marvel#50 Spider-Man 48pc Birthday Party Favor Kit for 8 Guests (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #423924876; sold by Walmart
  "https://walmrt.us/3UNyOu0": 9.72,
  // marvel#53 Spidey and His Amazing Friends Supersized Hulk Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4j0CQIC": 9.97,
  // marvel#55 Marvel Venom Perch'd 4-inch Shoulder Plush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17347308348; sold by Walmart
  "https://walmrt.us/4AbVcg2": 9.97,
  // marvel#56 Marvel Spider-Man Perch'd 4-inch Shoulder Plush Stuffed Animal (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17360057013; sold by Walmart
  "https://walmrt.us/4kAfxGK": 9.97,
  // marvel#57 Marvel Spidey and His Amazing Friends Spidey Supersized Action Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17299259307; sold by Walmart
  "https://walmrt.us/4zLKbRB": 9.97,
  // marvel#58 Marvel Spidey and His Amazing Friends Spidey-Rex Dinosaur Toy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #16811157298; sold by Walmart
  "https://walmrt.us/4jAlD98": 9.97,
  // marvel#60 Marvel Spidey and His Amazing Friends Symbie Supersized Action Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18620252625; sold by Walmart
  "https://walmrt.us/4jAlEKe": 9.97,
  // marvel#61 Marvel Avengers ActionVerse Captain America Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4kzJLJX": 9.97,
  // marvel#66 Marvel Action Spider-Man: Shock to the System (Book Five) (same price, was dated 2026-11-24; shopmyBC): Macy's ID 16528682
  "https://go.shopmy.us/p-110880837": 9.99,
  // marvel#73 Spider-Man Boys Christmas Pajama Set, 2-Piece (4-10) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4jc4S2C": 10.98,
  // marvel#79 SpiderMan Boys Ski Gloves, Red (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20233055181; sold by Walmart
  "https://walmrt.us/4CkJ2Tg": 11.98,
  // marvel#86 Avengers Boys Pajama Set, 2-Piece (4-12) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AQzeyQ": 12.98,
  // marvel#88 Team Spidey Copter with 3 in Spidey Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3Xpl1uk": 12.99,
  // marvel#89 Miles Morales: Stranger Tides (Graphic Novel) (same price, was dated 2026-11-24; shopmyBC): Macy's ID 16459905
  "https://go.shopmy.us/p-110877285": 12.99,
  // marvel#90 Miles Morales: Spider-Man by Jason Reynolds (same price, was dated 2026-11-24; shopmyBC): Macy's ID 16292780
  "https://go.shopmy.us/p-110880408": 12.99,
  // marvel#91 Spider-Man & Venom: Double Trouble (Graphic Novel) (same price, was dated 2026-11-24; shopmyBC): Macy's ID 16459815
  "https://go.shopmy.us/p-110880694": 12.99,
  // marvel#92 Snow Day for Groot! (book) (same price, was dated 2026-11-24; shopmyBC): Macy's ID 16223761
  "https://go.shopmy.us/p-110882657": 12.99,
  // marvel#94 5-Minute Spidey and His Amazing Friends Stories (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CgO96Z": 13.48,
  // marvel#96 Disney Junior Marvel Spidey and His Amazing Friends: Glow Spidey Glow! Book and 5-Sound (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5126716504; sold by Walmart
  "https://walmrt.us/3XpsN7t": 13.61,
  // marvel#97 Spider-Man Kids Bath and Beach Hooded Towel Wrap (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #486550387; sold by Walmart
  "https://walmrt.us/4zHP3Hm": 13.84,
  // marvel#98 Spider-Man Kids Throw Blanket, 46 x 60 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48zvBRZ": 13.97,
  // marvel#99 Spidey & His Amazing Friends Kids Throw, 46 x 60 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #1102598101; sold by Walmart
  "https://walmrt.us/48B3ORd": 13.97,
  // marvel#101 Spider-Man Baby Boy Washed Fleece Crewneck Sweatshirt and Sweatpants Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19315462523; sold by Walmart
  "https://walmrt.us/4jcUWG6": 13.98,
  // marvel#102 Spider-Man Boys Character Underwear Athletic Boxer Briefs, 5 Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #13324059818; sold by Walmart
  "https://walmrt.us/4zDLJNr": 13.98,
  // marvel#105 Marvel Spiderman Extended Range Walkie Talkies (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5282805275; sold by Walmart
  "https://walmrt.us/4Cot5eX": 14.88,
  // marvel#106 VTech Spidey and His Amazing Friends Spidey Learning Watch Baby and Toddler Toys (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #940192408; sold by Walmart
  "https://walmrt.us/3V7OKax": 14.94,
  // marvel#108 Disney Slinky Flips Spiderman (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5708530911; sold by Walmart
  "https://walmrt.us/4jByhDR": 14.97,
  // marvel#110 Spiderman Kids Squishy Decorative Pillow with Santa Hat (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20047816786; sold by Walmart
  "https://walmrt.us/4ASAWj9": 14.97,
  // marvel#111 Spider-Man 4-in-1 Imagine Ink Activity Kit (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20034020711; sold by Walmart
  "https://walmrt.us/3XpsQjF": 14.97,
  // marvel#112 Spider-Man Toddler & Little Boys Moc Slippers (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VLueN9": 14.98,
  // marvel#113 Jada Toys Marvel Spider-Man Buggy RC Car (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5197946138; sold by Walmart
  "https://walmrt.us/48zCHpD": 14.99,
  // marvel#121 Spider-Man Travel Coloring and Activity Set (same price, was dated 2026-11-24; shopmyBC): Macy's ID 15843588
  "https://go.shopmy.us/p-110877236": 15,
  // marvel#124 Marvel Spidey Let's Swing 2-Piece Toddler Fitted Sheet Set, Blue/Red (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5332753295; sold by Walmart
  "https://walmrt.us/4AQAhyK": 15.86,
  // marvel#133 Spider-Man Kids Bedding Plush Cuddle and Decorative Pillow Buddy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #121351352; sold by Walmart
  "https://walmrt.us/48B3P7J": 16.88,
  // marvel#135 Spider-Man Kids Moc Slippers (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19631217694; sold by Walmart
  "https://walmrt.us/4AWetSD": 16.98,
  // marvel#136 Spidey and His Amazing Friends Magnetic Play Set (Hardcover) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19693356507; sold by Walmart
  "https://walmrt.us/4jAlGBQ": 16.99,
  // marvel#138 Marvel Spidey and His Amazing Friends Extended Range Walkie Talkies (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #434474554; sold by Walmart
  "https://walmrt.us/4tiv7Jr": 17.88,
  // marvel#139 Marvel Spider-Man Boys 17" Backpack, Black (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17365912856; sold by Walmart
  "https://walmrt.us/4kBsekD": 17.98,
  // marvel#141 Spider-Man Backpack, Lunch Bag, Pencil Case and Key Chain Set (same price, was dated 2026-11-24; shopmyBC): Macy's ID 26521211
  "https://go.shopmy.us/p-110879587": 18.33,
  // marvel#142 Marvel Spider-Man Spidey Eyes Bell Bike Helmet (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #977614058; sold by Walmart
  "https://walmrt.us/4AMOfSk": 18.35,
  // marvel#153 Spider-Man Super Web Slinger (water or web) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4lasaIH": 19.97,
  // marvel#154 Hulk Gamma Smash Fists (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48DxD3u": 19.97,
  // marvel#155 VTech Spidey Learn & Go (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4iVk8lG": 19.97,
  // marvel#156 Marvel Spidey and His Amazing Friends Squad Racers (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #341334196; sold by Walmart
  "https://walmrt.us/3VMrIGr": 19.97,
  // marvel#158 eKids Marvel Spidey and His Amazing Friends Webster Toddler Toy with Educational Games (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18195408104; sold by Walmart
  "https://walmrt.us/4j6Z2Q8": 19.97,
  // marvel#165 Marvel Avengers VenomVersus Titan Hero Series Venomized Captain America & Venomized Hulk (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15848465401; sold by Walmart
  "https://walmrt.us/4lbVj6k": 20,
  // marvel#166 Venom Kids' Graphic Tee (Black) (same price, was dated 2026-11-24; other): JCPenney ppr5008176990 (id) ORIGINAL reg 20.0; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/6ZN6aizGl8b": 20,
  // marvel#171 Marvel Legends Kaine 6-Inch Action Figure (same price, was dated 2026-11-24; other): JCPenney ppm6100174509 (id) ORIGINAL reg 21.41; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/LEUCgCvGl8b": 21.41,
  // marvel#176 Marvel Boys' Comic Vintage Long Sleeve Tee (8-20) (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7902056 search card: $21.99 Reg; $13.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110870248": 21.99,
  // marvel#177 Marvel Heroes vs Villains Boys' Graphic Tee (8-20) (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7493323 search card: $21.99 Reg; $13.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110870661": 21.99,
  // marvel#178 Marvel Spider-Man Bike Helmet, Child, 5+ (50-54cm) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #36250757; sold by Walmart
  "https://walmrt.us/4zDLGkJ": 22.29,
  // marvel#183 eKids Spider-Man Volume-Limiting Wired Headphones (same price, was dated 2026-11-24; shopmyBC): Macy's ID 25277002
  "https://go.shopmy.us/p-110880477": 22.99,
  // marvel#184 eKids Spider-Man Padded On-Ear Headphones (same price, was dated 2026-11-24; shopmyBC): Macy's ID 25276921
  "https://go.shopmy.us/p-110882308": 22.99,
  // marvel#189 Iron Man Kids' Graphic Tee (Red) (same price, was dated 2026-11-24; other): JCPenney ppr5007927058 (id) ORIGINAL reg 24.0; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/RbNe0aAGl8b": 24,
  // marvel#193 Spider-Man Hooded Silk Touch Throw (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4l8TdEn": 24.83,
  // marvel#201 Miles Morales Big Boys' Spider-Man Graphic Tee, 2-Pack (same price, was dated 2026-11-24; shopmyBC): Macy's ID 29021456; some sizes out of stock
  "https://go.shopmy.us/p-110876400": 24.99,
  // marvel#202 Spider-Man Night Light and Speaker (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28920273
  "https://go.shopmy.us/p-110881049": 24.99,
  // marvel#203 Marvel Spider-Man Tufted Wall Décor for Kids Room, 16" x 20" (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17423973183; sold by Walmart
  "https://walmrt.us/4jeeHNK": 25.04,
  // marvel#204 Disney Jr. Series Marvels Iron Man and His Awesome Friends Giant-Sized Armor Iron Jet (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18588012301; sold by Walmart
  "https://walmrt.us/3WUoEIF": 25.49,
  // marvel#205 The Elf on the Shelf Marvel Spider-Man Elf Saves the Day Sleep Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20080260120; sold by Walmart
  "https://walmrt.us/4ARwHV6": 25.95,
  // marvel#206 eKids Spidey and His Amazing Friends Digital Camera (same price, was dated 2026-11-24; shopmyBC): Macy's ID 25049935
  "https://go.shopmy.us/p-110880530": 25.99,
  // marvel#208 Marvel Spidey and his Amazing Friends Fantastic Pals Pack Action Figures (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18612106255; sold by Walmart
  "https://walmrt.us/4jeeH0c": 27.97,
  // marvel#217 Spidey Dance N' Rescue 10 in Interactive Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VR5aEt": 29.97,
  // marvel#224 Spider-Man Kids' Fleece-Lined Quilted Jacket (same price, was dated 2026-11-24; other): JCPenney ppr5008723909 (id) SALE reg 60.0; atp=True; FREE Same Day Pickup / Available for Shipping
  "https://mavely.app.link/pX2rISwGl8b": 30,
  // marvel#226 Spider-Man Kids' 38mm LCD Watch and Flashlight Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8366199 search card: $30.00 Reg; $18.00 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110872485": 30,
  // marvel#228 Spider-Man Techno City Reversible Comforter + Pillowcase, Twin/Full (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CnBak3": 31.92,
  // marvel#229 Spidey Amazing Friends Kids 2-Piece Twin/Full Reversible Comforter Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #1527634680; sold by Walmart
  "https://walmrt.us/4jhGsFb": 31.92,
  // marvel#238 Marvel's Spider-Man: Miles Morales (PlayStation 5) (same price, was dated 2026-11-24; shopmyBC): Macy's ID 22178422
  "https://go.shopmy.us/p-110877452": 34.99,
  // marvel#239 Spider-Man 3-Piece Neck Pillow Set (same price, was dated 2026-11-24; shopmyBC): Macy's ID 27123134
  "https://go.shopmy.us/p-110880762": 34.99,
  // marvel#245 Marvel Spiderman Compressed Foam Bean Bag Chair for Kids, Red (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5321177195; sold by Walmart
  "https://walmrt.us/4kBsct1": 39.84,
  // marvel#246 Marvel Spidey and his Amazing Friends Web-City Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19386370657; sold by Walmart
  "https://walmrt.us/4zIcekC": 39.97,
  // marvel#247 Huffy Marvel Spidey & His Amazing Friends Light-Up Toddler Scooter (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2536105623; sold by Walmart
  "https://walmrt.us/4jcSUWz": 39.97,
  // marvel#248 Marvel Spidey and his Amazing Friends Rescue-Webs Firetruck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18587850936; sold by Walmart
  "https://walmrt.us/4jih0zh": 39.98,
  // marvel#251 Marvel Group Girls' Fleece Sweatshirt (7-16) (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7786811 search card: $39.99 Reg; $23.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110871193": 39.99,
  // marvel#254 Spider-Man Electronic Pinball Game with LCD Screen (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28940035
  "https://go.shopmy.us/p-110879422": 39.99,
  // marvel#255 Huffy Spider-Man/Spidey and His Amazing Friends Light-Up Toddler Scooter (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20510651462; sold by 3rd-party seller
  "https://walmrt.us/4j9FP0a": 39.99,
  // marvel#256 Milk Snob Spider-Man Sketch 5-in-1 Cover (same price, was dated 2026-11-24; shopmyBC): Macy's ID 22816489
  "https://go.shopmy.us/p-110882358": 40.99,
  // marvel#258 Marvel Spidey and his Amazing Friends Rescue-Webs Web-Quarters Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18549272707; sold by Walmart
  "https://walmrt.us/4CFpxFt": 44.97,
  // marvel#259 Oral-B iO Kids Limited Rechargeable Electric Powered Toothbrush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18629924825; sold by Walmart
  "https://walmrt.us/4jcUWWC": 44.97,
  // marvel#260 Marvel Spiderman Blue 5-Piece Kids Reversible Twin Bedding Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #3411856705; sold by Walmart
  "https://walmrt.us/3XLG0rk": 44.98,
  // marvel#261 Huffy Spider-Man Inline Scooter (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20561802374; sold by 3rd-party seller
  "https://walmrt.us/4tkvQtH": 44.99,
  // marvel#265 LEGO Marvel Hulkbuster vs. The Hulk (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tCIfJL": 49.97,
  // marvel#266 Marvel Avengers Kids' Interactive Smart Watch (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-3864090 search card: $49.99 Reg; $29.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110870125": 49.99,
  // marvel#267 Spidey and His Amazing Friends Bilingual Learning Game Console (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28670925
  "https://go.shopmy.us/p-110876513": 49.99,
  // marvel#268 Marvel's Spider-Man 2 (PlayStation 5) (same price, was dated 2026-11-24; shopmyBC): Macy's ID 19805773
  "https://go.shopmy.us/p-110877895": 49.99,
  // marvel#272 Spiderman ATV, 6V Battery Powered Ride on (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5378209969; sold by Walmart
  "https://walmrt.us/4j4rP9a": 58,
  // marvel#274 Disney Marvel Spidey and his Amazing Friends Oversized Rug, 54"x78" (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #3134323355; sold by Walmart
  "https://walmrt.us/4jAlzpU": 64.99,
  // marvel#276 Marvel Spiderman Kids' Smooshie Bean Bag Chair (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5084822751; sold by Walmart
  "https://walmrt.us/48zOBzM": 69.88,
  // marvel#277 Huffy 6V Spidey and His Amazing Friends/Spider-Man Ride-On Quad (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20534721684; sold by 3rd-party seller
  "https://walmrt.us/4eQkXKe": 71.99,
  // marvel#282 Huffy 12" Marvel Spider-Man Kids' Bike, Fits Riders 37" (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #125031062; sold by Walmart
  "https://walmrt.us/4ANep7p": 88,
  // marvel#290 Ray-Ban Jr Kids' Spider-Man Sunglasses (same price, was dated 2026-11-24; shopmyBC): Macy's ID 28351957
  "https://go.shopmy.us/p-110882500": 108,
  // marvel#293 Marvel Spider-Man Plastic Indoor/Outdoor Playhouse with Easy Assembly by Delta Children (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2271352006; sold by Walmart
  "https://walmrt.us/4tASiPv": 148,
  // marvel#294 Huffy 12V Spidey and His Amazing Friends Ride-On Car with Remote Control (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19612551439; sold by 3rd-party seller
  "https://walmrt.us/3WN1G6h": 189.99,
  // melissa-and-doug#0 Melissa & Doug Puffy Stickers, Princesses (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #312418349; sold by Walmart
  "https://walmrt.us/4ClNwct": 5.24,
  // melissa-and-doug#5 Melissa & Doug Ms. Rachel Water WOW! Color-Reveal Pad (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17442353317; sold by Walmart
  "https://walmrt.us/4AQyrhk": 7.97,
  // melissa-and-doug#14 Melissa & Doug Lace and Trace Activity Set: Pets (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19505012; sold by Walmart
  "https://walmrt.us/4AaAZai": 9.79,
  // melissa-and-doug#15 Melissa & Doug Cheery Lane Cheeries Wooden Figures (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18849721985; sold by Walmart
  "https://walmrt.us/3V9fdEH": 9.97,
  // melissa-and-doug#16 Melissa & Doug Cheery Lane Vehicle and Girl Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19494312626; sold by Walmart
  "https://walmrt.us/4zDK9et": 9.97,
  // melissa-and-doug#18 Melissa & Doug Wow! Sticker 24-Page Activity Pad (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #3336579085; sold by Walmart
  "https://walmrt.us/4l9bMs2": 9.97,
  // melissa-and-doug#21 Melissa & Doug Farm Wooden Chunky Puzzle (8 Pcs) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #24576179; sold by Walmart
  "https://walmrt.us/3WYJGWE": 9.99,
  // melissa-and-doug#27 Melissa & Doug Deluxe Wood Lacing Sneaker (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19505009; sold by Walmart
  "https://walmrt.us/4fp8cq4": 10.99,
  // melissa-and-doug#28 Melissa & Doug Play to Go Cake & Cookies Set (same price, was dated 2026-11-24; other): JCPenney ppr5008499236 (id) ORIGINAL reg 10.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/ATblaALHl8b": 10.99,
  // melissa-and-doug#29 Melissa & Doug Strawberry Take-Along Baby Toy (same price, was dated 2026-11-24; other): JCPenney ppr5008499226 (id) ORIGINAL reg 10.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/qQZrjQHHl8b": 10.99,
  // melissa-and-doug#30 Melissa & Doug Rollables Safari Friends (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #921925983; sold by Walmart
  "https://walmrt.us/4j6XgOU": 11.17,
  // melissa-and-doug#34 Melissa & Doug Wash and Dry Dish Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #50372684; sold by Walmart
  "https://walmrt.us/3WUnDQR": 11.77,
  // melissa-and-doug#39 Melissa & Doug Safari Wooden Chunky Puzzle (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #24576177; sold by Walmart
  "https://walmrt.us/4tgjWAQ": 11.97,
  // melissa-and-doug#42 Melissa & Doug Wooden Surprise Gift Box Infant Toy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #256796197; sold by Walmart
  "https://walmrt.us/4j1OC5D": 12,
  // melissa-and-doug#45 Melissa & Doug Deluxe Wooden Magnetic Responsibility Chart (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #33359769; sold by Walmart
  "https://walmrt.us/4kAroom": 12.51,
  // melissa-and-doug#51 Melissa & Doug Vehicles Wooden Chunky Puzzle (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #24576183; sold by Walmart
  "https://walmrt.us/4eRYAUD": 12.99,
  // melissa-and-doug#53 Melissa & Doug See-Inside Alphabet Peg Puzzle (same price, was dated 2026-11-24; other): JCPenney ppr5007127975 (id) ORIGINAL reg 12.99; atp=True; Unavailable for Pickup / Available for Shipping
  "https://mavely.app.link/MR2Tf7EHl8b": 12.99,
  // melissa-and-doug#55 Melissa & Doug Self-Correcting Wooden Number Puzzles (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #24870734; sold by Walmart
  "https://walmrt.us/3X7C3Nu": 13.29,
  // melissa-and-doug#66 Melissa & Doug 5-Piece Favorite Condiments Play Food Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #533982873; sold by Walmart
  "https://walmrt.us/4jcSteK": 14.69,
  // melissa-and-doug#68 Melissa & Doug Race Around the World Tracks Floor Puzzle (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2878128346; sold by Walmart
  "https://walmrt.us/4l8WEeb": 14.97,
  // melissa-and-doug#72 Melissa & Doug Rollables Farm Friends (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #670266055; sold by Walmart
  "https://walmrt.us/4titZ8F": 14.99,
  // melissa-and-doug#74 Melissa & Doug Tacos & Tortillas (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19459365578; sold by Walmart
  "https://walmrt.us/4jhFoRH": 15,
  // melissa-and-doug#80 Melissa & Doug Take-Along Tool Kit Wooden Construction Toy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #26676605; sold by Walmart
  "https://walmrt.us/4tmlUjk": 15.69,
  // melissa-and-doug#82 Melissa & Doug Poke-a-Dot Alphabet Learning Cards (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #709671544; sold by Walmart
  "https://walmrt.us/4jifVaH": 15.85,
  // melissa-and-doug#84 Melissa & Doug Flip Fish Soft Baby Toy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #50368037; sold by Walmart
  "https://walmrt.us/4tj7FLW": 15.97,
  // melissa-and-doug#85 Melissa & Doug Puzzle Storage Rack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #25276649; sold by Walmart
  "https://walmrt.us/4lbhLMT": 15.99,
  // melissa-and-doug#86 Melissa & Doug First Shapes Wooden Jumbo Peg Puzzle (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #39353017; sold by Walmart
  "https://walmrt.us/4lbhNEv": 15.99,
  // melissa-and-doug#87 Melissa & Doug Ocean Tummy Time Triangle (same price, was dated 2026-11-24; other): JCPenney ppr5008499228 (id) ORIGINAL reg 15.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/XfaSe1FHl8b": 15.99,
  // melissa-and-doug#92 Melissa & Doug Fresh Mart Grocery Store Companion Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #319059475; sold by Walmart
  "https://walmrt.us/3V7n3Pa": 16.73,
  // melissa-and-doug#94 Melissa & Doug Underwater 48-pc Jumbo Floor Puzzle (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19563814587; sold by Walmart
  "https://walmrt.us/4lbhPMD": 16.99,
  // melissa-and-doug#95 Melissa & Doug Latches Wooden Activity Board (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #39356258; sold by Walmart
  "https://walmrt.us/4AWXAau": 16.99,
  // melissa-and-doug#101 Melissa & Doug Grill and Serve BBQ Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #50382745; sold by Walmart
  "https://walmrt.us/4zLmp8e": 17.49,
  // melissa-and-doug#105 Melissa & Doug Extra-Thick Cardboard Building Blocks, 24 Blocks (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19505363; sold by Walmart
  "https://walmrt.us/4ClBgZp": 17.49,
  // melissa-and-doug#109 Melissa & Doug Deluxe Pound-A-Peg (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #33359755; sold by Walmart
  "https://walmrt.us/4jaYPgd": 17.99,
  // melissa-and-doug#110 Melissa & Doug Wooden Triple-Layer Party Cake Play Food Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #44394700; sold by Walmart
  "https://walmrt.us/3VJpLuo": 18.19,
  // melissa-and-doug#112 Melissa & Doug Rollables Treehouse Twirl (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #575856535; sold by Walmart
  "https://walmrt.us/4kuSSvx": 18.59,
  // melissa-and-doug#113 Melissa & Doug K's Kids 2 Pull-Back Vehicles Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15086265234; sold by Walmart
  "https://walmrt.us/3Va4hq8": 18.88,
  // melissa-and-doug#118 Melissa & Doug Match and Roll Wooden Shape Sorter (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #50382491; sold by Walmart
  "https://walmrt.us/4tj8KU0": 18.89,
  // melissa-and-doug#123 Melissa & Doug Ms. Rachel What to Wear Felt Activity Board (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #16507752566; sold by Walmart
  "https://walmrt.us/4jaZDBL": 18.89,
  // melissa-and-doug#127 Melissa & Doug Mickey Mouse & Friends Vehicles Sound Puzzle (same price, was dated 2026-11-24; other): JCPenney ppr5008308243 (id) ORIGINAL reg 18.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/7huBpeJHl8b": 18.99,
  // melissa-and-doug#129 Melissa & Doug 11-Piece Brew and Serve Wooden Coffee Maker Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #50388302; sold by Walmart
  "https://walmrt.us/4lc2Y4E": 19.59,
  // melissa-and-doug#133 Melissa & Doug Gingerbread Holiday Letters Play Set Reusable Craft Kit (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20057700058; sold by Walmart
  "https://walmrt.us/4tgjT88": 19.96,
  // melissa-and-doug#134 Melissa & Doug Cheery Lane Vehicles Set with 3 Figures (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18849821752; sold by Walmart
  "https://walmrt.us/3Xv79Pf": 19.97,
  // melissa-and-doug#135 Melissa & Doug Simmer & Stir Stovetop Play Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14613320159; sold by Walmart
  "https://walmrt.us/4tkgbuo": 19.97,
  // melissa-and-doug#136 Melissa & Doug Classic Wooden Stacking Train (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #33359757; sold by Walmart
  "https://walmrt.us/4j1Oq6o": 19.97,
  // melissa-and-doug#137 Melissa & Doug Pretend-to-Spend Toy Wallet (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #982784582; sold by Walmart
  "https://walmrt.us/4thXHum": 19.99,
  // melissa-and-doug#142 Melissa & Doug 11-Inch Baby Panda Plush Stuffed Animal (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #855053282; sold by 3rd-party seller
  "https://walmrt.us/3WQ72O7": 20.24,
  // melissa-and-doug#153 Melissa & Doug Deluxe Wooden Stamp Set: Animals (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #569123148; sold by Walmart
  "https://walmrt.us/4tlYw5u": 21.99,
  // melissa-and-doug#163 Melissa & Doug Feeding and Grooming Pet Care Play Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #727224444; sold by Walmart
  "https://walmrt.us/3WUnFbr": 22.49,
  // melissa-and-doug#173 Melissa & Doug Take-Along Wooden Doorbell Dollhouse (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #24884644; sold by Walmart
  "https://walmrt.us/4j4q8IQ": 23.49,
  // melissa-and-doug#177 Melissa & Doug Super Smile Dentist Kit (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #238447840; sold by Walmart
  "https://walmrt.us/48GP7fj": 23.97,
  // melissa-and-doug#179 Melissa & Doug 17-Piece Wooden Take-Along Tabletop Railroad and Trains (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #386514984; sold by Walmart
  "https://walmrt.us/4j1OnYg": 24.49,
  // melissa-and-doug#184 Melissa & Doug 100 Wood Blocks (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #24621006; sold by Walmart
  "https://walmrt.us/4tDxcjv": 24.97,
  // melissa-and-doug#185 Melissa & Doug Fill and Roll Grocery Basket Play Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #941789837; sold by Walmart
  "https://walmrt.us/4A2bxUl": 24.99,
  // melissa-and-doug#187 Melissa & Doug Match & Push Spinning Tops (same price, was dated 2026-11-24; other): JCPenney ppr5008499234 (id) ORIGINAL reg 24.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/2KY8H2LHl8b": 24.99,
  // melissa-and-doug#188 Melissa & Doug Classic Toy Bead Maze (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #50370671; sold by Walmart
  "https://walmrt.us/4fRfjYt": 25,
  // melissa-and-doug#189 Melissa & Doug Disney Take-Along Safari Adventure Play Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17785052320; sold by Walmart
  "https://walmrt.us/4A5sMnz": 25,
  // melissa-and-doug#190 Melissa & Doug Top & Bake Wooden Pizza Counter Play Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #453094338; sold by Walmart
  "https://walmrt.us/4zHNTvu": 25.1,
  // melissa-and-doug#198 Melissa & Doug Wooden Beauty Salon Play Set with Vanity (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #991079067; sold by Walmart
  "https://walmrt.us/4kAobVS": 26.73,
  // melissa-and-doug#199 Melissa & Doug Dinosaur Party Play Set (same price, was dated 2026-11-24; other): JCPenney ppr5007122928 (id) ORIGINAL reg 26.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/OpLVeyFHl8b": 26.99,
  // melissa-and-doug#201 Melissa & Doug Dust! Sweep! Mop! Cleaning Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #50378796; sold by Walmart
  "https://walmrt.us/4zHNTeY": 27.97,
  // melissa-and-doug#202 Melissa & Doug Bead Sequencing Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #33664060; sold by Walmart
  "https://walmrt.us/4fTrW5k": 27.99,
  // melissa-and-doug#203 Melissa & Doug Sushi Slicing Wooden Play Food Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17387199; sold by Walmart
  "https://walmrt.us/4eWInO0": 27.99,
  // melissa-and-doug#215 Melissa & Doug GO Tots Wooden Barnyard Tumble (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #536929836; sold by Walmart
  "https://walmrt.us/4A971nd": 29.83,
  // melissa-and-doug#218 Melissa & Doug Pediatric Nurse Costume Role Play Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #50378777; sold by Walmart
  "https://walmrt.us/4AWdt0P": 29.99,
  // melissa-and-doug#224 Melissa & Doug Wooden Trailer & Excavator (same price, was dated 2026-11-24; other): JCPenney ppr5007122097 (id) ORIGINAL reg 30.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/gfDFSaKHl8b": 30.99,
  // melissa-and-doug#225 Melissa & Doug K's Kids Fish & Count Game (same price, was dated 2026-11-24; other): JCPenney ppr5008299133 (id) ORIGINAL reg 30.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/P8AlOGJHl8b": 30.99,
  // melissa-and-doug#228 Melissa & Doug Rollables Wooden Ocean Slide (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #373006521; sold by Walmart
  "https://walmrt.us/4AM2pTI": 31.49,
  // melissa-and-doug#229 Melissa & Doug PAW Patrol Pup Pack Backpack Role Play Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #451980136; sold by Walmart
  "https://walmrt.us/4jz0E6y": 31.84,
  // melissa-and-doug#236 Melissa & Doug Lemonade Pretend Play Food and Drink Toy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2783585685; sold by Walmart
  "https://walmrt.us/3VftzU0": 34.95,
  // melissa-and-doug#239 Melissa & Doug Chomp and Clack Alligator Push Toy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #29760346; sold by Walmart
  "https://walmrt.us/4iYKROh": 37.49,
  // melissa-and-doug#246 Melissa & Doug Deluxe Sparkle & Shine Cleaning Play Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #369468828; sold by Walmart
  "https://walmrt.us/3VMqFX1": 39.49,
  // melissa-and-doug#247 Melissa & Doug Vroom & Zoom Interactive Wooden Dashboard (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #229921635; sold by Walmart
  "https://walmrt.us/4eYHhBf": 40.79,
  // melissa-and-doug#249 Melissa & Doug PAW Patrol See & Spell Pup Pad (same price, was dated 2026-11-24; other): JCPenney ppr5008499270 (id) ORIGINAL reg 41.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/qy5UNkIHl8b": 41.99,
  // melissa-and-doug#250 Melissa & Doug Wooden Slice & Stack Sandwich Counter (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #666910623; sold by Walmart
  "https://walmrt.us/4APZ0Dt": 41.99,
  // melissa-and-doug#256 Melissa & Doug x Van Leeuwen Wooden Ice Cream Counter (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20871708099; sold by 3rd-party seller
  "https://walmrt.us/4tmlTvM": 45.49,
  // melissa-and-doug#260 Melissa & Doug Hop & Count Hopscotch Rug (same price, was dated 2026-11-24; other): JCPenney ppr5008299165 (id) ORIGINAL reg 48.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/Ymyy14KHl8b": 48.99,
  // melissa-and-doug#275 Melissa & Doug Jet Pilot Interactive Dashboard Wooden Toy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2863391708; sold by Walmart
  "https://walmrt.us/4l9bNfA": 78.64,
  // melissa-and-doug#277 Melissa & Doug Sort, Stock, Select Wooden Vending Machine (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-6887094 search card: $85.99 price
  "https://go.shopmy.us/p-110717653": 85.99,
  // melissa-and-doug#280 Melissa & Doug Modern Wooden Multi-Level Dollhouse (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #589214256; sold by Walmart
  "https://walmrt.us/4fUpwDx": 97.99,
  // melissa-and-doug#287 Melissa & Doug Giant Striped Zebra (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #24930826; sold by Walmart
  "https://walmrt.us/4eUxWKT": 131.99,
  // melissa-and-doug#291 Melissa & Doug Chef's Wooden Play Kitchen (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #50372660; sold by Walmart
  "https://walmrt.us/4j1wkBw": 139.99,
  // melissa-and-doug#292 Melissa & Doug Fresh Mart Grocery Store (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #967186423; sold by Walmart
  "https://walmrt.us/4thFwoR": 147.49,
  // melissa-and-doug#293 Melissa & Doug Wooden Get Well Doctor Activity Center (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #278872921; sold by Walmart
  "https://walmrt.us/4fp8b5u": 160.99,
  // melissa-and-doug#295 Melissa & Doug Animal Care Veterinarian and Groomer Activity Center (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #950252368; sold by Walmart
  "https://walmrt.us/4lh8Md4": 181.99,
  // minecraft#10 Colgate Minecraft Kids Toothbrush (same price, was dated 2026-11-24; amazon-r2): title: Colgate Kids Battery Powered Minec; avail: Y
  "https://www.amazon.com/dp/B0CFFZ389Y?tag=louisianahelpr-20": 5.42,
  // minecraft#18 Minecraft Boys' Pixel Creeper Tee (Black) (same price, was dated 2026-11-24; other): JCPenney ppr5008410935 (id) CLEARANCE reg 16.0; atp=True; Unavailable for Pickup / Available for Shipping
  "https://mavely.app.link/SfM8MppHl8b": 6.99,
  // minecraft#20 Minecraft Official Survival Sticker Book (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #644858005; sold by Walmart
  "https://walmrt.us/3URGr2B": 7.33,
  // minecraft#23 Ravensburger Minecraft Explorers Card Game (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5478609230; sold by Walmart
  "https://walmrt.us/4tk2jjP": 7.88,
  // minecraft#36 Minecraft "TNT CREEPER" Unisex Child LCD Watch (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #833903375; sold by Walmart
  "https://walmrt.us/4ANde7Z": 9.48,
  // minecraft#38 Minecraft Pig Plush, 8 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #192378118; sold by Walmart
  "https://walmrt.us/4jAj8n9": 9.97,
  // minecraft#42 Minecraft Kid's Green Sunglasses and Wallet Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5571880222; sold by Walmart
  "https://walmrt.us/4CrzB4M": 9.97,
  // minecraft#59 Minecraft Netherite Sword Role-Play Toy (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #314610390; sold by Walmart
  "https://walmrt.us/4CiSV45": 10.97,
  // minecraft#60 Minecraft Boys Knit Beanie and Gloves Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19630100064; sold by Walmart
  "https://walmrt.us/4zDK0Yt": 10.98,
  // minecraft#65 Minecraft Boys 3-Piece Creeper Pants Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5494113389; sold by 3rd-party seller
  "https://walmrt.us/4jz1ct8": 11.5,
  // minecraft#75 Minecraft Creeper Book Light (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7765144 search card: $12.99 Sale
  "https://go.shopmy.us/p-110891256": 12.99,
  // minecraft#80 Minecraft Chicken Fidget Spinner Action Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5089154269; sold by 3rd-party seller
  "https://walmrt.us/4tkcNja": 13.97,
  // minecraft#81 Minecraft Kids Silk Touch Throw Blanket, 46 x 60 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2811117550; sold by Walmart
  "https://walmrt.us/4AM2irg": 13.97,
  // minecraft#86 Minecraft Chicken Jockey Backpack, 17 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20063909724; sold by Walmart
  "https://walmrt.us/4jasje9": 14.97,
  // minecraft#93 Minecraft Boys Creeper Cosplay Hoodie (4-18) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19519002341; sold by Walmart
  "https://walmrt.us/4eTrwLX": 15.98,
  // minecraft#94 Minecraft Creeper Sock Slippers for Kids (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #1100726179; sold by 3rd-party seller
  "https://walmrt.us/49k1r5i": 15.99,
  // minecraft#96 Minecraft Redstone Sticky Piston Trap Set with Figure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18694650200; sold by Walmart
  "https://walmrt.us/4tlQdGL": 16.19,
  // minecraft#104 Minecraft Little & Big Boys EVA Clogs (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #8173673929; sold by Walmart
  "https://walmrt.us/4zDK36B": 16.98,
  // minecraft#106 Nerf Minecraft Diamond Pickaxe Dart Blaster (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8444025 search card: $17.24 Sale
  "https://go.shopmy.us/p-110886333": 17.24,
  // minecraft#107 Nerf Minecraft Firebrand Blaster (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-6735201 search card: $17.24 Sale
  "https://go.shopmy.us/p-110891064": 17.24,
  // minecraft#108 Minecraft Boys Fleece Hoodie and Jogger Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #705898573; sold by 3rd-party seller
  "https://walmrt.us/4zLIKTc": 17.99,
  // minecraft#113 Minecraft Nano Metalfigs Die-Cast 12-Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19009812686; sold by Walmart
  "https://walmrt.us/3VIUhVe": 19.97,
  // minecraft#116 Crayola Minecraft Sculpt and Play Craft Kit (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18717005695; sold by Walmart
  "https://walmrt.us/3WMy353": 19.98,
  // minecraft#118 Minecraft Ultimate Bundle Creeper Interactive Playset (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8328151 search card: $19.99 Sale
  "https://go.shopmy.us/p-110885953": 19.99,
  // minecraft#122 Minecraft Creeper Survival Mode Boys' Sweatshirt (8-20) (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7714734 search card: $19.99 Sale; $11.99 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110890880": 19.99,
  // minecraft#123 Minecraft Kids Molded Clog (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15678464885; sold by 3rd-party seller
  "https://walmrt.us/4zAdOVD": 19.99,
  // minecraft#125 Minecraft Boys' Creeper Face Tee (Black) (same price, was dated 2026-11-24; other): JCPenney ppr5008176992 (id) ORIGINAL reg 20.0; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/HvqL15oHl8b": 20,
  // minecraft#127 Minecraft Dennis the Wolf Plush Toy, 8-inch (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; name-matched item #11859910291; sold by 3rd-party seller
  "https://walmrt.us/4jBVc2Q": 20.99,
  // minecraft#132 Minecraft Action Figures and Accessories 2-Pack, 3.25 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #424339987; sold by Walmart
  "https://walmrt.us/4tgCRvs": 21.48,
  // minecraft#137 Minecraft Mining Sand Dig Kit (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19632662297; sold by Walmart
  "https://walmrt.us/48Ay92j": 22.97,
  // minecraft#138 Minecraft Light-Up 17 in Backpack and Lunch Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5630960498; sold by Walmart
  "https://walmrt.us/4eWIcCk": 22.97,
  // minecraft#146 Minecraft Boys' Happy Birthday Tee (Black) (same price, was dated 2026-11-24; other): JCPenney ppr5008237560 (id) ORIGINAL reg 24.0; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/MSqeR4qHl8b": 24,
  // minecraft#150 Minecraft Wolf Light, 5.6in 3D Color Changing Lamp (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15353305321; sold by Walmart
  "https://walmrt.us/4CCuuyK": 24.68,
  // minecraft#156 Minecraft Creeper Boys Basketball Tank and Shorts Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5574320290; sold by 3rd-party seller
  "https://walmrt.us/4fMji8D": 24.99,
  // minecraft#175 Minecraft Boy's Short Sleeve T-Shirt 4-Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17074165519; sold by 3rd-party seller
  "https://walmrt.us/4A1GGXT": 29.99,
  // minecraft#177 Minecraft Little Boys' Varsity Bomber Jacket Teal Black (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20442817642; sold by 3rd-party seller
  "https://walmrt.us/4eYH7d7": 29.99,
  // minecraft#187 LEGO Minecraft The Fox (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17067319823; sold by Walmart
  "https://walmrt.us/4Ah44Rp": 31.99,
  // minecraft#194 Minecraft Little Boys Creeper Fleece Pullover Hoodie and Pants Set (same price, was dated 2026-11-24; shopmyBC): Macy's ID 19340911
  "https://go.shopmy.us/p-110916548": 35,
  // minecraft#196 Jada Minecraft MetalFigs 4-Piece Die-Cast Figures Set (same price, was dated 2026-11-24; shopmyBC): Macy's ID 29801865
  "https://go.shopmy.us/p-110918186": 36.99,
  // minecraft#199 Minecraft Standard Edition (PlayStation 5) (same price, was dated 2026-11-24; shopmyBC): Macy's ID 23825697
  "https://go.shopmy.us/p-110917864": 39.99,
  // minecraft#202 Minecraft Creeper Faux Leather Moto Jacket (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18391252162; sold by 3rd-party seller
  "https://walmrt.us/4A6EnD5": 39.99,
  // minecraft#204 Minecraft Compressed Foam Lounge Chair, Green (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19701307468; sold by Walmart
  "https://walmrt.us/3VGz8uR": 42.44,
  // minecraft#206 adidas x Minecraft Pro Little Kid Shoes (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7988954 search card: $45.00 Sale
  "https://go.shopmy.us/p-110890720": 45,
  // minecraft#208 LEGO Minecraft Mini Biomes (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17066851878; sold by Walmart
  "https://walmrt.us/3VH9GW2": 47.95,
  // minecraft#215 Minecraft Bed-in-a-Bag Full Bedding Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #852184923; sold by 3rd-party seller
  "https://walmrt.us/4Ah46bZ": 59.99,
  // minecraft#220 LEGO Minecraft Evoker Village Attack 21596 (same price, was dated 2026-11-24; shopmyBC): Macy's ID 26415540
  "https://go.shopmy.us/p-110918280": 89.99,
  // minecraft#222 Dynacraft Minecraft 18 in BMX Bike (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2938484028; sold by Walmart
  "https://walmrt.us/3VH9Ht4": 138,
  // monster-jam#5 Monster Jam Grave Digger 1:64 Die-Cast Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4l9xPib": 3.88,
  // monster-jam#6 Monster Jam 1:64 Die-Cast Truck (styles vary) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48xVcL4": 3.88,
  // monster-jam#9 Monster Jam Digatron Toddler Boys Button Shirt (12M-5T) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4jgC2yg": 4.42,
  // monster-jam#10 Monster Jam Megalodon Toddler Boys Button Shirt (12M-5T) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zLQZi3": 4.42,
  // monster-jam#11 Monster Jam El Toro Loco Toddler Boys Button Shirt (12M-5T) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48KU079": 4.45,
  // monster-jam#24 Monster Jam Toddler Boys Football Tee and Shorts Set (12M-5T) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4fdAmED": 5.7,
  // monster-jam#31 Monster Jam Boys Long Sleeve Top and Pant Pajama Set, 2-Piece (4-16) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3XuX44R": 7,
  // monster-jam#39 Monster Jam El Toro Loco Truck + Dirt Bike 2-Pack, 1:64 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/48BNmAc": 8.97,
  // monster-jam#40 Monster Jam Megalodon Truck + Dirt Bike 2-Pack, 1:64 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18646722373; sold by Walmart
  "https://walmrt.us/4ASkmjI": 8.97,
  // monster-jam#41 Monster Jam Sparkle Smash Truck + Dirt Bike 2-Pack, 1:64 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18653723478; sold by Walmart
  "https://walmrt.us/4lc3tM4": 8.97,
  // monster-jam#51 Monster Jam Ultimate Coloring Book Set (Imagine Ink, mini coloring book, 100+ stickers) (same price, was dated 2026-11-24; amazon-r2): title: Monster Jam Ultimate Coloring Book; avail: Y
  "https://www.amazon.com/dp/B0BB82BYJ8?tag=louisianahelpr-20": 9.99,
  // monster-jam#63 Monster Jam Mini Jams Barnacle Blaster Ship Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18516106662; sold by Walmart
  "https://walmrt.us/4tkvkMh": 10.97,
  // monster-jam#67 Monster Jam Aftershock 1:64 Die-Cast Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4eXZIWR": 11.49,
  // monster-jam#68 Monster Jam Mini Jams Crash & Crumble Skull Escape Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17295520633; sold by Walmart
  "https://walmrt.us/4AVkyyE": 11.61,
  // monster-jam#72 Monster Jam Grave Digger Plush Truck with Sound, 7 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17061307342; sold by Walmart
  "https://walmrt.us/49fqpms": 11.88,
  // monster-jam#73 Monster Jam Jurassic Attack 1:64 Die-Cast Truck with Bonus Accessory (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4jhurj3": 11.9,
  // monster-jam#74 Monster Jam Fuel Academy 1:64 Die-Cast Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4kA3yZM": 11.99,
  // monster-jam#75 Monster Jam Max-D Legacy Trucks 1:64 Die-Cast Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4A7KQxq": 11.99,
  // monster-jam#81 Holographic Monster Truck Christmas Wrapping Paper, Red (17 in x 33 ft) (same price, was dated 2026-11-24; amazon-r2): title: Yarcony Holographic Monster Truck; avail: Y
  "https://www.amazon.com/dp/B0H3JDPFWY?tag=louisianahelpr-20": 13.95,
  // monster-jam#86 Kid Casters Monster Jam Youth Fishing Pole + Reel Combo (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3X31FLt": 14.76,
  // monster-jam#87 Monster Jam Grave Digger Toddler Clogs (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4fPp09M": 14.98,
  // monster-jam#90 Monster Jam Grave Digger 1:64 Remote Control Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14487874602; sold by Walmart
  "https://walmrt.us/4zLGjzH": 14.99,
  // monster-jam#93 Monster Jam 1:64 Truck 4-Pack + 3 Bonus Mini Jams (Walmart Christmas exclusive) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zykdRb": 15,
  // monster-jam#95 Monster Jam Mini Jams Megalodon Mad Hog Chomper (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #8386354058; sold by Walmart
  "https://walmrt.us/4kAoHDi": 15,
  // monster-jam#97 Monster Jam Grave Digger 1:72 Mini Truck Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4eQ8iXI": 15.7,
  // monster-jam#99 Monster Jam Toddler Quarter-Zip + Pants Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tjo82L": 15.98,
  // monster-jam#100 Monster Jam Toddler Cozy Half-Zip Pullover (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AQwfqj": 15.98,
  // monster-jam#101 Monster Jam Boys Coat and Pant Pajama Set, 2-Piece (4-12) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4ALNPvs": 16.98,
  // monster-jam#107 Monster Jam Megalodon vs. Pirate's Curse Color-Changing Trucks, 1:64 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/3VfRjXU": 17.59,
  // monster-jam#112 Monster Jam El Toro Loco Venom Velocity Scorpion Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5916674860; sold by Walmart
  "https://walmrt.us/4eYcEvT": 18.81,
  // monster-jam#113 Monster Jam Boys' T-Shirt and Wash Shorts Set (same price, was dated 2026-11-24; other): JCPenney ppm6100210535 (id) SALE reg 39.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/LE0TRUKCl8b": 18.99,
  // monster-jam#119 Monster Jam Monster Mutt Rottweiler vs. Scooby-Doo Color-Changing Trucks, 1:64 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/3X7gk8m": 19.89,
  // monster-jam#120 Monster Jam Marvel Amazing Spider-Man RC Truck, 1:24 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14678850369; sold by Walmart
  "https://walmrt.us/3UQ6YNJ": 19.97,
  // monster-jam#122 Eurographics Monster Jam Grave Digger 100-Piece Puzzle and Lunch Box (same price, was dated 2026-11-24; other): JCPenney ppr5008568855 (id) ORIGINAL reg 19.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/tewNJ84Cl8b": 19.99,
  // monster-jam#124 Monster Jam Boys' Athletic 2-Piece T-Shirt and Shorts Set (same price, was dated 2026-11-24; other): JCPenney ppm6100034954 (id) SALE reg 41.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/yXyFW95Cl8b": 19.99,
  // monster-jam#127 Monster Jam Matching Family Strapback Baseball Cap (same price, was dated 2026-11-24; other): JCPenney ppm6100034624 (id) SALE reg 41.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/z91poG9Cl8b": 19.99,
  // monster-jam#128 Monster Jam Boys' Half Zip Fleece Hooded Sweatshirt (same price, was dated 2026-11-24; other): JCPenney ppm6100034969 (id) SALE reg 49.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/U3GFm0cDl8b": 19.99,
  // monster-jam#129 Monster Jam Pullover Hoodie (same price, was dated 2026-11-24; other): JCPenney ppm6100035409 (id) SALE reg 50.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/jryNoy5Cl8b": 19.99,
  // monster-jam#138 Monster Jam Grave Digger 1:24 Collector Die-Cast Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4jht3g9": 21.59,
  // monster-jam#140 Monster Jam Dueling Dragon Playset with Exclusive Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4zGDaBo": 22.24,
  // monster-jam#143 Monster Jam El Toro Loco Long Jump Playset (Walmart exclusive) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14769360211; sold by Walmart
  "https://walmrt.us/4kADo9f": 22.88,
  // monster-jam#145 Monster Jam Boys' Birthday T-Shirt (Birthday Jammer) (same price, was dated 2026-11-24; other): JCPenney ppm6100048695 (id) SALE reg 41.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/yjx77O3Cl8b": 22.99,
  // monster-jam#148 Monster Jam Higher Education 1:24 Die-Cast Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4zCl4Ap": 23.19,
  // monster-jam#149 Monster Jam Ice Cream Man 1:24 Die-Cast Truck (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4tiXKpG": 23.19,
  // monster-jam#160 Monster Jam Boys Soccer Jersey and Shorts Set, 2-Piece (4-16) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4lbSja8": 24.98,
  // monster-jam#165 Monster Jam Grave Digger Boys' Button-Front Flannel Shacket (same price, was dated 2026-11-24; other): JCPenney ppm6100099892 (id) SALE reg 71.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/fzBoml5Cl8b": 24.99,
  // monster-jam#171 Monster Jam Toddler Rash Guard + Swim Trunks Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4tqckvW": 25.98,
  // monster-jam#172 Monster Jam Girls' 2-Pack Long Sleeve T-Shirts (same price, was dated 2026-11-24; other): JCPenney ppm6100035544 (id) SALE reg 48.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/zvkcO82Cl8b": 25.99,
  // monster-jam#190 Monster Jam Grave Digger, El Toro Loco and Megalodon Athletic Tees, 3-Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/3VfgwC0": 28.79,
  // monster-jam#195 Monster Jam Mohawk Warrior, Earth Shaker and Max-D T-Shirts, 3-Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4zHBpE8": 29.59,
  // monster-jam#196 Monster Jam Monster Mutt, Zombie and Son-uva Digger T-Shirts, 3-Pack (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/4ASFNky": 29.59,
  // monster-jam#197 Monster Jam Launch & Load 2-in-1 Hauler Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3WP2JCH": 29.97,
  // monster-jam#198 Monster Jam Boys' Zip-Up Hooded Windbreaker Jacket (same price, was dated 2026-11-24; other): JCPenney ppm6100099800 (id) SALE reg 62.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/VJbgVSaDl8b": 29.98,
  // monster-jam#214 Monster Jam Boys' 2-Piece Tee and Pants Set (same price, was dated 2026-11-24; other): JCPenney ppm6100035235 (id) SALE reg 60.99; atp=True; Online Only / Available for Shipping
  // monster-jam#222 Monster Jam Boys' Long Sleeve Rash Guard and Swim Trunks Set (same price, was dated 2026-11-24; other): JCPenney ppm6100099876 (id) SALE reg 74.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/mF67yh4Cl8b": 36.49,
  // monster-jam#228 Monster Jam JCB Digatron RC Truck with Lights, 1:15 (Walmart exclusive) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14762369340; sold by Walmart
  "https://walmrt.us/4tlQVUr": 39.97,
  // monster-jam#233 Josmo Boys Monster Jam Square Closed Toe Slip-On Shoe (same price, was dated 2026-11-24; other): JCPenney ppr5008717659 (id) ORIGINAL reg 39.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/7p9W9icDl8b": 39.99,
  // monster-jam#237 Monster Jam Boys' 5-Pack Anti Chafing Briefs (same price, was dated 2026-11-24; other): JCPenney ppm6100035774 (id) SALE reg 69.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/kbAhYz3Cl8b": 41.24,
  // monster-jam#242 Monster Jam Boys' 4-Pack Short Sleeve Tees (same price, was dated 2026-11-24; other): JCPenney ppm6100034675 (id) SALE reg 75.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/sLEOBt6Cl8b": 43.74,
  // monster-jam#252 Josmo Toddler Boys Monster Jam Hiking Shoes (same price, was dated 2026-11-24; other): JCPenney ppr5008717652 (id) ORIGINAL reg 55.99; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/X7YTTW2Cl8b": 55.99,
  // monster-jam#262 Monster Jam Grave Digger 6V Ride-On (18-36 months) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CmXz0L": 77,
  // monster-jam#268 Xuanlur 24V 2-Seater Ride-On with Remote (monster-truck style dinosaur UTV) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; sold by 3rd-party seller
  "https://walmrt.us/48DvqoI": 269.99,
  // numberblocks#0 Numberblocks One and Two Bike Adventure (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2124691213; sold by Walmart
  "https://walmrt.us/48B14TV": 7.51,
  // numberblocks#1 Numberblocks Playing Cards Math Games (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5226743500; sold by Walmart
  "https://walmrt.us/4AWbTMr": 7.52,
  // numberblocks#2 Numberblock One Plush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2175853669; sold by Walmart
  "https://walmrt.us/3Xv5t8p": 7.99,
  // numberblocks#3 Numberblocks Four and The Terrible Twos Figures (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2530028770; sold by Walmart
  "https://walmrt.us/4ASypWb": 8,
  // numberblocks#4 Numberblocks: Countdown to Bed (Board Book) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5331909197; sold by Walmart
  "https://walmrt.us/4jeqnQz": 9.99,
  // numberblocks#5 Numberblocks Thirteen and Fourteen Figures (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15913616081; sold by Walmart
  "https://walmrt.us/48GP2s1": 10,
  // numberblocks#6 Numberblocks Sensory Bubble Poppers (Set of 10) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15053110141; sold by Walmart
  "https://walmrt.us/3Xv5Dg1": 10,
  // numberblocks#8 Numberblocks Sequencing Puzzle Set (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; name-matched item #1234885413; sold by Walmart
  "https://walmrt.us/4A1wHlq": 10.99,
  // numberblocks#10 hand2mind Numberblocks Memory Match Game (same price, was dated 2026-11-26; amazon-r2): title: hand2mind Numberblocks Memory Matc; avail: Y
  "https://www.amazon.com/dp/B0BMQWTHF8?tag=louisianahelpr-20": 11.99,
  // numberblocks#11 Numberblocks Six Playful Pal Plush, 11" (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15046202201; sold by Walmart
  "https://walmrt.us/4fUnF1x": 12,
  // numberblocks#13 Numberblocks Puzzles and Games (Red Level Workbook) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #19730760234; sold by 3rd-party seller
  "https://walmrt.us/4iW8MxO": 12.89,
  // numberblocks#15 Numberblocks Friends Eleven and Twelve Figures (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15069915718; sold by Walmart
  "https://walmrt.us/48F1YyI": 12.97,
  // numberblocks#16 Mighty Mojo Numberblocks 5 Foot Poster (same price, was dated 2026-11-26; amazon-r2): title: Mighty Mojo Numberblocks 5 Foot Po; avail: Y
  "https://www.amazon.com/dp/B0HCPNY45L?tag=louisianahelpr-20": 12.99,
  // numberblocks#17 Numberblocks Counting Puzzle Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #1936289858; sold by Walmart
  "https://walmrt.us/4ARE8vx": 13.66,
  // numberblocks#18 Numberblocks Rainbow Counting Bus (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #12905115553; sold by Walmart
  "https://walmrt.us/48EohEE": 13.99,
  // numberblocks#20 Numberblocks Nine Playful Pal Plush, 11" (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14991622732; sold by Walmart
  "https://walmrt.us/4APEdzI": 14.99,
  // numberblocks#21 Numberblocks Friends One to Five Figure Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-6173790 search card: $14.99 Sale
  "https://go.shopmy.us/p-110724437": 14.99,
  // numberblocks#23 Numberblocks One and Two Playful Pals Plush (5" and 8") (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2948138703; sold by Walmart
  "https://walmrt.us/4jakZ0D": 15,
  // numberblocks#24 Mighty Mojo Numberblocks Treat Boxes, 10 Pack (same price, was dated 2026-11-26; amazon-r2): title: Mighty Mojo Numberblocks 10 Treat; avail: Y
  "https://www.amazon.com/dp/B0HC4SWK86?tag=louisianahelpr-20": 15.99,
  // numberblocks#25 Sing-Along Numberblock Five Plush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #3955662724; sold by Walmart
  "https://walmrt.us/4AWWzPI": 16.99,
  // numberblocks#26 Numberblocks Dominoes Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15023271021; sold by Walmart
  "https://walmrt.us/4A1F7Jv": 16.99,
  // numberblocks#27 Numberblocks Puzzle Solver Logic Game (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #6312254283; sold by Walmart
  "https://walmrt.us/49hdctk": 16.99,
  // numberblocks#28 Numberblocks One to Five Sensory Bottles (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #6314416521; sold by Walmart
  "https://walmrt.us/4ATQVO9": 17.49,
  // numberblocks#30 Numberblocks Annual (Hardcover) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20429259783; sold by 3rd-party seller
  "https://walmrt.us/4eWyJeb": 18.37,
  // numberblocks#31 Numberblocks Friends Six to Ten Figure Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8429537 search card: $18.74 Sale
  "https://go.shopmy.us/p-110724455": 18.74,
  // numberblocks#32 Numberblocks 1-10 MathLink Cubes Activity Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-5809658 search card: $18.74 Sale
  "https://go.shopmy.us/p-110724429": 18.74,
  // numberblocks#35 Hot Dots Numberblocks Workbook and Pen, Numbers 1-10 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #1754521202; sold by Walmart
  "https://walmrt.us/4ATQWlb": 19.59,
  // numberblocks#36 Numberblocks Sing and Record Music Player (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17768520266; sold by Walmart
  "https://walmrt.us/4AViaYI": 19.79,
  // numberblocks#37 Numberblocks Mini Vehicles Six to Ten Play Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17782505435; sold by Walmart
  "https://walmrt.us/48KS8LE": 19.99,
  // numberblocks#39 Numberblocks Add It Up Mini Market (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14985016515; sold by Walmart
  "https://walmrt.us/3XN439l": 19.99,
  // numberblocks#40 Numberblocks Numberblob Counting Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2990235862; sold by Walmart
  "https://walmrt.us/48AlU5N": 20.99,
  // numberblocks#41 Numberblocks Express Train MathLink Cubes Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5332860024; sold by Walmart
  "https://walmrt.us/48EgQxk": 21.59,
  // numberblocks#43 Learning Resources AlphaLink Cubes Activity Set (same price, was dated 2026-11-29; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4B25lMc": 22.29,
  // numberblocks#46 Numberblocks Ten Playful Pal Plush, 17" (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14984966950; sold by Walmart
  "https://walmrt.us/4ASmpUT": 24.99,
  // numberblocks#48 tonies Numberblocks Tonieplay Game (needs Toniebox 2) (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20052320473; sold by 3rd-party seller
  "https://walmrt.us/4A8IP4j": 24.99,
  // numberblocks#49 Numberblocks Step Squad Mission Headquarters Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #3413242136; sold by Walmart
  "https://walmrt.us/3VMp9Ej": 25,
  // numberblocks#50 Numberblocks 11-20 MathLink Cubes Activity Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #772575631; sold by Walmart
  "https://walmrt.us/4ARu4mc": 27.97,
  // numberblocks#51 Hot Dots Numberblocks Workbook and Pen, Numbers 11-20 (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #3550928334; sold by Walmart
  "https://walmrt.us/4ttKMWn": 27.99,
  // numberblocks#52 Numberblocks Wooden Building Blocks Activity Set, 28 Pieces (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14997573150; sold by Walmart
  "https://walmrt.us/4zGuN8U": 28.29,
  // numberblocks#53 Numberblocks Sing-Along Superhero Octoblock Plush (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #15040703396; sold by Walmart
  "https://walmrt.us/4AWbQQL": 29.99,
  // numberblocks#54 Numberblocks Counting Car Garage (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17744567535; sold by Walmart
  "https://walmrt.us/4iYLszv": 32.99,
  // numberblocks#55 Numberblocks 21-30 MathLink Cubes Activity Set (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-7133905 search card: $33.74 Sale
  "https://go.shopmy.us/p-110724446": 33.74,
  // numberblocks#56 Numberblocks Stampoline Park Stamp Activity Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #2815191496; sold by Walmart
  "https://walmrt.us/4AWWvzs": 35.99,
  // numberblocks#57 Numberblocks Five's Musical Superstar Stage Playset (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #6311359346; sold by Walmart
  "https://walmrt.us/3XN5GDW": 39.99,
  // numberblocks#59 Mighty Mojo Numberblocks Deluxe Party Supplies Kit, 79 Pieces (same price, was dated 2026-11-26; amazon-r2): title: Numberblocks Deluxe Party Supplies; avail: Y
  "https://www.amazon.com/dp/B0HC41BZDM?tag=louisianahelpr-20": 44.99,
  // numberblocks#62 Numberblocks Heroes with Zeroes MathLink Cubes Activity Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #17750800509; sold by Walmart
  "https://walmrt.us/4fvPE7B": 70,
  // pokemon#1 LEGO Pokémon Premier Ball 30729 (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8383269 search card: $4.99 price
  "https://go.shopmy.us/p-110705972": 4.99,
  // pokemon#3 A Friend Like Pikachu! (Little Golden Book) (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AacxWo": 5.29,
  // pokemon#7 Hallmark Pokémon Boxed Christmas Cards, 18 Count (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tox7jo": 6.47,
  // pokemon#9 Pikachu Loves (Pokémon Monpoké Board Book) (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4jf1owe": 6.98,
  // pokemon#18 Squishmallows Clip-On Pikachu, 3.5 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #14839767110; sold by Walmart
  "https://walmrt.us/48zNsZ0": 7.97,
  // pokemon#20 Pokémon Gengar Clip-On Plush (Jazwares) (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4Ak6Jtq": 7.97,
  // pokemon#29 Pokémon 48-Piece Party Favor Kit for 8 Guests (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3VfRO4h": 9.47,
  // pokemon#31 Pokémon Kids Bath Towel, 27 x 54 (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3WSbqw2": 9.88,
  // pokemon#49 Hallmark Pokémon Gengar Christmas Ornament (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CptptO": 10.98,
  // pokemon#52 Hallmark Pokémon Resin Figural Christmas Ornament (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8435111 search card: $11.49 price
  "https://go.shopmy.us/p-110706721": 11.49,
  // pokemon#53 Pokemon Boys Beanie and Gloves Set (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #20171410655; sold by Walmart
  "https://walmrt.us/4Cn1lHA": 12.48,
  // pokemon#54 Pokemon Rowlet Sleeping Plush, 18 in (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5402905984; sold by Walmart
  "https://walmrt.us/4AMMXqs": 12.5,
  // pokemon#55 Pokemon Super Duper Extra Deluxe Essential Handbook (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5014474499; sold by Walmart
  "https://walmrt.us/4CEU8D5": 12.75,
  // pokemon#59 Pokémon: Oh, the Trainer You'll Be! (Interactive Board Book) (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/3X6fOrh": 12.99,
  // pokemon#60 Pokémon Pikachu Kids Hooded Towel (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4jakP9t": 13.84,
  // pokemon#62 Pokemon Pikachu Walkie Talkies (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #5234881204; sold by Walmart
  "https://walmrt.us/4CoqvFA": 14.88,
  // pokemon#76 Pokemon Battle Figure 2-Pack, Charizard and Pikachu (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #1629648751; sold by Walmart
  "https://walmrt.us/48DMKKm": 16.97,
  // pokemon#95 tonies Pokémon Pikachu Figurine (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8378822 search card: $19.99 price
  "https://go.shopmy.us/p-110705381": 19.99,
  // pokemon#96 tonies Pokémon Charmander Figurine (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8378824 search card: $19.99 price
  "https://go.shopmy.us/p-110706577": 19.99,
  // pokemon#97 tonies Pokémon Squirtle Figurine (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8378820 search card: $19.99 price
  "https://go.shopmy.us/p-110707080": 19.99,
  // pokemon#101 LEGO Pokemon SMART Play: Charmander and Geodude's Cavern Clash (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18640609619; sold by Walmart
  "https://walmrt.us/3WPDy2T": 19.99,
  // pokemon#106 Adult Pokémon Pikachu Red Plaid Pajama Pants (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8356878 search card: $21.99 Sale; $13.19 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110706030": 21.99,
  // pokemon#110 Pokémon On The Horizon 3-Piece Twin Sheet Set (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CobyU1": 22.86,
  // pokemon#111 Charizard Boys' Pokédex Tee (Green) (same price, was dated 2026-11-24; other): JCPenney ppr5008522154 (id) ORIGINAL reg 24.0; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/YrgCDGFGl8b": 24,
  // pokemon#112 Poké Ball Boys' Graphic Tee (Black) (same price, was dated 2026-11-24; other): JCPenney ppr5008539389 (id) ORIGINAL reg 24.0; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/ts3yhaGGl8b": 24,
  // pokemon#113 Pokémon Pikachu-Shaped Pull Piñata (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tlmHAQ": 24.88,
  // pokemon#115 Pokémon Battle Disc Showdown Game: Pikachu and Larvitar (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CqGqmO": 24.97,
  // pokemon#119 Pokémon Little and Big Boys High Top Sneaker (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4AYAXT2": 24.98,
  // pokemon#122 Kids Pokémon Favorite Characters 16 in Backpack (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8623342 search card: $24.99 price
  "https://go.shopmy.us/p-110707013": 24.99,
  // pokemon#125 LEGO Pokémon SMART Play: Sprigatito, Fuecoco and Quaxly Battle 72158 (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tvVoUH": 27.97,
  // pokemon#126 Girls Pokémon Eevee Group Fleece Sweatshirt (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-6604145 search card: $28.49 Sale; $17.09 with code SHOP40 at checkout
  "https://go.shopmy.us/p-110705714": 28.49,
  // pokemon#131 Snow Pikachu and Friends Boys' Long Sleeve Tee (Navy) (same price, was dated 2026-11-24; other): JCPenney ppr5008782302 (id) ORIGINAL reg 30.0; atp=True; Online Only / Available for Shipping
  "https://mavely.app.link/VtCswQFGl8b": 30,
  // pokemon#132 Pokémon On The Horizon 2-Piece Twin/Full Comforter and Pillowcase Set (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4CELO6e": 31.92,
  // pokemon#143 Pokemon Deluxe Battle Attack Electro Ball Pikachu (same price, was dated 2026-11-24; walmart): Walmart Creator productLookup; name-matched item #18876470654; sold by Walmart
  "https://walmrt.us/3WTUsgN": 39.97,
  // pokemon#150 Pokémon Friendly Battle Twin Bed in a Bag (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4iYjCU0": 43.98,
  // pokemon#154 Pokémon Legends: Z-A Nintendo Switch 2 Edition (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4tp0WAv": 49.94,
  // pokemon#159 Pokémon: Let's Go, Pikachu! (Nintendo Switch) (same price, was dated 2026-11-26; walmart): Walmart Creator productLookup; sold by Walmart
  "https://walmrt.us/4lb8c0v": 54.88,
  // pokemon#175 LEGO Pokémon Iconic Trainer Moments Poké Ball 72154 (same price, was dated 2026-11-24; shopmyBC): Kohl's prd-8383252 search card: $299.99 price
  "https://go.shopmy.us/p-110706425": 299.99,
};

/**
 * SAME ITEM, IN-STOCK SIZE (round 2): a pick whose linked size or color is sold out moves to the same product's in-stock
 * child on the same store, at the price read 12-01. Only Amazon children: the link is the store's plain product page
 * with our Associates tag, the established form of every Amazon pick (no link-maker needed). Name, line, type, photo
 * (same color) and ownerPick stay. old link -> { new link, price }.
 */
export const SWAPS_1201 = {
  // him#129 Carhartt Marquette Quarter Zip (round 2): Linked page (Large Night Fatigue): no buy box. Same color, size Small child B0GXGYPK83 is in stock at $54.99, matching our price
  "https://www.amazon.com/dp/B0GXH48XN1?tag=louisianahelpr-20": { href: "https://www.amazon.com/dp/B0GXGYPK83?tag=louisianahelpr-20", price: 54.99 },
  // her Anoumcy Leopard Barrel Joggers (guides audit 12-01 A1-4): the linked child B0FVFV7V1R loads as Khaki Green-camo
  // ($38.99). The leopard child B0HPNN1XMS (Medium, Leopard Brown Black) read $38.99, in stock, on 12-01 (round 2).
  "https://www.amazon.com/dp/B0FVFV7V1R?tag=louisianahelpr-20": { href: "https://www.amazon.com/dp/B0HPNN1XMS?tag=louisianahelpr-20", price: 38.99 },
};

/** A builder row on its in-stock child's link and 12-01 price (sortPrice too, for the rank), else the row itself. */
export function swapRow1201(r) {
  const w = Object.prototype.hasOwnProperty.call(SWAPS_1201, String(r?.href)) ? SWAPS_1201[r.href] : undefined;
  return w === undefined ? r : { ...r, href: w.href, sortPrice: w.price, ...(r.price === undefined ? {} : { price: w.price }), priceAt: PRICES_AT_1201 };
}

/** The 12-01 price of a link, or undefined when it did not change. */
export const price1201 = (href) => (Object.prototype.hasOwnProperty.call(PRICES_1201, String(href)) ? PRICES_1201[String(href)] : undefined);

/**
 * A builder row (before the price rank) at its 12-01 price: price (when the row carries one), sortPrice for the rank and
 * the day; every other field kept. A row whose price did not change is returned as is.
 */
export function withPrice1201(r) {
  const p = price1201(r?.href);
  return p === undefined ? r : { ...r, sortPrice: p, ...(r.price === undefined ? {} : { price: p }), priceAt: PRICES_AT_1201 };
}

/** A finished pick that carries a price, at its 12-01 price and day (no sortPrice); else the pick itself. */
export function pickAt1201(pick) {
  // A swapped pick (SWAPS_1201) takes its in-stock child's link, price and day; every other field and its place stay.
  const w = Object.prototype.hasOwnProperty.call(SWAPS_1201, String(pick?.href)) ? SWAPS_1201[pick.href] : undefined;
  if (w !== undefined) return { ...pick, href: w.href, ...(pick.price === undefined ? {} : { price: w.price, priceAt: PRICES_AT_1201 }) };
  const p = price1201(pick?.href);
  if (p === undefined || pick.price === undefined) return pick;
  // FTU-1493 (audit 12-3): a new price moves the budget band with it (a $76.50 sale price kept the old over-$100 band,
  // so "Under $100" hid it). Same bands as giftGuideBig1120.mjs budgetBand.
  const band = pick.band === undefined ? {} : { band: p <= 25 ? 25 : p <= 50 ? 50 : p <= 100 ? 100 : 500 };
  return { ...pick, price: p, priceAt: PRICES_AT_1201, ...band };
}
