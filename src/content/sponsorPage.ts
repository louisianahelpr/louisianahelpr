/**
 * 25 Days of Louisiana Giveaways: EVERY word on /sponsor and /25days lives in
 * this one file (owner spec 2026-11-09). Edit the text here; nothing else needs
 * to change.
 *
 * NO RULES ON THE WEBSITE (owner 2026-11-21: "All the rules will be on Facebook
 * not our website."; owner 2026-12-01 ~4:20 PM: "remove any of the rules
 * wherever they are posted", and she chooses the winners herself). How to enter
 * lives only on the Facebook post; /25days says so in one line, keeps the one
 * line "This giveaway isn't sponsored or run by Facebook.", and /25days/rules
 * redirects to /25days (vercel.json + src/App.tsx). Never add an entry method,
 * a rule or a random draw here (src/test/twentyFiveDaysRulesOnFacebook.test.tsx).
 *
 * PLACEHOLDERS: any text inside [square brackets] is a placeholder the owner
 * must fill in. The page never shows a placeholder to visitors: the card, line,
 * button, stat or FAQ answer that holds one is HIDDEN until the brackets are
 * replaced with the real value (src/lib/sponsor/placeholders.ts). Never invent
 * a number, testimonial, logo or press mention to fill one.
 *
 * Numbers the owner may change without a code change (the reach stats, the
 * founder photo, testimonials, the per-day sponsor cap) are set in
 * /admin/sponsors and override the values here.
 *
 */
import { LOUISIANA_HELPR_FACEBOOK } from "./giftGuideConstants.ts";

export const sponsorPage = {
  // The browser-tab title, search description and link-preview text are NOT here: they live in
  // src/lib/publicPageMeta.mjs (PUBLIC_PAGE_META "/25days", NOINDEX_PAGE_META "/sponsor"), the one table the
  // server reads to build a shared link's preview before the page runs. The preview picture is public/og-25days.png.

  /** The giveaway runs Dec 1–25, 2026, Louisiana time. */
  event: {
    year: 2026,
    firstDay: 1,
    lastDay: 25,
    timeZone: "America/Chicago",
  },

  /**
   * FTU-1143 (audit 12-3): /25days and /sponsor while the 25 Days switch is off. Old Facebook posts and emails still
   * link here, so it says the giveaways aren't on instead of "Page not found". No rules, nothing about how winners are
   * picked (owner 12-01: she picks them).
   */
  ended: {
    title: "The 25 Days giveaways aren't on right now",
    body: "Thank you to every business that gave and everyone who entered. Winners are posted on our Facebook page.",
    facebook: "See the winners on our Facebook page",
    home: "Go home",
  },

  links: {
    website: "https://www.louisianahelpr.com",
    websiteLabel: "louisianahelpr.com",
    facebookPage: LOUISIANA_HELPR_FACEBOOK,
    // UNKNOWN: the "Visit our Facebook Group" buttons stay hidden until this is a real URL.
    facebookGroup: "[FACEBOOK GROUP URL]",
    email: "admin@louisianahelpr.com",
    privacy: "/privacy",
    // Owner 2026-11-16: the Holiday gift guides page, linked from this page's footer.
    giftGuides: "/gift-guides",
    // FTU-1091 (audit 12-3): the 25 Days sponsors gift guide, linked under the /25days lineup intro.
    sponsorsGuide: "/gift-guides/25-days-sponsors",
  },

  hero: {
    /** Shown only when ?ref= matches a brand added in /admin/sponsors. {brand} is that brand's name. */
    greeting: "Hey {brand}! 🎄 We'd love to have you.",
    eyebrow: "December 1–25 · Louisiana",
    headlineLead: "You're invited!",
    headline: "25 Days of Louisiana Giveaways",
    // V-581, FTU-1475 (audit 12-3): "Join the giveaways" read like "enter to win"; the brand buttons say what they do.
    // "Donate a prize", not "Sponsor a day": owner 2026-11-15, no copy promises a brand its own day (sponsorLineup.test.tsx).
    subhead:
      "Give a prize this December and get your brand in front of Louisiana families shopping for the holidays.",
    primaryCta: "Donate a prize 🎁",
    /** V-581, FTU-1475: for a shopper who landed here to enter. The link opens links.facebookPage (never /25days, owner 11-24). */
    enterHere: "Here to enter? Entry details are on our Facebook page →",
    secondaryCta: "How It Works",
    countdownLabel: "Giveaways start in",
    // V-570 (audit 12-3): a plain status line, not a boxed one that looks like a button.
    countdownLive: "Live now · Day {day} of 25",
    /**
     * Under the countdown (short: the hero has little room). Owner 2026-11-18: sign-ups never close. The Nov 22 ask
     * ended once the giveaways went live (audit 12-1 #11), so it now only welcomes late brands.
     */
    deadline: "Late sponsors welcome! Pick any day still to come.",
    countdownUnits: { days: "days", hours: "hours", minutes: "min", seconds: "sec" },
    /** V-583 (audit 12-3): the cost, said right under the hero buttons. */
    free: "Free for businesses. You just donate the prize.",
    /** FTU-1099 (audit 12-3): a real number under the subhead; {n} is publicPartners().length. */
    partnerCount: "{n} businesses and brands are giving away prizes this December.",
    /**
     * NEW-03 (audit 12-25): the hero once every December day is taken (giveawaysOver): the thank-you to this year's
     * sponsors stays, and the ask is for next December, as the form's own heading says (claim.nextYear).
     */
    nextYear: {
      subhead: "Want in next December? Save a spot and get your brand in front of Louisiana families shopping for the holidays.",
      primaryCta: "Save a spot 🎁",
      partnerCount: "Thank you to the {n} businesses and brands that gave prizes in 2026.",
    },
  },

  /**
   * /25days, the page for PEOPLE ENTERING (owner 2026-11-19: "most people will see it from Facebook traffic"). The
   * brand pitch and sign-up form live on /sponsor only. Never say HOW to enter here, and no rules (owner 2026-11-21:
   * "All the rules will be on Facebook not our website."): the button opens the entry post (sponsor_settings.entry_url,
   * else the Facebook Page).
   */
  entrant: {
    headlineLead: "Free to enter!",
    /** FTU-1089 (audit 12-3): the /25days hero names who runs it. */
    eyebrow: "December 1–25 · Hosted by Louisiana Helpr",
    /** V-568 (audit 12-3): who runs it, said up top for someone arriving from Facebook; hostedLink goes to the home page. */
    hostedBy: "Louisiana Helpr is a Delcambre, LA site for hiring local help and buying and selling with neighbors.",
    hostedLink: "Visit Louisiana Helpr →",
    /**
     * Opens where people enter. WHERE it goes is not in this file: the iOS app bundles this code, so the link lives in
     * the database, sponsor_settings.entry_url (20261119200128), and changes with no app build. Until it is set, the
     * button opens links.facebookPage.
     */
    // V-578 (audit 12-3): some sponsors are brands from out of state.
    subhead: "Every day from December 1 to 25, Louisiana businesses and brands are giving away gifts to Louisiana neighbors.",
    // V-573 / V-574 (audit 12-3): short and sentence case, one line beside "See the sponsors"; "Facebook" alone, so it
    // never says "page" right under a line that says "post" (the line above stays, owner 2026-11-21).
    enterCta: "Entry details on Facebook",
    sponsorsCta: "See the sponsors",
    /** The one line about entering (owner 2026-11-21): the entry method is on the Facebook post only. No rules (12-01). */
    enterOnFacebook: "How to enter is on our Facebook post.",
    /**
     * V-569 (audit 12-3): while a day is live, the hero says where that day's prizes are. The page never names which
     * day a sponsor is on (owner 2026-11-17, sponsorPage.days is internal), so it points at the day's Facebook post.
     */
    todayOnFacebook: "Today's prizes and sponsors are in today's post on our Facebook page.",
    /** Owner 2026-12-01: the only line kept from the old rules, word for word. */
    notFacebook: "This giveaway isn't sponsored or run by Facebook.",
    /**
     * FTU-1087 (audit 12-3, High): where real winners are announced, and a scam warning (a giveaway that tags 100+
     * businesses draws fake "you won, pay shipping" accounts). Line 1 is the owner's approved 12-01 FAQ wording. Winners
     * are messaged from the Page and by email (owner 12-14: gift cards go by both), never asked for money (owner 12-11:
     * she mails every prize). No "rules", "random" or "drawing" (twentyFiveDaysRulesOnFacebook).
     */
    winners: {
      title: "How you'll know you won",
      announced: "We pick each day's winners from that day's entries and announce them on our Facebook page.",
      contact:
        "We only contact winners from the Louisiana Helpr Facebook page or an @louisianahelpr.com email. We'll never ask you to pay, or for a card or bank number, to get your prize.",
      link: "See the winners on our Facebook page",
    },
    /** FTU-1103 / FTU-1488: national brands sponsor too, so the line is not only for Louisiana businesses. */
    businessAsk: "Have a business or brand?",
    businessLink: "Become a sponsor →",
    /**
     * FTU-1085 (+ FTU-1467, FTU-1685; audit 12-3): the way into the app for someone who came for the giveaway. Body is
     * the locked landing subhead. Nothing about entering, entries or rules here.
     */
    about: {
      title: "New to Louisiana Helpr?",
      body: "Louisiana Helpr is a Louisiana website and app. Hire help, find work, or buy and sell. One account, real neighbors.",
      cards: [
        { title: "Find local help or work", body: "Jobs posted by neighbors near you.", href: "/browse" },
        { title: "Buy and sell used things", body: "Declutter: used things for sale near you.", href: "/declutter" },
        { title: "Holiday gift guides", body: "Gift ideas for her, him and the kids.", href: "/gift-guides" },
      ],
      cardLink: "Take a look →",
      join: "Join Louisiana Helpr",
      lookAround: "Look around first",
    },
    /** FTU-1092 (audit 12-3): the hero once Dec 25 at 7 PM has passed and the switch is still on. */
    over: {
      title: "Thank you, Louisiana!",
      body: "The 2026 giveaways are over. Thank you to every sponsor and everyone who entered.",
      winners: "See the winners on Facebook",
    },
  },

  trustStrip: [
    "Louisiana-owned & run",
    "Based in Delcambre, LA",
    "Easy prize delivery",
  ],

  about: {
    title: "What is Louisiana Helpr?",
    body:
      "Louisiana Helpr is a homegrown community website and app built for the people of Louisiana. It's one place where neighbors can find local jobs and help, and buy and sell with Declutter. Along with louisianahelpr.com, we run the Louisiana Helpr Facebook page, where Louisiana families connect, share and support each other every day.",
    /** FTU-1478 (audit 12-3): used in place of `body` only once links.facebookGroup is a real URL. */
    bodyWithGroup:
      "Louisiana Helpr is a homegrown community website and app built for the people of Louisiana. It's one place where neighbors can find local jobs and help, and buy and sell with Declutter. Along with louisianahelpr.com, we run the Louisiana Helpr Facebook page and the Louisiana Helpr Community Facebook group, where Louisiana families connect, share and support each other every day.",
    /**
     * `href` is set only for a section that is open to everyone today. A card
     * with `href: null` shows `soonLabel` instead of a link (Homes & Rentals
     * and Shops are not open to everyone yet).
     */
    features: [
      // /browse, not /jobs: /jobs asks a guest to sign in first (design audit area 01 #3, 2026-11-18).
      { icon: "briefcase", title: "Jobs", body: "Hire local help or find work near you.", href: "/browse", soonLabel: null },
      // FTU-1112 (audit 12-3): no "Homes · Coming soon" card here; brands read what is open today. (The section is called
      // Homes everywhere in the app, owner 2026-10-18, when it returns to this list.)
      { icon: "bag", title: "Declutter", body: "Buy and sell used things with Louisiana neighbors.", href: "/declutter", soonLabel: null },
      // Typed wide (not `as const`'s literal nulls) so a "Coming soon" card can come back without the readers' else
      // branch narrowing to `never` (FTU train typecheck, 2026-12-17).
    ] as readonly { icon: "briefcase" | "bag" | "home"; title: string; body: string; href: string | null; soonLabel: string | null }[],
    groupButton: "Visit our Facebook Group",
    pageButton: "Visit our Facebook Page",
    websiteButton: "Explore the site",
  },

  founder: {
    // Owner 11-10: the page shows no founder section and no personal name. Kept as data for a possible return.
    show: false,
    title: "Hi, I'm Lexi! 👋",
    // The photo is uploaded in /admin/sponsors. Until then no photo frame shows.
    photoAlt: "Lexi, founder of Louisiana Helpr",
    /** One entry per sentence group: an entry holding a [placeholder] is hidden until filled. */
    paragraphs: [
      "I'm the founder of Louisiana Helpr, and I live right here in Delcambre, Louisiana, on the Iberia–Vermilion Parish line.",
      "I'm a local small business owner myself [I own and manage rental properties in the area], so I know how hard it is to get your name in front of the right people.",
      "I started Louisiana Helpr because [YOUR REASON, e.g. I wanted one place where Louisiana people could help each other find work, homes and great local businesses].",
      "25 Days of Louisiana Giveaways is my way of saying thank you to our community this Christmas, and of cheering on the brands that make Louisiana special.",
      "When you sign up, you're working directly with me, a real person who will answer your emails.",
    ],
    signature: "— Lexi, Founder, Louisiana Helpr",
  },

  howItWorks: {
    title: "How it works",
    steps: [
      { icon: "calendar", title: "Pick a day", body: "Choose any day still to come (or several!). Several brands share each day, and every brand is featured and tagged in that day's post." },
      { icon: "gift", title: "Tell us your prize", body: "Donate anything you'd like: a product, a gift card, a service or a bundle." },
      { icon: "sparkle", title: "We do the work", body: "We design the graphics, write and publish the posts, tag and link your brand, run the entries and pick the winners." },
      { icon: "chart", title: "Your brand shines", body: "A Louisiana neighbor wins your prize, and local families see your brand." },
    ],
    /** NEW-03: step 1 once there is no December day left to pick. */
    nextYearStep: { icon: "calendar", title: "Save a spot", body: "Tell us you want in, and we'll reach out before next December's giveaways. Several brands share each day, and every brand is featured and tagged in that day's post." },
  },

  brandGets: {
    title: "What your brand gets",
    items: [
      { icon: "star", title: "Featured on our socials", body: "Your brand and prize featured in the giveaway post on your day, alongside any other brands that share it." },
      { icon: "link", title: "Tags & links everywhere", body: "Your brand tagged and linked on our Facebook page and our website.", bodyWithGroup: "Your brand tagged and linked on our Facebook page, our group and our website." },
      { icon: "heart", title: "Real local engagement", body: "Louisiana families commenting, sharing and following, right in the middle of holiday shopping." },
      // FTU-1470, FTU-1095 (audit 12-3): what the Lineup really shows. Bring the sponsor wall promise back only once logos show.
      { icon: "wall", title: "Listed on our 25 Days page", body: "Your name and prize on our 25 Days page all month, linked to your page." },
    ],
  },

  whatWeAsk: {
    title: "What we ask",
    body:
      "There's no fee. Donate a prize, anything you'd like (a product, a gift card, a service or a bundle). The easiest way is to ship it or drop it off to us in Delcambre, and we deliver it to the winner. You can also ship it straight to the winner, email a digital gift card, or have the winner pick it up from you. That's it. We handle the graphics, the posts and picking the winner.",
  },

  reach: {
    title: "Our reach",
    /**
     * Each stat shows only when it is a real number (set here or in
     * /admin/sponsors, which wins). "[X]" = not filled = hidden. The whole
     * section hides when no stat is filled.
     */
    stats: [
      { key: "group_members", value: "[X]", label: "group members" },
      { key: "page_followers", value: "[X]", label: "page followers" },
      { key: "monthly_visitors", value: "[X]", label: "monthly site visitors" },
    ],
  },

  preview: {
    title: "A peek at a giveaway post",
    note: "A sample giveaway post. When brands share a day, every one of them is featured and tagged.",
    /** A sample card, so it shows a sample day number. */
    sampleDay: "5",
    cardDayLine: "Day {day} of 25 Days of Louisiana Giveaways 🎄",
    cardSponsorLine: "Featuring: YOUR BRAND HERE!",
    logoPlaceholder: "Your logo",
    caption:
      "🎁 GIVEAWAY TIME! Today's giveaway features YOUR BRAND HERE, a Louisiana favorite. Thank you so much for making today possible! Good luck to everyone entering ⚜️",
  },

  sponsorWall: {
    title: "Brands already joining the fun!",
    /** FTU-1103: on /25days the reader is entering, not pitching, so the wall thanks the sponsors. */
    entrantTitle: "Thank you to our sponsors",
  },

  /**
   * The final lineup (owner 2026-11-16: "each person will have their own day" is no longer true; some days have
   * two or three brands, each with its own winner). Source: the owner's 25 Days Sponsor Tracker (const S and D); owner 2026-11-17: every sponsor who said yes by
   * email or Facebook is listed on their tracker day. Owner 2026-11-18 (nothing stale anywhere): lineup.days is exactly
   * the tracker's calendar (176 giveaways as of 2026-11-20 6:45 PM; 175 after the owner dropped one Dec 5 sponsor on 2026-11-20; 164 after the 2026-11-23 sync: RYSE on 10 days, 7 new sponsors, Popsy Clothing public-off; 167 after the 2026-11-26 sync: Cure Hydration, Escape My Room, Fleurish Forever; 197 after the 2026-11-30 sync to the final bundles: K18, Hilma and Arey off, owner 11-30, her own ShopMy gifts; 200 after the 2026-12-01 sync: TABASCO hot sauce in its 3 tracker bundles (Days 15, 22, 23; owner 12-1: 1 per bundle, other 9 sauces wait on her call), Britt Creates off Day 15, Ethan's Closet on Day 21 and Ripley's Crawfish on Day 22). Check drift with `node scripts/check-25days-lineup.mjs`,
   * regenerate with `--print` (manual; never in CI).
   * Business names, prizes and Facebook Page links ONLY: never a contact person's name, email or phone (this page and repo are public).
   * Owner 2026-11-19: three sponsors show by their own name (David Rabalais; Tevin Lewis, District 2 Alderman, linked to his own page;
   * Haylie Rudisill · Custom wreath sashes). The allowlist is PUBLIC_NAMES in scripts/check-25days-lineup.mjs.
   */
  lineup: {
    /** V-572 (audit 12-3): the count is in the heading; {n} is publicPartners().length. */
    title: "{n} sponsors this year",
    /** FTU-1482, V-584, V-585 (audit 12-3): thankful, not "Louisiana businesses" (some are out of state), and only linked names open a page. */
    intro: "Thank you to every business and brand giving gifts to Louisiana families this December. We're so grateful. Tap a name with ↗ to visit their page.",
    /** NEW-03: the same heading and thank-you once the giveaway is over, so they still read right in January. */
    overTitle: "{n} sponsors in 2026",
    overIntro: "Thank you to every business and brand that gave gifts to Louisiana families in December. We're so grateful. Tap a name with ↗ to visit their page.",
    /** FTU-1091 (audit 12-3): the link-button under the intro, to links.sponsorsGuide. */
    shopGuide: "Shop gifts from our sponsors →",
    // Owner 2026-11-17: shown under the intro, in the sign-up section's line (claim.intro), and in the FAQ.
    daysNote: "Days may still change as the calendar fills up. We'll confirm your day by email before it goes live.",
    /** V-572, V-582 (audit 12-3): the list opens with its first 12 sponsors and this button, on every screen. */
    showAll: "Show all {n} sponsors",
    /**
     * Owner 2026-11-19: "We can link their facebooks or website for people to reach out." Each business name links to
     * its Facebook Page, from the tracker's `h.fb` (const S). A business page only: never a contact's email or phone.
     */
    links: {
      "3 Redneck Tenors": "https://www.facebook.com/profile.php?id=100063637686864",
      "Active Beauty": "https://www.facebook.com/RealActiveBeauty/",
      "Aeva Beauty": "https://www.facebook.com/Aevabeautyllc",
      "AllWays Lounge & Cabaret (New Orleans)": "https://www.facebook.com/TheAllWaysLoungeAndCabaret",
      "aosu": "https://www.facebook.com/aosulife",
      "Basic Bee": "https://www.facebook.com/basicbeeshop",
      "Beaver's Abundance": "https://www.facebook.com/Beaversabundance",
      "Boston Mints": "https://www.facebook.com/BostonMints",
      "Botanical Nail and Skin Studio": "https://www.facebook.com/BotanicalNailandSkinStudio",
      "Candle Bloom Confections": "https://www.facebook.com/profile.php?id=61560992382547",
      "Cat 5 Fishing Charters (Lake Charles)": "https://www.facebook.com/CaptBradleyLaningham",
      "Cat Lady / CatLadyBox": "https://www.facebook.com/catladybox/",
      "Cher Bebe Embroidery": "https://www.facebook.com/profile.php?id=61589742615756",
      "City Sightseeing New Orleans": "https://www.facebook.com/CitySightseeingNewOrleans",
      "CMI Entertainment: A Christmas Carol": "https://www.facebook.com/profile.php?id=100064790676343",
      "Crabtrap Functional Fitness": "https://www.facebook.com/profile.php?id=61575510953985",
      "Crew Dog": "https://www.facebook.com/profile.php?id=100092617234356",
      "Criquet Shirts": "https://www.facebook.com/criquetshirts",
      "Deming Delights": "https://www.facebook.com/profile.php?id=61555440822423",
      "Dolly's Boutique": "https://www.facebook.com/shopgirldolly",
      "Dupuy's Abbeville": "https://www.facebook.com/dupuys",
      "Faith & Fire BBQ": "https://www.facebook.com/profile.php?id=100093226599423",
      "Faulk's Game Call Co.": "https://www.facebook.com/Faulkcalls",
      "Forgiven Hearts": "https://www.facebook.com/forgivenheartsllc",
      "GentleStyle Brush (CLM Creations)": "https://www.facebook.com/gentlestylebrush",
      "God's Country RV Resort": "https://streamsideparks.com/gods-country-resort-shreveport-la/",
      "Grand Kyiv Ballet: Swan Lake (Symphony of Lights)": "https://www.facebook.com/grandkyivballet",
      "Hannahbelle Photography": "https://www.facebook.com/profile.php?id=61570091493348",
      "Hello Darlin'": "https://www.facebook.com/profile.php?id=61596204632534",
      "homerunPET": "https://www.facebook.com/Homerunpet",
      "HOTWORX Denham Springs": "https://www.facebook.com/HOTWORXDenhamSprings",
      "IDRA Wellness": "https://www.facebook.com/idrawellnessforyou",
      "IOKA Skin+Science": "https://www.facebook.com/iokaskinscience",
      "Jessica Lanham Photography": "https://www.facebook.com/jessicalanhamphotography",
      "Le Petit Theatre (New Orleans)": "https://www.facebook.com/LePetitNOLA",
      "Let's Create LLC": "https://www.facebook.com/letscreatellc",
      "LMNT": "https://www.facebook.com/drinkLMNT",
      "Manta Sleep": "https://www.facebook.com/mantasleep",
      "Megan Benoit's Closet": "https://www.facebook.com/profile.php?id=100095652008390",
      "Mystic Forests Nursery": "https://www.facebook.com/profile.php?id=61561396051654",
      "Oyu Botanica": "https://www.facebook.com/OYUBotanica",
      "Paddlewheeler Creole Queen (New Orleans)": "https://www.facebook.com/PaddlewheelerCreoleQueen/",
      "Playtopia Lafayette": "https://www.facebook.com/playtopialafayette",
      "Rip Van Winkle Gardens": "https://www.facebook.com/rvwgardens",
      "Ripley's Crawfish": "https://www.facebook.com/profile.php?id=61571086266228",
      "Rock Bottom Golf": "https://www.facebook.com/rockbottomgolf",
      "RoseMae Eimear Creations": "https://www.facebook.com/profile.php?id=100089280845471",
      "RYSE": "https://www.facebook.com/RYSESupps",
      "Salty Cat": "https://www.facebook.com/saltycattreats",
      "Saranoni": "https://www.facebook.com/saranoniblanket",
      "SRI Labs": "https://www.facebook.com/SRIBeautyLabs",
      "Suzi Marques Photography": "https://www.facebook.com/suzimarquesphotography",
      "David Rabalais": "https://www.facebook.com/davidrabalaisfilm/",
      // Owner 2026-11-19: "just link to his personal page" (the tracker's h.fb for Tevin Lewis).
      "Tevin Lewis, District 2 Alderman": "https://www.facebook.com/profile.php?id=61562244154656",
      "The Sculpt Society": "https://www.facebook.com/sculptsociety",
      "The Soft Life Collective": "https://www.facebook.com/profile.php?id=61594580516352",
      "Tiffany Morton Cosmetic Tattooing": "https://www.facebook.com/profile.php?id=61591561239859",
      "Timeless Skin Care": "https://www.facebook.com/timelesshaskin/",
      "Tufted Artworks": "https://www.facebook.com/TuftedArtworks",
      "Tushbaby": "https://www.facebook.com/TushBabyShop/",
      "Whimsies from Within": "https://www.facebook.com/profile.php?id=61593916496429",
      // Consistency audit 1122 #10: her public page (Wanderlust by Abby, Baton Rouge), found 11-22.
      "Wanderlust by Abby": "https://www.facebook.com/wanderlustbyabby",
      "Wicks NOLA Candle Company": "https://www.facebook.com/wicksnola504",
      "World Ballet Company: The Nutcracker": "https://www.facebook.com/WorldBalletCompany",
      "Written on the River": "https://www.facebook.com/writtenontheriver",
      "Zydeco Chop Chop": "https://www.facebook.com/ZydecoChopChop",
      // Holiday audit C4 (11-20): the names that had no link get the website they gave on the sign-up form
      // (sponsor_signups.website), else the Facebook or Instagram page from the form or the tracker's h.fb / h.ig.
      // Still none (no business page found yet): Breads and Sweets by Babs, Bake & Brush, Summar T. Photography,
      // Haylie Rudisill, Bayou Grace Outfitters, Barclell Photography, Louisiana Helpr (us). Lead 11-22: Mary Kay
      // links the consultant's page and Ace Bungee Fitness its booking page (no IG or FB found for them).
      "Ace Bungee Fitness": "https://calendly.com/acebungeefitness",
      "Mary Kay": "https://www.instagram.com/crystalfakier/",
      "Bashi": "https://www.drinkbashi.com/",
      "Cajun Belle Studio": "https://www.instagram.com/cajunbellestudio/",
      "Celebration Station (Baton Rouge)": "https://www.facebook.com/CelebrationStationBatonRougeLA/",
      "Everyday Dose": "https://www.instagram.com/everydaydose/",
      "FELCO North America": "https://america.felco.com/",
      "Hair Fashion and Spa (Opelousas)": "https://www.facebook.com/profile.php?id=100090986499631",
      "Handmade By Hayli": "https://www.handmadebyhayli.com/",
      "Kate McLeod": "https://www.instagram.com/katemcleod/",
      "Krazy Bull Kreations": "https://www.instagram.com/krazybullkreations/",
      "Mind the Skin Labs": "https://mindtheskinlabs.com/",
      "Monarch Books (Baton Rouge)": "https://www.instagram.com/monarchbooksbr/",
      "Olivia Grace Photography": "https://www.instagram.com/oliviagracephotography.24/",
      "Phyllis Guy Dance Center": "https://www.facebook.com/danceatpgdc",
      "Proof & Pour Wax Co.": "https://www.instagram.com/proofpourwaxco/",
      "Sky & Sol": "https://www.instagram.com/skyandsolco/",
      "Tays Sweet Shop": "https://www.tayssweets.org/",
      "The Crab Man Plus": "https://thecrabmanplus.com/",
      "Ty's Boutique Shop": "https://tysboutiqueshop.bigcartel.com/",
      // Placed 2026-11-22 10:35-10:50 PM (owner): Facebook from the tracker's h.fb (Ethan's, Charmed Page) or from the
      // sponsor's own website footer (Wildcat, Chattanooga, Sweet Bee); Pixie Dust has only its Instagram (tracker h.ig).
      "Ethan's Closet Children's Boutique & Little Feet": "https://www.facebook.com/EthansClosetCCB1",
      "The Charmed Page Bookstore": "https://www.facebook.com/charmedpagebooks",
      "Wildcat Brothers Distilling": "https://www.facebook.com/WildcatBrothers",
      "Chattanooga Beard Co.": "https://www.facebook.com/chattanoogabeardco",
      "Sweet Bee Organics": "https://www.facebook.com/sweetbeeorganics",
      "Pixie Dust Biodegradable Glitter (New Orleans)": "https://www.instagram.com/biodegradable_glitter/",
      // Placed 2026-11-23 (sponsor-placement-1123): links from the tracker's socials (fb, else ig). No socials in the
      // tracker yet, so no link: Adage Pilates Centre, Teleflora, Victoria Nicole Fine Art Portraits.
      "Artivism Dance Theatre": "https://www.facebook.com/artivismdance",
      "Kart Ranch": "https://www.facebook.com/kart.ranch",
      "Adagio Teas": "https://www.facebook.com/adagioteas",
      "SEEN": "https://www.instagram.com/seenskinandhair/",
      // Placed 2026-11-26 (25days-page-sync-1126): the tracker's socials (fb). Cure Hydration credited as a sponsor (owner 11-26).
      "Cure Hydration": "https://www.facebook.com/curehydration/",
      "Escape My Room": "https://www.facebook.com/escapemyroom",
      "Fleurish Forever": "https://www.facebook.com/fleurishforeverllc",
      // 11-27 placements: FB pages from each business's own Instagram bio or website (tracker socials.fb).
      "Luminous Advanced Aesthetics": "https://www.facebook.com/109016033904081",
      "Miss Claudia's Vintage Clothing & Costumes": "https://www.facebook.com/missclaudiasvintage",
      "Camellia Point Public House": "https://www.facebook.com/647288261796572",
      // 12-1 (audit 12-1 #13): Wholy Matcha signed up Nov 30; the tracker has only its Instagram (socials.ig).
      "Wholy Matcha": "https://www.instagram.com/wholymatcha/",
      "Jubilant Soapsetions": "https://www.facebook.com/jubilantsoapsetions",
      // 2026-11-30 sync (lineup-1130): the tracker's socials (fb). HOTWORX Kenner (Chateau Blvd) has none in the tracker yet, so no link.
      "Perfectly Planned Events": "https://www.facebook.com/profile.php?id=61591326282102",
      "Gently Radiant Skin": "https://www.facebook.com/gentlyradiantskin",
      "Dansko": "https://www.facebook.com/Dansko",
      "Blue Bayou Waterpark (Baton Rouge)": "https://www.facebook.com/bluebayouwaterparkofficial",
      "Haunted History Tours (New Orleans)": "https://www.facebook.com/hauntedhistory",
      // 2026-12-14 (lineup-sync-1214, owner OK ~1:30 AM for FUFU&GAGA and Homsee): the tracker's socials (fb, else ig);
      // FUFU&GAGA and Homsee link their own plain website (owner). No socials in the tracker yet, so no link: Sara Cormier
      // Photography, Izzat, The Blue Rose Catering and Cakes, Bellyfire Studios.
      "Lost Bayou Ramblers": "https://www.facebook.com/LostBayouRamblers/",
      "Dream Pairs": "https://www.facebook.com/dreampairshoes",
      "BonWellness": "https://www.instagram.com/bonwellnessofficial/",
      "Game On Social Hub": "https://www.facebook.com/GameOnSocialHub",
      "Xlear / Spry": "https://www.instagram.com/xlear/",
      "Jarrell Brothers Dairy": "https://www.facebook.com/jarrellbrothersdairy",
      "FUFU&GAGA": "https://fufugaga.com/",
      "Homsee": "https://homsee.com/",
      // No Facebook page on its site (tracker socials): its Instagram.
      "21 Collective": "https://www.instagram.com/21.collective.co/",
    } as Record<string, string>,
    /**
     * INTERNAL ONLY (owner rule 2026-11-17: "don't tell sponsors their day until it's final"): the page never shows
     * which day a brand is on. The Lineup renders an undated A-Z list of brands and prizes; these days feed only the
     * sign-up calendar's brand counts (ClaimSection tileCount).
     */
    days: [
      {
        day: 1,
        partners: [
          { brand: "Olivia Grace Photography", prize: "One-hour photo session, up to 2 outfits, 30+ edited images" },
          { brand: "RYSE", prize: "A 12-pack of RYSE Fuel (one flavor, winner's choice)" },
          { brand: "CMI Entertainment: A Christmas Carol", prize: "Family four-pack to A Christmas Carol, Strand Theatre Shreveport, Dec 6" },
          { brand: "Rip Van Winkle Gardens", prize: "Gift certificate: 2 house tours + $50 café gift certificate" },
          { brand: "Paddlewheeler Creole Queen (New Orleans)", prize: "Dinner Jazz Cruise for a party of two" },
          { brand: "Le Petit Theatre (New Orleans)", prize: "One pair of tickets to THE SECRET GARDEN (runs Dec 3–27, 2026)" },
        ],
      },
      {
        day: 2,
        partners: [
          { brand: "Texas Beard Company", prize: "Beard Oil + Balm, winner's choice of scents" },
          { brand: "World Ballet Company: The Nutcracker", prize: "Pair of The Nutcracker Tickets, Strand Theatre Shreveport, Dec 8" },
          { brand: "Cher Bebe Embroidery", prize: "Tea towel of choice + custom wreath sash" },
          { brand: "Wicks NOLA Candle Company", prize: "8 oz scented candle" },
          { brand: "Suzi Marques Photography", prize: "Family mini session on Sun Dec 20 at Moncus Park, Lafayette: 15 minutes of photography + 8 professionally edited digital images" },
          { brand: "Dupuy's Abbeville", prize: "$25 gift certificate" },
          { brand: "Wanderlust by Abby", prize: "Private after-hours shopping party at Wanderlust by Abby (Baton Rouge): 6+ guests, 6:30-8:30 PM, 25% off the whole store, drinks + bites; winner 21+; winner texts Abby to set the date" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
        ],
      },
      {
        day: 3,
        partners: [
          { brand: "Tevin Lewis, District 2 Alderman", prize: "$25 Shucks gift card" },
          { brand: "RYSE", prize: "A 12-pack of RYSE Fuel (one flavor, winner's choice)" },
          { brand: "Crabtrap Functional Fitness", prize: "Free month membership" },
          { brand: "Bake & Brush", prize: "Bake & Brush gift card" },
          { brand: "Everyday Dose", prize: "Coffee+ 15-serving + Medium Roast Coffee+ + Matcha+ + ~12 Matcha+ samples" },
          { brand: "Birdwell's", prize: "$50 gift card" },
          { brand: "Suzi Marques Photography", prize: "Family mini session on Sun Dec 20 at Moncus Park, Lafayette: 15 minutes of photography + 8 professionally edited digital images" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
          { brand: "Lost Bayou Ramblers", prize: "2 tickets to the Blue Moon Saloon 25th Anniversary show, Fri Dec 4 (Lafayette)" },
        ],
      },
      {
        day: 4,
        partners: [
          { brand: "RYSE", prize: "A 12-pack of RYSE Fuel (one flavor, winner's choice)" },
          { brand: "Monarch Books (Baton Rouge)", prize: "Book bundle + 2 coffee mugs with stickers and bookmarks" },
          { brand: "Kate McLeod", prize: "One Daily Stone (body moisturizer)" },
          { brand: "Tays Sweet Shop", prize: "$50 gift card for any shippable bakery item" },
          { brand: "Jessica Lanham Photography", prize: "$300 photography gift certificate: covers the $100 session fee + $200 toward any package" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "21 Collective", prize: "Respiratory therapist mock neck sweatshirt (embroidered)" },
          { brand: "Dansko", prize: "Dansko gift certificate" },
        ],
      },
      {
        day: 5,
        partners: [
          { brand: "Oyu Botanica", prize: "Winter Radiance Duo stocking stuffer" },
          { brand: "Breads and Sweets by Babs", prize: "$25 gift certificate" },
          { brand: "AllWays Lounge & Cabaret (New Orleans)", prize: "Gift certificate: 2 show tickets + 2 free cocktails" },
          { brand: "Jessica Lanham Photography", prize: "$300 photography gift certificate: covers the $100 session fee + $200 toward any package" },
          { brand: "SEEN", prize: "Travel Trio Kit (2 oz Shampoo, Conditioner and Blow-Out Creme)" },
          { brand: "Cure Hydration", prize: "Cure Hydration Kids Variety Pack" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
        ],
      },
      {
        day: 6,
        partners: [
          { brand: "Mystic Forests Nursery", prize: "5-gallon Rising Sun redbud" },
          { brand: "homerunPET", prize: "Pet-friendly space heater (PH20)" },
          { brand: "Jessica Lanham Photography", prize: "$300 photography gift certificate: covers the $100 session fee + $200 toward any package" },
          { brand: "Hair Fashion and Spa (Opelousas)", prize: "$25 gift card" },
          { brand: "Cat 5 Fishing Charters (Lake Charles)", prize: "$100 gift card toward a fishing charter trip" },
          { brand: "Faulk's Game Call Co.", prize: "CA-11 Cane Duck Call" },
          { brand: "FELCO North America", prize: "FELCO 2 pruner + FELCO 910 holster" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
        ],
      },
      {
        day: 7,
        partners: [
          { brand: "Ace Bungee Fitness", prize: "Private bungee fitness party for 6" },
          { brand: "Wicks NOLA Candle Company", prize: "8 oz scented candle" },
          { brand: "Mind the Skin Labs", prize: "1 pack Signal (pre-flare patch) + 1 pack Surge (active-flare patch)" },
          { brand: "Faith & Fire BBQ", prize: "Bible + seasoning" },
          { brand: "IOKA Skin+Science", prize: "$50 gift card" },
          { brand: "Mind the Skin Labs", prize: "1 pack Signal + 1 pack Surge" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
          { brand: "Dream Pairs", prize: "A pair of Dream Pairs shoes" },
        ],
      },
      {
        day: 8,
        partners: [
          { brand: "RYSE", prize: "A 12-pack of RYSE Fuel (one flavor, winner's choice)" },
          { brand: "Timeless Skin Care", prize: "Skincare package" },
          { brand: "Written on the River", prize: "Louisiana tumbler + some stickers" },
          { brand: "Tays Sweet Shop", prize: "$50 gift card for any shippable bakery item" },
          { brand: "Active Beauty", prize: "Active Beauty gift" },
          { brand: "Candle Bloom Confections", prize: "Candle flower bouquet" },
          { brand: "God's Country RV Resort", prize: "One-night stay in a Conestoga Glamping Wagon at God's Country RV Resort, Shreveport (sleeps 4: king bed + twin bunks, climate control, mini fridge, microwave, Keurig; covered patio, private fire pit + grill; bathhouse nearby)" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
        ],
      },
      {
        day: 9,
        partners: [
          { brand: "RYSE", prize: "A 12-pack of RYSE Fuel (one flavor, winner's choice)" },
          { brand: "Let's Create LLC", prize: "Permanent jewelry stainless steel bracelet" },
          { brand: "CHIC by dmo", prize: "Deep Cleanse Scalp Scrub + Hand and Body Wash" },
          { brand: "Suzi Marques Photography", prize: "Family mini session on Sun Dec 20 at Moncus Park, Lafayette: 15 minutes of photography + 8 professionally edited digital images" },
          { brand: "City Sightseeing New Orleans", prize: "Two 3-Day Hop-On Hop-Off Passes + Guided Walking Tours of the Garden District and French Quarter" },
          { brand: "Adage Pilates Centre", prize: "4 reformer Pilates classes (downtown Lafayette studio)" },
          { brand: "Botanical Nail and Skin Studio", prize: "$50 gift card toward any service" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
          { brand: "Sara Cormier Photography", prize: "Free mini session" },
        ],
      },
      {
        day: 10,
        partners: [
          { brand: "RYSE", prize: "A 12-pack of RYSE Fuel (one flavor, winner's choice)" },
          { brand: "GentleStyle Brush (CLM Creations)", prize: "GentleStyle Brush" },
          { brand: "Restore Hyper Wellness Mandeville", prize: "10 wellness sessions (cryo, infrared sauna, red light, compression)" },
          { brand: "Everyday Dose", prize: "Coffee+ 15-serving + Medium Roast Coffee+ + Matcha+ + ~12 Matcha+ samples" },
          { brand: "RoseMae Eimear Creations", prize: "Soap bar or bath soak (winner picks) + candle (winner picks scent)" },
          { brand: "Artivism Dance Theatre", prize: "5 class package (digital gift card; classes in person at their New Orleans studio)" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "Haunted History Tours (New Orleans)", prize: "$30 digital gift card for any Haunted History Tours walking tour in New Orleans" },
          { brand: "Haunted History Tours (New Orleans)", prize: "$30 digital gift card for any Haunted History Tours walking tour in New Orleans" },
          { brand: "Izzat", prize: "$50 Izzat gift card (New Orleans French restaurant)" },
        ],
      },
      {
        day: 11,
        partners: [
          { brand: "RYSE", prize: "A 12-pack of RYSE Fuel (one flavor, winner's choice)" },
          { brand: "aosu", prize: "Aosu IndoorCam P1 Pro" },
          { brand: "Beaver's Abundance", prize: "$50 gift card (plants only)" },
          { brand: "Celebration Station (Baton Rouge)", prize: "Family Four Fun Pack: unlimited attractions for four people" },
          { brand: "Ripley's Crawfish", prize: "$25 gift certificate" },
          { brand: "Suzi Marques Photography", prize: "Family mini session on Sun Dec 20 at Moncus Park, Lafayette: 15 minutes of photography + 8 professionally edited digital images" },
          { brand: "Wanderlust by Abby", prize: "Private after-hours shopping party at Wanderlust by Abby (Baton Rouge): 6+ guests, 6:30-8:30 PM, 25% off the whole store, drinks + bites; winner 21+; winner texts Abby to set the date" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "aosu", prize: "Aosu IndoorCam P1 Pro" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
          { brand: "BonWellness", prize: "\"Three Wise Melts\" set: BonMelt Vitality + Clarity + Sleep + a BonWellness case" },
        ],
      },
      {
        day: 12,
        partners: [
          { brand: "Criquet Shirts", prize: "$150 Criquet gift certificate" },
          { brand: "Oyu Botanica", prize: "Winter Radiance Duo stocking stuffer" },
          { brand: "Tree Frogs Adventure Park", prize: "2 Tree Top Adventure Course (aerial) tickets" },
          { brand: "Tays Sweet Shop", prize: "$50 gift card for any shippable bakery item" },
          { brand: "IDRA Wellness", prize: "Body lotion + body oil" },
          { brand: "Suzi Marques Photography", prize: "Family mini session on Sun Dec 20 at Moncus Park, Lafayette: 15 minutes of photography + 8 professionally edited digital images" },
          { brand: "Wicks NOLA Candle Company", prize: "8 oz scented candle" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "Game On Social Hub", prize: "Family Fun Pack: 1 hour of Spark! AR Bowling for up to 4 people + a large one-topping pizza + a pitcher of soft drinks" },
          { brand: "FUFU&GAGA", prize: "70.9\" modern brown TV stand with cabinets and an open shelf (about $239)" },
        ],
      },
      {
        day: 13,
        partners: [
          { brand: "RYSE", prize: "A 12-pack of RYSE Fuel (one flavor, winner's choice)" },
          { brand: "The Crab Man Plus", prize: "Seasoning + tumbler" },
          { brand: "Hello Darlin'", prize: "Sweet Hello Package: free 2-hr vintage audio guest book rental ($125)" },
          { brand: "Luminous Advanced Aesthetics", prize: "$200 Luminous Advanced Aesthetics gift card (facials; Baton Rouge studio)" },
          { brand: "Perfectly Planned Events", prize: "A custom event invitation + a decor shopping list for your budget" },
          { brand: "Cajun Belle Studio", prize: "Alligator earrings" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
          { brand: "Wholy Matcha", prize: "$25 Wholy Matcha gift card (digital, emailed by the sponsor)" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
          { brand: "BonWellness", prize: "\"Three Wise Melts\" set: BonMelt Vitality + Clarity + Sleep + a BonWellness case" },
        ],
      },
      {
        day: 14,
        partners: [
          { brand: "Crew Dog", prize: "Cream LSU Teddy Embroidered Crewneck, size L" },
          { brand: "Aeva Beauty", prize: "$25 e-gift card" },
          { brand: "The Sculpt Society", prize: "Workout membership for a mama" },
          { brand: "Rock Bottom Golf", prize: "$50 Rock Bottom Golf gift card" },
          { brand: "Wildcat Brothers Distilling", prize: "1 bottle Zydeco Bold rum + 1 bottle Noire rum (winner 21+, pickup with ID)" },
          { brand: "Gently Radiant Skin", prize: "Soap & Bath Mitten Set: 1 Honey Fragrance Free SheaX bar + bath mitten 2-pack + bamboo soap dish" },
          { brand: "Everyday Dose", prize: "Coffee+ 15-serving + Medium Roast Coffee+ + Matcha+ + ~12 Matcha+ samples" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
          { brand: "Dream Pairs", prize: "A pair of Dream Pairs shoes" },
          { brand: "Xlear / Spry", prize: "Family pack: nasal sprays, xylitol gum, xylitol mints + toothpaste" },
        ],
      },
      {
        day: 15,
        partners: [
          { brand: "RYSE", prize: "A 12-pack of RYSE Fuel (one flavor, winner's choice)" },
          { brand: "Zydeco Chop Chop", prize: "Seasoning gift basket" },
          { brand: "Sky & Sol", prize: "1 full-size tube of sunscreen" },
          { brand: "Cat Lady / CatLadyBox", prize: "$60 digital gift card (Cat Lady Box or catlady.com items)" },
          { brand: "Whimsies from Within", prize: "Mixed media wall hanging ($130)" },
          { brand: "Tufted Artworks", prize: "Handmade tufted fleur de lis Mardi Gras rug, ready to hang on the wall (~30 x 20 in.)" },
          { brand: "Miss Claudia's Vintage Clothing & Costumes", prize: "$20 Miss Claudia's Vintage Clothing & Costumes gift certificate (New Orleans, Magazine St)" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
        ],
      },
      {
        day: 16,
        partners: [
          { brand: "GoodWolf Power Yoga", prize: "5 Class Pass (yoga, barre or any fitness class)" },
          { brand: "Handmade By Hayli", prize: "Hair glitter + car diffuser" },
          { brand: "Tays Sweet Shop", prize: "$50 gift card for any shippable bakery item" },
          { brand: "3 Redneck Tenors", prize: "Pair of tickets, Feb 26 2027, Strand Theatre Shreveport" },
          { brand: "Forgiven Hearts", prize: "$25 gift certificate" },
          { brand: "Fleurish Forever", prize: "$50 gift card: entry for 2 people at a Thursday night dance class (Scott, LA)" },
          { brand: "Suzi Marques Photography", prize: "Family mini session on Sun Dec 20 at Moncus Park, Lafayette: 15 minutes of photography + 8 professionally edited digital images" },
          { brand: "The Charmed Page Bookstore", prize: "$25 gift card" },
          { brand: "Xlear / Spry", prize: "Family pack: nasal sprays, xylitol gum, xylitol mints + toothpaste" },
        ],
      },
      {
        day: 17,
        partners: [
          { brand: "Dolly's Boutique", prize: "Faux fur collar wrap cape coat (one size)" },
          { brand: "LMNT", prize: "LMNT Variety Pack" },
          { brand: "Bayou Grace Outfitters", prize: "T-shirt (winner picks design + size)" },
          { brand: "Wicks NOLA Candle Company", prize: "8 oz scented candle" },
          { brand: "Accesorios Para Niñas", prize: "$50 of girls' hair accessories" },
          { brand: "Jessica Lanham Photography", prize: "$300 photography gift certificate: covers the $100 session fee + $200 toward any package" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
        ],
      },
      {
        day: 18,
        partners: [
          { brand: "Boston Mints", prize: "3 Boston Mints lip glosses" },
          { brand: "Basic Bee", prize: "Flavored honey cube gift set + a large bourbon honey" },
          { brand: "Saranoni", prize: "Saranoni Patterned Faux Fur Throw (Clove)" },
          { brand: "Megan Benoit's Closet", prize: "$30 gift card" },
          { brand: "BIME Beauty", prize: "3-brush set (scalp therapy + self-cleaning brushes)" },
          { brand: "Pixie Dust Biodegradable Glitter (New Orleans)", prize: "$15 store credit (online) + free 2-hour glitter artist party; New Orleans area party, travel fee may apply outside Orleans Parish" },
          { brand: "Camellia Point Public House", prize: "$25 Camellia Point Public House gift card" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
          { brand: "Homsee", prize: "Upholstered round coffee table with an open shelf base (about $229)" },
        ],
      },
      {
        day: 19,
        partners: [
          { brand: "Ty's Boutique Shop", prize: "Women's two-piece set, winner's choice ($30)" },
          { brand: "RYSE", prize: "A 12-pack of RYSE Fuel (one flavor, winner's choice)" },
          { brand: "Hannahbelle Photography", prize: "Free 20-minute photoshoot" },
          { brand: "Everyday Dose", prize: "Coffee+ 15-serving + Medium Roast Coffee+ + Matcha+ + ~12 Matcha+ samples" },
          { brand: "Tushbaby", prize: "2-in-1 Convertible Carrier (winner picks color)" },
          { brand: "Manta Sleep", prize: "Manta PRO Sleep Mask" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
        ],
      },
      {
        day: 20,
        partners: [
          { brand: "Proof & Pour Wax Co.", prize: "8 oz candle + wax melt" },
          { brand: "Tiffany Morton Cosmetic Tattooing", prize: "Gift certificate: service of choice" },
          { brand: "Krazy Bull Kreations", prize: "$25 shop credit (freshies)" },
          { brand: "Salty Cat", prize: "Salty Cat starter pack bundle + Salty Cat tote bag" },
          { brand: "Tays Sweet Shop", prize: "$50 gift card for any shippable bakery item" },
          { brand: "Jubilant Soapsetions", prize: "Hand soap with a matching bar soap (Jubilant Soapsetions, scratch-made, Monroe LA)" },
          { brand: "Escape My Room", prize: "Escape room experience for 4 players (New Orleans): $205.70 digital gift card" },
        ],
      },
      {
        day: 21,
        partners: [
          { brand: "The Soft Life Collective", prize: "Giving Book Bundle (3 books)" },
          { brand: "David Rabalais", prize: "The Fois t-shirt (winner size) + koozie + toy Magnalite pot + roux spoon + Roundhouse Ya Maw Maw seasoning" },
          { brand: "Phyllis Guy Dance Center", prize: "One month of kids' dance classes (1 class a week; winner picks ballet, tap, jazz, hip hop, modern or musical theatre)" },
          { brand: "Ethan's Closet Children's Boutique & Little Feet", prize: "$25 gift card" },
          { brand: "Wanderlust by Abby", prize: "Private after-hours shopping party at Wanderlust by Abby (Baton Rouge): 6+ guests, 6:30-8:30 PM, 25% off the whole store, drinks + bites; winner 21+; winner texts Abby to set the date" },
          { brand: "Sweet Bee Organics", prize: "Sweet Sleep Magnesium Butter, 120 ml (Organic Lavender)" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
          { brand: "The Blue Rose Catering and Cakes", prize: "Gift certificate, winner's choice: $100 in Home Dining Dollars or free delivery for 1 year (Baton Rouge area only)" },
          { brand: "Bellyfire Studios", prize: "Gift certificate for two mugs to paint (paint-your-own pottery, Baton Rouge)" },
        ],
      },
      {
        day: 22,
        partners: [
          { brand: "LMNT", prize: "LMNT Variety Pack" },
          { brand: "Bashi", prize: "Gift card for their new products launching in January" },
          { brand: "Barclell Photography", prize: "Family photo sitting + 11x14 wall portrait" },
          { brand: "Ripley's Crawfish", prize: "$25 gift certificate" },
          { brand: "Wicks NOLA Candle Company", prize: "8 oz scented candle" },
          { brand: "Chattanooga Beard Co.", prize: "Beard care gift set" },
          { brand: "Ripley's Crawfish", prize: "$25 gift certificate" },
          { brand: "Ripley's Crawfish", prize: "$25 gift certificate" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
        ],
      },
      {
        day: 23,
        partners: [
          { brand: "Bashi", prize: "Gift card for their new products launching in January" },
          { brand: "Mary Kay", prize: "Mary Kay gift set" },
          { brand: "Victoria Nicole Fine Art Portraits", prize: "Mini boudoir session with a digital image" },
          { brand: "Jaboom Baits", prize: "Jaboom hat + shirt + 15 packs of soft plastic baits" },
          { brand: "SRI Labs", prize: "DryQ blow dryer + KeeWee shampoo" },
          { brand: "Deming Delights", prize: "16 oz candle + mystery 6-pack of wax melts" },
          { brand: "Cajun Fiya", prize: "1 Cajun Fiya seasoning per winner" },
          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
        ],
      },
      {
        day: 24,
        partners: [
          { brand: "LMNT", prize: "LMNT Variety Pack" },
          { brand: "Tays Sweet Shop", prize: "$50 gift card for any shippable bakery item" },
          { brand: "Bashi", prize: "Gift card for their new products launching in January" },
          { brand: "Playtopia Lafayette", prize: "1Play Package (1 child): sand play, soft play, book nook, RC Racetrack 30 min, RC Digger Pit 30 min, Lizard Wall 15 min" },
          { brand: "Summar T. Photography", prize: "15-minute mini session (winner messages Summar T. Photography to book)" },
          { brand: "HOTWORX Kenner (Chateau Blvd)", prize: "1-month membership certificate" },
          { brand: "Kart Ranch", prize: "$50 FUN card (go-karts, water wars, mini golf, arcade; Lafayette)" },
          { brand: "Blue Bayou Waterpark (Baton Rouge)", prize: "2 day tickets to Blue Bayou Waterpark (printable PDF, redeemed at the gate, summer 2027 season)" },
          { brand: "Jarrell Brothers Dairy", prize: "Holiday bundle: 2 gallons of raw cow's milk + 2 lbs farm-raised beef + 2 NY strips + a few extra goodies" },
        ],
      },
      {
        day: 25,
        partners: [
          { brand: "Proof & Pour Wax Co.", prize: "8 oz candle + wax melt" },
          { brand: "Bashi", prize: "Gift card for their new products launching in January" },
          { brand: "Mind the Skin Labs", prize: "1 pack Signal + 1 pack Surge" },
          { brand: "HOTWORX Denham Springs", prize: "1-month Sweat Basic membership + free equipment rental" },
          { brand: "Grand Kyiv Ballet: Swan Lake (Symphony of Lights)", prize: "Family four-pack: 4 tickets, The Strand Theatre Shreveport, Fri Jan 22 2027, 7 PM" },
          { brand: "Adagio Teas", prize: "Frosty's Faves Sampler Set (six holiday loose-leaf blends in collectible tins)" },
          { brand: "Teleflora", prize: "$100 Teleflora gift code (free shipping included; the winner picks a bouquet)" },
          { brand: "Haylie Rudisill · Custom wreath sashes", prize: "Santa wreath sash" },
        ],
      },
    ],
  },

  testimonials: {
    title: "What our sponsors say",
  },

  claim: {
    /** V-581 (audit 12-3): the form is for businesses, so it says so. */
    title: "Sign up your business",
    /** V-586 (audit 12-3): the tiles are buttons, so the line says to tap them. */
    /** FTU-1110: one line, not three. It keeps the owner's two points (late sponsors welcome 11-18, days may change 11-17). */
    intro: "Tap any day still to come, or as many as you like. Days may still change, so we'll confirm yours by email.",
    /** V-586: short enough to sit on one line in a phone tile. */
    dayCount: { one: "{n} brand", many: "{n} brands", none: "Open" },
    full: "Full",
    /** A day that is today or already past (audit 12-1 #12): its giveaway is announced, so it can't be picked. */
    done: "Done",
    anyDay: "Any day is fine",
    selectedNone: "Pick at least one day, or tick the any-day box.",
    /** FTU-1093 (audit 12-3): once every December day is done, the sign-up saves a spot for next year (sign-ups never close, owner 11-18). */
    nextYear: {
      title: "Want in next December?",
      intro: "Tell us about your brand and prize and we'll save you a spot.",
    },
    form: {
      brandName: "Brand name",
      contactName: "Your name",
      email: "Email",
      phone: "Phone (optional)",
      website: "Website (optional)",
      // FTU-1118: say why (the owner tags every sponsor's Page in each post, 12-1).
      instagram: "Instagram (optional, so we can tag you)",
      facebook: "Facebook page link (optional, so we can tag you)",
      tiktok: "TikTok (optional)",
      prizeDescription: "Prize description",
      // FTU-1483: no gift suggestions (owner 11-17: the brand chooses) and the prize is free, never a discount (owner 11-20).
      prizeDescriptionHint: "Anything you'd like to give: a product, a gift card, a service or an experience. It should be free for the winner (not a discount).",
      logo: "Logo (optional)",
      logoHint: "PNG, JPG or SVG, up to 5 MB",
      // Owner 11-17: four ways to get the prize to the winner; shipping to us stays the first, easiest choice.
      shipTo: "Ship your prize to",
      shipAddress: "We'll email you our shipping address.",
      delivery: {
        legend: "How will your prize get to the winner?",
        /** Written into the sign-up's notes for the two choices ship_to cannot name. */
        noteLine: "Prize delivery: {option}",
        thankYou: "Prize delivery:",
        options: [
          { value: "helpr", label: "Ship or drop off to Louisiana Helpr (easiest)", hint: "We'll send you our address. We deliver it to the winner." },
          { value: "winner", label: "Ship straight to the winner", hint: "We send you the winner's name and shipping address within 24 hours of picking the winner. Please ship within a week and send us a photo of the prize for the post." },
          { value: "digital", label: "Email a digital gift card", hint: "To us or straight to the winner." },
          // V-592 (audit 12-3): no "will call" jargon.
          { value: "pickup", label: "Winner picks it up from you", hint: "We'll put you in touch to set a time." },
        ],
      },
      notes: "Anything else? (optional)",
      agree: "I agree to provide the prize(s) I described for my giveaway day(s)",
      /** NEW-03: the same promise and the same privacy line once the sign-up is for next December. */
      agreeNextYear: "I agree to provide the prize(s) I described for next December's giveaways",
      showOnWall: "OK to show our logo on the sponsor wall",
      submit: "Count Me In 🎁",
      submitting: "Sending…",
      /** FTU-1119: what the contact details are for, right under the button. */
      privacyLine: "We only use this to plan your giveaway day.",
      privacyLineNextYear: "We only use this to plan next December's giveaways.",
      privacyLink: "Privacy Policy",
    },
    errors: {
      required: "This one's required.",
      email: "Enter a valid email address.",
      days: "Pick at least one day, or tick the any-day box.",
      agree: "Please check this box to continue.",
      logoType: "Logos can be PNG, JPG or SVG.",
      logoSize: "That logo is over 5 MB. Try a smaller file.",
      url: "Enter your full web address, like yourbrand.com",
      full: "Sorry, {days} just filled up. Pick another day?",
      rateLimited: "Too many tries in a short time. Please wait a few minutes and try again.",
      generic: "Something went wrong and your sign-up wasn't saved. Please try again, or email admin@louisianahelpr.com.",
      /** FTU-1104: a picked day whose giveaway started while the form was open (not full: over). */
      started: "{days}'s giveaway has already started, so it can't be picked now. Pick a later day?",
      /** FTU-1105: the server turned down a field; the field says what to fix. */
      fixField: "Please fix the highlighted field and send again.",
    },
  },

  thankYou: {
    title: "You're in! 🎉",
    body: "We'll be in touch within 48 hours.",
    /** FTU-1107 / FTU-1491: the confirmation (with our shipping address) goes out on submit. */
    emailed: "We just emailed {email} a copy with the next steps. Not in your inbox within an hour? Check spam, or email admin@louisianahelpr.com.",
    shipInEmail: "Our address is in that email.",
    yourDays: "Your requested day(s):",
    /** Area 11b M10: days are not final until we confirm them (owner rule 11-17). */
    daysNote: "We'll email you to confirm your day.",
    shipTo: "Where to ship:",
    anyDay: "Any day — we'll pick one together.",
    /** FTU-1093: the thank-you after every December day is done. */
    /** FTU-1484: after the sign-up, a warm thank-you and one useful next step instead of the "join" banner. */
    warmThanks: "Thank you so much for giving to Louisiana families this Christmas!",
    followFacebook: "Follow along on Facebook",
    nextYearWarmThanks: "Thank you so much for wanting to give to Louisiana families!",
    nextYearTitle: "Thanks!",
    nextYearBody: "We'll reach out before next December's giveaways.",
    calendarEventTitle: "25 Days of Louisiana Giveaways — {brand}'s giveaway day",
    calendarEventAnyDay: "25 Days of Louisiana Giveaways begins",
    calendarEventBody: "Your brand's giveaway day with Louisiana Helpr. Questions? Email admin@louisianahelpr.com.",
  },

  faq: {
    title: "Questions? We've got answers",
    items: [
      { q: "Is this really free?", a: "Yes. There's no fee to join; all we ask is a prize to give away." },
      // FTU-1496: the answer links the Facebook page it points to (FaqAnswer links "our Facebook post").
      { q: "How do people enter the giveaways?", a: "How to enter is on our Facebook post.", over: "The 2026 giveaways are over. Next December, how to enter will be on our Facebook page." },
      // Owner 2026-12-01 ~4:20 PM: she chooses the winners herself (no random draw); they go on the Page's winners post.
      { q: "How are the winners picked?", a: "We pick each day's winners from that day's entries and announce them on our Facebook page." },
      { q: "How does the prize get to the winner?", a: "Your choice, four easy ways. 1) Easiest: ship it or drop it off to us (we'll email you our address), and we deliver it to the winner. 2) Ship it straight to the winner: we send you their name and shipping address within 24 hours of picking the winner, you ship within a week, and you send us a photo of the prize for the post. 3) Email a digital gift card, to us or to the winner. 4) Local pickup: the winner picks it up from you." },
      { q: "Can I sponsor more than one day?", a: "Absolutely! Days may still change as the calendar fills up. We'll confirm your day by email before it goes live." },
      { q: "Can more than one brand be on the same day?", a: "Yes. Most days feature several brands, and every brand is featured and tagged in that day's post. We'll let you know who won your prize." },
      { q: "What if I have more questions?", a: "Email us at admin@louisianahelpr.com. A real person replies." },
      { q: "Is this affiliated with Facebook?", a: "No. This giveaway isn't sponsored or run by Facebook." },
    ],
  },

  finalCta: {
    title: "Let's make this Louisiana's merriest December yet. 🎄⚜️",
    button: "Donate a prize",
    /** NEW-03: the closing banner once every December day is done. */
    nextYearTitle: "Want in next December? We'd love to have you. ⚜️",
    nextYearButton: "Save a spot",
  },

  footer: {
    brand: "Louisiana Helpr",
    based: "Based in Delcambre, Louisiana",
    pageLink: "Facebook Page",
    groupLink: "Facebook Group",
    privacyLink: "Privacy Policy",
    giftGuidesLink: "Holiday gift guides",
  },
} as const;
