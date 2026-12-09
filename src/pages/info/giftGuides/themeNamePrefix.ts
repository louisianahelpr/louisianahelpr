import { isThemeGuide } from "@/content/giftGuideLive.mjs";

/**
 * V-014 (fix queue 1203 Q3-13 review): on a themed kids guide nearly every name starts with the theme ("Monster Jam ...",
 * "Melissa & Doug ...", "LEGO ..."), so on a phone the rows all looked alike. A row shows the name without that leading
 * theme word; the full name is still the link's text for screen readers (the prefix sits in an sr-only span).
 * The words per guide are the theme's title or brand as the names spell it. Longest first, so "Disney Pixar Cars" wins.
 */
const THEME_PREFIXES: Readonly<Record<string, readonly string[]>> = {
  "monster-jam": ["Monster Jam"],
  bluey: ["Bluey"],
  marvel: ["Marvel"],
  "kpop-demon-hunters": ["KPop Demon Hunters"],
  pokemon: ["Pokémon", "Pokemon"],
  minecraft: ["Minecraft"],
  "hot-wheels": ["Hot Wheels"],
  cars: ["Disney Pixar Cars", "Pixar Cars", "Disney Cars"],
  numberblocks: ["Numberblocks"],
  "melissa-and-doug": ["Melissa & Doug", "Melissa and Doug"],
  lego: ["LEGO"],
};

/** Words that would leave a broken name if the theme in front of them went ("Bluey and Bingo", "Monster Jam's"). */
const KEEPS_THE_THEME = /^(and|&|or|x|with|vs\.?|'s|’s)(\s|$)/i;

/**
 * A theme guide row's name split into the leading theme words (`prefix`, said only to screen readers) and the `shown`
 * rest (prefix + shown is the exact name), or null to show the whole name (not a theme guide, no theme in front, or too
 * little left to read as a name).
 */
export function themeNameSplit(guide: string | undefined, name: string): { prefix: string; shown: string } | null {
  if (!guide || !isThemeGuide(guide)) return null;
  for (const word of THEME_PREFIXES[guide] ?? []) {
    if (name.slice(0, word.length).toLowerCase() !== word.toLowerCase()) continue;
    const m = /^[®™]?(?:\s*[:\-–,]\s*|\s+)/.exec(name.slice(word.length));
    if (!m) continue;
    const rest = name.slice(word.length + m[0].length).trimStart();
    // A rest that starts in lower case ("KPop Demon Hunters: the Official Poster Book") keeps its theme: re-casing it would
    // change the name a screen reader hears (prefix + shown is always the exact name).
    if (!rest || KEEPS_THE_THEME.test(rest) || !/^[^a-z]/.test(rest) || rest.trim().split(/\s+/).length < 2) return null;
    return { prefix: name.slice(0, name.length - rest.length), shown: rest };
  }
  return null;
}
