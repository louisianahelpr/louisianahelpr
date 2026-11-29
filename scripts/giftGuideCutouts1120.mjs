/**
 * PHOTO CUTOUTS (photo review 11-20, ~/.lh-shots/holiday-audit-1120/PHOTO-findings.md, "busy-background"): owner
 * 11-20 "None of the images should have a background". Each photo listed here showed its product in a room, on a
 * table or against a coloured backdrop; the product was cut out to a transparent WebP in
 * public/gift-guides/cutouts/ (each one checked by eye), and the picks generator shows that file instead.
 * Keyed on the photo's URL without its query string. Amazon photos are never listed: Associates rules forbid
 * editing them.
 */
import { ADDS_CUTOUTS_1122 } from "./giftGuideOwnerAdds1122.mjs";
import { LINKS_CUTOUTS_1123 } from "./giftGuideOwnerKeeps1123.mjs";
import { CUTOUTS_1124 } from "./giftGuideOwner1124.mjs";
import { WALMART_CUTOUTS_1129 } from "./giftGuideWalmart1129.mjs";

export const CUTOUT_BASE = "https://www.louisianahelpr.com/gift-guides/cutouts/";
export const CUTOUTS_1120 = new Map([
  // Melissa & Doug Super Smile Dentist Play Set (melissaanddoug.com box photo, plain white; replaces the kids-at-a-table photo)
  ["https://www.melissaanddoug.com/cdn/shop/files/e7a572b0725772c6561bea26c1df68e40d6c5382_1024x1024.jpg", "melissa-doug-super-smile-dentist-play-set-b3c2a1.webp"],
  // Glow Recipe Watermelon Glow Niacinamide Serum (glowrecipe.com Dew Drops photo, bottle and watermelon slice)
  ["https://cdn.shopify.com/s/files/1/0543/8301/files/10_21_2410_21_24_WM_DEWDROPS-_1.jpg", "glow-recipe-watermelon-glow-niacinamide-serum-b3c2a2.webp"],
  // Weezie Scalloped Hand Towels (2-Pack), Grey on White (weezietowels.com pair photo, plain grey; replaces the bathroom photo)
  ["https://static.shopmy.us/pins/zoom-108005682-1795131438000-grey-on-white-2_bfe36f47-7ce5-47b9-b73f-6d841c8b9c9c.jpg", "weezie-scalloped-hand-towels-grey-on-white-b3c2a3.webp"],
  // Mejuri Stevie Hoop Earrings (mejuri.com US photo, cream backdrop)
  ["https://cdn.shopify.com/s/files/1/0631/8568/2616/files/3-THENEWHOOP-TheNewHoopVermeilHoopVermeilCharm-V-AngledFrontView_061_3f4f28ff-b6e1-45ba-9ddc-5ec29192b37a.jpg", "mejuri-stevie-hoop-earrings-b3c171.webp"],
  // Step2 Whisper Ride Cruiser
  ["https://assets.wfcdn.com/avif/im/24582098/compr-r85/3383/338369132/Step2+Whisper+Ride+Cruiser+Toddler+Outdoor+Riding+Toy-49982616.jpg", "step2-whisper-ride-cruiser-304ddc.webp"],
  // Eddie Bauer Reversible Plaid Heated Plush Throw
  ["https://static.shopmy.us/pins/zoom-108165789-1795157431909-6e32be17-4d52-4ecc-a2f3-239d032555d9.869fb9b8a1242a5c295bd581afa872e3.jpeg", "eddie-bauer-reversible-plaid-heated-plush-throw-d84e40.webp"],
  // OYU Botanica Winter Radiance Duo
  ["https://www.oyubotanica.com/cdn/shop/files/Gemini_Generated_Image_lkrav9lkrav9lkra.jpg", "oyu-botanica-winter-radiance-duo-6b8633.webp"],
  // Kodak Ektar H35 Half Frame Film Camera
  ["https://static.shopmy.us/pins/zoom-107907561-1795119684742-NickeyKehoe-Oct21st2026-P21801-1-Under3.5MB.jpg", "kodak-ektar-h35-half-frame-film-camera-f7ce7d.webp"],
  // Printfresh Pima Modal Short PJ Set
  ["https://static.shopmy.us/uploads/9ae2ae20-23af-4b10-9fdb-8a6d00c87c0fimgi_128_PF_SU26_Bagheera_Ink_PimaKnitShortSet_002.png", "printfresh-pima-modal-short-pj-set-82b45e.webp"],
  // Southern Tide Sara Lounge Pullover
  ["https://static.shopmy.us/uploads/img-product-1763060875825", "southern-tide-sara-lounge-pullover-6bd957.webp"],
  // Under Armour Rival Fleece Hoodie
  ["https://static.shopmy.us/uploads/5a684727-75dd-4133-9ab7-6ae364f216dbimgi_1_V5-1379861-410_INTFAB.webp", "under-armour-rival-fleece-hoodie-88de48.webp"],
  // Caden Lane Cozy Claus Christmas Pajama Set
  ["https://cdn.shopify.com/s/files/1/1275/3323/files/CozyClaus_Products_066v2.jpg", "caden-lane-cozy-claus-christmas-pajama-set-c75cc1.webp"],
  // Cocolillys Coco Leggings
  ["https://cdn.shopify.com/s/files/1/0383/0834/7948/files/JAZP2327_170e8e95-ca74-4f37-9b33-1477423b6d6b.jpg", "cocolillys-coco-leggings-795ab9.webp"],
  // Eberjey Gisele Long PJ Set, Ivory
  ["https://static.shopmy.us/pins/zoom-108002676-1795131005268-4141400580175_270_b", "eberjey-gisele-long-pj-set-ivory-f3827c.webp"],
  // Privet House Papers & Prints Privet House Woodland Lodge Shield Gift Tags
  ["https://cdn.shopify.com/s/files/1/0251/1846/files/logeshieldtag2.jpg", "privet-house-papers-prints-privet-house-woodland-l-0047b7.webp"],
  // Tower 28 Holiday Mini Tote
  ["https://cdn.shopify.com/s/files/1/2926/6108/files/T28_OnHoliday_Shot10__1239__FINAL_FULL__TEXTURE.jpg", "tower-28-holiday-mini-tote-6210de.webp"],
  // bareMinerals Eye, Cheek & Lip VIP Set
  ["https://cdn.shopify.com/s/files/1/0552/0883/7205/files/BM_4Q26_BFCM_SITE_Ingrid_2_V2.jpg", "bareminerals-eye-cheek-lip-vip-set-8f5780.webp"],
  // Splendid Red Satin Silk PJ Set
  ["https://static.shopmy.us/pins/zoom-107932765-1795122390459-HO24_SLEEP_RPF2079SE_RED_1.jpg", "splendid-red-satin-silk-pj-set-60e245.webp"],
  // Caden Lane Personalized Color Blanket (Pink)
  ["https://cdn.shopify.com/s/files/1/1275/3323/files/blanketgroup-pinks_1.jpg", "caden-lane-personalized-color-blanket-pink-f5baf0.webp"],
  // Printfresh Long Cotton Robe
  ["https://cdn.shopify.com/s/files/1/1543/8719/products/Printfresh_Tiger-Queen_Jade_Robe_PJ13TQ-JD_009.jpg", "printfresh-long-cotton-robe-1c112a.webp"],
  // Terrain Ruffled Marble Bowl
  ["https://static.shopmy.us/pins/zoom-106276407-1794859725529-84842855_002_b", "terrain-ruffled-marble-bowl-b353c5.webp"],
  // Vuori Logo Hoodie
  ["https://static.shopmy.us/uploads/img-product-1792156479004", "vuori-logo-hoodie-8921ae.webp"],
  // Vuori Women's Relaxed Fit Performance Jogger
  ["https://static.shopmy.us/pins/zoom-107935304-1795122690356-VW303BTH_FA26_W_BOTTOMS_SIDE_3_7cb50704-e7b9-4c71-bf90-c3cf5d721031.png", "vuori-women-s-relaxed-fit-performance-jogger-eedae8.webp"],
  // Fabletics Evolve 3-Pocket Scrub Top, Onyx
  ["https://cdn.fabletics.com/assets/images/skus/TS2500501-0770", "fabletics-evolve-3-pocket-scrub-top-onyx-41ff66.webp"],
  // Fabletics High-Rise Wide Leg Scrub Pant, Onyx
  ["https://cdn.fabletics.com/assets/images/skus/PN2500506-0770", "fabletics-high-rise-wide-leg-scrub-pant-onyx-8d77d5.webp"],
  // Barefoot Dreams CozyChic Ribbed Robe
  ["https://cdn.shopify.com/s/files/1/0270/6977/5965/files/SP25_BDUCC23148_DustyRose_1074_HRW_3.jpg", "barefoot-dreams-cozychic-ribbed-robe-4a57c9.webp"],
  // Elyse Breanne Design Badge Reel
  ["https://cdn.shopify.com/s/files/1/0436/4484/6230/files/BDGR004.jpg", "elyse-breanne-design-badge-reel-a794f1.webp"],
  // Vuori Women's Halo Essential Hoodie
  ["https://static.shopmy.us/pins/zoom-107935469-1795122711385-VW226xBLACKHEATHERxPrimary_78657540.jpg", "vuori-women-s-halo-essential-hoodie-729379.webp"],
  // Sky & Sol Tallow Magnesium Night Balm
  ["https://cdn.shopify.com/s/files/1/0764/9466/8076/files/sky-and-sol-tallow-magnesium-night-balm-6951218.webp", "sky-sol-tallow-magnesium-night-balm-b16ed7.webp"],
  // Eberjey Gisele Short PJ Set, Navy
  ["https://static.shopmy.us/pins/zoom-108002657-1795131003013-49556467_041_b", "eberjey-gisele-short-pj-set-navy-2a60b4.webp"],
  // Weezie Towel Wrap, Daybreak Yellow
  ["https://static.shopmy.us/pins/zoom-108005718-1795131442444-DayBreak-1.jpg", "weezie-towel-wrap-daybreak-yellow-940080.webp"],
  // Barefoot Dreams Men's CozyChic Lite Hoodie
  ["https://static.shopmy.us/uploads/db9b3db2-31ae-4937-996e-78782d8358ecBDMCL21076_CCLMensHoodie_Black0731_2000x2631.png", "barefoot-dreams-men-s-cozychic-lite-hoodie-9e4df2.webp"],
  // Weezie Holiday Kitchen Towel Trio
  ["https://static.shopmy.us/uploads/57605306-b0ce-4bae-a80a-a5f25d2fcde2_festive-trio-3_600x_1010x1010.jpg", "weezie-holiday-kitchen-towel-trio-0ed5b4.webp"],
  // Maisonette Ducks Baby Pajamas
  ["https://static.shopmy.us/pins/zoom-108100673-1795144222288-WXZdEMYzF3p1mC184cAVhLxQo.jpg", "maisonette-ducks-baby-pajamas-642147.webp"],
  // VEVOR Portable Basketball Hoop
  ["https://static.shopmy.us/uploads/img-product-1792439614308", "vevor-portable-basketball-hoop-db3412.webp"],
  // Called to Surf Rainbow Striped Cardigan
  ["https://cdn.shopify.com/s/files/1/3000/9920/files/A_young_woman_wearing_a_modest_rainbow_stripe_button_down_cardigan_with_long_sleeves..jpg", "called-to-surf-rainbow-striped-cardigan-748b11.webp"],
  // Caden Lane Mommy & Me Pointelle Lounge Sets
  ["https://cdn.shopify.com/s/files/1/1275/3323/files/MommyAndMe_RoseGarden_product0001.jpg", "caden-lane-mommy-me-pointelle-lounge-sets-5e7048.webp"],
  // Splendid Sugar Cookie Marna Pillowsoft PJ Set
  ["https://static.shopmy.us/pins/zoom-104382386-1794464488284-web_HO25_RPF2028SE_HKO_4.jpg", "splendid-sugar-cookie-marna-pillowsoft-pj-set-7615a3.webp"],
  // Weezie Baby Hooded Towel, Matcha
  ["https://static.shopmy.us/pins/zoom-108005727-1795131443781-Matcha-1_2b3e3143-2471-4008-b0ec-b0ec0e599494.jpg", "weezie-baby-hooded-towel-matcha-e39877.webp"],
  // Paddywax Smoked Pistachio Cowboy Boot Candle
  ["https://static.shopmy.us/uploads/63ca53c5-0d37-4595-b335-ee61a0fa346b_image-1772082373032", "paddywax-smoked-pistachio-cowboy-boot-candle-34a349.webp"],
  // Modern Sprout Hydroponic Grow Kit, Cactus
  ["https://static.shopmy.us/uploads/img-product-1793668113498", "modern-sprout-hydroponic-grow-kit-cactus-71ec42.webp"],
  // Modern Sprout Creative Archetype Seed Balls, Set of 5
  ["https://static.shopmy.us/uploads/img-product-1794774025652", "modern-sprout-creative-archetype-seed-balls-set-of-7db2e8.webp"],
  // Southern Tide Team Colors Runaround Quarter Zip
  ["https://static.shopmy.us/uploads/img-product-1758383704156", "southern-tide-team-colors-runaround-quarter-zip-0f6be4.webp"],
  // Aunt Sally's Creole Pralines Aunt Sally's Creamy Classic Pralines - Box of 12
  ["https://goldbelly.imgix.net/uploads/showcase_media_asset/image/95943/creamy-classic-pralines-box-of-12.cfaa56fc14fda975e48dd34e8fcc9589.png", "aunt-sally-s-creole-pralines-aunt-sally-s-creamy-c-15e04c.webp"],
  // Foton Pearled Candle, 18 oz
  ["https://cdn.shopify.com/s/files/1/0568/9776/5573/files/18oz_Unscented_Colored_with_Swatch_-_White.png", "foton-pearled-candle-18-oz-85a43b.webp"],
  // Southern Tide Levitt Lounge Pant
  ["https://static.shopmy.us/uploads/img-product-1763060984280", "southern-tide-levitt-lounge-pant-551fb3.webp"],
  // Barefoot Dreams CozyChic Cotton Long Cardigan
  ["https://cdn.shopify.com/s/files/1/0270/6977/5965/files/BDWNV27078_DeepGarnet_6562_W.jpg", "barefoot-dreams-cozychic-cotton-long-cardigan-6ccf4c.webp"],
  // Chewy Solid Wood Removable Bolster Cat Window Perch
  ["https://static.shopmy.us/pins/zoom-103905618-1794379690182-069e78cb-0d47-7a90-8000-3d66b9a9388a._AC_SS1800_V1_.jpg", "chewy-solid-wood-removable-bolster-cat-window-perc-a831f4.webp"],
  // Tushbaby Tushpuppy Hip Seat Pet Carrier
  ["https://cdn.shopify.com/s/files/1/0060/9982/8802/files/1_1d893b4f-034d-476e-b67f-7a8901cb652a.png", "tushbaby-tushpuppy-hip-seat-pet-carrier-31d46a.webp"],
  // Huk Pursuit Hoodie
  ["https://static.shopmy.us/pins/zoom-107794758-1795108334212-00000000_zi_658f3e74-aab2-41ce-a7b2-331ee6d6c4bd.jpg", "huk-pursuit-hoodie-f6d950.webp"],
  // Nike Sportswear Club Fleece Hoodie
  ["https://static.shopmy.us/uploads/2a8cddc4-4db4-4479-ab05-24d03633871eimgi_1_M%2BCLUB%2BBB%2BHOODIE%2BCWASH.png", "nike-sportswear-club-fleece-hoodie-b44dcb.webp"],
  // Hickory Farms Savory Snacks Gift Box
  ["https://static.shopmy.us/pins/zoom-108165589-1795157355359-522c0afc-1816-4611-a47d-14473b4ecb9b.f34c4828ce66a07183ce544443810628.jpeg", "hickory-farms-savory-snacks-gift-box-d4132e.webp"],
  // Old Navy High-Waisted Wow Wide-Leg Jeans
  ["https://static.shopmy.us/uploads/1dd59d27-2c41-45e5-af53-51d0877c1950_cn61704405_1605x2140.png", "old-navy-high-waisted-wow-wide-leg-jeans-5e16a8.webp"],
  // Paddywax Sweet Like Peppermint Candle
  ["https://static.shopmy.us/uploads/6bf7fbb4-6ccc-41ff-9fe2-2614f404c0f7_image-1790168566381", "paddywax-sweet-like-peppermint-candle-64753a.webp"],
  // AeroPress Clear Coffee Press
  ["https://static.shopmy.us/uploads/21aa3a79-d9f9-46aa-b7ec-43dd0c2fc390_aeropress-clear-coffee-press-xl.jpg", "aeropress-clear-coffee-press-473649.webp"],
  // FOR HER 11-21 (the owner's 14 ShopMy saves, scripts/giftGuideHer1121.mjs): Apple Vision cutouts unless noted.
  // On Cloud 6 Sneakers, Glacier/White
  ["https://static.shopmy.us/pins/zoom-108613972-1795240704146-3MF10070_050", "on-cloud-6-sneakers-glacier-white-4f6466.webp"],
  // BIODANCE Hydro Cera-Nol Real Deep Mask (flood-filled from its white ground; Vision lifted only the box art)
  ["https://static.shopmy.us/uploads/c5e32645-7fc2-4c8a-af7f-d12b9c83bc61imageye___-_imgi_1_4201001452-847__1.jpeg", "biodance-hydro-cera-nol-real-deep-mask-08b369.webp"],
  // Hatch Restore 3, Putty
  ["https://static.shopmy.us/pins/zoom-108613500-1795240519319-R3_Putty.jpg", "hatch-restore-3-putty-37e619.webp"],
  // Ember Mug 2, Brown
  ["https://static.shopmy.us/pins/zoom-108613356-1795240468332-17103719_fpx.tif", "ember-mug-2-6dfd0f.webp"],
  // Owala FreeSip 24 oz, Open Air
  ["https://static.shopmy.us/pins/zoom-108613192-1795240422444-C07940_450", "owala-freesip-24-oz-open-air-3af608.webp"],
  // Therabody Theragun Mini
  ["https://static.shopmy.us/pins/zoom-108612982-1795240352615-253765107_0435.jpg", "therabody-theragun-mini-a30abd.webp"],
  // Camp Snap CS-8 Micro Video Camera Keychain
  ["https://static.shopmy.us/pins/zoom-106643598-1794927315931-micro1.jpg", "camp-snap-cs-8-micro-video-camera-keychain-60114e.webp"],
  // Camp Snap CS-8 Micro, all seven colors with the blind box (owner 11-22 #9 "for camp snap choose a better picture":
  // the cameras, not only the box). campsnapphoto.com's own transparent product art from the CS-8 Micro page; its white
  // "Meet the CS-8 Micro" title and the rainbow stripe behind the cameras erased, no Vision pass.
  ["https://cdn.shopify.com/s/files/1/0744/7383/2752/files/header_d29d6334-ecd6-41de-ad9f-68ae82d94846.png", "camp-snap-cs-8-micro-all-colors-778dd0.webp"],
  // Stanley All Day Julienne Midi Cooler
  ["https://www.rei.com/media/40f2076a-b808-4b12-b912-240e6fa0e847", "stanley-all-day-julienne-midi-cooler-792e50.webp"],
  // YETI Camino 35 Carryall, Cape Taupe
  ["https://static.shopmy.us/uploads/pretty-prod-1787425474692", "yeti-camino-35-carryall-cape-taupe-2e1972.webp"],
  // BaubleBar Fallon 14K Gold Bezel Earrings
  ["https://static.shopmy.us/uploads/adc16a77-2764-49c6-8995-55c0e42754c9_s-blob-v1-IMAGE-DBeu-uRDNQQ.png", "baublebar-fallon-gold-bezel-earrings-099398.webp"],
  // Shark Depuffi Hot & Cold Face Sculpting Tool
  ["https://asset.sephora.co.uk/img/prod/pid/P1000211062/114692_media_principal_extendedaten_gb_0_extended_06-05-26-09-52-04.jpg", "shark-depuffi-hot-cold-face-tool-154ac1.webp"],
  // CurrentBody LED Red Light Therapy Face Mask
  ["https://static.shopmy.us/uploads/pretty-prod-1789545457784", "currentbody-led-red-light-face-mask-86c492.webp"],
  // UGG Goldenstar Evelina Clog, Beige
  ["https://static.shopmy.us/pins/zoom-108604684-1795237968140-108971391_025_b", "ugg-goldenstar-evelina-clog-beige-39d6c0.webp"],
  // Lola Blankets Original Throw (flood-filled, grey shadow removed; Vision lifted only the label)
  ["https://static.shopmy.us/uploads/346f926f-f41b-444e-b686-921455d30264_74A53B12-D898-44DD-8ADB-BBB0CD895907.jpg", "lola-blankets-original-throw-green-ac1ca0.webp"],
  // COMMISSION SWITCHES 11-21 (same item, better-paying store; scripts/giftGuideHer1121.mjs, scripts/giftGuideHimKids1121.mjs).
  // Each photo is from the new store's own product page (never Amazon's), Apple Vision cutout, checked on red.
  // XTRATUF Men's Ankle Deck Boot, Chocolate/Tan, style 22734 (xtratuf.com grey-backdrop main photo; Him, switched from Amazon 11-21)
  ["https://cdn.shopify.com/s/files/1/0676/1385/1803/files/22734_gray_main_720x720_4234e2d7-b576-4907-bb67-594af369ef72.jpg", "xtratuf-ankle-deck-boot-chocolate-tan-595c49.webp"],
  // RATE SWITCHES 11-21 night (Commission-rates-search-1121-night.md): the new store's own photo, Apple Vision cutout unless noted.
  // Keys drop the query (cutoutPhoto matches on the URL before "?"); each was fetched at its size query (wid=1000 / w=1000 / fmt=png).
  ["https://media.tractorsupply.com/is/image/TractorSupplyCompany/6017105", "segway-ninebot-s2-black-f9ce47.webp"],
  ["https://cdn.shopify.com/s/files/1/0676/1385/1803/files/XMABMOB_gray_main_720x720_d16b4d27-7fc1-4833-a83f-06939c86fdb4.jpg", "xtratuf-mossy-oak-bottomland-ankle-deck-boot-73b7f0.webp"],
  ["https://cdn.shopify.com/s/files/1/0676/1385/1803/files/XMW900_gray_main_1400x1400_52c3f283-fa90-4227-8a07-ddfdcbc1acc6.jpg", "xtratuf-wheelhouse-ankle-deck-boot-brown-dee391.webp"],
  ["https://cdn.shopify.com/s/files/1/0676/1385/1803/files/xmadbc90_g.jpg", "xtratuf-fleece-lined-ankle-deck-boot-bison-duck-camo-794d85.webp"],
  ["https://media.jdsports.com/i/jdsports/NF0A8CHE_001_P3", "the-north-face-box-cuffed-beanie-black-a154ca.webp"],
  ["https://cdn.shopify.com/s/files/1/0917/5998/files/TH-CDC_Flatlay.jpg", "burlebo-thermal-hoodie-classic-deer-camo-a4b143.webp"],
  ["https://cdn.shopify.com/s/files/1/0618/7116/1562/files/850073050828_1.png", "salt-stone-saffron-cedar-body-mist-6ca5e7.webp"],
  // Ulta's photo is already transparent: its own alpha, cropped (a Vision pass cut the printed gift box away).
  ["https://media.ulta.com/i/ulta/2661577", "loccitane-softening-almond-trio-ec34ec.webp"],
  // NIGHT LINKS 11-21 (Commission-links-1121-night.md): each the new store's own photo (or yeti.com's), transparent PNG or Apple Vision.
  // YETI Tundra 45, Olive/King Crab Orange (yeti.com)
  ["https://yeti-webmedia.imgix.net/asset/5a5ec195-f5d7-414f-b324-0e95c378c9a5/W/Site_Studio_Hard_Coolers_Tundra_45_2026_Hunt_Front_070_B_2400x2400.png", "yeti-tundra-45-olive-king-crab-bf4a1b.webp"],
  // YETI LoadOut GoBox 60, King Crab Orange (yeti.com)
  ["https://yeti-webmedia.imgix.net/asset/6d2ff9b9-6fa5-48cd-b4d5-09f7576bc754/W/220027_site_studio_Loadout_GoBox_60_King_Crab_Front_Closed_1182_Primary_B_2400x2400.png", "yeti-loadout-gobox-60-king-crab-91286e.webp"],
  // YETI LoadOut GoBox 30, King Crab Orange (yeti.com)
  ["https://yeti-webmedia.imgix.net/asset/97d8ceab-2ea8-4e68-ab47-72162d713c1b/W/220027_site_studio_Loadout_GoBox_30_King_Crab_Front_Closed_1202_Primary_B_2400x2400.png", "yeti-loadout-gobox-30-king-crab-604de5.webp"],
  // YETI Panga 100L Duffel, Tan (yeti.com)
  ["https://yeti-webmedia.imgix.net/asset/24be88ce-af77-44b9-adb1-37a72dd2c382/W/site_studio_Panga_100L_Duffel_Tan_Front_0227_Primary_B_2400x2400.png", "yeti-panga-100-tan-c4cffa.webp"],
  // YETI Crossroads 22in Luggage, Olive (yeti.com)
  ["https://yeti-webmedia.imgix.net/m/5334b4066c200f9/W-site_studio_Bags_22_Luggage_Olive_Front_00115_Primary_B_2400x2400.png", "yeti-crossroads-22-luggage-olive-d1a73e.webp"],
  // YETI Crossroads 60L Duffel, Cape Taupe (yeti.com)
  ["https://yeti-webmedia.imgix.net/asset/9d27db5c-7b05-4219-83e0-e35ee2c57234/W/site_studio_soft_goods_Bags_60L_Duffel_Cape_Taupe_Front_00011_Primary_B_2400x2400.png", "yeti-crossroads-60l-duffel-cape-taupe-17358e.webp"],
  // YETI Sidekick Dry 3L, Olive (yeti.com)
  ["https://yeti-webmedia.imgix.net/asset/74b4454a-9c99-4b8b-9967-8eff2a9793a1/W/site_studio_Bags_Sidekick_Dry_3L_Olive_Front_3657_Primary_B_2400x2400.png", "yeti-sidekick-dry-3l-olive-967bea.webp"],
  // YETI Rambler 20 oz, Upland Bird (yeti.com)
  ["https://yeti-webmedia.imgix.net/asset/31f78bf9-5319-4ef1-9e33-be99bb82a8c6/W/Site_Studio_Drinkware_Rambler_Tumbler_20oz_Upland_Bird_Front_1256_B_2400x2400.png", "yeti-rambler-20-upland-bird-2737f6.webp"],
  // YETI Rambler 12 oz Colster, Olive/King Crab Orange (yeti.com)
  ["https://yeti-webmedia.imgix.net/asset/d8bd6d31-2b1e-42b9-b993-7604c58d92c1/W/Site_Studio_Drinkware_Rambler_Colster_2-0_12oz_2026_Hunt_Front_480_B_2400x2400.png", "yeti-rambler-colster-12-olive-king-crab-d48dfe.webp"],
  // YETI Hopper Flip 12, Wetlands Camo (Tractor Supply item 2580429)
  ["https://media.tractorsupply.com/is/image/TractorSupplyCompany/2580429", "yeti-hopper-flip-12-wetlands-camo-66d31d.webp"],
  // YETI Roadie 15, Wetlands Camo (Tractor Supply item 2581814)
  ["https://media.tractorsupply.com/is/image/TractorSupplyCompany/2581814", "yeti-roadie-15-wetlands-camo-1a27dd.webp"],
  // Turtlebox Gen 3, Tan (onwardreserve.com)
  ["https://cdn.shopify.com/s/files/1/2117/2759/files/tan_59e105ca-50c6-4429-9dcb-6465e0c50aea.jpg", "turtlebox-gen-3-tan-cf0e32.webp"],
  // YETI Roadie 32 Wheeled Cooler, Navy (yeti.com; the link goes to L.L.Bean)
  ["https://yeti-webmedia.imgix.net/asset/79f95551-0ac4-4ec6-a3d9-fc879fd507ca/W/site_studio_hard_goods_Roadie_32_Navy_3QTER_Basket_4248_Primary_B_2400x2400.png", "yeti-roadie-32-navy-d2c9d8.webp"],
  // Crocs Dylan Platform Clog, Sepia (crocs.com transparent product photo)
  ["https://media.crocs.com/images/t_standard/products/209869_2EY_ALT140-Transparent/crocs", "crocs-dylan-platform-clog-sepia-03b684.webp"],
  // TATCHA The Kissu Lip Mask (tatcha.com main photo)
  ["https://cdn.shopify.com/s/files/1/0949/3328/7221/files/TheKissuLipMask-pdp-Aug26-Omi-FullSize-MainImage-1200x1200.jpg", "tatcha-kissu-lip-mask-306203.webp"],
  // L'OCCITANE Shea Butter Classics Gift Set (anthropologie.com boxed-set photo, reflection left out)
  ["https://images.urbndata.com/is/image/Anthropologie/114587041_030_b2", "loccitane-shea-butter-classics-gift-set-5532cc.webp"],
  // Therabody Theragun Prime (6th Generation), Black (exclusivebeautyclub.com photo)
  ["https://cdn.shopify.com/s/files/1/2959/8080/files/therabody-theragun-prime-massage-gun-black.png", "therabody-theragun-prime-6th-gen-e4ad1b.webp"],
  // LaCrosse Men's Grange 18" Rubber Boot, OD Green (dillards.com photo)
  ["https://dimg.dillards.com/is/image/DillardsZoom/zoom/lacrosse-mens-grange-18-tall-waterproof-rubber-hunting-work-boots/00000000_zi_ac01ed80-ad36-4d40-8cca-066a3f05fcbd.jpg", "lacrosse-grange-18-rubber-boot-906f98.webp"],
  // BIODANCE Hydro Cera-Nol Real Deep Mask, 4 sheets (iherb.com photo, white gaps cleared; switched from Sephora UK 11-21)
  ["https://cloudinary.images-iherb.com/image/upload/f_auto,q_auto:eco/images/bdo/bdo36097/l/19.jpg", "biodance-hydro-cera-nol-real-deep-mask-4-sheets-5ff79f.webp"],
  // BIODANCE Hydro Cera-Nol Real Deep Mask, 4 Pack (owner 11-22 #2 "find a better picture": the iHerb shot was four loose
  // sachets): Sephora US's own front-of-pack photo (sku 2865152, the 4-sheet box with a sachet in front). Its white box
  // sits on pure white, so the background is the white flooded in from the border plus the Vision mask, not Vision alone.
  ["https://www.sephora.com/productimages/sku/s2865152-main-zoom.jpg", "biodance-hydro-cera-nol-real-deep-mask-4-pack-1f3e99.webp"],
  // Stanley All Day Julienne Midi Cooler, Cream (stanley1913.com photo, already transparent; cropped only)
  ["https://cdn.shopify.com/s/files/1/0375/3269/6635/files/Web_PNG_Square-The_All-Day_Julienne_Midi_Cooler_12QT_-_Cream_-_Front.png", "stanley-all-day-julienne-midi-cooler-cream-309bba.webp"],
  // FOR HIM and FOR KIDS 11-21 (the owner's ShopMy saves, scripts/giftGuideHimKids1121.mjs): Apple Vision cutouts unless noted.
  // smathers branson duck decoys key fob
  ["https://static.shopmy.us/pins/zoom-108628349-1795247477620-DuckDecoys_AntiqueBlue__KeyFob_Primary_LowRes_c251e80f-b48c-4193-88c2-0b366856e967.jpg", "smathers-branson-duck-decoys-key-fob-f959a7.webp"],
  // smathers branson camo needlepoint belt
  ["https://static.shopmy.us/uploads/img-product-1792092560933", "smathers-branson-camo-needlepoint-belt-9362af.webp"],
  // phils face beard serum
  ["https://static.shopmy.us/pins/zoom-108626053-1795245908121-FaceBeardSerum.jpg", "phils-face-beard-serum-c7d424.webp"],
  // dr squatch fresh falls bar soap (flood filled from its white ground; Vision lifted only the logo)
  ["https://static.shopmy.us/pins/zoom-108626008-1795245889562-iewmi44ymwp5whivvent.jpg", "dr-squatch-fresh-falls-bar-soap-655c35.webp"],
  // dr squatch hand body lotion
  ["https://static.shopmy.us/pins/zoom-108626036-1795245900235-scay0j7x7kubjvla5qrv.jpg", "dr-squatch-hand-body-lotion-337147.webp"],
  // method men body wash sea surf
  ["https://static.shopmy.us/pins/zoom-108625988-1795245880004-qtvoydnznvaowxmbx9or.jpg", "method-men-body-wash-sea-surf-7c385f.webp"],
  // clinique for men oil free moisturizer
  ["https://www.clinique.com/cdn/shop/files/cl_sku_V2Y701_3000x3000_0.png", "clinique-for-men-oil-free-moisturizer-0b9a93.webp"],
  // clinique for men post shave soother
  ["https://www.clinique.com/cdn/shop/files/cl_sku_651705_3000x3000_0.png", "clinique-for-men-post-shave-soother-3ebdc1.webp"],
  // steffi love baby doctor playset
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/eWo2uVncVtpsQvebn-mR5bF0A.jpg", "steffi-love-baby-doctor-playset-6217a1.webp"],
  // mentari puppy on wheels
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/0dnFbFKBx5K6e6OmCfMNzo-dI.jpg", "mentari-puppy-on-wheels-90b238.webp"],
  // tender leaf rocket construction
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/1ZzbSn-AD4C1Zcfr2WzDUTQmE.jpg", "tender-leaf-rocket-construction-f554d4.webp"],
  // mentari wooden ramp racer
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/CaauQ70t8wMJ7uoE4RIz-0T7I.jpg", "mentari-wooden-ramp-racer-daccf5.webp"],
  // colored organics truck bath toys
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/DbI113V-lJpF_YY2t9LI_4_q4.jpg", "colored-organics-truck-bath-toys-73c1cf.webp"],
  // asweets round around
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/ASDi5ER268eeqg9QDRplkfnBw.jpg", "asweets-round-around-7d804b.webp"],
  // asweets sand and water table
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/e3bkcRFq2cOoChymkqAzOUnxU.jpg", "asweets-sand-and-water-table-4fc56a.webp"],
  // highwaykick 1 scooter ash
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/07fMtvSKy51XUzMcnMjlI4vks.jpg", "highwaykick-1-scooter-ash-467e09.webp"],
  // freddo 3 wheel balance bike
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/OED6YgUaANM9D31fVA1qZUCTA.jpg", "freddo-3-wheel-balance-bike-b29eb6.webp"],
  // model u horse ride on
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/xuh1iRemTEjNomia7C6j_bKqU.jpg", "model-u-horse-ride-on-aac217.webp"],
  // hape captains rocking boat
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/EP6NaZng2SVj-x3HxemGP-5QQ.jpg", "hape-captains-rocking-boat-6e6b18.webp"],
  // bits bows babys 1st christmas tote
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/HtPxvujQFBYNQ2lbeag2NGhew.jpg", "bits-bows-babys-1st-christmas-tote-83998c.webp"],
  // nellapima wooden toys gown
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/YVDrFHlUiF5bHBL0uzS5MXo_w.jpg", "nellapima-wooden-toys-gown-295613.webp"],
  // plantoys dancing alligator
  ["https://static.shopmy.us/pins/zoom-108632104-1795250093805-DancingAlligator-5105-Main-sq.jpg", "plantoys-dancing-alligator-20c33e.webp"],
  // melissa doug wood furnished mansion
  ["https://assets.wfcdn.com/im/45146626/compr-r85/4085/408563114/Wood+Furnished+Mansion.jpg", "melissa-doug-wood-furnished-mansion-825096.webp"],
  // melissa doug shopping cart
  ["https://assets.wfcdn.com/im/84968246/compr-r85/1747/174755531/Preschool+Pretend+Grocery+Shopping+Accessories+with+Kitchen+Accessories.jpg", "melissa-doug-shopping-cart-c485e9.webp"],
  // HIM 11-21 (the rest of her ShopMy saves, Apple Vision cutouts)
  // sb rainbow trout tumbler
  ["https://static.shopmy.us/pins/zoom-108628554-1795247624550-RainbowTrout_ClassicNavy__TumblerwithLid_LowRes.jpg", "sb-rainbow-trout-tumbler-175288.webp"],
  // sb redfish bottle opener
  ["https://static.shopmy.us/pins/zoom-108628535-1795247604494-Redfish_Dark_Navy__Bottle_Opener_Low_Res.jpg", "sb-redfish-bottle-opener-52c731.webp"],
  // sb redfish key fob
  ["https://static.shopmy.us/pins/zoom-108628533-1795247603379-Redfish_Dark_Navy__Key_Fob_Primary_Low_Res.jpg", "sb-redfish-key-fob-1f91a1.webp"],
  // sb fishing flies coasters
  ["https://static.shopmy.us/pins/zoom-108628457-1795247557821-Fishing_Fly_Black__Coaster_Primary_Low_Res.jpg", "sb-fishing-flies-coasters-f66b87.webp"],
  // sb upland shoot tumbler
  ["https://static.shopmy.us/pins/zoom-108628432-1795247539414-UplandShoot_Multi__TumblerwithLid_LowRes.jpg", "sb-upland-shoot-tumbler-f4bc50.webp"],
  // sb upland shoot key fob
  ["https://static.shopmy.us/pins/zoom-108628429-1795247534926-Upland_Shoot_Multi__Key_Fob_Primary_Low_Res.jpg", "sb-upland-shoot-key-fob-10774f.webp"],
  // sb upland shoot card wallet
  ["https://static.shopmy.us/pins/zoom-108628421-1795247530982-Upland_Shoot_CCW_Low_Res.jpg", "sb-upland-shoot-card-wallet-8310db.webp"],
  // sb upland shoot can cooler
  ["https://static.shopmy.us/pins/zoom-108628411-1795247528384-Upland_Shoot_Multi__Can_Cooler_Primary_Low_Res.jpg", "sb-upland-shoot-can-cooler-7f5371.webp"],
  // sb upland shoot sunglass strap
  ["https://static.shopmy.us/pins/zoom-108628379-1795247500915-Upland_Shoot_Multi__Sunglass_Straps_Primary_Low_Res.jpg", "sb-upland-shoot-sunglass-strap-b75498.webp"],
  // sb wood duck bottle opener
  ["https://static.shopmy.us/pins/zoom-108628348-1795247475480-WoodDuckDecoy_AntiqueBlue__BottleOpener_LowRes_f009c4b4-eb66-4d44-b476-0fec3a2f3d84.jpg", "sb-wood-duck-bottle-opener-5cb78a.webp"],
  // sb monogrammed valet tray
  ["https://static.shopmy.us/pins/zoom-108628058-1795247283281-ValetTray_ChestnutWood__FramedEdenMonogram_LowRes.jpg", "sb-monogrammed-valet-tray-019c7d.webp"],
  // sb monogrammed coasters
  ["https://static.shopmy.us/pins/zoom-108628052-1795247281134-CoasterSet_CircleSans48_MonogramBlueberryMelon_LowRes_df4b15df-1cf6-4073-b69b-5a3ad20aa27d.jpg", "sb-monogrammed-coasters-c0421f.webp"],
  // sb monogrammed key fob
  ["https://static.shopmy.us/pins/zoom-108628047-1795247277928-KeyFob_Block10_MonogramBlueberrywhite_LowRes_22103605-b81e-4f6b-b8a6-31809f82245c.jpg", "sb-monogrammed-key-fob-175faf.webp"],
  // dr squatch face wash
  ["https://static.shopmy.us/pins/zoom-108626037-1795245901003-s9tzcdtbcihhguemerog.jpg", "dr-squatch-face-wash-febf5a.webp"],
  // dr squatch total moisture soap
  ["https://static.shopmy.us/pins/zoom-108625979-1795245875843-Unscented_Shea_Butter_3.png", "dr-squatch-total-moisture-soap-afb564.webp"],
  // KIDS 11-21 (the rest of her saves; Apple Vision cutouts, the swing car with its floor reflection erased, the club chair without its props)
  // freddo swing car side
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/x2IuT5-1A8vUEdadpwkoOvMBw.jpg", "freddo-swing-car-side-6bd8af.webp"],
  // model u zebra ride on
  ["https://cdn.shopify.com/s/files/1/0583/2323/8975/files/unORD3VQuzDRRzbMq1w_2taVM_6b58675d-6a24-48b1-8321-f3c6a6bc0c79.jpg", "model-u-zebra-ride-on-63f18d.webp"],
  // melissa doug jumbo cardboard blocks
  ["https://assets.wfcdn.com/im/03058393/compr-r85/1765/176593778/24+Piece+Melissa+%26+Doug+Jumbo+Cardboard+Blocks+Learning+Tools.jpg", "melissa-doug-jumbo-cardboard-blocks-608ce0.webp"],
  // melissa doug kids club chair
  ["https://assets.wfcdn.com/im/70136508/compr-r85/8084/80848886/7.5+in.+Club+Chair+Kids+Club+Chair-38254990.jpg", "melissa-doug-kids-club-chair-8f6b24.webp"],
  // melissa doug doorbell house
  ["https://slimages.macysassets.com/is/image/MCY/products/2/optimized/1779252_fpx.tif", "melissa-doug-doorbell-house-bd8e8b.webp"],
  // melissa doug magnetic tabletop easel
  ["https://slimages.macysassets.com/is/image/MCY/products/5/optimized/8290245_fpx.tif", "melissa-doug-magnetic-tabletop-easel-a4b2f2.webp"],
  // melissa doug pull back vehicles
  ["https://slimages.macysassets.com/is/image/MCY/products/8/optimized/1836568_fpx.tif", "melissa-doug-pull-back-vehicles-7ca9db.webp"],  // HIM 11-21 PM (owner: "You can list LSU stuff"; "Find a replacement for the yeti backpack one with a price"): Apple Vision cutouts
  // sb lsu card wallet
  ["https://static.shopmy.us/pins/zoom-108628318-1795247451663-LSU_CCW_Primary_LowRes.jpg", "sb-lsu-card-wallet-b17b9d.webp"],
  // sb lsu fairisle ornament
  ["https://static.shopmy.us/pins/zoom-108628311-1795247447134-LSU_Fairisle_Ornament_Purple_White_Cord__Low_Res.jpg", "sb-lsu-fairisle-ornament-4b16b2.webp"],
  // sb lsu bottle opener
  ["https://static.shopmy.us/pins/zoom-108628309-1795247445313-LSU_BottleOpener_Primary_LowRes.jpg", "sb-lsu-bottle-opener-13ce2c.webp"],
  // sb lsu cufflinks
  ["https://static.shopmy.us/pins/zoom-108628296-1795247441296-LSU_Cufflinks_Primary_Low_Res.jpg", "sb-lsu-cufflinks-45a9a7.webp"],
  // sb lsu toiletry bag
  ["https://static.shopmy.us/pins/zoom-108628280-1795247430486-LSU_Toiletry_Bag_Low_Res_695e403b-4296-4008-acf2-a08453c932ec.jpg", "sb-lsu-toiletry-bag-531d88.webp"],
  // sb lsu wallet
  ["https://static.shopmy.us/pins/zoom-108628276-1795247429638-LSU_Wallet_Primary_LowRes_2fc565e0-ca2b-4bf3-9ab3-ea6e42f35e3d.jpg", "sb-lsu-wallet-c3075b.webp"],
  // sb lsu driver headcover
  ["https://static.shopmy.us/pins/zoom-108628274-1795247427405-LSUDHTLowResPrimary.jpg", "sb-lsu-driver-headcover-2e803f.webp"],
  // sb lsu flask
  ["https://static.shopmy.us/pins/zoom-108628018-1795247257926-LSU_Flask_Primary_LowRes.jpg", "sb-lsu-flask-4354f0.webp"],
  // yeti crossroads 22l backpack, alpine brown
  ["https://static.shopmy.us/uploads/pretty-prod-1758467247287", "yeti-crossroads-22l-alpine-brown-468ab3.webp"],
  // owner 11-22 screenshot list (builder-guide-adds-2): Her's new rows in scripts/giftGuideHer1121.mjs, Apple Vision cutouts
  // (scripts/gift-guide-cutout.swift), 400 px transparent WebP, each checked by eye on red and on white.
  ["https://static.shopmy.us/pins/zoom-104053242-1794418576037-71G1Ib2Cp8L._SR960%252C720_.jpg", "ugg-scuffette-ii-chestnut-9f41e6.webp"],
  ["https://cdn.shopify.com/s/files/1/0748/9440/9945/files/KHC-SL001-Solid-Nylon_black_flat-lil_9d810510-219a-4814-b64d-88c4c206413e.jpg", "comrad-knee-high-compression-socks-black-4fe0d0.webp"],
  // Touchland: a border flood-fill cutout (Vision kept only the yellow liquid and dropped the white cap).
  ["https://cdn.shopify.com/s/files/1/0027/5395/3862/files/Desktop_VanillaBlossom_ProductCard.jpg", "touchland-power-mist-vanilla-blossom-986606.webp"],
  ["https://cdn.shopify.com/s/files/1/0751/1575/7852/files/turmeric_latte_massage.jpg", "lush-turmeric-latte-massage-bar-fd98f0.webp"],
  ["https://cdni.llbean.net/is/image/wim/112636_30509_41", "llbean-boat-and-tote-medium-regatta-blue-a81ced.webp"],
  ["https://static.shopmy.us/uploads/pretty-prod-1764601745022", "lululemon-everywhere-belt-bag-black-8182ef.webp"],
  ["https://cdn.shopify.com/s/files/1/0676/1385/1803/files/XWADBC10.jpg", "xtratuf-womens-camp-fleece-ankle-deck-boot-c528b2.webp"],
  ["https://cdni.llbean.net/is/image/wim/520696_48183_41", "llbean-rollneck-sweater-cream-dog-9c6e33.webp"],
  ["https://cdni.llbean.net/is/image/wim/267093_129_41", "llbean-adirondack-barn-coat-dark-khaki-6f5271.webp"],
  ["https://dms.deckers.com/hoka/image/upload/t_product-xlarge-wp/v1/1162012-WWH_1.png", "hoka-bondi-9-womens-white-bbc928.webp"],
  // owner 11-22 him picks (builder-guide-him): Smathers & Branson Tervis, can cooler, card wallet, toiletry bag
  ["https://cdn.shopify.com/s/files/1/0767/9233/2592/files/Mallard_ClassicNavy__TumblerwithLid_LowRes.jpg", "sb-mallard-tervis-tumbler-34e4e6.webp"],
  ["https://cdn.shopify.com/s/files/1/0767/9233/2592/files/World_sBestDad_Royal__TumblerwithLid_LowRes.jpg", "sb-wbd-tervis-tumbler-0e3ef6.webp"],
  ["https://static.shopmy.us/pins/zoom-108108365-1795145239744-Mallard_Classic_Navy__Can_Cooler_Primary_Low_Res.jpg", "sb-mallard-can-cooler-b44a37.webp"],
  ["https://cdn.shopify.com/s/files/1/0767/9233/2592/files/World_sBestDad_Royal__CCW_LowRes.jpg", "sb-wbd-card-wallet-85088f.webp"],
  ["https://cdn.shopify.com/s/files/1/0767/9233/2592/files/Fish_and_Tackle_Dark_Navy__Toiletry_Bag_Low_Res.jpg", "sb-fish-tackle-toiletry-bag-ec6272.webp"],
  // owner 11-22 her PR picks (builder-guide-her3b)
  ["https://beekman1802.com/cdn/shop/files/B18CAFE26-WBC6_1_1.jpg", "beekman-1802-kindness-cafe-6pc-set-ef2030.webp"],
  ["https://cdn.shopify.com/s/files/1/0543/8301/files/GLASS_BALM_INFOGRAPHICS_2000x2000_FIG_V1_FRUIT-_-B-ALM.jpg", "glow-recipe-glass-balm-lip-treatment-8ecb5d.webp"],
  ["https://cdn.shopify.com/s/files/1/0564/0598/3384/files/Low_Res-TZ1018LC-BKIV_F.jpg", "eberjey-gisele-slouchy-pj-set-black-ivory-66d0f3.webp"],
  ["https://cdn.shopify.com/s/files/1/0032/3423/4479/files/BEIS124686-Eastwesttote-Olive-product-front-0310_V1.jpg", "beis-east-to-west-tote-olive-b9796e.webp"],
  ["https://cdn.shopify.com/s/files/1/0347/8496/8840/files/cmi_Jelly_Tote_Main_Image_1_0005_cmi_Jelly_Tote_Twilly_Scarf_Something_Navy_CM059446_1_3f96afae-6486-4862-8af0-e5591d907c28.jpg", "case-mate-jelly-tote-navy-0568c9.webp"],
  ["https://cdn.shopify.com/s/files/1/0105/2265/6823/files/NATR-Multi-Peptide_Serum_Front_capoff_primary_bone.webp", "naturium-multi-peptide-advanced-serum-2ba7ff.webp"],
  ["https://cdn.shopify.com/s/files/1/0275/4822/1505/files/MBM_MMLWCE_PACKSHOT_BISQUE.jpg", "makeup-by-mario-master-mattes-cream-eyeshadow-e8b826.webp"],
  ["https://www.youthtothepeople.com/dw/image/v2/AAFM_PRD/on/demandware.static/-/Sites-yttp-master-catalog/default/dwad62d71c/products/YTTP-10100/2026/ALT0-0810834030087--PACKSHOT.jpg", "yttp-superfood-cleanser-b7f8c7.webp"],
  ["https://images.urbndata.com/is/image/Anthropologie/84139617_011_b14", "capri-blue-volcano-capiz-jar-candle-9622a2.webp"],
  ["https://cdn.shopify.com/s/files/1/0941/4996/files/INSULATED-LUNCH-BAG-POLKA-DOT-FRONT_c2dd954c-ab3e-48d7-bdb7-cc91f99b1cb8.jpg", "calpak-insulated-lunch-bag-polka-dot-a96450.webp"],
  ["https://cdn.shopify.com/s/files/1/0254/5969/files/2200CHALK_shot2.jpg", "oofos-ooahh-plus-slide-chalk-43bce9.webp"],
  ["https://cdn.shopify.com/s/files/1/0328/0021/files/SLIP_S24_PC_QUEEN_SEABREEZE_SHOT-1.jpg", "slip-queen-pillowcase-seabreeze-00b729.webp"],
  ["https://cdn.shopify.com/s/files/1/0088/0368/0319/files/TheSilkPillowcase-ONGREY1_68723556-7c9d-41ed-aeac-bfc8cd57bc24.png", "crown-affair-silk-pillowcase-83db7e.webp"],
  ["https://cdn.shopify.com/s/files/1/0254/5969/files/1203NOLEOPD_shot2.jpg", "oofos-oocloog-nomad-leopard-0ce0f4.webp"],
  ["https://cdn.shopify.com/s/files/1/0767/9233/2592/products/Home_Sweet_Home_Valet_Tray_Low_Res.jpg", "smathers-home-sweet-home-valet-tray-80fc36.webp"],
  ["https://cdn.shopify.com/s/files/1/0283/0185/2747/files/global_images-818262023879-1.jpg", "patchology-rose-fingers-hand-mask-ff564d.webp"],
  ["https://cdn.shopify.com/s/files/1/0267/5746/4148/files/115932_G_01_Accent_Vis.jpg", "baublebar-mini-spaced-letter-necklace-85c839.webp"],
  ["https://assets.wfcdn.com/im/01322405/compr-r85/2562/256287082/Step2+Up+&+Down+Platinum+Edition+Kids+Outdoor+Roller+Coaster.jpg", "step2-up-down-roller-coaster-wayfair-a1.webp"],
  ["https://assets.wfcdn.com/im/04010235/compr-r85/1549/154922896/Step2+Play+&+Shade+Pool+with+Umbrella.jpg", "step2-play-shade-pool-wayfair-a2.webp"],
  ["https://assets.wfcdn.com/im/06003087/compr-r85/2642/26426235/Step2+Naturally+Playful+Kids+Rectangle+Picnic+Table+with+Umbrella.jpg", "step2-picnic-table-umbrella-wayfair-a3.webp"],
  ["https://assets.wfcdn.com/im/91322669/compr-r85/3379/337962490/Step2+Play+and+Fold+Jr.+Slide+and+Outdoor+Climber+for+Toddlers.jpg", "step2-play-fold-jr-slide-wayfair-a4.webp"],
  ["https://assets.wfcdn.com/im/24091129/compr-r85/2504/250478864/Step2+Crabbie+Sandbox+Plastic+Toddler+Outdoor+Sand+Box+with+Cover.jpg", "step2-crabbie-sandbox-wayfair-b1.webp"],
  ["https://assets.wfcdn.com/im/07610885/compr-r85/2501/250137763/Step2+Infant+Plastic+Bucket+Swing.jpg", "step2-infant-bucket-swing-wayfair-b2.webp"],
  ["https://assets.wfcdn.com/im/81918077/compr-r85/2501/250137563/Step2+Wagon+for+Two+Blue+2+Seat+Toddler+Outdoor+Riding+Toy.jpg", "step2-wagon-for-two-wayfair-b3.webp"],
  ["https://assets.wfcdn.com/im/11517987/compr-r85/2502/250235023/Step2+All+Around+Red+Easel+for+Two+Folding+Board+Easel.jpg", "step2-all-around-easel-wayfair-b4.webp"],
  ["https://assets.wfcdn.com/im/45408439/compr-r85/2500/250031609/Step2+Panda+Climber+Outdoor+Climbing+Toy+for+Toddlers.jpg", "step2-panda-climber-wayfair-b5.webp"],
  ["https://assets.wfcdn.com/im/96916567/compr-r85/2500/250033102/Step2+Gray+2-in-1+Toy+Box.jpg", "step2-2in1-toy-box-wayfair-b6.webp"],
  ["https://slimages.macysassets.com/is/image/MCY/products/7/optimized/26752727_fpx.tif", "play22usa-10ft-hoop-macys-b7.webp"],
  ["https://target.scene7.com/is/image/Target/GUEST_e24e9f30-ae18-4fd5-b2c0-e0bee49629b0", "step2-rain-showers-target-c1.webp"],
  ["https://static.shopmy.us/uploads/pretty-prod-1764597442673", "burts-bees-little-ducks-c1.webp"],
  ["https://static.shopmy.us/pins/zoom-108100673-1795144222288-WXZdEMYzF3p1mC184cAVhLxQo.jpg", "maisonette-american-ducks-c1.webp"],
  ["https://static.shopmy.us/pins/zoom-107895388-1795118461682-6165186", "duck-commander-starter-call-c1.webp"],
  // Brand photos for two Amazon picks (AMAZON_BRAND_PHOTOS_1122 below; links audit 1122 night #5).
  ["https://cdn.shopify.com/s/files/1/0022/5345/5462/files/8_5352e343-c7d3-4ae9-ab57-5bd135bb384a.webp", "bedsure-bubble-faux-fur-throw-tie-dye-taupe-1c71ad.webp"],
  ["https://cdn.shopify.com/s/files/1/0788/5979/files/pro-houndstooth-cabretta-leather-golf-gloves-black-2-pack-804577.jpg", "mvp-pro-houndstooth-cabretta-golf-gloves-black-287969.webp"],
]);

// The owner's launch-day adds (11-22) keep their cutouts beside their rows (scripts/giftGuideOwnerAdds1122.mjs).
for (const [from, file] of ADDS_CUTOUTS_1122) CUTOUTS_1120.set(from, file);
// The owner's 11-23 keeps whose links were made later keep theirs beside their rows (scripts/giftGuideOwnerKeeps1123.mjs).
for (const [from, file] of LINKS_CUTOUTS_1123) CUTOUTS_1120.set(from, file);
// The owner's 11-24 switches and Macy's adds keep theirs beside their rows (scripts/giftGuideOwner1124.mjs).
for (const [from, file] of CUTOUTS_1124) CUTOUTS_1120.set(from, file);
// The 11-29 Amazon -> Walmart switches keep theirs beside their rows (scripts/giftGuideWalmart1129.mjs).
for (const [from, file] of WALMART_CUTOUTS_1129) CUTOUTS_1120.set(from, file);

/**
 * BRAND PHOTOS ON AMAZON PICKS (links audit 1122 night #5; owner 2026-11-22 8:58 PM pop-up, "Brand photo cutout"). These
 * owner picks link to Amazon, but every photo in their Amazon listing has a background (a room, a grey square) and Amazon
 * photos are never edited. So each shows the BRAND'S OWN photo of the same product, cut out like any other (the brand
 * URL -> file pair is in CUTOUTS_1120 above). Keyed by ASIN; narrow on purpose: the Her/Him guards list these ids and
 * fail both ways (an id here whose pick is gone, or an Amazon pick off Amazon's photo that is not here).
 *   B0F5N7S36V Bedsure Bubble Faux Fur Christmas Throw, Tie-dye Taupe (Her): bedsurehome.com, its Tie-dye Taupe / Throw photo
 *   B0D9PX9RBD MVP PRO Houndstooth Cabretta Golf Gloves, Black 2-Pack (Him): modestvintageplayer.com, its Black (2 Pack) photo
 * No brand photo was found for Yoosteel, Talk About Good!, PULIDIKI (its site reuses the Amazon photos) or the Rolling Grill
 * Basket (no brand), so those keep Amazon's photo.
 */
export const AMAZON_BRAND_PHOTOS_1122 = {
  B0F5N7S36V: "https://cdn.shopify.com/s/files/1/0022/5345/5462/files/8_5352e343-c7d3-4ae9-ab57-5bd135bb384a.webp",
  B0D9PX9RBD: "https://cdn.shopify.com/s/files/1/0788/5979/files/pro-houndstooth-cabretta-leather-golf-gloves-black-2-pack-804577.jpg",
};

/** The photo to show for `image`: its transparent cutout when one exists, else `image` itself. */
export const cutoutPhoto = (image) => {
  if (typeof image !== "string") return image;
  const file = CUTOUTS_1120.get(image.split("?")[0]);
  return file ? CUTOUT_BASE + file : image;
};
