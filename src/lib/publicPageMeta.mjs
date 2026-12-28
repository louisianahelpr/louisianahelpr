/**
 * Per-route head metadata for the public, indexable pages — ONE table read by
 * both sides of the page:
 *
 *   - the client, after JavaScript runs (`usePageMeta` in DashboardGuest,
 *     HelpCenter, Support and Legal), and
 *   - `api/share.ts`, which vercel.json routes these paths through so the
 *     pre-JS HTML a crawler or link unfurler reads carries the same title,
 *     description, og:* and a self-referencing canonical (lh-seo-web SW-001 /
 *     SW-002: before this, every one of these routes served the homepage's
 *     values, canonical included, until JS ran).
 *
 * Plain dependency-free ESM on purpose: the serverless function imports it at
 * runtime with no TypeScript step and no path aliases, exactly like the
 * build-time shell snapshot beside it. Types: publicPageMeta.d.mts.
 *
 * The landing page (`/`) is deliberately NOT here: it is served as the static
 * index.html, whose head values are its own and are left as they are.
 *
 * Pinned by src/test/publicRoutesServeOwnHead.test.ts, which walks
 * public/sitemap.xml and exercises the handler for every URL in it.
 */

import { townPageMetaFor } from "./townPages.mjs";

export const SITE_ORIGIN = "https://www.louisianahelpr.com";

/** @type {readonly ["terms", "community", "privacy"]} */
export const LEGAL_TABS = ["terms", "community", "privacy"];

/**
 * /terms, /privacy and /rules render the Legal page directly (App.tsx) with no
 * ?tab= — the path IS the tab in that case. ?tab= still wins whenever present.
 */
export const LEGAL_PATH_TAB = {
  "/terms": "terms",
  "/privacy": "privacy",
  "/rules": "community",
};

/** Which Legal tab a URL shows. Same resolution the page itself uses. */
export function resolveLegalTab(pathname, tabParam) {
  const wanted = tabParam || LEGAL_PATH_TAB[pathname] || "terms";
  return LEGAL_TABS.includes(wanted) ? wanted : "terms";
}

export const LEGAL_PAGE_META = {
  terms: {
    title: "Terms of Service — Helpr",
    description:
      "Helpr's Terms of Service — eligibility, binding job agreements, Declutter sales, escrow, fees, and tax responsibilities for Louisiana's local marketplace.",
    canonical: `${SITE_ORIGIN}/legal`,
  },
  community: {
    title: "Community rules — Helpr",
    description:
      "Helpr's community rules: cancellation windows, escrow release, the revision-and-dispute process, strikes, bans, and money-and-taxes guidance.",
    canonical: `${SITE_ORIGIN}/legal?tab=community`,
  },
  privacy: {
    title: "Privacy Policy — Helpr",
    description:
      "Helpr's Privacy Policy — what we collect, how we use it, who we share with, data security, and your rights. We never sell your personal data.",
    canonical: `${SITE_ORIGIN}/legal?tab=privacy`,
  },
};

/** Single-path public pages, keyed by pathname. */
export const PUBLIC_PAGE_META = {
  // Holiday gift guides (owner 2026-11-16; indexed from the follow-up batch 2026-11-18, SEO): in the sitemap with every
  // guide that holds picks (scripts/generate-sitemap.mjs allGiftGuidePaths); each guide's own head is giftGuidePageMeta (giftGuidePageMeta.mjs).
  "/gift-guides": {
    // Google search setup (owner 11-23): a keyword title and description (src/test/guideSearchHead1123.test.ts).
    title: "Christmas gift ideas 2026: for her, him & kids | Louisiana Helpr",
    // Holiday audit 1121: only Her, Him and Kids are live (src/content/giftGuideLive.mjs), so the head names only them.
    description: "Christmas gift ideas for her, him and the kids, from stocking stuffers under $10 to gifts under $25 and $50. Each pick shows the price we last checked.",
    canonical: `${SITE_ORIGIN}/gift-guides`,
    // Owner 2026-11-22 (her 6 PM Facebook post): the shared link's headline is "Holiday gift guides 2026" with no "from
    // Louisiana Helpr" (og:site_name still names the site); Facebook will not let her edit the headline herself.
    ogTitle: "Holiday gift guides 2026",
    ogDescription: "Gift ideas for her, him and the kids, each with the price we last checked.",
  },
  // Gift guides fun features (owner 2026-11-20): in the sitemap with the guides; giftGuidePageMeta.mjs answers these
  // three before its noindex fallback for an unknown /gift-guides/<slug>.
  "/gift-guides/swipe": {
    title: "Swipe to find gifts | Louisiana Helpr",
    // Guide audit 1123 I11: a Swipe save for Her, Him or Kids goes to the gift planner (owner 11-20), not the wish list.
    description: "Swipe through holiday gift ideas by who it's for and your budget. Save the ones you like to your gift planner.",
    canonical: `${SITE_ORIGIN}/gift-guides/swipe`,
    ogTitle: "Swipe to find gifts from Louisiana Helpr",
    ogDescription: "Swipe right to save, left to skip. Holiday gift ideas by person and budget.",
  },
  "/gift-guides/planner": {
    title: "Holiday gift planner | Louisiana Helpr",
    description: "Plan who you're shopping for, set budgets, add gift ideas and track what you've bought. Free, no sign-up.",
    canonical: `${SITE_ORIGIN}/gift-guides/planner`,
    ogTitle: "Holiday gift planner from Louisiana Helpr",
    ogDescription: "Budgets, gift ideas and what you've bought, all in one place.",
  },
  "/gift-guides/draw-names": {
    // Search Console 11-26: this page shows for "drawing names for christmas" and "secret santa name draw" at position 25.
    title: "Secret Santa name draw: drawing names for Christmas | Louisiana Helpr",
    description: "Draw Secret Santa names for free and send each person a private link to their match. No emails or phone numbers.",
    canonical: `${SITE_ORIGIN}/gift-guides/draw-names`,
    ogTitle: "Free Secret Santa name draw from Louisiana Helpr",
    ogDescription: "Draw names, then text each person their match.",
  },
  // Each kind of printable on its own page (owner 2026-11-21: "coloring book and banner should have their own page").
  "/gift-guides/printables/gift-tags": {
    title: "Free printable Christmas gift tags with names | Louisiana Helpr",
    description: "Free printable Christmas gift tags: pick a design, type the To and From names, and print a sheet of 9 or 10 with cut lines at home. No sign-up.",
    canonical: `${SITE_ORIGIN}/gift-guides/printables/gift-tags`,
    ogTitle: "Free printable Christmas gift tags with names",
    ogDescription: "Pick a tag, type the names, and print a sheet at home. Free from Louisiana Helpr.",
  },
  "/gift-guides/printables/coloring-books": {
    title: "Free printable Christmas coloring books | Louisiana Helpr",
    description: "Two free printable Christmas coloring books, a cover and 20 simple pages each, ready to print at home. No sign-up.",
    canonical: `${SITE_ORIGIN}/gift-guides/printables/coloring-books`,
    ogTitle: "Free printable Christmas coloring books",
    ogDescription: "Two 21-page Christmas coloring books to print at home, free from Louisiana Helpr.",
  },
  "/gift-guides/printables/banners": {
    // Owner 2026-11-29: the Thanksgiving banner is over (printables.ts ready: false); the page holds the 3 Merry Christmas banners.
    title: "Free printable holiday banners | Louisiana Helpr",
    description: "Three free Merry Christmas banners to print as a 12x18 poster at Walgreens, from about $13 with same-day pickup, or at any photo counter. No sign-up.",
    canonical: `${SITE_ORIGIN}/gift-guides/printables/banners`,
    ogTitle: "Free printable Merry Christmas banners",
    // Lead 11-23 (live on train t, Facebook still showed the one-banner line): og:description and twitter:description
    // (api/share.ts uses ogDescription for both) say the same line as the description.
    ogDescription: "Three free Merry Christmas banners to print as a 12x18 poster at Walgreens, from about $13 with same-day pickup, or at any photo counter. No sign-up.",
  },
  "/browse": {
    title: "Browse local jobs — Helpr",
    description:
      "See what your Louisiana neighbors need help with right now. No account needed to look.",
    canonical: `${SITE_ORIGIN}/browse`,
    ogTitle: "Browse local jobs — Helpr",
    ogDescription:
      "Browse open jobs across Louisiana — cleaning, yard work, moving, errands, and more. No signup required to look.",
  },
  // BUY-16 (owner 10-30: guests see Declutter Browse): /declutter opens to a signed-out visitor while Declutter is open
  // to everyone, so it is a public page with a head of its own.
  "/declutter": {
    title: "Declutter: used things for sale near you — Helpr",
    description: "Furniture, home goods and more from your Louisiana neighbors. Pick it up, meet up, or have a Helpr deliver it.",
    canonical: `${SITE_ORIGIN}/declutter`,
    ogTitle: "Declutter on Louisiana Helpr",
    ogDescription: "Used things for sale from your Louisiana neighbors. Look around, no account needed.",
  },
  // Owner 2026-10-23: Twilio's A2P campaign form needs a public link showing how members opt in to texts.
  "/sms-opt-in": {
    title: "How to opt in to Louisiana Helpr text alerts — Helpr",
    description: "How members turn on Louisiana Helpr text alerts: the opt-in box, the confirmation text, STOP and HELP.",
    canonical: `${SITE_ORIGIN}/sms-opt-in`,
    ogTitle: "How to opt in to Louisiana Helpr text alerts",
    ogDescription: "The Louisiana Helpr text alerts opt-in, step by step.",
  },
  // F255 (audit 11-10, owner 2026-11-11): what it costs (words only, no rate) and how members are kept safe.
  "/fees": {
    title: "Fees — Helpr",
    description: "Posting a job on Louisiana Helpr is free. Any service fee is shown before you pay.",
    canonical: `${SITE_ORIGIN}/fees`,
    ogTitle: "Fees on Louisiana Helpr",
    ogDescription: "Posting a job is free. Helprs see their pay before they apply.",
  },
  // VD2 item 5 (owner 12-12): the short How Declutter works page (DeclutterHowItWorks); fees from money.ts's rule.
  "/declutter/how-it-works": {
    title: "How Declutter works — Helpr",
    description: "List it free, hand it over, get paid. No seller fees. The buyer pays 5% plus 70 cents per checkout and has 24 hours after the handover to report a problem.",
    canonical: `${SITE_ORIGIN}/declutter/how-it-works`,
    ogTitle: "How Declutter works on Louisiana Helpr",
    ogDescription: "List it free, hand it over, get paid. No seller fees, and buyers have 24 hours to check the item.",
  },
  "/safety": {
    title: "Safety — Helpr",
    description: "How Louisiana Helpr keeps members safe: Stripe holds your money until you approve the work, and you can report a problem during a job or before you approve.",
    canonical: `${SITE_ORIGIN}/safety`,
    ogTitle: "Safety on Louisiana Helpr",
    ogDescription: "Stripe holds your money until you approve the work. Report a problem during a job or before you approve.",
  },
  // Owner 2026-10-23: the Terms and the Privacy Policy as one open page each, for Twilio's A2P review (LegalFullText).
  "/terms/full": {
    title: "Terms of Service, full text — Helpr",
    description: "The complete Louisiana Helpr Terms of Service on one page, every section open, including the SMS Terms.",
    canonical: `${SITE_ORIGIN}/terms/full`,
    ogTitle: "Louisiana Helpr Terms of Service (full text)",
    ogDescription: "Every section of the Louisiana Helpr Terms of Service on one page.",
  },
  "/privacy/full": {
    title: "Privacy Policy, full text — Helpr",
    description: "The complete Louisiana Helpr Privacy Policy on one page, every section open, including text messages.",
    canonical: `${SITE_ORIGIN}/privacy/full`,
    ogTitle: "Louisiana Helpr Privacy Policy (full text)",
    ogDescription: "Every section of the Louisiana Helpr Privacy Policy on one page.",
  },
  // 25 Days of Louisiana Giveaways (owner decision by recommendation, 11-19 overnight: "/25days goes public by 11-24
  // with the Dec 1–25 dates only"): indexed, in the sitemap, with Event JSON-LD (src/lib/seoBodies.mjs). The dates are
  // the event's only; never a sponsor's day (owner 11-17: don't share sponsor dates until final). /sponsor stays noindex.
  "/25days": {
    title: "25 Days of Louisiana Giveaways, December 1–25, 2026 — Helpr",
    // Owner 2026-11-19: /25days is for people entering (most arrive from Facebook), so its preview speaks to them.
    // Owner 2026-11-21: "All the rules will be on Facebook not our website." No entry method or rule in the preview.
    description:
      "Free to enter: every day from December 1 to 25, 2026, Louisiana businesses give away gifts to Louisiana neighbors. How to enter is on our Facebook post.",
    canonical: `${SITE_ORIGIN}/25days`,
    ogTitle: "25 Days of Louisiana Giveaways: December 1–25",
    ogDescription:
      "Free to enter, from Louisiana Helpr: Louisiana businesses and brands give away gifts every day, December 1–25. How to enter is on the Louisiana Helpr Facebook post.",
  },
  // Louisiana Holiday Hub (owner-approved 2026-11-20; lights and events on one page 2026-11-21, the old
  // /holidays/lights and /holidays/events redirect here): indexed, in the sitemap, with a pre-JS body and JSON-LD
  // (src/lib/holidayHubSeo.mjs: ItemList of the lights, Event on each dated event). src/content/holidayHub/holidayHub.mjs.
  "/holidays": {
    title: "Louisiana Holiday Hub 2026: Christmas lights and events — Helpr",
    description: "Christmas lights, parades, boat parades, markets, Santa and holiday events across Louisiana for 2026, in one list by date with maps, plus local holiday help from Louisiana Helpr.",
    canonical: `${SITE_ORIGIN}/holidays`,
    ogTitle: "Louisiana Holiday Hub 2026 from Louisiana Helpr",
    ogDescription: "Christmas lights, parades and holiday events across Louisiana, and local help for the holidays.",
  },
  "/holidays/hire-a-helpr": {
    // True all year; the Christmas words, before and after, are in seasonPageMeta.mjs (final review 12-26).
    title: "Holiday and party help in Louisiana — Helpr",
    description: "Hire a local Helpr in Louisiana before company comes or after the party: cleaning, party setup, yard work, gift wrapping and hauling. You name the price.",
    canonical: `${SITE_ORIGIN}/holidays/hire-a-helpr`,
    ogTitle: "Holiday help from a local Louisiana Helpr",
    ogDescription: "The house and yard ready for company, the party set up and cleaned up. Post the job and name your price.",
  },
  "/help": {
    title: "Help center — Helpr",
    description:
      "Answers for hiring local help, doing jobs, buying and selling on Declutter, payments, safety and your account.",
    canonical: `${SITE_ORIGIN}/help`,
    ogTitle: "Louisiana Helpr help center",
    ogDescription: "Answers for jobs and Declutter, from hiring help to buying and selling.",
  },
  "/support": {
    // "X — Helpr", like every sibling page — the "| Louisiana's Local Job
    // Partner" long suffix belongs to the landing page's title alone.
    title: "Contact support — Helpr",
    description:
      "Message the Louisiana Helpr team about your account, a job, a payment, or a bug. No account needed — we reply by email.",
    canonical: `${SITE_ORIGIN}/support`,
    ogTitle: "Contact support — Helpr",
    ogDescription:
      "Message the Louisiana Helpr team about your account, a job, a payment, or a bug. No account needed — we reply by email.",
  },
};

/**
 * Public pages that are deliberately NOT indexed (Q401a): auth entry points and
 * account-state screens that are public only because they render before a
 * session exists. They are out of the sitemap by choice (NOINDEX in
 * scripts/generate-sitemap.mjs), and until 2026-09-25 they served the
 * homepage's title and canonical before JS with the shell's "index, follow" —
 * telling a non-JS crawler each was a duplicate of `/`. vercel.json routes
 * them through api/share.ts (`_og=noindex`), which writes these values into
 * the pre-JS head; each page passes the same entry to usePageMeta, so the
 * values agree before and after JavaScript.
 */
export const NOINDEX_ROBOTS = "noindex, follow";

export const NOINDEX_PAGE_META = {
  "/login": {
    title: "Log in — Helpr",
    description: "Log in to your Helpr account.",
    canonical: `${SITE_ORIGIN}/login`,
    ogTitle: "Log in — Helpr",
    ogDescription: "Log in to your Helpr account to post jobs or pick up local work across Louisiana.",
    robots: NOINDEX_ROBOTS,
  },
  "/signup": {
    title: "Create account — Helpr",
    description: "Create your free Helpr account in under a minute.",
    canonical: `${SITE_ORIGIN}/signup`,
    ogTitle: "Create account — Helpr",
    ogDescription: "Join Helpr in under a minute and start posting jobs or earning as a Helpr across Louisiana.",
    robots: NOINDEX_ROBOTS,
  },
  "/forgot-password": {
    title: "Reset password — Helpr",
    description: "Forgot your Helpr password? Enter your email and we'll send you a reset link.",
    canonical: `${SITE_ORIGIN}/forgot-password`,
    ogTitle: "Reset password — Helpr",
    ogDescription: "Recover access to your Helpr account with a one-time password reset email.",
    robots: NOINDEX_ROBOTS,
  },
  "/reset-password": {
    title: "Set new password — Helpr",
    description: "Choose a new password for your Helpr account.",
    canonical: `${SITE_ORIGIN}/reset-password`,
    ogTitle: "Set new password — Helpr",
    ogDescription: "Finish resetting your Helpr password.",
    robots: NOINDEX_ROBOTS,
  },
  "/signup-pending": {
    title: "Check your email — Helpr",
    description: "Confirm your email address to finish creating your Helpr account.",
    canonical: `${SITE_ORIGIN}/signup-pending`,
    ogTitle: "Check your email — Helpr",
    ogDescription: "Confirm your email address to finish creating your Helpr account.",
    robots: NOINDEX_ROBOTS,
  },
  "/account-banned": {
    // FTU-0023: most of these are suspensions, not bans, so the tab says "restricted" (the guest card's own word).
    title: "Account restricted — Helpr",
    description: "This Helpr account is restricted. Contact support if you think this is a mistake.",
    canonical: `${SITE_ORIGIN}/account-banned`,
    ogTitle: "Account restricted — Helpr",
    ogDescription: "This Helpr account is restricted. Contact support if you think this is a mistake.",
    robots: NOINDEX_ROBOTS,
  },
  // Q1655: the email footer's unsubscribe link lands here (email-unsubscribe
  // GET answers 303 to it), so it asks before anything changes.
  "/unsubscribe": {
    title: "Email settings — Helpr",
    description: "Turn off a kind of Helpr email.",
    canonical: `${SITE_ORIGIN}/unsubscribe`,
    ogTitle: "Email settings — Helpr",
    ogDescription: "Turn off a kind of Helpr email.",
    robots: NOINDEX_ROBOTS,
  },
  // 25 Days of Louisiana Giveaways (owner 2026-11-09): the sponsor page a pitch email links to, and its rules.
  // NOT indexed: it is dark behind the sponsor_25days switch and is reached from emails, not search. The link
  // card (og-25days.png) is what a brand sees when the link unfurls. Same entries the pages pass to usePageMeta.
  // The old one-page printables address (owner 2026-11-21: each kind its own page): it forwards to the page its #anchor
  // names, else Gift tags, so it stays out of the sitemap and serves noindex with its own head.
  "/gift-guides/printables": {
    title: "Free holiday printables — Helpr",
    description: "Free holiday printables from Louisiana Helpr: Christmas gift tags with names, Christmas coloring books and Merry Christmas banners, each on its own page.",
    canonical: `${SITE_ORIGIN}/gift-guides/printables`,
    ogTitle: "Free holiday printables",
    ogDescription: "Gift tags with names, Christmas coloring books and Merry Christmas banners. Print at home, free from Louisiana Helpr.",
    robots: NOINDEX_ROBOTS,
  },
  "/sponsor": {
    title: "Become a partner in the 25 Days of Louisiana Giveaways — Helpr",
    description:
      "Give a prize this December and get your brand in front of Louisiana families shopping for the holidays. No fees, no contracts.",
    canonical: `${SITE_ORIGIN}/sponsor`,
    ogTitle: "You're invited: 25 Days of Louisiana Giveaways",
    ogDescription:
      "Give a prize this December and get your brand in front of Louisiana families shopping for the holidays. No fees, no contracts.",
    robots: NOINDEX_ROBOTS,
  },
  // FTU-0903: Homes is closed behind the hidden 'rentals' switch; a signed-out visitor on an old or shared /rentals link
  // sees Coming soon, so the page stays out of the sitemap and serves noindex with its own head. The title is the one
  // the section screen sets ("Homes — Helpr", SectionScreen).
  "/rentals": {
    title: "Homes — Helpr",
    description: "Homes on Louisiana Helpr is coming soon. Until then, hire help in Jobs or buy and sell in Declutter.",
    canonical: `${SITE_ORIGIN}/rentals`,
    ogTitle: "Homes on Louisiana Helpr",
    ogDescription: "Homes on Louisiana Helpr is coming soon.",
    robots: NOINDEX_ROBOTS,
  },
  // SEO-08 (audit 12-25): results for whatever was typed; it answered with the home page's head, canonical and "index".
  "/search": {
    title: "Search — Helpr",
    description: "Search local jobs and used things for sale on Louisiana Helpr.",
    canonical: `${SITE_ORIGIN}/search`,
    ogTitle: "Search Louisiana Helpr",
    ogDescription: "Search local jobs and used things for sale.",
    robots: NOINDEX_ROBOTS,
  },
  // SHO-001 (owner 12-03 #2 C): a signed-out visitor on /shops sees the members-only Shops sign-up page (ShopsGuestRoute)
  // until guest browsing is built, so it stays out of the sitemap and serves noindex with its own head.
  "/shops": {
    title: "Shops — Helpr",
    // NEW-05 (audit 12-25): no "Sign up free to see them": a new member cannot see a shop until Shops opens to everyone.
    description: "Cakes, crafts, plants and local services from shops near you, on Louisiana Helpr.",
    canonical: `${SITE_ORIGIN}/shops`,
    ogTitle: "Shops on Louisiana Helpr",
    ogDescription: "Local shops near you on Louisiana Helpr.",
    robots: NOINDEX_ROBOTS,
  },
};

/** The noindex head values for a path, or null when it is not one of those pages. */
export function noindexPageMetaFor(pathname) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return Object.prototype.hasOwnProperty.call(NOINDEX_PAGE_META, path) ? NOINDEX_PAGE_META[path] : null;
}

/**
 * The landing page (`/`). Unlike every other page here it is NOT rewritten by
 * api/share.ts: it is served as the static index.html, so these values must
 * also be written verbatim in index.html's <title>, description, og:* and
 * twitter:* tags (HTML-escaped). Index.tsx's usePageMeta reads this entry.
 * Q401(b), owner 2026-09-26: the copy matches the hero subhead (L012, landing audit 11-09: it named Jobs only and
 * New Orleans/Baton Rouge; since the 11-09 subhead it says buy and sell, and the towns Helpr is busy in); index.html used to say "Helpr connects you with
 * trusted neighbors…" until JavaScript replaced it.
 * Pinned by src/test/publicRoutesServeOwnHead.test.ts.
 */
export const LANDING_PAGE_META = {
  title: "Louisiana Helpr — Louisiana's local partner.",
  description:
    "Hire help, find work, or buy and sell with real Louisiana neighbors. Everyday jobs and Declutter in one account, starting in New Iberia.",
  canonical: SITE_ORIGIN,
  ogTitle: "Louisiana Helpr — Louisiana's local partner.",
  ogDescription:
    "Hire help, find work, or buy and sell. One account, real Louisiana neighbors.",
};

/** Legal tab meta in the same full shape as PUBLIC_PAGE_META's entries. */
export function legalPageMeta(tab) {
  const m = LEGAL_PAGE_META[tab];
  return {
    title: m.title,
    description: m.description,
    canonical: m.canonical,
    ogTitle: m.title,
    ogDescription: m.description,
  };
}

/**
 * The head values for a public URL, or null when the path is not one of the
 * pages this table owns (the caller then serves the shell untouched).
 */
export function publicPageMetaFor(pathname, tabParam) {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/legal" || Object.prototype.hasOwnProperty.call(LEGAL_PATH_TAB, path)) {
    return legalPageMeta(resolveLegalTab(path, tabParam));
  }
  // OPS-4: the town + service pages (/hire/<service>/<town>), from their own table.
  const town = townPageMetaFor(path);
  if (town) return town;
  // The indexed gift guides (/gift-guides/<slug>) are giftGuidePageMeta.mjs's publicOrGiftGuidePageMetaFor (Q178:
  // their generated table stays out of the shared chunk).
  return Object.prototype.hasOwnProperty.call(PUBLIC_PAGE_META, path) ? PUBLIC_PAGE_META[path] : null;
}
