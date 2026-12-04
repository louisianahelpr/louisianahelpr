/**
 * V-515: on the Monster Jam guide, every pick whose name does not say "Monster Jam" gets a gray "Not Monster Jam brand"
 * note. Matching on the brand words (not a list of other brands) keeps car carriers, apparel, bedding and wrap honest.
 */
export const notMonsterJam = (guide: string | undefined, name: string): boolean =>
  guide === "monster-jam" && !/monster jam/i.test(name);
