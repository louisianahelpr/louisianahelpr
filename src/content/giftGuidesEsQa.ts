import type { QaItem } from "@/lib/guideQa.mjs";
import type { QaWords } from "./giftGuideQaWords";
import type { Twin } from "./giftGuidesTwin";
import { dealNamesEs } from "./giftGuidesEsDeals";

/**
 * FTU-1507: the guides' "Common questions" in Spanish. The questions are written once, in English, by guideQa.mjs (the
 * same words the pre-JS body and its FAQPage data carry); each sentence it can write has its Spanish pattern here, so a
 * number, a price or a store is never counted twice. src/test/guideQaSpanish.test.ts runs every page's questions through
 * this and fails on a sentence with no pattern. Gift, store, business and place names stay as they are.
 */
const MONTHS: Record<string, string> = {
  Jan: "enero", Feb: "febrero", Mar: "marzo", Apr: "abril", May: "mayo", Jun: "junio",
  Jul: "julio", Aug: "agosto", Sep: "septiembre", Oct: "octubre", Nov: "noviembre", Dec: "diciembre",
};
const DAYS: Record<string, string> = { Sun: "domingo", Mon: "lunes", Tue: "martes", Wed: "miércoles", Thu: "jueves", Fri: "viernes", Sat: "sábado" };
const MONTH = "(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?";
const DAY = "(?:(Sun|Mon|Tue|Wed|Thu|Fri|Sat)[a-z]*,? )?";
const NUMS = "(\\d{1,2}(?:-\\d{1,2})?(?:(?:, | and )\\d{1,2}(?:-\\d{1,2})?(?![\\d:]))*)(?![\\d:])";
const DATE_RE = new RegExp(`\\b${DAY}${MONTH} ${NUMS}(, \\d{4})?`, "g");

/** The date words in a line, in Spanish: "Sat Dec 5, 2026" is "sábado 5 de diciembre de 2026"; "Nov 20-22" is "20-22 de noviembre". */
function datesEs(s: string): string {
  return s.replace(DATE_RE, (_all, day: string | undefined, month: string, nums: string, year: string | undefined) =>
    `${day ? `${DAYS[day]} ` : ""}${nums.replace(" and ", " y ")} de ${MONTHS[month]}${year ? ` de ${year.slice(2)}` : ""}`);
}

const EVENT_BITS: readonly (readonly [RegExp, string])[] = [
  [/\bmany dates\b/g, "muchas fechas"],
  [/\bselect dates\b/g, "algunas fechas"],
  [/\bdinner\b/g, "cena"],
  [/\bclosed\b/g, "cerrado"],
  [/\bnoon\b/g, "mediodía"],
];
const eventDatesEs = (s: string) => EVENT_BITS.reduce((t, [re, es]) => t.replace(re, es), datesEs(s));

/** "A, B and C" as "A, B y C": the list's own "and" (after a closing parenthesis when there is one), never one inside a name. */
function listEs(s: string): string {
  const priced = s.lastIndexOf(") and ");
  const at = priced >= 0 ? priced + 1 : s.lastIndexOf(" and ");
  return at < 0 ? s : `${s.slice(0, at)} y ${s.slice(at + 5)}`;
}

/** A list of gifts with their prices. */
const giftsEs = (s: string) => listEs(s).replace(/\(from \$/g, "(desde $").replace(/(\$\d+) on ([A-Z][a-z]{2} \d{1,2}(?:, \d{4})?)\)/g, (_a, price: string, on: string) => `${price} el ${datesEs(on)})`);

const n = (count: string, one: string, many: string) => `${count} ${count === "1" ? one : many}`;
const WHO: Record<string, string> = { her: "ella", him: "él", kids: "niños" };
const who = (w: string) => WHO[w] ?? w;
const day = (name: string) => (name === "holiday" ? "de las fiestas" : `de ${name}`);

const DEAL_PARTS: readonly (readonly [RegExp, string, string])[] = [
  [/^(\d+) big store sales?$/, "gran oferta de tienda", "grandes ofertas de tiendas"],
  [/^(\d+) steals?$/, "ganga", "gangas"],
  [/^(\d+) discount codes?$/, "código de descuento", "códigos de descuento"],
  [/^(\d+) sales?$/, "oferta", "ofertas"],
];
/** "3 steals, 2 discount codes and 9 sales". */
function dealParts(s: string): string {
  const parts = s.split(/, | and /).map((p) => {
    for (const [re, one, many] of DEAL_PARTS) {
      const m = re.exec(p);
      if (m) return n(m[1], one, many);
    }
    return p;
  });
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}`;
}
/** "Target's ends Nov 28, Old Navy's ends Nov 30 and Zappos' ends Dec 1". */
function endings(s: string): string {
  const all = [...s.matchAll(/(?:^|, | and )(.+?)['’]s? ends ([A-Z][a-z]+ \d{1,2})(?=, | and |$)/g)].map((m) => `la de ${m[1]} termina el ${datesEs(m[2])}`);
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} y ${all[all.length - 1]}`;
}

type Rule = readonly [RegExp, (...m: string[]) => string];

const QUESTIONS: readonly Rule[] = [
  [/^What are good stocking stuffers for (.+) under \$10\?$/, (w) => `¿Qué regalitos para la bota navideña hay para ${who(w)} por menos de $10?`],
  [/^What are good gifts for (.+) under \$(25|50)\?$/, (w, d) => `¿Qué buenos regalos hay para ${who(w)} por menos de $${d}?`],
  [/^Are there Louisiana gifts for (.+) in this guide\?$/, (w) => `¿Hay regalos de Luisiana para ${who(w)} en esta guía?`],
  [/^How current are the prices\?$/, () => "¿Qué tan recientes son los precios?"],
  [/^What are good (.+) stocking stuffers under \$10\?$/, (t) => `¿Qué regalitos de ${t} para la bota navideña hay por menos de $10?`],
  [/^What are good (.+) gifts under \$(25|50)\?$/, (t, d) => `¿Qué buenos regalos de ${t} hay por menos de $${d}?`],
  [/^What (.+) gifts cost more than \$50\?$/, (t) => `¿Qué regalos de ${t} cuestan más de $50?`],
  [/^Where can I buy these (.+) gifts\?$/, (t) => `¿Dónde puedo comprar estos regalos de ${t}?`],
  [/^What is (.+)\?$/, (x) => `¿Qué es ${x}?`],
  [/^Which businesses sponsor (.+)\?$/, (x) => `¿Qué negocios patrocinan ${x}?`],
  [/^Are there sponsor gifts under \$25\?$/, () => "¿Hay regalos de los patrocinadores por menos de $25?"],
  [/^Where can I shop the sponsors\?$/, () => "¿Dónde puedo comprarles a los patrocinadores?"],
  [/^When is (.+) (\d{4})\?$/, (d, y) => `¿Cuándo es ${d} ${y}?`],
  // Once the holidays are over the deals page is just "deals", and the under-$10 gifts are "little gifts" (everydayWords).
  [/^What deals are on this page\?$/, () => "¿Qué ofertas hay en esta página?"],
  [/^When do the store sales end\?$/, () => "¿Cuándo terminan las ofertas de las tiendas?"],
  [/^What are good little gifts for (.+) under \$10\?$/, (w) => `¿Qué regalitos hay para ${who(w)} por menos de $10?`],
  [/^What are good (.+) little gifts under \$10\?$/, (t) => `¿Qué regalitos de ${t} hay por menos de $10?`],
  [/^What (.+) deals are on this page\?$/, (d) => `¿Qué ofertas ${day(d)} hay en esta página?`],
  [/^When do the (.+) store sales end\?$/, (d) => `¿Cuándo terminan las ofertas ${day(d)} de las tiendas?`],
  [/^Which Louisiana small businesses are on this page\?$/, () => "¿Qué pequeños negocios de Luisiana hay en esta página?"],
  [/^Can I order from these shops online\?$/, () => "¿Puedo pedirles por internet a estas tiendas?"],
  [/^What kinds of businesses are listed\?$/, () => "¿Qué tipos de negocios hay en la lista?"],
  [/^Where can I see Christmas lights in Louisiana\?$/, () => "¿Dónde puedo ver luces de Navidad en Luisiana?"],
  [/^Are there free Christmas lights in Louisiana\?$/, () => "¿Hay luces de Navidad gratis en Luisiana?"],
  [/^Where are drive-through Christmas lights in Louisiana\?$/, () => "¿Dónde hay luces de Navidad para ver desde el auto en Luisiana?"],
  [/^What holiday events are coming up in Louisiana\?$/, () => "¿Qué eventos navideños vienen en Luisiana?"],
];

const few = (s: string) => {
  const m = /^(A few: |The priciest: )?(.+)\.$/.exec(s);
  if (!m) return s;
  return `${m[1] === "A few: " ? "Algunos: " : m[1] ? "Los más caros: " : ""}${giftsEs(m[2])}.`;
};
const gifts = (c: string) => n(c, "regalo", "regalos");
const stuffers = (c: string) => n(c, "regalito", "regalitos");

const ANSWERS: readonly Rule[] = [
  [/^(.+) is (\w+day, \w+ \d+, \d{4})\.$/, (name, day) => `${name} es el ${datesEs(day)}.`],
  [/^This guide (?:opens with|has) (\d+) stocking stuffers? under \$10\. (.+)$/, (c, l) => `Esta guía tiene ${stuffers(c)} para la bota navideña por menos de $10. ${few(l)}`],
  [/^This guide (?:opens with|has) (\d+) little gifts? under \$10\. (.+)$/, (c, l) => `Esta guía tiene ${stuffers(c)} por menos de $10. ${few(l)}`],
  [/^Besides the (?:stocking stuffers|little gifts) under \$10, this guide has (\d+) gifts? from \$10 to \$25\. (.+)$/, (c, l) => `Además de los regalitos de menos de $10, esta guía tiene ${gifts(c)} de $10 a $25. ${few(l)}`],
  [/^Besides the under-\$25 picks, this guide has (\d+) gifts? from \$25 to \$50\. (.+)$/, (c, l) => `Además de los regalos de menos de $25, esta guía tiene ${gifts(c)} de $25 a $50. ${few(l)}`],
  [/^This guide has (\d+) gifts? under \$(\d+)\. (.+)$/, (c, d, l) => `Esta guía tiene ${gifts(c)} por menos de $${d}. ${few(l)}`],
  [/^This guide has (\d+) gifts? from \$(\d+) to \$(\d+)\. (.+)$/, (c, a, b, l) => `Esta guía tiene ${gifts(c)} de $${a} a $${b}. ${few(l)}`],
  [/^This guide has (\d+) gifts? at \$50 or more\. (.+)$/, (c, l) => `Esta guía tiene ${gifts(c)} de $50 o más. ${few(l)}`],
  [/^Yes, (\d+) gifts? from Louisiana makers or Louisiana shops\. (.+)$/, (c, l) => `Sí, ${gifts(c)} de artesanos o tiendas de Luisiana. ${few(l)}`],
  [/^Prices were checked (.+), rounded to the dollar\. Prices change, so the store's page has today's price\.$/, (d) => `Los precios se revisaron ${checkedEs(d)}, redondeados al dólar. Los precios cambian, así que la página de la tienda tiene el precio de hoy.`],
  [/^Each gift links straight to the store that sells it\. The (\d+) gifts? here link to (.+)\.$/, (c, l) => `Cada regalo lleva directo a la tienda que lo vende. ${c === "1" ? "El regalo de aquí lleva" : `Los ${c} regalos de aquí llevan`} a ${listEs(l).replace(/(\d+) more stores?$/, (_a, k: string) => n(k, "tienda más", "tiendas más"))}.`],
  [/^A holiday giveaway from Louisiana Helpr that (?:runs|ran) from (.+) to (.+)\. Its sponsors include the (\d+) (.+) on this page\.$/, (a, b, c) => `Un sorteo navideño de Louisiana Helpr, del ${datesEs(a)} al ${datesEs(b)}. Entre sus patrocinadores ${c === "1" ? "está el negocio o la marca" : `están los ${c} negocios y marcas`} de esta página.`],
  [/^Sponsors include (.+?)(?:, plus (\d+) more on this page)?\.$/, (l, c) => `Entre los patrocinadores están ${listEs(l)}${c ? `, y ${c} más en esta página` : ""}.`],
  [/^Yes\. (.+)$/, (l) => `Sí. ${few(l)}`],
  [/^Each sponsor on this page links to its own shop or website\.$/, () => "Cada patrocinador de esta página lleva a su propia tienda o sitio web."],
  [/^Tap any card\. It opens that sponsor's own website( or its Facebook or Instagram page)?, where you can shop or get in touch\.(?: A few with no page of their own yet open our (.+) page\.)?$/, (s, p) => `Toque cualquier tarjeta. Abre el sitio web de ese patrocinador${s ? " o su página de Facebook o Instagram" : ""}, donde puede comprar o comunicarse.${p ? ` Unos pocos que todavía no tienen página propia abren nuestra página de ${p}.` : ""}`],
  [/^The deals on this page have ended\.$/, () => "Las ofertas de esta página ya terminaron."],
  [/^The (.+) deals on this page have ended\.$/, (d) => `Las ofertas ${day(d)} de esta página ya terminaron.`],
  [/^(?:(\d+) right now: (.+?)|(\d+ [a-z ]+) right now)\.( The big store sales? .+)?$/, (total, parts, one, top) => `Ahora mismo hay ${total ? `${total}: ${dealParts(parts)}` : dealParts(one)}.${top ? topSales(top) : ""}`],
  [/^It depends on the store\. (.+?)\.(?: A deal with no end date stays listed through (.+)\.)?$/, (l, d) => `Depende de la tienda: ${endings(l)}.${d ? ` Una oferta sin fecha final sigue en la lista hasta el ${datesEs(d)}.` : ""}`],
  [/^None of these stores gave an end date, so each deal stays listed through (.+)\.$/, (d) => `Ninguna de estas tiendas dio una fecha final, así que cada oferta sigue en la lista hasta el ${datesEs(d)}.`],
  [/^The (\d+) Louisiana business(?:es)? that sponsors? (.+?), including (.+?)(?:, plus (\d+) more)?\. Any Featured local businesses are listed after them\.$/, (c, g, l, m) => `${c === "1" ? "El negocio" : `Los ${c} negocios`} de Luisiana que patrocina${c === "1" ? "" : "n"} ${g}, como ${listEs(l)}${m ? `, y ${m} más` : ""}. Después van los negocios locales destacados, si hay.`],
  [/^Yes, every sponsor ships\.$/, () => "Sí, todos los patrocinadores hacen envíos."],
  [/^The sponsors sell locally, in their own towns\.$/, () => "Los patrocinadores venden en persona, en su propia ciudad."],
  [/^(\d+) of the sponsors ship\. The other (\d+) sell locally, in their own towns\.$/, (a, b) => `${a === "1" ? "1 de los patrocinadores hace envíos" : `${a} de los patrocinadores hacen envíos`}. ${b === "1" ? "El otro vende" : `Los otros ${b} venden`} en persona, en su propia ciudad.`],
  [/^By kind, the sponsors are (.+)\.$/, (l) => `Por tipo, los patrocinadores son: ${listEs(l).replace(/(^|, | y )([^()]+?) \((\d+)\)/g, (_a, sep: string, name: string, c: string) => `${sep}${(dealNamesEs.name?.(name) ?? name)} (${c})`)}.`],
  [/^This page lists (\d+) light displays? across Louisiana, including (.+)\.$/, (c, l) => `Esta página tiene ${n(c, "lugar con luces", "lugares con luces")} por toda Luisiana, como ${placesEs(l)}.`],
  [/^Yes, (\d+) of them are free, including (.+)\.$/, (c, l) => `Sí, ${c === "1" ? "1 es gratis" : `${c} son gratis`}, como ${placesEs(l)}.`],
  [/^On now or coming up: (.+)\.$/, (l) => `Ahora o muy pronto: ${listEs(l).replace(/ in ([^()]+) \(([^()]+)\)(?=, | y |$)/g, (_a, city: string, dates: string) => ` en ${city} (${eventDatesEs(dates)})`)}.`],
];

const placesEs = (l: string) => listEs(l).replace(/\(([^()]+) area\)/g, "(zona de $1)");

/** checkedDays (pickPriceShown.mjs, en-US): "Nov 22", "Nov 20–25" or "Nov 20–Dec 1". */
const checkedEs = (d: string) => {
  const [from, to] = d.split("–");
  if (!to) return `el ${datesEs(from)}`;
  if (/^\d+$/.test(to)) return `del ${from.replace(/^\D+/, "")} al ${datesEs(from.replace(/\d+$/, to))}`;
  return `del ${datesEs(from)} al ${datesEs(to)}`;
};

function topSales(s: string): string {
  const m = /^ The big store sales? (is|are|include) (.+)\.$/.exec(s);
  if (!m) return s;
  return m[1] === "is" ? ` La gran oferta de tienda es la de ${m[2]}.` : ` Las grandes ofertas de tiendas ${m[1] === "are" ? "son" : "incluyen"} ${listEs(m[2])}.`;
}

/** The Spanish of a line with a rule, or null. */
function say(rules: readonly Rule[], line: string): string | null {
  for (const [re, to] of rules) {
    const m = re.exec(line);
    if (m) return to(...m.slice(1));
  }
  return null;
}

const PLACE_ONLY = "Where are drive-through Christmas lights in Louisiana?";

const KINDS: Record<string, string> = {
  clothes: "ropa", plush: "peluches", "room decor": "decoración para el cuarto", "school gear": "cosas para la escuela", books: "libros",
  games: "juegos", "LEGO sets": "sets de LEGO", trucks: "camionetas", cars: "carros", toys: "juguetes", "stocking stuffers": "regalitos para la bota navideña", "little gifts": "regalitos",
};
const EVERY: Record<string, string> = {
  "Every deal shows its Black Friday price, and each one links straight to the store's page.": "Cada oferta muestra su precio de Black Friday y lleva directo a la página de la tienda.",
  "Each gift shows the price we last checked and links straight to the store that sells it.": "Cada regalo muestra el último precio que revisamos y lleva directo a la tienda que lo vende.",
  "Each gift links straight to the store that sells it.": "Cada regalo lleva directo a la tienda que lo vende.",
};
const INTROS: readonly Rule[] = [
  [/^Christmas gift ideas for (her|him), from stocking stuffers under \$10 to gifts under \$25, \$50 and \$100, with Louisiana gifts mixed in\. (.+)$/, (w, e) => `Ideas de regalos de Navidad para ${who(w)}: desde regalitos de menos de $10 hasta regalos de menos de $25, $50 y $100, con regalos de Luisiana entre ellos. ${EVERY[e] ?? e}`],
  [/^Christmas gifts for kids, from stocking stuffers to gifts under \$25 and \$50, with a few Louisiana books and toys mixed in\. .+$/, () => "Regalos de Navidad para niños: desde regalitos para la bota hasta regalos de menos de $25 y $50, con algunos libros y juguetes de Luisiana. Filtre por edad y precio para acortar la lista. Cada regalo lleva directo a la tienda que lo vende."],
  [/^Gift ideas for (her|him), from little gifts under \$10 to gifts under \$25, \$50 and \$100, with Louisiana gifts mixed in\. (.+)$/, (w, e) => `Ideas de regalos para ${who(w)}: desde regalitos de menos de $10 hasta regalos de menos de $25, $50 y $100, con regalos de Luisiana entre ellos. ${EVERY[e] ?? e}`],
  [/^Gifts for kids, from little gifts to gifts under \$25 and \$50, with a few Louisiana books and toys mixed in\. .+$/, () => "Regalos para niños: desde regalitos hasta regalos de menos de $25 y $50, con algunos libros y juguetes de Luisiana. Filtre por edad y precio para acortar la lista. Cada regalo lleva directo a la tienda que lo vende."],
  [/^(.+?)(?:: (.+?))?(?:, from \$(\d+) to \$(\d+))?\. (Every .+|Each .+)$/, (lead, kinds, lo, hi, every) => {
    const what = kinds ? `: ${kindsEs(kinds)}` : "";
    return `${leadEs(lead)}${what}${lo ? `, de $${lo} a $${hi}` : ""}. ${EVERY[every] ?? every}`;
  }],
];
function kindsEs(s: string): string {
  const ks = s.split(/, | and /).map((k) => KINDS[k] ?? k);
  return ks.length < 2 ? ks.join("") : `${ks.slice(0, -1).join(", ")} y ${ks[ks.length - 1]}`;
}
function leadEs(s: string): string {
  if (s === "Gifts for fans of the Netflix movie KPop Demon Hunters") return "Regalos para fans de la película de Netflix KPop Demon Hunters";
  if (s === "LEGO Christmas gifts for kids and grown-up builders") return "Regalos de Navidad de LEGO para niños y adultos que construyen";
  if (s === "LEGO gifts for kids and grown-up builders") return "Regalos de LEGO para niños y adultos que construyen";
  const kids = /^(.+?)( Christmas)? gifts for kids$/.exec(s);
  if (kids) return `Regalos ${kids[2] ? "de Navidad " : ""}de ${kids[1]} para niños`;
  const deals = /^(.+) deals$/.exec(s);
  return deals ? `Ofertas de ${deals[1]}` : s;
}

/** QA_WORDS (giftGuideQaWords.ts). */
export const qaEs: Twin<QaWords> = {
  about: "Sobre esta guía",
  title: "Preguntas frecuentes",
  bylineGifts: "Escogimos cada regalo de esta lista.",
  bylineOther: "Nosotros armamos esta lista.",
  updated: (line: string) => line.replace(/^Updated (.+)$/, (_a, d: string) => `Actualizado el ${datesEs(d)}`),
  intro: (line: string) => say(INTROS, line) ?? line,
  item: ({ q, a }: QaItem) => ({ q: say(QUESTIONS, q) ?? q, a: q === PLACE_ONLY ? `${placesEs(a.slice(0, -1))}.` : say(ANSWERS, a) ?? a }),
};
