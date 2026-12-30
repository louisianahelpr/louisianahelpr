/**
 * SEO P1 (owner 11-19: "a lot of google work we need to show up for every search louisiana Helpr relates to"):
 * the per-page body a reader with no JavaScript sees inside #root, and each page's JSON-LD.
 *
 * Before this, every URL api/share.ts served carried the homepage's body (the landing shell's H1, text and links);
 * only the head differed, so Google indexed the homepage alone (audit 11-18, ~/Desktop/SEO-plan-1119.md). Each body
 * here is plain semantic HTML (breadcrumb links, one <h1>, an intro, the guide's picks or the page's links), built
 * from the same tables the app reads (townPages.mjs, the gift guide catalog through scripts/generated/seo-data.js).
 * Every visitor gets the same document: this is not cloaking. React's createRoot replaces #root's children on its
 * first render, as it already does for /terms/full (staticPages.tsx).
 *
 * Plain dependency-free ESM: api/share.ts imports it (no Vite there). Types: seoBodies.d.mts.
 * Guard: src/test/seoPageBodies.test.ts.
 */

import { TOWN_PAGE_SERVICES, TOWN_PAGE_TOWNS, townPagePath } from "./townPages.mjs";
import { TOWN_FEES_LINK, TOWN_FREE_LINE, TOWN_TRUST_LINE } from "./townPageWords.mjs";
import { pickPriceCurrent, shownDollars } from "./pickPriceShown.mjs";
import { isOur25DaysPage } from "./our25DaysPage.mjs";
import { giveawayOver } from "./giveawayOver.mjs";
import { dealsPageName, guideSeasonOver } from "./guideSeason.mjs";
import { DEALS_WORDS, STEAL_CATEGORIES, STEAL_KIND, dealName, dealShows } from "../content/giftGuideDeals.mjs";
import { SMALL_BIZ_WORDS, smallBizSections } from "../content/giftGuideSmallBiz.mjs";
import { GUIDE_CROSS_LINKS, GUIDE_SEARCH, everydayWords } from "../content/guideSearch.mjs";
import { THEME_GUIDE_NAMES_1124, isDealTheme, isLiveGuide } from "../content/giftGuideLive.mjs";
import { themeGuideSearch } from "../content/themeGuideSearch.mjs";
import { SEARCH_GUIDE_NAMES, searchPageParent, searchPageSiblings, searchPagesOf } from "../content/guideSearchPages.mjs";

export const SEO_SITE_ORIGIN = "https://www.louisianahelpr.com";

/** Text and attribute escaping (every value may come from a content file). */
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** An outbound link we may write: https only (a content typo never becomes a javascript: link). */
function safeHref(href) {
  return typeof href === "string" && /^https:\/\/[^\s"'<>]+$/.test(href) ? href : null;
}

/** One <script type="application/ld+json">, with "<" escaped so no value can close the tag. */
export function jsonLdScript(data) {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

/** BreadcrumbList for [{ name, path }] (path root-relative). */
export function breadcrumbLd(crumbs) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: `${SEO_SITE_ORIGIN}${c.path}` })),
  };
}

/**
 * A guide page's CollectionPage with its dateModified (SEO 1126, owner "make us well known in Google": Google shows a
 * fresh date beside a result and reads it from here). `dateModified` is ONLY the "Updated" day the page itself shows in
 * its Q&A footer (guideQa.mjs qaSectionHtml), so the markup never claims a date the reader cannot see; no day, no block.
 */
export function guidePageLd(name, path, dateModified) {
  if (typeof dateModified !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateModified)) return null;
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name,
    url: `${SEO_SITE_ORIGIN}${path}`,
    dateModified,
    isPartOf: { "@type": "WebSite", name: "Louisiana Helpr", url: `${SEO_SITE_ORIGIN}/` },
  };
}

function breadcrumbNav(crumbs) {
  const parts = crumbs.map((c, i) =>
    i === crumbs.length - 1 ? `<span aria-current="page">${escapeHtml(c.name)}</span>` : `<a href="${escapeHtml(c.path)}">${escapeHtml(c.name)}</a>`,
  );
  return `<nav aria-label="Breadcrumb"><p>${parts.join(" › ")}</p></nav>`;
}

/** The wrapper every body shares: one <main>, the breadcrumb, then the page. */
function page(crumbs, inner) {
  return `<main id="seo-page" data-seo-body="">${breadcrumbNav(crumbs)}${inner}</main>`;
}

/** The same wrapper for another module's page (the Holiday Hub, src/lib/holidayHubSeo.mjs). */
export function seoPageBody(crumbs, inner) {
  return page(crumbs, inner);
}

const HOME = { name: "Louisiana Helpr", path: "/" };
// PUB-11 (audit 12-27): the guides' name follows the date (guideSeason.mjs), so it is read when the page is served.
const GUIDES = { get name() { return guideSeasonOver() ? "Gift guides" : "Holiday gift guides"; }, path: "/gift-guides" };

/* ------------------------------------------------------------------ *
 * Gift guides
 * ------------------------------------------------------------------ */

/**
 * /gift-guides/<slug>: breadcrumb, H1 (the guide's name), an intro, and the picks as a numbered list, each its name
 * as a plain link to the shop (an affiliate link, so rel="sponsored nofollow") and the store it is on.
 * `guide` is one SEO_DATA.guides entry: { name, picks: [name, store, href][], related?: [slug, name][] }.
 */
/** A searchable guide's visible intro (Her, Him, Kids: src/content/guideSearch.mjs), else null. */
const searchIntro = (slug) => (Object.prototype.hasOwnProperty.call(GUIDE_SEARCH, slug) ? GUIDE_SEARCH[slug].intro : null);

/**
 * Google search setup (owner 11-23; live audit: Her linked only Him, Kids and the deals days linked no other guide):
 * the main guides and live deals days, each page leaving itself out, as plain links.
 */
function crossLinks(slug) {
  const rows = GUIDE_CROSS_LINKS.filter(([s]) => s !== slug && isLiveGuide(s));
  return rows.length ? `<h2>Gift guides and deals</h2><ul>${rows.map(([s, n]) => `<li><a href="/gift-guides/${escapeHtml(s)}">${escapeHtml(dealsPageName(n))}</a></li>`).join("")}</ul>` : "";
}

/** SEO_DATA picks as a themed guide's search words read them (src/content/themeGuideSearch.mjs). */
export function themeSearchPicks(picks) {
  return (Array.isArray(picks) ? picks : []).map(([name, store, , extra]) => {
    const x = extra && typeof extra === "object" ? extra : {};
    return { name, store, ...(typeof x.price === "number" ? { price: x.price } : {}), ...(x.priceAt ? { priceAt: x.priceAt } : {}), ...(x.priceFrom ? { priceFrom: true } : {}) };
  });
}

/** A themed kids guide's intro from its picks (owner 11-25, search), or null for any other guide. */
function themeIntro(slug, picks, count, today) {
  if (!Object.prototype.hasOwnProperty.call(THEME_GUIDE_NAMES_1124, slug) || !today) return null;
  return themeGuideSearch(THEME_GUIDE_NAMES_1124[slug], themeSearchPicks(picks), count, today, { deals: isDealTheme(slug) })?.intro ?? null;
}

export function giftGuideBody(slug, guide, today) {
  const crumbs = [HOME, GUIDES, { name: guide.name, path: `/gift-guides/${slug}` }];
  const picks = Array.isArray(guide.picks) ? guide.picks : [];
  const count = Math.max(Number(guide.count) || 0, picks.length);
  const items = pickItems(picks);
  const countLine = count
    ? `${count} hand-picked ${everydayWords("holiday gift")} idea${count === 1 ? "" : "s"} from Louisiana Helpr, each with a link to the store that sells it. Prices change, so check the store for today's price.`
    : "Picks for this guide are coming soon. Browse every Louisiana Helpr gift guide in the meantime.";
  const intro = searchIntro(slug) ?? themeIntro(slug, picks, count, today) ?? "";
  // Owner 11-25 (search): Kids links every themed kids guide by its theme's name ("Monster Jam gifts").
  const themes = (guide.themes ?? []).map(([s, n]) => `<li><a href="/gift-guides/${escapeHtml(s)}">${escapeHtml(Object.prototype.hasOwnProperty.call(THEME_GUIDE_NAMES_1124, s) ? `${THEME_GUIDE_NAMES_1124[s]} gifts` : n)}</a></li>`).join("");
  // A cross-link or a theme link already says it: "More gift guides" keeps only the guides those leave out.
  const linked = new Set([...GUIDE_CROSS_LINKS.map(([s]) => s), ...(guide.themes ?? []).map(([s]) => s)]);
  const related = (guide.related ?? []).filter(([s]) => !linked.has(s)).map(([s, n]) => `<li><a href="/gift-guides/${escapeHtml(s)}">${escapeHtml(n)}</a></li>`).join("");
  return page(
    crumbs,
    `<h1>${escapeHtml(guide.name)}</h1>${intro ? `<p>${escapeHtml(intro)}</p>` : ""}<p>${escapeHtml(countLine)}</p>` +
      (items ? `<ol>${items}</ol>` : "") +
      (themes ? `<h2>Gifts by theme</h2><ul>${themes}</ul>` : "") +
      crossLinks(slug) +
      searchLinks("Popular searches", searchPagesOf(slug)) +
      (related ? `<h2>More gift guides</h2><ul>${related}</ul>` : "") +
      `<p><a href="/gift-guides">${everydayWords("All holiday gift guides")}</a></p>` +
      `<p>Louisiana Helpr earns a commission from qualifying purchases made through these links.</p>`,
  );
}

/**
 * Picks as list items: each name a plain link to the shop (an affiliate link, so rel="sponsored nofollow") and its store.
 * Walk 12-1 #170 (owner 11-24: the website does not link to /25days, Facebook only): a sponsor whose href is our own
 * 25 Days page is a plain name with no link, as on the rendered page.
 */
function pickItems(picks) {
  return picks
    .map(([name, store, href]) => {
      const link = isOur25DaysPage(href) ? null : safeHref(href);
      const label = escapeHtml(name);
      const where = store ? ` <span>on ${escapeHtml(store)}</span>` : "";
      return `<li>${link ? `<a href="${escapeHtml(link)}" rel="sponsored nofollow noopener" target="_blank">${label}</a>` : label}${where}</li>`;
    })
    .join("");
}

/** A plain list of search pages (owner 11-23, guideSearchPages.mjs), under `title`; "" with none. */
function searchLinks(title, pages) {
  return pages.length ? `<h2>${escapeHtml(title)}</h2><ul>${pages.map((p) => `<li><a href="/gift-guides/${escapeHtml(p.slug)}">${escapeHtml(p.h1)}</a></li>`).join("")}</ul>` : "";
}

/**
 * A search page (owner 11-23, "add a lot of different searches"): breadcrumb, its H1 and intro, its picks as the guide
 * body lists them, the link back to its full guide, its sibling searches and the main guides. `picks` are the build's
 * rows for it (src/prerender/seoData.ts, the page's own matcher).
 */
export function searchPageBody(searchPage, picks) {
  const parent = searchPageParent(searchPage);
  const crumbs = [HOME, GUIDES, ...(parent ? [{ name: SEARCH_GUIDE_NAMES[parent], path: `/gift-guides/${parent}` }] : []), { name: searchPage.h1, path: `/gift-guides/${searchPage.slug}` }];
  const rows = pickItems(Array.isArray(picks) ? picks : []);
  const back = parent ? `<p><a href="/gift-guides/${escapeHtml(parent)}">See the full ${escapeHtml(SEARCH_GUIDE_NAMES[parent])} guide</a></p>` : "";
  return page(
    crumbs,
    `<h1>${escapeHtml(searchPage.h1)}</h1><p>${escapeHtml(searchPage.intro)}</p>` +
      (rows ? `<ol>${rows}</ol>` : "") +
      back +
      searchLinks("More gift searches", searchPageSiblings(searchPage)) +
      crossLinks("") +
      `<p><a href="/gift-guides">${everydayWords("All holiday gift guides")}</a></p>` +
      `<p>Louisiana Helpr earns a commission from qualifying purchases made through these links.</p>`,
  );
}

/** A row's "Deal (Ends Nov 30)" words: the card's own dates line (DEALS_WORDS.runs), never an invented day. */
function runsText(starts, ends) {
  return DEALS_WORDS.runs(starts || null, ends || null);
}

const outLink = (href, label, rel) => {
  const link = safeHref(href);
  return link ? `<a href="${escapeHtml(link)}" rel="${rel}" target="_blank">${escapeHtml(label)}</a>` : escapeHtml(label);
};
const SPONSORED = "sponsored nofollow noopener";

/**
 * What a deals day page shows on `today` (seo bodies 1123, technical SEO audit TS3), from the build's rows
 * (src/prerender/seoData.ts): its Top deals cards still showing (dealShows, the page's rule: through the card's last
 * day, or through Dec 1 when it has none), and its Discount codes and Sales rows for the day (the last dealLists row
 * starting on or before `today`, as guideQa.mjs dealPartsOn reads the counts).
 */
export function dealsDayOn(data, slug, today) {
  const deals = (Array.isArray(data?.deals) ? data.deals : []).filter(
    ([item, href, ends, event]) => event === slug && item && safeHref(href) && dealShows({ ends: ends || undefined }, today),
  );
  const lists = data?.dealLists?.[slug];
  let at = null;
  for (const r of Array.isArray(lists?.rows) ? lists.rows : []) if (Array.isArray(r) && r[0] <= today) at = r;
  const codes = at ? at[1].map((i) => lists.codes[i]).filter((c) => c && safeHref(c[4])) : [];
  const sales = at ? at[2].map((i) => lists.sales[i]).filter((s) => s && safeHref(s[2])) : [];
  return { deals, codes, sales };
}

/** Rows grouped by their first field (the store), in first-appearance order, as the page draws one card per store. */
function byStore(rows) {
  const out = new Map();
  for (const r of rows) out.set(r[0], [...(out.get(r[0]) ?? []), r]);
  return [...out.entries()];
}

/**
 * A deals day, /gift-guides/black-friday, /small-business-saturday or /cyber-monday (owner 2026-11-19; one page per day
 * owner 2026-11-21): no catalog guide (its cards load in the page), so its body is the breadcrumb, its H1 (the day's
 * name), its intro and one more line (the disclosure, or the day line on Small Business Saturday).
 * Seo bodies 1123 (technical SEO audit TS3: AI assistants, which run no JavaScript, saw none of the day's 61 deals):
 * then the page's own sections, in its order and with its headings. A deals day (`day`, dealsDayOn): Top deals (one row
 * per card: its name, its deal and when it runs), Discount codes (one row per store, its best code first, as the code
 * cards) and Sales (one row per store, each sale its own link). Small Business Saturday (`shops`): every business
 * under its category (smallBizSections), its name linking where its card does, its town, and its gift idea.
 */
/**
 * A deals day's second intro sentence (SEO 1126: the crawler intro was the one-line description): what the page holds,
 * counted from the same rows its lists print, so it can never claim a deal the page does not show. "" with none.
 */
export function dealsCountLine(day) {
  if (!day) return "";
  const n = (k) => (Array.isArray(day[k]) ? day[k].length : 0);
  const deals = n("deals");
  const codeStores = byStore(day.codes ?? []).length;
  const saleStores = byStore(day.sales ?? []).length;
  const parts = [
    ...(deals ? [`${deals} deal${deals === 1 ? "" : "s"}`] : []),
    ...(codeStores ? [`discount codes from ${codeStores} store${codeStores === 1 ? "" : "s"}`] : []),
    ...(saleStores ? [`sales at ${saleStores} store${saleStores === 1 ? "" : "s"}`] : []),
  ];
  if (!parts.length) return "";
  const said = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `This page lists ${said}, each with the day it ends when the store gives one and a link straight to the store.`;
}

export function dealsGuideBody(slug, name, intro, disclosure, day, shops) {
  let lists = "";
  const more = dealsCountLine(day);
  if (day) {
    const row = ([item, href, ends, , brand, deal, starts]) => {
      const words = [deal, runsText(starts, ends)].filter(Boolean).join(" · ");
      return `<li>${outLink(href, brand ? dealName({ brand, item, deal: deal ?? "" }) : item, SPONSORED)}${words ? ` <span>${escapeHtml(words)}</span>` : ""}</li>`;
    };
    // Owner pop-up 11-24: the store sales ("Biggest store sales"), then the steals under their categories, as the page.
    const top = day.deals.filter((d) => d[7] !== STEAL_KIND).map(row).join("");
    const steals = STEAL_CATEGORIES.map((c) => [c.title, day.deals.filter((d) => d[7] === STEAL_KIND && d[8] === c.id).map(row).join("")])
      .filter(([, rows]) => rows)
      .map(([title, rows]) => `<h2>${escapeHtml(title)}</h2><ul>${rows}</ul>`)
      .join("");
    const codes = byStore(day.codes)
      .map(([store, rows]) => `<li>${outLink(rows[0][4], store, SPONSORED)}: ${rows.map(([, code, offer, runs]) => `${escapeHtml([offer, runs].filter(Boolean).join(" · "))}${code ? ` (code <code>${escapeHtml(code)}</code>)` : ""}`).join("; ")}</li>`)
      .join("");
    const sales = byStore(day.sales)
      .map(([store, rows]) => `<li>${escapeHtml(store)}: ${rows.map(([, offer, href, ends]) => `${outLink(href, offer, SPONSORED)}${ends ? ` <span>${escapeHtml(runsText(null, ends))}</span>` : ""}`).join("; ")}</li>`)
      .join("");
    lists =
      (top ? `<h2>${escapeHtml(DEALS_WORDS.topTitle)}</h2><ul>${top}</ul>` : "") +
      steals +
      (codes ? `<h2>Discount codes</h2><ul>${codes}</ul>` : "") +
      (sales ? `<h2>Sales</h2><ul>${sales}</ul>` : "") +
      (top || steals || codes || sales ? "" : `<p>${escapeHtml(DEALS_WORDS.none)}</p>`);
  }
  if (Array.isArray(shops) && shops.length) {
    const rows = shops.filter((s) => s && s[0]).map(([name, town, category, ships, href, gift]) => ({ name, town, category, ships, href, gift }));
    lists += smallBizSections(rows)
      .map(
        (s) =>
          `<h2>${escapeHtml(s.category)}</h2><ul>${s.rows
            .map((b) => {
              const where = [b.town || "Louisiana", b.ships === "ships" ? SMALL_BIZ_WORDS.ships : SMALL_BIZ_WORDS.local].join(" · ");
              return `<li>${outLink(b.href, b.name, "noopener noreferrer")} <span>${escapeHtml(where)}</span>${b.gift ? ` <span>${escapeHtml(`${SMALL_BIZ_WORDS.giftLabel} ${b.gift}`)}</span>` : ""}</li>`;
            })
            .join("")}</ul>`,
      )
      .join("");
  }
  return page(
    [HOME, GUIDES, { name, path: `/gift-guides/${slug}` }],
    `<h1>${escapeHtml(name)}</h1><p>${escapeHtml(intro)}${more ? ` ${escapeHtml(more)}` : ""}</p>${lists}<p>${escapeHtml(disclosure)}</p>${crossLinks(slug)}<p><a href="/gift-guides">${everydayWords("All holiday gift guides")}</a></p>`,
  );
}

/** A photo URL a Product may carry: https, or a site path made absolute. */
function productImage(src) {
  if (typeof src !== "string") return null;
  if (/^\/[^/\s"'<>][^\s"'<>]*$/.test(src)) return `${SEO_SITE_ORIGIN}${src}`;
  return safeHref(src);
}

/**
 * ItemList JSON-LD for a guide (structured data, lead 11-21). A pick whose card shows a current price on `today` (the shared
 * rule, pickPriceShown.mjs) is a schema.org Product with its photo and one Offer at the dollars the card shows; any
 * other pick stays a plain ListItem (name and shop link), because a Product with no offers, review or rating is an
 * error in Google's Product rules. Only visible data: no availability (we show none), no rating, no review, ever.
 * Note (Google, 11-21): list pages of other stores' links are not eligible for US product rich results (the product
 * carousel is EEA/Türkiye/South Africa and same-domain only); the markup is still valid for other readers.
 */
export function giftGuideItemListLd(slug, guide, today) {
  const picks = (Array.isArray(guide.picks) ? guide.picks : []).filter((p) => safeHref(p[2]));
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: guide.name,
    url: `${SEO_SITE_ORIGIN}/gift-guides/${slug}`,
    numberOfItems: picks.length,
    itemListElement: picks.map(([name, , href, extra], i) => {
      const x = extra && typeof extra === "object" ? extra : {};
      const image = productImage(x.image);
      // Google search setup 11-23: a plain row carries its photo too (schema.org Thing.image), never a price.
      if (!pickPriceCurrent(x.price, x.priceAt, today)) return { "@type": "ListItem", position: i + 1, name, url: href, ...(image ? { image } : {}) };
      return {
        "@type": "ListItem",
        position: i + 1,
        item: {
          "@type": "Product",
          name,
          url: href,
          ...(image ? { image } : {}),
          offers: { "@type": "Offer", price: shownDollars(x.price), priceCurrency: "USD", url: href },
        },
      };
    }),
  };
}

/**
 * ItemList JSON-LD for one deals day page (`slug`): each of its cards showing on `today`, name and shop link. Seo bodies
 * 1123 (technical SEO audit TS2): a card shows by the page's rule (dealShows: through its last day, or through Dec 1 when
 * it has none), so an undated card leaves the markup the day it leaves the page. With `day` (dealsDayOn), the list is
 * every card the body lists, as the page names them: the Top deals, then one per Discount codes store ("Store: best
 * offer"), then one per Sales store ("Store: first sale"). No price: the cards show none.
 */
export function dealsItemListLd(name, deals, today, slug, day) {
  const live = day ? day.deals : dealsDayOn({ deals }, slug, today).deals;
  const items = [
    ...live.map(([item, href, , , brand, deal]) => ({ name: brand ? dealName({ brand, item, deal: deal ?? "" }) : item, url: href })),
    ...(day ? byStore(day.codes).map(([store, rows]) => ({ name: `${store}: ${rows[0][2]}`, url: rows[0][4] })) : []),
    ...(day ? byStore(day.sales).map(([store, rows]) => ({ name: `${store}: ${rows[0][1]}`, url: rows[0][2] })) : []),
  ];
  if (items.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    url: `${SEO_SITE_ORIGIN}/gift-guides/${slug}`,
    numberOfItems: items.length,
    itemListElement: items.map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.name, url: x.url })),
  };
}

/** /gift-guides: every guide as a plain link, grouped as the page groups them. `groups` is SEO_DATA.groups. */
export function giftGuidesLandingBody(groups) {
  const sections = (groups ?? [])
    .map(([label, guides]) => `<h2>${escapeHtml(label)}</h2><ul>${guides.map(([s, n]) => `<li><a href="/gift-guides/${escapeHtml(s)}">${escapeHtml(n)}</a></li>`).join("")}</ul>`)
    .join("");
  return page(
    [HOME, GUIDES],
    `<h1>${guideSeasonOver() ? "Gift guides" : "Holiday gift guides 2026"}</h1><p>${guideSeasonOver() ? "Gift ideas for her, him and the kids from Louisiana Helpr, from little gifts under $10" : "Christmas gift ideas for her, him and the kids from Louisiana Helpr, from stocking stuffers under $10"} to gifts under $25 and $50, with Louisiana gifts mixed in. Each pick shows the price we last checked and links to the store that sells it.</p>${sections}${crossLinks("")}`,
  );
}

/** ItemList JSON-LD for /gift-guides: the guides' own URLs. */
export function giftGuidesLandingLd(groups) {
  const all = (groups ?? []).flatMap(([, guides]) => guides);
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: guideSeasonOver() ? "Gift guides" : "Holiday gift guides 2026",
    url: `${SEO_SITE_ORIGIN}/gift-guides`,
    numberOfItems: all.length,
    itemListElement: all.map(([s, n], i) => ({ "@type": "ListItem", position: i + 1, name: n, url: `${SEO_SITE_ORIGIN}/gift-guides/${s}` })),
  };
}

/* ------------------------------------------------------------------ *
 * Hire pages (/hire/<service>/<town>)
 * ------------------------------------------------------------------ */

/** FTU-0050: the same three steps the app's town page draws (src/components/landing/hireSteps.ts). */
export const HIRE_STEP_WORDS = [
  ["Post what you need", "Describe the job and set your price."],
  ["Pick your Helpr", "Helprs are local neighbors who take jobs. See who applied and chat before you hire."],
  ["Pay safely through Louisiana Helpr", "You pay when you hire (by card) or when you post (by bank). Louisiana Helpr holds the money until you approve the work."],
];

export function hireBody(service, town) {
  const label = service.pageLabel ?? service.label;
  const path = townPagePath(service, town);
  const crumbs = [HOME, { name: `${label} in ${town.name}`, path }];
  const otherTowns = TOWN_PAGE_TOWNS.filter((t) => t.slug !== town.slug)
    .map((t) => `<li><a href="${townPagePath(service, t)}">${escapeHtml(`${label} in ${t.name}`)}</a></li>`)
    .join("");
  const otherServices = TOWN_PAGE_SERVICES.filter((s) => s.slug !== service.slug)
    .map((s) => `<li><a href="${townPagePath(s, town)}">${escapeHtml(`${s.pageLabel ?? s.label} in ${town.name}`)}</a></li>`)
    .join("");
  return page(
    crumbs,
    `<h1>${escapeHtml(`${label} in ${town.name}, LA`)}</h1>` +
      // FTU-0050: the app's own intro (pub.town.intro), so the words don't change once the app loads.
      `<p>${escapeHtml(`Need ${service.phrase} in ${town.name}? Post the job on Louisiana Helpr, and Helprs can see it and apply.`)}</p>` +
      // FTU-0050: the same free-posting and trust lines the app's town page draws (townPageWords.mjs).
      `<p>${escapeHtml(TOWN_FREE_LINE)} <a href="/fees">${escapeHtml(TOWN_FEES_LINK)}</a></p>` +
      // FTU-0050: the landing's three hiring steps, word for word (hireSteps.ts HIRE_STEPS; a test compares them).
      `<h2>How it works</h2><ol>${HIRE_STEP_WORDS.map(([t, d]) => `<li><strong>${escapeHtml(t)}</strong> ${escapeHtml(d)}</li>`).join("")}</ol>` +
      `<p>${escapeHtml(TOWN_TRUST_LINE)} <a href="/safety">How we keep it safe</a></p>` +
      `<p><a href="/post-job">Post a job</a> · <a href="/helprs">Find a Helpr</a></p>` + // PUB-06: never "See Helprs in <town>" here, the server cannot know if there are any
      `<h2>${escapeHtml(`${label} in other Louisiana towns`)}</h2><ul>${otherTowns}</ul>` +
      `<h2>${escapeHtml(`More help in ${town.name}`)}</h2><ul>${otherServices}</ul>`,
  );
}

export function hireBreadcrumbLd(service, town) {
  const label = service.pageLabel ?? service.label;
  return breadcrumbLd([HOME, { name: `${label} in ${town.name}`, path: townPagePath(service, town) }]);
}

/** Every town page as links, one list per town (SEO-05, audit 12-25: only the town pages linked to each other). */
const townLinks = () =>
  TOWN_PAGE_TOWNS.map((t) => `<h2>${escapeHtml(`Hire help in ${t.name}`)}</h2><ul>${TOWN_PAGE_SERVICES.map((s) => `<li><a href="${townPagePath(s, t)}">${escapeHtml(`${s.pageLabel ?? s.label} in ${t.name}`)}</a></li>`).join("")}</ul>`).join("");

/**
 * /helprs, the Helpr directory (SEO-06, audit 12-25: high in the sitemap, served empty). Fixed words only, the page's own
 * two intro lines (enPublic pub.helprs.intro and .cost; the guard compares them), never a member's name.
 */
export const HELPRS_WORDS = {
  h1: "Find a Helpr",
  intro: "Pick a skill, add your town, then offer someone your job at your price. If they pass, it opens to everyone.",
  trust: "Looking is free. You set the price, see the full total before you pay, and your payment is held safely until the work is done.",
};
export function helprsBody() {
  return page(
    [HOME, { name: HELPRS_WORDS.h1, path: "/helprs" }],
    `<h1>${escapeHtml(HELPRS_WORDS.h1)}</h1><p>${escapeHtml(HELPRS_WORDS.intro)}</p><p>${escapeHtml(HELPRS_WORDS.trust)} <a href="/fees">See fees</a></p>${townLinks()}<p><a href="/post-job">Post a job</a> · <a href="/safety">Safety</a></p>`,
  );
}

/* ------------------------------------------------------------------ *
 * Declutter items (/declutter/item/<id>)
 * ------------------------------------------------------------------ */

/**
 * SEO-01 (audit 12-25): a live item's page for a reader with no JavaScript; it was 8 words, none of them the item. Only
 * what the public card already gives (declutter_public_item_card): title, the buyer's price, town, pickup.
 * Never the seller's own description: that function leaves it out on purpose. No <img> either: every browser would
 * download it behind the boot loader (the share card is 0.7 to 1.2 MB) and the app never uses it. og:image and the
 * Product image carry the photo.
 */
export function itemBody({ title, price, where, path }) {
  const crumbs = [HOME, { name: "Declutter", path: "/declutter" }, { name: title, path }];
  return page(
    crumbs,
    `<h1>${escapeHtml(title)}</h1><p><strong>${escapeHtml(price)}</strong></p><p>${escapeHtml(where)}</p>` +
      `<ul><li><a href="/declutter">More used things for sale near you</a></li><li><a href="/declutter/how-it-works">How Declutter works</a></li><li><a href="/safety">How we keep it safe</a></li></ul>`,
  );
}

/**
 * The item's breadcrumb and Product (one Offer at the price a buyer pays, "0.00" for a free one). No rating, no seller,
 * and no condition or availability: the card says neither, some items are new, and a reserved item keeps its page.
 */
export function itemLd({ title, description, path, image, amount }) {
  const url = `${SEO_SITE_ORIGIN}${path}`;
  return [
    breadcrumbLd([HOME, { name: "Declutter", path: "/declutter" }, { name: title, path }]),
    {
      "@context": "https://schema.org",
      "@type": "Product",
      name: title,
      description,
      url,
      ...(image ? { image: [image] } : {}),
      offers: { "@type": "Offer", price: amount ?? "0.00", priceCurrency: "USD", url },
    },
  ];
}

/* ------------------------------------------------------------------ *
 * Info pages
 * ------------------------------------------------------------------ */

/** 25 Days: the public dates only (owner rule 11-17: never a sponsor's day until the lineup is final). */
export const TWENTY_FIVE_DAYS = { name: "25 Days of Louisiana Giveaways", startDate: "2026-12-01", endDate: "2026-12-25" };

export function twentyFiveDaysEventLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: TWENTY_FIVE_DAYS.name,
    // Technical SEO audit TS10 (1123): gifts from Louisiana businesses and national brands (the sponsors page lists both,
    // and some days have several winners); the organizer is the homepage's Organization node (index.html @id).
    description:
      "Every day from December 1 to 25, 2026, Louisiana Helpr gives away gifts from Louisiana businesses and national brands. Free to enter.",
    startDate: TWENTY_FIVE_DAYS.startDate,
    endDate: TWENTY_FIVE_DAYS.endDate,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
    location: { "@type": "VirtualLocation", url: `${SEO_SITE_ORIGIN}/25days` },
    image: [`${SEO_SITE_ORIGIN}/og-25days-enter.png`],
    isAccessibleForFree: true,
    organizer: { "@type": "Organization", "@id": `${SEO_SITE_ORIGIN}/#organization`, name: "Louisiana Helpr", url: SEO_SITE_ORIGIN },
  };
}

/** The main info pages: H1, intro, and the links a reader needs. Keyed by path. */
const INFO_PAGES = {
  // Gift guides fun features (owner 2026-11-20): one-segment pages under /gift-guides that are no guide.
  "/gift-guides/swipe": {
    name: "Swipe to find gifts",
    h1: "Swipe to find gifts",
    intro: "Pick who it's for and your budget, then swipe through gift ideas from our holiday gift guides. Swipe right to save a gift to your gift planner.",
    links: [["/gift-guides", "Holiday gift guides"], ["/gift-guides/planner", "Gift planner"], ["/gift-guides/draw-names", "Secret Santa name draw"]],
  },
  "/gift-guides/planner": {
    name: "Gift planner",
    h1: "Holiday gift planner and budget",
    intro: "List who you're shopping for, set a budget for each person, add gift ideas and mark what you've bought. Free, no sign-up.",
    links: [["/gift-guides", "Holiday gift guides"], ["/gift-guides/swipe", "Swipe to find gifts"]],
  },
  "/gift-guides/draw-names": {
    name: "Secret Santa name draw",
    h1: "Free Secret Santa name draw",
    intro: "Type everyone's first name, add a budget and who can't draw each other, and send each person a private link to their match. No emails or phone numbers.",
    // Technical SEO audit TS5 (1123): live pages only (the Secret Santa guide is retired and 301s to /gift-guides).
    links: [["/gift-guides/planner", "Gift planner"], ["/gift-guides/swipe", "Swipe to find gifts"], ["/gift-guides", "Holiday gift guides"]],
  },
  "/gift-guides/printables": {
    name: "Free printables",
    h1: "Free holiday printables",
    intro: "Christmas gift tags with names (pick a design, type the To and From names, print a sheet of 9 or 10 with cut lines), two Christmas coloring books, and Merry Christmas banners. Free, with no sign-up, and nothing is saved.",
    links: [["/gift-guides/printables/gift-tags", "Free gift tags"], ["/gift-guides/printables/coloring-books", "Free coloring books"], ["/gift-guides/printables/banners", "Free banners"], ["/gift-guides", "Holiday gift guides"]],
  },
  "/gift-guides/printables/gift-tags": {
    name: "Free gift tags",
    h1: "Free printable Christmas gift tags",
    intro: "Pick a design, type the To and From names, and print a sheet of 9 or 10 tags with cut lines at home. Free, with no sign-up, and nothing is saved.",
    links: [["/gift-guides/printables/coloring-books", "Free coloring books"], ["/gift-guides/printables/banners", "Free banners"], ["/gift-guides", "Holiday gift guides"]],
  },
  "/gift-guides/printables/coloring-books": {
    name: "Free coloring books",
    h1: "Free printable Christmas coloring books",
    intro: "Two Christmas coloring books, a girls' book and a boys' book, each a cover and 20 simple pages to color. Print at home, free, with no sign-up.",
    links: [["/gift-guides/printables/gift-tags", "Free gift tags"], ["/gift-guides/printables/banners", "Free banners"], ["/gift-guides", "Holiday gift guides"]],
  },
  "/gift-guides/printables/banners": {
    name: "Free banners",
    h1: "Free printable holiday banners",
    intro: "Three free Merry Christmas banners, each ready to print as a 12x18 poster at Walgreens (from about $13, same-day pickup) or any photo counter. The original wide files are there too. No sign-up.",
    links: [["/gift-guides/printables/gift-tags", "Free gift tags"], ["/gift-guides/printables/coloring-books", "Free coloring books"], ["/gift-guides", "Holiday gift guides"]],
  },
  "/declutter": {
    name: "Declutter",
    h1: "Declutter: used things for sale near you in Louisiana",
    intro:
      "Furniture, home goods, baby gear and more from your Louisiana neighbors. Look around with no account, then pick it up, meet up, or have a Helpr deliver it. Selling? List your things for free.",
    links: [["/declutter", "Browse things for sale"], ["/declutter/sell", "Sell something"], ["/gift-guides", "Holiday gift guides"], ["/browse", "Local jobs"]],
  },
  // SEO-07 (audit 12-25): served with no text. The page's own steps and lines (enDeclVd2 vd2.hiw.*; the guard compares).
  "/declutter/how-it-works": {
    name: "How Declutter works",
    h1: "How Declutter works",
    intro: "List it, hand it over, get paid. Here is how selling and buying used things works on Louisiana Helpr.",
    lists: [
      ["Selling", [
        "List it: Add photos, a title and a price. Listing is free.",
        "Hand it over: Meet the buyer, let them pick it up, or a local Helpr delivers it.",
        "Get paid: You’re paid about a day after the buyer says they got it, or two days after the handover if they don’t answer.",
        "No seller fees. The seller pays $0 and keeps the whole item price. Bumping a listing to the top is optional and costs extra.",
      ]],
      ["Buyer protection", ["You pay in the app. The seller is not paid at once.", "After the handover you have 24 hours to check the item."]],
    ],
    links: [["/declutter", "Browse things for sale"], ["/declutter/sell", "Sell something"], ["/fees", "Fees"], ["/help", "Help center"]],
  },
  "/browse": null,
  "/help": {
    name: "Help center",
    h1: "Louisiana Helpr help center",
    intro: "Answers and guides for posting jobs, doing jobs, buying and selling on Declutter, payments, safety and your account.",
    links: [["/support", "Contact support"], ["/fees", "Fees"], ["/safety", "Safety"], ["/legal", "Terms and policies"]],
  },
  "/support": {
    name: "Contact support",
    h1: "Contact Louisiana Helpr support",
    intro: "Message the Louisiana Helpr team about your account, a job, a payment or a bug. No account needed; we reply by email.",
    links: [["/help", "Help center"], ["/safety", "Safety"]],
  },
  "/fees": {
    name: "Fees",
    h1: "Fees on Louisiana Helpr",
    intro: "Posting a job on Louisiana Helpr is free, and any service fee is shown before you pay. Helprs see their pay before they apply. On Declutter, the seller keeps the whole item price and the buyer pays a service fee of 5% of the item price and of any shipping or seller delivery charge, plus 70 cents, once per checkout. A seller can choose to pay $1 for 1 day or $5 for 7 days to bump a listing to the top.",
    links: [["/safety", "Safety"], ["/help", "Help center"]],
  },
  "/safety": {
    name: "Safety",
    h1: "Safety on Louisiana Helpr",
    intro: "Stripe holds your money until you approve the work, and you can report a problem during a job or before you approve. On Declutter you pay in the app, and after pickup you have 24 hours to ask the seller for a refund. Here is how Louisiana Helpr keeps members safe.",
    links: [["/fees", "Fees"], ["/help", "Help center"], ["/support", "Contact support"]],
  },
  "/25days": {
    name: TWENTY_FIVE_DAYS.name,
    h1: "25 Days of Louisiana Giveaways: December 1–25, 2026",
    intro:
      "Every day from December 1 to December 25, 2026, Louisiana businesses give away gifts to Louisiana neighbors on Louisiana Helpr. It is free to enter. How to enter is on the Louisiana Helpr Facebook post. This giveaway isn't sponsored or run by Facebook.",
    /** SEO-03 (audit 12-25): served from 7 PM on Dec 25, the moment the page itself turns to its thank-you. */
    over: {
      h1: "Thank you, Louisiana! 25 Days of Louisiana Giveaways 2026",
      intro: "The 2026 giveaways are over. Thank you to every sponsor and everyone who entered. The winners are on the Louisiana Helpr Facebook page.",
    },
    links: [["/gift-guides/25-days-sponsors", "Gifts from our 25 Days sponsors"], ["/sponsor", "Become a sponsor"], ["/gift-guides", "Holiday gift guides"], ["/declutter", "Declutter"]],
  },
};

/** Info pages under /gift-guides sit under the gift guides in their breadcrumb, as their URL does (technical SEO audit TS15). */
function infoCrumbs(path, name) {
  return path.startsWith("/gift-guides/") ? [HOME, GUIDES, { name, path }] : [HOME, { name, path }];
}

/**
 * /25days's lineup (seo bodies 1123, technical SEO audit TS3): the page's "This year's sponsors" grid as the page draws
 * it (Sections.tsx Lineup, from seo-data's lineup): A to Z, each brand linking to its page when we know it, and its
 * prizes. Never a day (owner 11-17: no sponsor's day until the lineup is final) and never how to enter (owner 11-21: the
 * rules live only on Facebook).
 */
function lineupHtml(lineup, over) {
  const partners = Array.isArray(lineup?.partners) ? lineup.partners.filter((p) => Array.isArray(p) && p[0]) : [];
  if (partners.length === 0) return "";
  const items = partners
    .map(([brand, prizes, href]) => {
      const gifts = (Array.isArray(prizes) ? prizes : []).filter(Boolean);
      return `<li>${outLink(href, brand, "noopener noreferrer")}${gifts.length ? ` <span>${escapeHtml(gifts.join("; "))}</span>` : ""}</li>`;
    })
    .join("");
  return `<h2>${escapeHtml(over ? lineup.overTitle : lineup.title)}</h2><p>${escapeHtml(over ? lineup.overIntro : lineup.intro)}</p><ul>${items}</ul>`;
}

/** Paths with an info body (the guard's inventory). */
export const INFO_BODY_PATHS = Object.keys(INFO_PAGES).filter((p) => INFO_PAGES[p]);

/** Every link an info page's body carries (the guard checks each one is a live page). */
export const INFO_BODY_LINKS = Object.values(INFO_PAGES).flatMap((p) => (p ? p.links.map(([href]) => href) : []));

/** `lineup`: seo-data's /25days lineup (only /25days draws it). `nowMs`: when, for a page whose words end (`over`). */
export function infoPageBody(path, lineup, nowMs = Date.now()) {
  const p = Object.prototype.hasOwnProperty.call(INFO_PAGES, path) ? INFO_PAGES[path] : null;
  if (!p) return null;
  // Owner 2026-12-29: out of season the Christmas-only tools are linked only from each other.
  const seasonal = (href) => href === "/gift-guides/draw-names" || href.startsWith("/gift-guides/printables/");
  const links = p.links
    .filter(([href]) => !(guideSeasonOver() && seasonal(href) && !path.startsWith("/gift-guides/printables")))
    .map(([href, label]) => `<li><a href="${escapeHtml(href)}">${escapeHtml(everydayWords(label))}</a></li>`)
    .join("");
  // Swipe and the planner work for any gift; the Christmas pages (printables, the name draw) keep their own words.
  const any = path === "/gift-guides/swipe" || path === "/gift-guides/planner" ? everydayWords : (s) => s;
  const over = Boolean(p.over) && giveawayOver(nowMs);
  const words = over ? p.over : p;
  const extra = path === "/25days" ? lineupHtml(lineup, over) : "";
  const lists = (p.lists ?? []).map(([title, rows]) => `<h2>${escapeHtml(title)}</h2><ul>${rows.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>`).join("");
  return page(infoCrumbs(path, p.name), `<h1>${escapeHtml(any(words.h1))}</h1><p>${escapeHtml(any(words.intro))}</p>${lists}${extra}<ul>${links}</ul>`);
}

export function infoPageBreadcrumbLd(path) {
  const p = Object.prototype.hasOwnProperty.call(INFO_PAGES, path) ? INFO_PAGES[path] : null;
  return p ? breadcrumbLd(infoCrumbs(path, p.name)) : null;
}

/* ------------------------------------------------------------------ *
 * Not found
 * ------------------------------------------------------------------ */

/** A 404's body: says so plainly and points somewhere useful (never the homepage's hero). */
export function notFoundBody(kind) {
  const extra =
    kind === "gift-guide"
      ? `<p>That gift guide doesn't exist or has moved. <a href="/gift-guides">See every ${everydayWords("holiday gift")} guide</a>.</p>`
      : kind === "hire"
        ? `<p>We don't have that page yet. <a href="/browse">See open jobs near you</a> or <a href="/post-job">post a job</a>.</p>`
        : "";
  return `<main id="seo-page" data-seo-body=""><h1>Page not found</h1><p>Sorry, we couldn't find that page on Louisiana Helpr.</p>${extra}<ul><li><a href="/">Louisiana Helpr home</a></li><li><a href="/gift-guides">${GUIDES.name}</a></li><li><a href="/declutter">Declutter</a></li><li><a href="/browse">Local jobs</a></li></ul></main>`;
}
