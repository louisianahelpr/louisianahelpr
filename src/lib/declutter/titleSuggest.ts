/**
 * Vinted vs Declutter part 2 #7 (owner 12-12, "Build all 17"): search suggestions as you type, as short phrases taken
 * from live Declutter titles ("oak dre" -> "oak dresser", "oak dresser drawers"). No photo search (left for later).
 * Built from the list Browse already loaded, so it asks the server nothing. Guard: src/lib/declutter/titleSuggest.test.ts.
 */
const SPLIT = /[^a-z0-9]+/;
/** At most this many suggestions, and at most PHRASE_MAX words in one. */
export const SUGGEST_MAX = 5;
const PHRASE_MAX = 3;

const words = (s: string | null | undefined) => (s ?? "").toLowerCase().split(SPLIT).filter(Boolean);

/**
 * Phrases from `titles` that continue what was typed: the typed words in order, the last one only begun, then up to
 * PHRASE_MAX words in all. Most-listed first, then shorter, then A-Z. Never the query itself; none for an empty query
 * or one shorter than 2 letters.
 */
export function titleSuggestions(query: string, titles: readonly (string | null | undefined)[], max = SUGGEST_MAX): string[] {
  const typed = words(query);
  if (typed.length === 0 || typed.join("").length < 2) return [];
  const done = typed.slice(0, -1);
  const last = typed[typed.length - 1];
  const want = Math.max(PHRASE_MAX, typed.length);
  const count = new Map<string, number>();
  for (const title of titles) {
    const w = words(title);
    const seen = new Set<string>();
    for (let i = done.length; i < w.length; i++) {
      if (!w[i].startsWith(last)) continue;
      if (done.some((d, k) => w[i - done.length + k] !== d)) continue;
      const start = i - done.length;
      // Each length from the typed words up to `want`: "oak dresser" and "oak dresser drawers" both.
      for (let end = i + 1; end <= Math.min(w.length, start + want); end++) {
        const phrase = w.slice(start, end).join(" ");
        if (seen.has(phrase)) continue;
        seen.add(phrase);
        count.set(phrase, (count.get(phrase) ?? 0) + 1);
      }
    }
  }
  const q = typed.join(" ");
  return [...count.entries()]
    .filter(([p]) => p !== q)
    .sort((a, b) => b[1] - a[1] || a[0].split(" ").length - b[0].split(" ").length || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([p]) => p);
}
