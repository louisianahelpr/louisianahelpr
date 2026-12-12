/**
 * Declutter search words (audit DA-1, 2026-10-30: "mug blue", "mugs" and "kitchen" found nothing, because Browse
 * matched the whole query as one exact phrase inside the title).
 *
 * The rule, ONE rule for Browse (browseFilters.ts) and the saved-search alerts and counts on the server
 * (public.declutter_search_matches, the same steps in SQL; src/test/pglite/declutterSearchMatchParity.pglite.mjs
 * runs both over one table of cases):
 *   1. lower-case with accents dropped (DEC-022: "café" is "cafe"); split the query and the item into words on anything that is not a-z or 0-9;
 *   2. each word loses a simple plural ending: "ies" -> "y" ("berries" -> "berry"), "es" after s/x/z/ch/sh
 *      ("dishes" -> "dish", "boxes" -> "box"), else one "s" when the word is longer than 3 and does not end in "ss"
 *      ("mugs" -> "mug", "glass" stays);
 *   3. the item's words are its title, its description and its category key ("home_decor" -> "home decor");
 *   4. EVERY query word must appear inside that run of item words (so "mug blue" finds "Blue mug", "phone" still
 *      finds "iPhone", and a half-typed "lam" finds "Lamp").
 * An empty query matches everything.
 */

const SPLIT = /[^a-z0-9]+/;

/** DEC-022: lower-case with accents dropped ("Café" -> "cafe", "niño" -> "nino"), so both spellings are one word. */
function fold(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** One word without a simple plural ending (step 2). */
export function stemWord(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

/** The query's words, stemmed; empty when the query has no letters or digits. */
export function searchWords(query: string): string[] {
  return fold(query).split(SPLIT).filter(Boolean).map(stemWord);
}

/** The item's words (step 3), stemmed and joined by single spaces. */
function itemText(title: string, description: string | null | undefined, category: string | null | undefined): string {
  return [title, description ?? "", (category ?? "").replace(/_/g, " ")]
    .map(fold).join(" ").split(SPLIT).filter(Boolean).map(stemWord).join(" ");
}

/** Whether an item matches a search (step 4). */
export function matchesSearch(
  query: string,
  item: { title: string; description?: string | null; category?: string | null },
): boolean {
  const words = searchWords(query);
  if (words.length === 0) return true;
  const text = itemText(item.title, item.description, item.category);
  return words.every((w) => text.includes(w));
}

/**
 * Audit 12-1 #50: "table" listed "Bathtub Caddy … Tablet Holder" and "Adjustable Roller Skates" first, because the
 * match is a piece of a word (step 4, kept on purpose: "phone" finds "iPhone", "lam" finds "Lamp"). This only ORDERS
 * the matches, it never drops one: 0 when every query word is a whole word of the text ("table", "tables"), 1 when
 * each at least starts a word ("lam" -> "lamp"), 2 when some word is only inside another ("table" in "tablet"/
 * "adjustable"). A stable sort on it keeps the newest-first order within each rank.
 */
export function searchWordRank(query: string, text: string): 0 | 1 | 2 {
  const words = searchWords(query);
  if (words.length === 0) return 0;
  const itemWords = fold(text).split(SPLIT).filter(Boolean).map(stemWord);
  if (words.every((w) => itemWords.includes(w))) return 0;
  if (words.every((w) => itemWords.some((iw) => iw.startsWith(w)))) return 1;
  return 2;
}

/** The accented forms of each letter that can carry one (the same table as translate() in the SQL twin). */
const ACCENTED: Readonly<Record<string, string>> = {
  a: "àáâãä", e: "èéêë", i: "ìíîï", o: "òóôõö", u: "ùúûü", c: "ç", n: "ñ", y: "ýÿ",
};

/**
 * The same rule as a PostgREST filter, for /search (SearchPage.tsx), which reads declutter_items straight from the
 * database: one `or=(and(or(title,description,category imatch word),...))` value (a case-insensitive regex match, accents folded by a character class), every word required. The database
 * sees the RAW text, so a word that ends in "y" drops it ("berry" must also find "berries", whose stem is "berry");
 * that makes the filter a little wider than matchesSearch, never narrower, and the caller keeps only the rows
 * matchesSearch accepts. Words are a-z0-9 only (searchWords splits on everything else), so nothing needs escaping.
 * Null for an empty query.
 */
export function searchOrFilter(query: string, columns: readonly [string, string, string] = ["title", "description", "category"]): string | null {
  const words = searchWords(query);
  if (words.length === 0) return null;
  const [t, d, c] = columns;
  const any = (w: string) => {
    const trimmed = w.length >= 3 && w.endsWith("y") ? w.slice(0, -1) : w;
    // DEC-022: ilike does not ignore accents and searchWords drops them, so only a letter that can carry an accent
    // becomes a small character class in a regex match ("nino" -> ni[nñ]o): every other letter stays itself, so the
    // database still narrows the read to real candidates.
    const loose = trimmed.replace(/[aeioucny]/g, (ch) => `[${ch}${ACCENTED[ch]}]`);
    return `or(${t}.imatch.${loose},${d}.imatch.${loose},${c}.imatch.${loose})`;
  };
  return `and(${words.map(any).join(",")})`;
}

/** At most one letter added, dropped or changed between two words (a one-letter typo). */
function oneEditApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  // DEC-038: two neighbouring letters swapped ("chiar" for "chair") is the commonest phone typo.
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** Common household words in Spanish (stemmed, no accents) and the English word listings use. Suggestions only. */
const SPANISH_WORDS: Readonly<Record<string, string>> = {
  lampara: "lamp", silla: "chair", mesa: "table", cama: "bed", sillon: "couch", bicicleta: "bike", juguete: "toy",
  libro: "book", zapato: "shoe", espejo: "mirror", escritorio: "desk", ventilador: "fan", alfombra: "rug",
  plato: "plate", taza: "mug", olla: "pot", cuna: "crib", cortina: "curtain", almohada: "pillow", cobija: "blanket",
  estante: "shelf", lavadora: "washer", secadora: "dryer", cochecito: "stroller", reloj: "clock", bolsa: "bag",
};

/**
 * Audit 11-10 F310: "lamb" found nothing while "lamp" had 5 items. When a search finds nothing, the nearest search
 * that would: each query word no item holds is swapped for a word the items do hold one typo away (words of 4 letters
 * or more, so "cup" never turns into "cap"). Null when no such swap finds an item. It only SUGGESTS (Browse offers it
 * as a button); matchesSearch, the one rule shared with the server, is unchanged.
 * F310 second half: "lampara" (or "lámpara") also found nothing. Accents are dropped first, and a common household
 * word in Spanish that no item holds is tried as its English word (SPANISH_WORDS) before the typo swap.
 */
export function closeSearch(
  query: string,
  items: readonly { title: string; description?: string | null; category?: string | null }[],
): string | null {
  const words = searchWords(query);
  if (words.length === 0) return null;
  const texts = items.map((it) => itemText(it.title, it.description, it.category));
  const vocab = new Set(texts.flatMap((t) => t.split(" ")));
  let changed = false;
  const fixed = words.map((w) => {
    if (texts.some((t) => t.includes(w))) return w;
    const english = SPANISH_WORDS[w];
    if (english && texts.some((t) => t.includes(english))) {
      changed = true;
      return english;
    }
    if (w.length < 4) return w;
    const near = [...vocab].find((v) => v.length >= 4 && oneEditApart(w, v))
      ?? (w.length >= 6 ? [...vocab].find((v) => twoEditsApart(w, v)) : undefined);
    if (!near) return w;
    changed = true;
    return near;
  });
  if (!changed) return null;
  const next = fixed.join(" ");
  return items.some((it) => matchesSearch(next, it)) ? next : null;
}

/**
 * FTUD-141: everyday words a listing may say differently. Each group is one meaning; a Browse search for any word of a
 * group also finds the others ("sofa" finds "Couch"). Stemmed and accent-free, one word each.
 */
const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["sofa", "couch", "loveseat", "settee"],
  ["tv", "television"],
  ["fridge", "refrigerator"],
  ["bike", "bicycle"],
  ["stroller", "pram"],
  ["dresser", "bureau"],
  ["rug", "carpet"],
  ["nightstand", "bedside"],
  ["sneaker", "trainer"],
  ["pc", "computer", "desktop"],
];

/**
 * FTUD-141: the forms one query word may take in a listing: itself, its synonyms, and for a "ves" plural the "f" and
 * "fe" singular ("shelves" stems to "shelve", which is never inside "shelf"; "knives" -> "knife").
 */
export function wordVariants(w: string): string[] {
  const out = new Set<string>([w]);
  for (const g of SYNONYM_GROUPS) if (g.includes(w)) g.forEach((s) => out.add(s));
  if (w.length >= 5 && w.endsWith("ve")) {
    out.add(`${w.slice(0, -2)}f`);
    out.add(`${w.slice(0, -2)}fe`);
  }
  return [...out];
}

/** FTUD-143: words that mean "free" in a search; they turn the Free filter on instead of being matched as text. */
const FREE_WORDS: ReadonlySet<string> = new Set(["free", "gratis", "gratuito", "regalo"]);

/**
 * FTUD-143: "free couch" means free couches, not listings that say "free". Splits the free words off the query:
 * `free` is true when one was there, `query` is the rest (empty when the search was only "free").
 */
export function splitFreeWords(query: string): { query: string; free: boolean } {
  const parts = query.trim().split(/\s+/).filter(Boolean);
  const kept = parts.filter((p) => !FREE_WORDS.has(fold(p).replace(/[^a-z0-9]/g, "")));
  return { query: kept.join(" "), free: kept.length !== parts.length };
}

/**
 * FTUD-141/142: how Browse matches an item. Like matchesSearch, but each word may also be one of its variants
 * (wordVariants). Returns 0 for no match, 1 when some word is only INSIDE another word ("art" in "party"), 2 when every
 * word of 3+ letters is a whole word or the start of one ("art" -> "Art print", "lam" -> "Lamp"). Browse shows the 2s
 * and falls back to the 1s only when there are no 2s (FTUD-142). Words under 3 letters ("tv") count as whole-ish.
 */
export function browseMatchStrength(
  query: string,
  item: { title: string; description?: string | null; category?: string | null },
): 0 | 1 | 2 {
  const words = searchWords(query);
  if (words.length === 0) return 2;
  const text = itemText(item.title, item.description, item.category);
  const itemWords = text.split(" ");
  let strong = true;
  for (const w of words) {
    const vs = wordVariants(w);
    if (!vs.some((v) => text.includes(v))) return 0;
    if (w.length >= 3 && !vs.some((v) => itemWords.some((iw) => iw.startsWith(v)))) strong = false;
  }
  return strong ? 2 : 1;
}

/** Edit distance where swapped neighbours count as one edit (optimal string alignment), capped at cap+1. */
function editDistance(a: string, b: string, cap: number): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
      best = Math.min(best, cur[j]);
    }
    if (best > cap) return cap + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * FTUD-141: a word of 6+ letters may carry two typos ("refrigerater" -> "refrigerator", "tlevision" with a swap);
 * swapped neighbours already count as one (oneEditApart). Used by closeSearch after the one-typo try.
 */
export function twoEditsApart(a: string, b: string): boolean {
  if (a.length < 6 || b.length < 6 || a === b) return false;
  return editDistance(a, b, 2) <= 2;
}
