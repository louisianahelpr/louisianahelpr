import { giftGuides as G } from "@/content/giftGuides";
import { tagKey, type KidTags } from "@/content/giftGuideKidsFilter";

/**
 * V-491 / V-492 (fix queue 1203 Q3-13): a kids gift card says what age the maker lists ("Ages 3+", "Ages 6–12"), from the
 * same tag file the Kids age filter reads (src/content/giftGuideKidsTags.json). Nothing is guessed: a pick with no stated
 * age shows none. Clothing is left out: its numbers are sizes ("4-16", "12M-5T"), already in its name, not ages.
 */
const CLOTHING = new Set(["pajamas", "kids-pajamas", "tee", "baby-clothes", "dress", "robe", "jacket", "jersey", "hat", "boots", "shoes", "slippers"]);

/** Whole years, or a half year read as written ("0.5"). */
const years = (n: number) => String(Math.round(n * 10) / 10);

export function kidAgeLine(pick: { href: string; type?: string }, tags: KidTags | null | undefined): string | undefined {
  if (!tags || (pick.type && CLOTHING.has(pick.type))) return undefined;
  const tag = tags[tagKey(pick.href)];
  if (!tag || typeof tag.ageMin !== "number") return undefined;
  const max = typeof tag.ageMax === "number" && tag.ageMax > tag.ageMin ? tag.ageMax : undefined;
  // A part-year start under 2 ("1.5", "0.25") reads in months: "18 months and up", never "Ages 1.5+" (or "1.5 años").
  if (tag.ageMin > 0 && tag.ageMin < 2 && !Number.isInteger(tag.ageMin)) {
    const months = (n: number) => Math.round(n * 12);
    if (max === undefined) return G.kidAgeMonths(months(tag.ageMin));
    if (max < 2) return G.kidAgeMonths(months(tag.ageMin), months(max));
    return G.kidAgeMonthsTo(months(tag.ageMin), Number(years(max)));
  }
  if (max !== undefined) return G.kidAgeLine(Number(years(tag.ageMin)), Number(years(max)));
  return G.kidAgeLine(Number(years(tag.ageMin)));
}
