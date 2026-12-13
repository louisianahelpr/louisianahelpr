/**
 * The one name per condition (stars 1-5) everywhere in Declutter. No React here, so a Browse card can read it without
 * loading declutterUi's screens; declutterUi.tsx re-exports it.
 */
export const CONDITION_LABEL: Record<number, string> = {
  5: "Like new",
  4: "Lightly used",
  3: "Used, some wear",
  2: "Heavy wear or a fault",
  1: "For parts or repair",
};

/**
 * V-206: a title that says the thing is used, worn or broken ("Cast Iron Exhaust Manifold, Used Engine Part") while the
 * seller picked Like new. The sell form asks them to check; it never blocks Post.
 */
export function titleSaysWorn(title: string): boolean {
  return /\b(used|worn|broken|damaged|cracked|for parts|usad[oa]s?|gastad[oa]s?|rot[oa]s?)\b/i.test(title);
}
