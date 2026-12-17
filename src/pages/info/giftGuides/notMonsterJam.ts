import { KIDS_THEME_GUIDES_1124 } from "@/content/giftGuideLive.mjs";

/**
 * V-515: on the Monster Jam guide, every pick whose name does not say "Monster Jam" gets a gray "Not Monster Jam brand"
 * note. Matching on the brand words (not a list of other brands) keeps car carriers, apparel, bedding and wrap honest.
 */
export const notMonsterJam = (guide: string | undefined, name: string): boolean =>
  guide === "monster-jam" && !/monster jam/i.test(name);

/**
 * V-508 (audit 12-3): a kids theme guide (KPop Demon Hunters, Bluey ...) that lists grown-up clothing says so on the
 * card, from the words in the gift's own name ("Men's", "Women's", "Adult"), so a grandparent never buys an adult size
 * for a child. Nothing is guessed: a name without those words gets no note.
 */
export const adultSize = (guide: string | undefined, name: string): boolean =>
  !!guide && (KIDS_THEME_GUIDES_1124 as readonly string[]).includes(guide) && /\b(?:men|women|adult|adults)['’]?s?\b/i.test(name);

/**
 * V-511 (audit 12-3): on the LEGO guide, a set from LEGO's grown-up lines (Architecture, Art, Icons, Ideas, Botanicals)
 * whose maker age is not in our data says it is for grown-up builders. A set with a stated age shows that age instead.
 */
export const grownUpLego = (guide: string | undefined, name: string, hasAge: boolean): boolean =>
  guide === "lego" && !hasAge && /\bLEGO\s+(?:Architecture|Art|Icons|Ideas|Botanicals?|Botanical Collection)\b/i.test(name);
