/**
 * Board 163 / Q2265: the quick tags a Declutter review may carry, per side. The server's list for a new review is
 * declutter_review_tags_offered (migration 20261212001030, FTUD-280); src/lib/declutter/reviewTags.test.ts pins the
 * two equal, and that the allowed list (declutter_review_tags_for) still holds every retired tag.
 * DEC-503 (Q4-34): the words a member reads come from dcr.tag.<tag> (enDeclReview / esDeclReview), so a Spanish reader
 * reads them in Spanish; the English here stays the list's own record.
 */
import { t } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclReview";

export const REVIEW_TAGS = {
  /** The buyer, about the seller. */
  buyer: [
    ["as_described", "As described"],
    ["easy_pickup", "Easy pickup"],
    ["friendly", "Friendly"],
    ["fair_price", "Fair price"],
  ],
  /** The seller, about the buyer. FTUD-280: "Paid fast" meant nothing (the buyer pays at checkout). */
  seller: [
    ["picked_up_as_planned", "Picked up as planned"],
    ["clear_messages", "Clear messages"],
    ["friendly", "Friendly"],
    ["easy_to_deal", "Easy to deal with"],
  ],
} as const satisfies Record<"buyer" | "seller", readonly (readonly [string, string])[]>;

/**
 * FTUD-280: tags no longer offered that older reviews still carry (the server keeps them allowed:
 * declutter_review_tags_for is append-only). They keep their words wherever an old review shows.
 */
export const RETIRED_REVIEW_TAGS = [
  ["on_time", "Showed up on time"],
  ["paid_fast", "Paid fast"],
] as const;

const LABEL: Record<string, string> = Object.fromEntries([...REVIEW_TAGS.buyer, ...REVIEW_TAGS.seller, ...RETIRED_REVIEW_TAGS]);

/** The words for a tag a reviewer on `side` chose; unknown tags have none (never shown raw). */
export function reviewTagLabel(tag: string): string | null {
  return LABEL[tag] ? t(`dcr.tag.${tag}` as MsgKey) : null;
}

/** The most-given tags across reviews, most first, ties by the list order; at most `max`. */
export function topReviewTags(tagLists: readonly (readonly string[] | null | undefined)[], max = 2): { tag: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const tags of tagLists) for (const t of new Set(tags ?? [])) if (LABEL[t]) counts.set(t, (counts.get(t) ?? 0) + 1);
  const order: string[] = [...REVIEW_TAGS.buyer, ...REVIEW_TAGS.seller, ...RETIRED_REVIEW_TAGS].map(([t]) => t);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))
    .slice(0, max)
    .map(([tag, count]) => ({ tag, label: reviewTagLabel(tag) ?? LABEL[tag], count }));
}
