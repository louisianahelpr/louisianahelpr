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
  "https://walmrt.us/4zTzVGO": 139.99,
  // him#206 Solo Stove Bonfire Fire Pit with Stand (was 299.99): solostove.com/us/en-us/p/bonfire-plus-stand: Bonfire 19.5in + Stand Bundle, Stainless, sale $249.99 (original $299.99), Add to Cart shown. Likely a holiday sale price
  "https://go.shopmy.us/p-107850277": 249.99,
  // kids#52 Barbie Skipper Babysitters Inc. Stroller Playset (was 10): walmart.com/ip/17797505706 IN_STOCK $24.90, buy box 3P 'Click and Easy'.
  "https://walmrt.us/48FzF3e": 24.9,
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
  "https://walmrt.us/4tjylwp": 21.88,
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
  "https://walmrt.us/4l8Iaej": 48.99,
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
  "https://walmrt.us/4ePsSYe": 29.99,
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
  "https://walmrt.us/4Ct4WEe": 31.99,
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
  "https://walmrt.us/4ChNUJ7": 52.96,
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
  "https://walmrt.us/3XsOBz4": 49.99,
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
  "https://walmrt.us/48IvPpX": 38.73,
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
  // her#142 Anoumcy Leopard Barrel Joggers (was 33.14; round 2): Linked child $38.99 (loads as Khaki Green-camo); leopard variant B0HPNN1XMS (Medium Leopard Brown Black) also $38.99, in stock
  "https://www.amazon.com/dp/B0FVFV7V1R?tag=louisianahelpr-20": 38.99,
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
  return p === undefined || pick.price === undefined ? pick : { ...pick, price: p, priceAt: PRICES_AT_1201 };
}
