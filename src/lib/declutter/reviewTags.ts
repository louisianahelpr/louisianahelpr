/**
 * Board 163 / Q2265: the quick tags a Declutter review may carry, per side. The server's list is
 * declutter_review_tags_for (migration 20261021023530); src/lib/declutter/reviewTags.test.ts pins the two equal.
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
  /** The seller, about the buyer. */
  seller: [
    ["on_time", "Showed up on time"],
    ["paid_fast", "Paid fast"],
    ["friendly", "Friendly"],
    ["easy_to_deal", "Easy to deal with"],
  ],
} as const satisfies Record<"buyer" | "seller", readonly (readonly [string, string])[]>;

const LABEL: Record<string, string> = Object.fromEntries([...REVIEW_TAGS.buyer, ...REVIEW_TAGS.seller]);

/**
 * DEC-512 / FTU-0439 / FTU-0823: the chips that fit how the item changed hands. The server list stays as it is
 * (a saved review keeps any tag it has); only what the sheet offers changes.
 * "Easy pickup" and "Showed up on time" need a pickup or meetup (not a delivery or a shipment); "Fair price" needs a price;
 * "Paid fast" is never offered (checkout takes payment before the seller sees the sale).
 */
const NOT_A_PICKUP: ReadonlySet<string> = new Set(["ship", "delivery", "seller_delivery"]);
export function reviewTagChoices(side: "buyer" | "seller", opts: { free: boolean; handover: string | null }): (readonly [string, string])[] {
  const away = !!opts.handover && NOT_A_PICKUP.has(opts.handover);
  return REVIEW_TAGS[side].filter(([tag]) => {
    if (tag === "paid_fast") return false;
    if (tag === "fair_price") return !opts.free;
    if (tag === "easy_pickup" || tag === "on_time") return !away;
    return true;
  });
}

/** The words for a tag a reviewer on `side` chose; unknown tags have none (never shown raw). */
export function reviewTagLabel(tag: string): string | null {
  return LABEL[tag] ? t(`dcr.tag.${tag}` as MsgKey) : null;
}

/** The most-given tags across reviews, most first, ties by the list order; at most `max`. */
export function topReviewTags(tagLists: readonly (readonly string[] | null | undefined)[], max = 2): { tag: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const tags of tagLists) for (const t of new Set(tags ?? [])) if (LABEL[t]) counts.set(t, (counts.get(t) ?? 0) + 1);
  const order: string[] = [...REVIEW_TAGS.buyer, ...REVIEW_TAGS.seller].map(([t]) => t);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))
    .slice(0, max)
    .map(([tag, count]) => ({ tag, label: reviewTagLabel(tag) ?? LABEL[tag], count }));
}
