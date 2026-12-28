// @mutate src/components/admin/marketing/MarketingQueue.tsx | <a href={openableDocumentUrl(row.external_url) ?? undefined} target="_blank" | <a href={row.external_url ?? undefined} target="_blank"
import { describe, expect, it } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import { readdirSync } from "./helpers/trackedFiles";

/**
 * CLASS CHECK: every navigation sink in src/ is either safe by construction or
 * classified here with the reason its value cannot carry a `javascript:` URL.
 *
 * Why: users can write URL-shaped values into their own rows with no shape
 * CHECK (measured live 2026-09-23 via information_schema.column_privileges +
 * pg_policies: profiles.avatar_url / portfolio_urls, jobs.photos, …). React 18
 * renders a `javascript:` href (a console warning, nothing more) and the CSP
 * allows 'unsafe-inline', so one such value bound to an `href` is stored XSS on
 * whoever clicks it — 3c81624d0 (admin document link) and the follow-up that
 * added this file (public profile "Recent work", admin People tab, job photo
 * strips) were all that shape.
 *
 * A "navigation sink" is where a string becomes a place the browser GOES:
 *   JSX `href={…}`, `window.open(…)`, `location.href = …`,
 *   `location.assign/replace(…)`, `openExternalUrl(…)`, `<el>.href = …`.
 * `<img src>` / `<video src>` are deliberately NOT sinks: no browser executes a
 * `javascript:` or SVG script from an image/media src.
 *
 * Safe by construction (auto-passes): a string literal; a template literal whose
 * text starts with a fixed scheme or a `/`; an UPPER_CASE constant;
 * `safeDocumentUrl(…)` or `openableDocumentUrl(…)` (safeDocumentUrl's output, a
 * data: image re-served as a blob: of the same bytes, Q295); `undefined`. Anything else must appear in CLASSIFIED
 * below with its reason, and every CLASSIFIED entry must still exist (a stale
 * entry fails too, so the list cannot rot into a blanket pass).
 */
const SRC = resolve(__dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "test") continue;
      walk(p, out);
    } else if (/\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith(".d.ts")) {
      out.push(p);
    }
  }
  return out;
}
const norm = (e: string) => e.replace(/\s+/g, " ").trim();

/**
 * Every navigation-sink expression in a source file, read from the TypeScript
 * AST (so comments, strings and regex literals can never be mistaken for code).
 */
function navigationSinks(source: string, fileName = "f.tsx"): string[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const push = (e: ts.Node | undefined) => e && out.push(norm(e.getText(sf)));
  const calleeText = (e: ts.Expression) => norm(e.getText(sf)).replace(/\?\./g, ".");
  const visit = (node: ts.Node) => {
    // <a href={…}>
    if (ts.isJsxAttribute(node) && node.name.getText(sf) === "href" && node.initializer && ts.isJsxExpression(node.initializer)) {
      push(node.initializer.expression);
    }
    // window.open(…), location.assign/replace(…), openExternalUrl(…)
    if (ts.isCallExpression(node)) {
      const callee = calleeText(node.expression);
      if (/(^|\.)window\.open$/.test(callee)) push(node.arguments[0]);
      else if (/(^|\.)location\.(assign|replace)$/.test(callee)) push(node.arguments[0]);
      else if (callee === "openExternalUrl") push(node.arguments[0]);
    }
    // x.href = … / location.href = … / window.location = …
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      (node.left.name.text === "href" || (node.left.name.text === "location" && calleeText(node.left.expression) === "window"))
    ) {
      push(node.right);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** True when the expression's scheme is fixed by the author, not by data. */
function safeByConstruction(expr: string): boolean {
  if (/^(["'])[^"']*\1$/.test(expr)) return !/^["']\s*(javascript|vbscript|data):/i.test(expr);
  if (/^`(\/(?!\/)|https:\/\/|mailto:|tel:|sms:|helpr:)/i.test(expr)) return true;
  if (/^[A-Z][A-Z0-9_]*$/.test(expr)) return true;
  // Exactly `safeDocumentUrl(x)` or `safeDocumentUrl(x) ?? undefined` — not
  // `safeDocumentUrl(x) ?? raw`, which would hand the raw value back.
  if (/^(safe|openable)DocumentUrl\([^()]*\)( \?\? undefined)?$/.test(expr)) return true;
  if (expr === "undefined") return true;
  return false;
}

/**
 * `file::expression` → why this value cannot carry a script scheme. Keep the
 * reason specific (where the value comes from); "trusted" is not a reason.
 */
const STRIPE_EDGE_URL = "a Stripe/checkout URL returned by our own edge function (server-built, not a user-writable column)";
const STORAGE_SIGNED = "supabase.storage createSignedUrl() output: always https on this project's own origin";
const OBJECT_URL = "URL.createObjectURL() of a Blob the app built itself (blob: on our own origin)";
const MAPS = "mapsSearchUrl(): a fixed https://maps.apple.com / maps:// / geo: prefix + encodeURIComponent(address)";

const CLASSIFIED: Record<string, string> = {
  "components/TermsReconsentDialog.tsx::newer ? WEBSITE_TERMS_URL : \"/terms\"": "two literals: WEBSITE_TERMS_URL is a const https://www.louisianahelpr.com/terms in the same file (an app that does not hold the newer words reads them on the website), else the in-app /terms",
  // Gift guides (owner 2026-11-18) and the admin stage-preview list (design audit area 10).
  "components/ReportDialog.tsx::addMoreHref(caseNumber)": "addMoreHref (same file) builds a literal in-app /support?topic=report_someone path; the case number goes through encodeURIComponent",
  "components/auth/InAppBrowserHelp.tsx::out.href": "built only by openInRealBrowser (src/lib/inAppBrowser.ts) from this page's own https address: x-safari-https:// or an intent: naming Chrome, never a value from the address itself",
  "components/admin/AdminStagePreviews.tsx::p.href": "STAGE_PREVIEWS: a fixed list of in-app /admin/preview/... paths in the same file",
  "pages/info/giftGuides/fun/SwipeGifts.tsx::card.href": "GiftOut's prop (a swipe card is a guide pick, our content file); GiftOut forces the https:// scheme",
  "lib/ownPageLinks.ts::url": "ownPageInNewWindow in the same file: null unless the link has this app's own protocol and host, then a const https://www.louisianahelpr.com with that link's path; no other site can come out of it",
  "pages/info/giftGuides/fun/SwipeSavedGrid.tsx::p.href": "PickLink's prop (FTU-1501: a saved swipe card is a guide pick, our content file); PickLink hands it only to GiftOut, which forces the https:// scheme",
  "pages/info/giftGuides/fun/SecretSantaReveal.tsx::i.href": "GiftOut's prop (a gift idea saved on this device for a Secret Santa match, from a swipe card = a guide pick); santaIdeasOnDevice keeps only https:// links on every read, and GiftOut forces the https:// scheme",
  "pages/info/giftGuides/fun/GiftPlanner.tsx::i.href": "a planner idea's link, copied from a wish-list gift; cleanPlan (src/content/giftGuideFun1120.ts) keeps an idea's href only when it starts with https://, on every read from storage or the account",
  "pages/info/giftGuides/ManageList.tsx::i.href": "a list gift's link: looked up against the guides' own picks to find its photo, and (FTU-1029) ItemOut's prop, drawn only through GiftOut, which forces the https:// scheme; cleanPlan keeps an idea's href only when it starts with https://",
  "pages/info/giftGuides/ManageList.tsx::s.href": "a My Wish List gift's link: looked up against the guides' own picks to find its photo and price, and (FTU-1029) ItemOut's prop, drawn only through GiftOut, which forces the https:// scheme; the wish list keeps only https guide links",
  "pages/info/giftGuides/ManageList.tsx::href": "ItemOut (FTU-1029): its href goes only to GiftOut, which forces the https:// scheme; an empty link or our own /25days page draws no link",
  "pages/auth/signupPending/OpenMailButton.tsx::box.href": "mailboxFor() (same file, FTU-0010): one of four fixed https:// inbox addresses in MAILBOXES, picked by the typed address's domain; the address itself is never put in the link",
  "components/admin/AdminWishLinks.tsx::pasted": "the link a shopper pasted, shown to an admin only; openableDocumentUrl (src/lib/storagePath.ts) returns it only when it is a safe http(s) or data: url, and the server stored it only when https to a public host (wish_link_url_ok)",
  "pages/info/giftGuides/GiftOut.tsx::url": "GiftOut itself: url is built as `https://` + href with any leading https:// removed, so the scheme is always https",
  "pages/info/giftGuides/GiftGuideView.tsx::cart": "GiftOut's prop: amazonCartUrl([pick.href]) (src/lib/retailerCart.ts) returns the fixed Amazon cart https:// origin plus URLSearchParams of the ASIN read from our content file's Amazon link, or null (no link drawn); GiftOut forces the https:// scheme",
  "pages/info/giftGuides/AmazonCartButton.tsx::url": "GiftOut's prop: amazonCartUrl (src/lib/retailerCart.ts) returns the fixed Amazon cart https:// origin plus URLSearchParams of ASINs read from our content file's Amazon links; GiftOut forces the https:// scheme",
  "components/giftGuides/PrimeTrialLink.tsx::G.primeTrial.href": "GiftOut's prop (a fixed https://www.amazon.com/prime link in src/content/giftGuides.ts); GiftOut forces the https:// scheme",
  "pages/info/giftGuides/GiftGuideView.tsx::pick.href": "GiftOut's prop (a guide's picks, our content file); GiftOut forces the https:// scheme",
  "pages/info/giftGuides/PickLink.tsx::href": "GiftOut's prop inside PickLink, which PickRow hands pick.href (a guide's picks, our content file); GiftOut forces the https:// scheme",
  "pages/info/giftGuides/SamsClubParts.tsx::SAMS_MEMBERSHIP.href": "GiftOut's prop (a fixed Later https:// link constant in src/content/samsClubBlackFriday1125.ts); GiftOut forces the https:// scheme",
  "pages/info/giftGuides/printables/NameMaker.tsx::item.design.image": "an SVG <image href>, not a navigation: the design's picture, a fixed site-relative /printables/... path from our content file (src/content/printables.ts; printables1120.test.tsx checks every one exists)",
  "pages/info/giftGuides/GiftGuideShare.tsx::links.facebook": "shareLinks(): a fixed https://www.facebook.com/sharer/... prefix + URLSearchParams",
  "pages/info/giftGuides/GiftGuideShare.tsx::links.pinterest": "shareLinks(): a fixed https://www.pinterest.com/pin/create/... prefix + URLSearchParams",
  "pages/info/giftGuides/GiftGuideShare.tsx::smsHref(links.url, title, typeof navigator === \"undefined\" ? \"\" : navigator.userAgent)": "smsHref(): a fixed sms: scheme + encodeURIComponent(the guide's own URL and title) (\"Text this guide\", owner 2026-11-18)",
  "pages/info/giftGuides/printables/Printables.tsx::p.printAt.href": "a fixed https://photo.walgreens.com/store/posters in src/content/printables.ts (the banner's Print at Walgreens link, owner 2026-11-21); new tab, rel noopener noreferrer",
  "pages/info/giftGuides/GiftGuideDealCards.tsx::href": "GiftOut's prop (a code or sale card's store link: the code's own href from src/content/giftGuides.ts / the generated deal codes, or the store's first sale link from the generated sales; https:// affiliate or brand home links only); GiftOut forces the https:// scheme",
  "pages/info/giftGuides/GiftGuideDealCards.tsx::sales[0].href": "GiftOut's prop (a store's first sale link, generated from our content files' deal links; https:// affiliate links only); GiftOut forces the https:// scheme",
  "pages/info/giftGuides/GiftGuideDealCards.tsx::x.href": "GiftOut's prop (one store sale's link, generated from our content files' deal links; https:// affiliate links only); GiftOut forces the https:// scheme",
  "pages/info/giftGuides/GiftGuideDeals.tsx::deal.href": "GiftOut's prop (the Black Friday & Cyber Monday deals, generated from our content file; the generator keeps https:// affiliate links only); GiftOut forces the https:// scheme",
  "pages/info/giftGuides/GiftGuideStoreDeals.tsx::d.href": "GiftOut's prop (a store page's deal sections, generated from our content files; the import keeps https:// affiliate links only); GiftOut forces the https:// scheme",
  "pages/info/giftGuides/GiftGuideMyList.tsx::href": "PlainOut's own anchor (a wish list's small-business row, 20261120): renders a link only for an https:// URL, else plain text",
  "pages/info/giftGuides/GiftGuideSponsorRow.tsx::s.href": "a 25 Days sponsor tile (owner 2026-11-20): src/content/giftGuideSponsorLogos.json, generated by scripts/gift-guide-sponsor-logos.mjs from our own sponsor tracker; Tile renders the <a href> only when s.href starts with https://, else a router Link to an in-app path",
  "pages/info/giftGuides/GiftGuideMyList.tsx::item.href": "Out's prop on a wish list row: GiftOut (forces https://) for a guide pick or deal, PlainOut (https:// only) for a business; the href comes from our content files, never from the shared list (which holds only guide slug + item id)",
  "pages/info/giftGuides/GiftWishShare.tsx::smsHref(url, message, ua)": "smsHref(): a fixed sms: scheme + encodeURIComponent(our own SITE_ORIGIN + /gift-guides/list/<code> link and the list name)",
  "pages/info/giftGuides/GiftWishShare.tsx::messengerHref(url)": "messengerHref(): a fixed fb-messenger://share/?link= prefix + encodeURIComponent(our own SITE_ORIGIN link)",
  "pages/info/giftGuides/GiftGuideSmallBiz.tsx::href": "Out's own anchor (Small Business Saturday, 1120): renders a link only for an https:// URL, else plain text",
  "pages/info/giftGuides/GiftGuideSmallBiz.tsx::b.href": "Out's prop (a sponsor's website, else Facebook, else Instagram, from our generated content file; https only, scripts/gift-guide-small-biz.mjs); Out forces the https:// scheme",
  "pages/info/giftGuides/GiftGuideSmallBiz.tsx::b.website": "Out's prop (a sponsor's website from our generated content file); Out forces the https:// scheme",
  "pages/info/giftGuides/GiftGuideSmallBiz.tsx::b.facebook": "Out's prop (a sponsor's Facebook Page from our generated content file); Out forces the https:// scheme",
  "pages/info/giftGuides/GiftGuideSmallBiz.tsx::b.instagram": "Out's prop (a sponsor's Instagram from our generated content file); Out forces the https:// scheme",
  "pages/info/giftGuides/GiftGuideGiveawayCard.tsx::LOUISIANA_HELPR_FACEBOOK": "a fixed https://www.facebook.com/... constant in src/content/giftGuideConstants.ts (the 25 Days card's follow link; sponsorPage.ts reads the same one)",
  // 25 Days sponsor page (owner 2026-11-09).
  "pages/admin/sponsors/AdminSponsorsPage.tsx::url": `${OBJECT_URL}: the CSV export, and the logo file the admin-only sponsor-25days function sent back (logoDownloadUrl)`,
  "pages/auth/completeProfile/ConsentStep.tsx::href": "link()'s prop: its only callers pass the fixed in-app paths \"/terms\", \"/rules\" and \"/privacy\"",
  "components/sponsor/Sections.tsx::href": "ExternalButton's prop: every caller passes C.links.* (our content file constants) or filledUrl() output (^https?:// only)",
  "components/sponsor/Sections.tsx::p.page": "publicPartners(): a business's Facebook Page from the constant map sponsorPage.lineup.links, passed through httpsPageUrl() in src/lib/sponsor/placeholders.ts (https only, parsed as a URL; safeDocumentUrl's https rule without its data:image branch)",
  "components/sponsor/Sections.tsx::enterUrl": "EntrantHero's entry link (20261119200128): SponsorPage passes giveaway_entry_url() through safeEntryUrl() (^https://\\S+$ only; the column is CHECK-constrained to https too), else the constant C.links.facebookPage",
  "components/sponsor/Sections.tsx::group": "filledUrl(C.links.facebookGroup): our content file value, only when it matches ^https?:// with no placeholder",
  "components/sponsor/Sections.tsx::C.links.facebookPage": "a constant https:// URL in src/content/sponsorPage.ts",
  "components/sponsor/ClaimSection.tsx::C.links.facebookPage": "a constant https:// URL in src/content/sponsorPage.ts (the sign-up thank-you's Follow us on Facebook, FTU audit 1216)",
  "components/sponsor/EntrantAbout.tsx::C.links.facebookPage": "a constant https:// URL in src/content/sponsorPage.ts",
  "components/sponsor/EntrantWinnersNote.tsx::C.links.facebookPage": "a constant https:// URL in src/content/sponsorPage.ts (the FTU-1087 winners note, split out of Sections.tsx)",
  "pages/sponsor/SponsorPage.tsx::C.links.facebookPage": "FTU-1143 ended state: a constant https:// URL in src/content/sponsorPage.ts",
  "components/sponsor/Sections.tsx::site": "filledUrl(sponsor website): a sponsor-entered value shown only after an admin confirms the sponsor, and only when it matches ^https?:// (no javascript:/data:); rel noopener noreferrer nofollow",
  // --- stored values, sanitized upstream of the sink ---
  // The document viewer's own Download / Open in new tab (owner 2026-11-15): url is the document it shows, which
  // every caller passes from createSignedUrl / getAttachmentSignedUrl / permitDocumentUrl / signedFileUrl output or
  // openableDocumentUrl (https or a blob: of a raster data: image); downloadUrl only adds a query parameter.
  "components/documents/DocumentViewer.tsx::url": STORAGE_SIGNED + ", or openableDocumentUrl() output (documentsOpenInApp.test.tsx)",
  "components/rentals/homesNeeds.tsx::`#${homeAnchor(n.home ?? \"\")}`": "in-page #anchor to a home's card on the same page; homeAnchor is \"home-\" + a tenancy id, always after the #",
  // --- app-built URLs, no stored value in the scheme position ---
  "components/job-card/JobCardMetaRow.tsx::mapHref": MAPS,
  "components/messages/MessageBubble.tsx::map": "locationMapUrl (lib/chatSpecialMessages.ts): https://maps.google.com/?q= and two numbers read by regex, never the message's own address (SEQ-04)",
  // Q2425: a fixed https://maps.apple.com/?ll=<number>,<number>&q=<encodeURIComponent(name)> for an admin-curated public spot.
  "components/declutter/DeclutterMeetup.tsx::meetupMapUrl(m)": "meetupMapUrl(): a fixed https://maps.apple.com prefix + Number() coordinates + encodeURIComponent(spot name)",
  "components/declutter/DeclutterRefundReturn.tsx::meetupMapUrl({ spot_lat: r.return_lat, spot_lng: r.return_lng, spot_name: r.return_address })": "meetupMapUrl(): a fixed https://maps.apple.com prefix + Number() coordinates + encodeURIComponent(return address) (returns, Q2486)",
  // Q3-29: Search's Find a Helpr link. helprsHrefFor() returns the fixed in-app "/helprs" path, plus ?skill= encodeURIComponent(skill chip label) for a matched category.
  "pages/search/SearchPage.tsx::helprsHref": "helprsHrefFor(): the fixed in-app path \"/helprs\" + optional ?skill=encodeURIComponent(skillChipLabel(category))",
  "pages/jobs/appliedJobCard/DirectionsButton.tsx::href": MAPS,
  // FTU-0514 (fix queue 1203 Q3-33): openMapsLink clicks a real anchor with mapsSearchUrl(address) (empty: no click).
  "lib/mapsLink.ts::href": MAPS,
  "pages/jobs/jobPage/JobPage.tsx::mapsSearchUrl(job.location)": MAPS,
  // Job visits (20261209235000): the street of an accepted visit, from get_job_visits.
  "components/jobs/jobVisits/JobVisitPanel.tsx::mapsSearchUrl(visit.address)": MAPS,
  // Louisiana Holiday Hub (owner-approved 2026-11-20): "Open in Maps" on a public light display or event.
  "pages/info/holidays/holidayParts.tsx::maps": MAPS + " (holidayMapsQuery(item): the place's name and address from src/content/holidayHub)",
  "pages/info/holidays/holidayParts.tsx::site": "openableDocumentUrl(item.url) (src/lib/storagePath.ts): the organizer's own https:// page from src/content/holidayHub, or null (the link renders only when non-null)",
  "pages/info/holidays/holidayParts.tsx::listing": "openableDocumentUrl(item.source) (src/lib/storagePath.ts): a published https:// listing from src/content/holidayHub (V-556), or null (the link renders only when non-null)",
  // Declutter share-fb (Train D): window.open / openExternalUrl of the Facebook sharer for a listing.
  "components/declutter/DeclutterShareCard.tsx::facebookShareUrl(url)": "facebookShareUrl() (src/lib/declutter/listingShare.ts, Declutter boost 2026-11-20): a fixed https://www.facebook.com/sharer/sharer.php?u= prefix + encodeURIComponent(listingLink(id)), our own /declutter/item/<id> page",
  "components/declutter/DeclutterPickupDayCard.tsx::s.map": "meetupMapUrl() (fixed https://maps.apple.com prefix, Number() coordinates, encodeURIComponent(name)) or mapsSearchUrl() (src/lib/mapsLink.ts, encodeURIComponent(address))",
  "components/declutter/DeclutterPickupDayCard.tsx::route.href": "routeMapsUrl() (src/lib/declutter/route.ts): a fixed https://www.google.com/maps/dir/?api=1 prefix + encodeURIComponent(address) per stop",
  "components/declutter/DeliveryRoute.tsx::maps.href": "routeMapsUrl() (src/lib/declutter/route.ts): a fixed https://www.google.com/maps/dir/?api=1 prefix + encodeURIComponent(address) per stop",
  "components/ReferralSection.tsx::href": "`sms:?&body=${encodeURIComponent(...)}` built on the line above",
  "components/admin/settings/DeclutterProblemPeople.tsx::teamThreadLink(p.id)": "teamThreadLink (src/lib/teamThread.ts) returns the fixed in-app path /messages?teamThread=<uuid>; the id is the order's buyer_id or seller_id uuid from the admin problem read (FTUD-206)",
  "components/admin/AdminIDVReview.tsx::stripeSessionUrl(r.idv_session_id)": "fixed https://dashboard.stripe.com/... prefix + session id",
  "components/postjob/MaterialsPanel.tsx::amazonAffiliateUrl(item.searchUrl)": "src/lib/materialsGuide.ts static https://www.amazon.com/... literals with the Associates tag set (amazonAffiliateUrl keeps any non-amazon.com URL unchanged)",
  "pages/profile/strSettings/AddCalendarForm.tsx::helpUrl": "PLATFORM_HELP static literal map (pages/profile/strSettings/types)",
  "pages/info/legal/LegalFullTextBody.tsx::`#${l.id}`": "V-625 (fix queue Q4-92): in-page #anchor to a section id read from the rendered legal text's own <section id> elements; always starts with #, never leaves the page",
  "pages/info/legal/PrivacySection.tsx::`#${DATA_EXPORT_ANCHOR}`": "in-page #anchor built from a constant",
  "hooks/usePageMeta.ts::meta.canonical": "<link rel=canonical> href set from page-level static meta, not a navigation",
  "lib/calendarExport.ts::objectUrl": OBJECT_URL,
  "lib/nativeShare.ts::objectUrl": OBJECT_URL,
  "lib/chunkReload.ts::url.toString()": "new URL(window.location.href) with a _v param: the current page, reloaded",
  "pages/admin/preview/DeclutterPreviewPage.tsx::window.location.href": "window.open of the page's own address (the 375-wide phone window of the same preview)",
  "pages/admin/preview/JobPreviewPage.tsx::window.location.href": "window.open of the page's own address (the 375-wide phone window of the same preview)",
  "lib/nativeReturnBounce.ts::target": "`${NATIVE_RETURN_SCHEME}://${url.pathname}${url.search}`: fixed app scheme",
  "lib/openExternalUrl.ts::url": "the helper itself; every caller is classified below",
  // Q2259 shipping (testers only): the seller's label is the EasyPost postage_label.label_url the label worker stored
  // (declutter_ship_order_view returns it to the seller only once the label is ready); the buyer's Track is a fixed
  // ups.com / tools.usps.com address with the tracking code URL-encoded (shipOrder.ts trackingUrl).
  "components/declutter/ShipOrderPanel.tsx::l.label_url as string": "the EasyPost label URL the ship-label worker stored, served to the seller by declutter_ship_order_view (20261102023246)",
  "components/declutter/ShipOrderPanel.tsx::trackingUrl(tr.data.service, code)": "a fixed ups.com or tools.usps.com tracking address with the code encodeURIComponent-ed (lib/declutter/shipOrder.ts trackingUrl)",
  "components/declutter/ShipOrderPanel.tsx::trackingUrl(l.service, l.tracking_code as string)": "the seller's own Track on a shipped label row: the same fixed ups.com / tools.usps.com address with the code encodeURIComponent-ed (lib/declutter/shipOrder.ts trackingUrl; FTUD batch 12-11)",
  // FTUD batch (land #5259, 12-11): admin shipping cards and the order lookup.
  "components/admin/settings/DeclutterShipmentFacts.tsx::uspsTrackingUrl(code)": "uspsTrackingUrl() (lib/declutter/adminShipping.ts): a fixed https://tools.usps.com/go/TrackConfirmAction?tLabels= prefix + encodeURIComponent(code)",
  "components/admin/settings/DeclutterShippingClaimsCard.tsx::uspsTrackingUrl(o.tracking_code)": "uspsTrackingUrl() (lib/declutter/adminShipping.ts): a fixed https://tools.usps.com/... prefix + encodeURIComponent(code)",
  "components/admin/settings/DeclutterShippingTroubleCard.tsx::uspsTrackingUrl(t.tracking_code)": "uspsTrackingUrl() (lib/declutter/adminShipping.ts): a fixed https://tools.usps.com/... prefix + encodeURIComponent(code)",
  "components/admin/settings/DeclutterOrderLookupCard.tsx::stripeTransferUrl(o.payout_transfer_id)": "stripeTransferUrl() in the same file (FTUD-298): a fixed https://dashboard.stripe.com/connect/transfers/ prefix + encodeURIComponent(id)",
  "components/admin/settings/DeclutterOrderFindLink.tsx::findOrderHref(orderId)": "findOrderHref() in the same file: the fixed in-app path /admin?view=declutter&find= + encodeURIComponent(orderId), put in the address bar with history.replaceState (FTUD M13)",
  "lib/declutter/errors.ts::signInAgainUrl(window.location.pathname + window.location.search)": "signInAgainUrl() in the same file: /login, with the current path as ?redirect= only after safeInternalRedirect() accepts it, encodeURIComponent-ed",
  "components/declutter/ReturnLabelPanel.tsx::url": "the EasyPost return-label URL the return-label worker stored (declutter_ship_return_label_bought), served only to the order's buyer by declutter_my_return_label (20261103212046)",
  // --- openExternalUrl callers: edge-function-returned Stripe URLs ---
  "components/AwardGateDialog.tsx::data.url": STRIPE_EDGE_URL,
  // Owner 2026-10-25: "Finish with Stripe" (the hired prompt and the job card) opens stripe-connect's onboard link.
  "hooks/useStartPayoutSetup.ts::data.url": STRIPE_EDGE_URL,
  // Q2453: startDeliveryTip() returns declutter-checkout delivery_tip's Stripe page url (server-built).
  "components/identity/IdentityCheckSheet.tsx::data.url": STRIPE_EDGE_URL,
  "components/PayoutSetupForm.tsx::data.url": STRIPE_EDGE_URL,
  "components/profile/BackgroundCheckCard.tsx::data.url": STRIPE_EDGE_URL,
  "components/profile/SubscriptionTab.tsx::data.url": STRIPE_EDGE_URL,
  // Shops M1: requestOrder() returns shop-checkout's Checkout session url (server-built).
  "components/shops/ShopOrderSheet.tsx::url": STRIPE_EDGE_URL,
  // Shops digital downloads (20261108185110): Buy opens shop-checkout buy_digital's Stripe page (server-built); in the
  // iPhone app it opens the fixed louisianahelpr.com shop page (digitalBuyUrl: a constant origin, the shop and item ids
  // encodeURIComponent-ed). The download links are shop-digital's signed shop-digital storage URLs (10 minutes).
  "components/shops/ShopDigitalBuy.tsx::url": STRIPE_EDGE_URL,
  "components/shops/ShopDigitalBuy.tsx::digitalBuyUrl(shopId, item.id)": "the fixed https://www.louisianahelpr.com/shops/<id>?buy=<id> page (lib/shops/digitalFiles.ts digitalBuyUrl, both ids encodeURIComponent-ed): the App Store US-storefront link-out to pay on the website",
  // SHO-154 (12-03): an item card's "Buy" in the iPhone app opens the same page.
  "components/shops/ShopItemsList.tsx::digitalBuyUrl(shopId, itemId)": "the fixed https://www.louisianahelpr.com/shops/<id>?buy=<id> page (lib/shops/digitalFiles.ts digitalBuyUrl, both ids encodeURIComponent-ed): the App Store US-storefront link-out to pay on the website",
  // Social pages (12-03, L2): a shop's Instagram, Facebook or TikTok link, member-written but stored only through
  // shop_link_normalize (canonical https://www.instagram.com/, www.facebook.com/ or www.tiktok.com/@ links; the column
  // CHECKs hold the prefixes), and bound only after safeShopLinkHref re-checks that exact shape (lib/shops/links.ts).
  "components/shops/ShopSocialRow.tsx::href": "a shop link that passed safeShopLinkHref (lib/shops/links.ts): only the exact canonical https://www.instagram.com/<handle>, https://www.facebook.com/<name | profile.php?id= | people/> or https://www.tiktok.com/@<handle> shape, else null and no link renders",
  // SHO-352 (fix queue 12-03 Q1-24): the seller's Open and the buyer's Download both go through openDigitalDownload.
  "lib/shops/digitalFiles.ts::url": "openDigitalDownload's url: digitalDownloadUrl's signed URL into the private shop-digital bucket, minted by shop-digital (download) only for the file's own seller or a buyer shop_digital_download_path allowed (supabase createSignedUrl with download, 600 s)",
  // Custom orders (20261106205852): the buyer orders the shop's price; the same shop-checkout Stripe page.
  "components/shops/ShopCustomOrderForm.tsx::url": STRIPE_EDGE_URL,
  // Custom orders (50% deposit): payOrderRest() returns shop-checkout's pay-the-rest Checkout session url (server-built).
  "components/shops/ShopOrderCard.tsx::url": STRIPE_EDGE_URL,
  "pages/posts/postedJobs/RecurringVisitPayments.tsx::url": STRIPE_EDGE_URL,
  // JOB-108: wallet-cards' Checkout (setup) session url (server-built).
  "components/profile/PaymentMethods.tsx::url": STRIPE_EDGE_URL,
  // startCardSave() returns declutter-card's Checkout (setup) session url (server-built).
  "components/declutter/DeclutterOfferPanel.tsx::url": STRIPE_EDGE_URL,
  // FTU-0769: the bundle ask's card step calls the same startCardSave() (declutter-card's setup session url).
  "components/declutter/BundleCardStep.tsx::url": STRIPE_EDGE_URL,
  // Phase W (11-27): the hosted half of useCheckoutPage, the page an edge function answered (checkoutPageFrom reads
  // data.url); Declutter's cart Pay (DeclutterTradeViews), the gift card checkout (pages/profile/GiftCard.tsx) and the
  // job tip (TipDialog, CompletionPrompts) open it through here now.
  "components/payments/useCheckoutPage.tsx::page.url": STRIPE_EDGE_URL,
  "pages/post-job/useJobSubmit.ts::paymentUrl": STRIPE_EDGE_URL,
  "lib/escrowCheckout.ts::page.url": STRIPE_EDGE_URL + " (create-payment action escrow, the quote screens' booking)",
  // --- not a navigation: a <link rel="preload" as="image"> the boot script adds to <head> (B96/B100) ---
  "boot/pathPageRoute.ts::sized(256)": "preloadFirstPhotos(): a fixed https://www.louisianahelpr.com/_vercel/image?url= + an encoded /gift-guides/cutouts/ path matched by CUTOUT (an image preload, never navigated)",
  "boot/pathPageRoute.ts::image": "preloadFirstPhotos(): a pick photo URL from the build-time guide picks JSON, on a <link rel=preload as=image> (an image preload, never navigated)",
  "boot/declutterPrefetch.ts::p.href": "firstCardPhotoPreloads(): the build-time VITE_SUPABASE_URL + /storage/v1/render/image/public/<bucket>/ + a stored path without '?' (an image preload, never navigated)",
  "boot/declutterItemPrefetch.ts::p.href": "firstGalleryPhoto(): the build-time VITE_SUPABASE_URL + /storage/v1/render/image/public/<bucket>/ + a stored path matching ^[A-Za-z0-9/_.-]+$ (an image preload, never navigated)",
};

function unclassifiedSinks(files: { rel: string; source: string }[]) {
  const unclassified: string[] = [];
  const seen = new Set<string>();
  for (const { rel, source } of files) {
    for (const expr of navigationSinks(source, rel)) {
      const key = `${rel}::${expr}`;
      seen.add(key);
      if (safeByConstruction(expr) || key in CLASSIFIED) continue;
      unclassified.push(key);
    }
  }
  return { unclassified, seen };
}

function srcFiles() {
  return walk(SRC).map((f) => ({ rel: f.slice(SRC.length + 1), source: readFileSync(f, "utf8") }));
}

describe("every navigation sink in src/ is safe by construction or classified", () => {
  const { unclassified, seen } = unclassifiedSinks(srcFiles());

  it("finds the sinks (the scan is not silently empty)", () => {
    expect(seen.size).toBeGreaterThanOrEqual(40);
  });

  it("no unclassified href / window.open / location / openExternalUrl value", () => {
    expect(unclassified).toEqual([]);
  });

  it("is RED on the shapes that shipped (raw user column in an href)", () => {
    const asShipped = [
      // HelperWorkPhotos (public profile) and JobCardPhotoStrip, before the fix
      `{urls.map((url, i) => (<a key={url} href={url} target="_blank">`,
      // DocumentsTab / DetailHeader, before the fix
      `<a\n  href={viewProfile.avatar_url}\n  target="_blank"\n>`,
      `<a href={row.external_url} target="_blank">`,
      `window.open(path, "_blank", "noopener");`,
      `window.location.href = profile.website;`,
    ];
    for (const s of asShipped) {
      const { unclassified: u } = unclassifiedSinks([{ rel: "fixture.tsx", source: s }]);
      expect(u, s).toHaveLength(1);
    }
    for (const s of [
      `<a href={safeDocumentUrl(url) ?? undefined}>`,
      `<a href={\`/user/\${id}\`}>`,
      `<a href="https://x.example">`,
      `<a href={APP_STORE_URL}>`,
      // a comment mentioning a sink is not a sink
      `// window.location.href = data.url`,
    ]) {
      expect(unclassifiedSinks([{ rel: "fixture.tsx", source: s }]).unclassified, s).toEqual([]);
    }
    // A template literal that lets DATA pick the scheme is not safe.
    expect(safeByConstruction("`${row.url}`")).toBe(false);
    expect(safeByConstruction('"javascript:alert(1)"')).toBe(false);
    expect(safeByConstruction("safeDocumentUrl(url) ?? url")).toBe(false);
    expect(safeByConstruction("openableDocumentUrl(url) ?? url")).toBe(false);
  });

  it("every CLASSIFIED entry still exists (no stale blanket passes)", () => {
    expect(Object.keys(CLASSIFIED).filter((k) => !seen.has(k))).toEqual([]);
  });
});
