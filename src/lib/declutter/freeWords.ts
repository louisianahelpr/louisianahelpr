/**
 * FTUD-143: words that mean "free" in a search; they turn the Free filter on instead of being matched as text. Its own
 * file, so a saved search (savedSearches.ts, on every page's first load) reads them without the rest of the search rule.
 */
const FREE_WORDS: ReadonlySet<string> = new Set(["free", "gratis", "gratuito", "regalo"]);

/**
 * FTUD-143: "free couch" means free couches, not listings that say "free". Splits the free words off the query:
 * `free` is true when one was there, `query` is the rest (empty when the search was only "free").
 */
export function splitFreeWords(query: string): { query: string; free: boolean } {
  const parts = query.trim().split(/\s+/).filter(Boolean);
  const kept = parts.filter((p) => !FREE_WORDS.has(p.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "")));
  return { query: kept.join(" "), free: kept.length !== parts.length };
}
