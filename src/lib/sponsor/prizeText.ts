/**
 * Lineup prize text for the /sponsor and /25days pages (pure; moved out of src/components/sponsor/Sections.tsx,
 * a god component, on 2026-12-03 so it could shrink). Sections.tsx re-exports both for its existing readers.
 */

/**
 * Design audit r2 #19 (presentation only; the lineup data is the owner's, src/content/sponsorPage.ts): a prize that
 * starts with its brand's name ("GentleStyle Brush" under GentleStyle) drops the repeated brand, and a prize that is
 * only the brand's name is not shown twice.
 */
export function prizeWithoutBrand(brand: string, prize: string): string {
  const b = brand.trim();
  const p = prize.trim();
  if (p.toLowerCase() === b.toLowerCase()) return "";
  if (p.toLowerCase().startsWith(`${b.toLowerCase()} `)) {
    const rest = p.slice(b.length).replace(/^[\s:–—-]+/, "");
    return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : "";
  }
  return p;
}

/**
 * Holiday audit D H1 (11-20, salvaged 11-23): a prize with alcohol in it says so where it is listed. Louisiana law
 * (La. R.S. 14:93.12, 26:90) forbids giving alcohol to anyone under 21; owner 2026-11-17: an alcohol prize goes to a
 * winner 21+ with ID at pickup, and the Facebook captions say the same. The rules themselves live only on Facebook
 * (owner 2026-11-21), so this note on the prize line is the site's one mention. Derived from the prize text (the
 * tracker carries no alcohol flag), added here, not in lineup.days, so the lineup stays exactly the owner's tracker
 * (check-25days-lineup.mjs). A flavour or accessory ("bourbon honey", "wine tumbler", "rum cake") is not alcohol.
 */
const ALCOHOL_WORDS =
  /\b(cocktails?|wines?|beers?|bourbon|whiske?y|vodka|rum|tequila|gin|liquor|liqueur|champagne|prosecco|mimosas?|margaritas?|sangria|moonshine|sake|lager|ipa|hard seltzer|hard cider|alcohol(ic)?)\b(?!\s+(honey|vanilla|sauce|glaze|cakes?|balls|pecans?|pralines?|fudge|candles?|scent|soap|salt|sugar|syrup|glass(es)?|tumblers?|opener|rack|tote|bag|stopper|charms?|napkins?|dress|ring|shaker|cups?|koozies?|flavou?red))/i;
const ALCOHOL_NOTE = "(alcohol 21+ with ID)";
export function withAlcoholNote(prize: string): string {
  return ALCOHOL_WORDS.test(prize) && !/\b21\+/.test(prize) ? `${prize} ${ALCOHOL_NOTE}` : prize;
}

/**
 * FTU-1101 / V-577 (audit 12-3): the tracker's notes for sponsors ("(one each day)", "(one per winner; 6 winners)",
 * "(digital, emailed by the sponsor)", a trailing "per winner") make no sense on an undated public list, so the
 * display drops them. The lineup data itself stays the owner's tracker.
 */
const TRACKER_NOTES = /\s*\((?:one (?:set )?(?:each|per) day|one per winner[^)]*|ships to winner|digital, emailed by the sponsor)\)/gi;
export function prizeForEntrant(prize: string): string {
  return prize.replace(TRACKER_NOTES, "").replace(/\s+per winner$/i, "").trim();
}

/** A prize the brand-less form leaves as only a generic word ("Gift", "Gift set") keeps its brand ("Mary Kay gift set"). */
export const GENERIC_PRIZE = /^gift(?: card| set| certificate)?$/i;

/**
 * V-575 (audit 12-3): a brand's prize that is a shorter copy of another of its prizes ("1 pack Signal + 1 pack Surge"
 * beside "1 pack Signal (pre-flare patch) + 1 pack Surge (active-flare patch)") is dropped.
 */
export function withoutShorterCopies(prizes: string[]): string[] {
  const bare = (s: string) => s.replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  return prizes.filter((p) => !prizes.some((q) => q !== p && q.length > p.length && bare(q) === bare(p)));
}
