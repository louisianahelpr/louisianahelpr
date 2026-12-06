/**
 * SHO-112 (fix queue 12-03 Q2-01): an item held by the word check, the photo check or the 30-day check after a
 * rejection tells its owner why, on the item and right after Publish or Save. The reasons come from
 * shops_my_item_review (20261206180247): the word check's own sentence, a yes/no for the photo check, and the
 * date the 30-day check ends. Split out of ShopItemEditor.tsx (componentSizeRatchet).
 */
import { toast } from "sonner";
import { fetchMyItemReview, type MyItemReview } from "@/lib/shops/items";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { ShopsNotice } from "./shopsUi";

type Tr = ReturnType<typeof useLanguage>["t"];

const dayLong = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { timeZone: "America/Chicago", month: "long", day: "numeric" });

/** Each reason the item waits, in plain words (the word check's sentence leads its line). */
export function heldReasons(review: MyItemReview | null | undefined, tr: Tr): string[] {
  if (!review) return [];
  const out: string[] = [];
  if (review.text_flag_reason) out.push(tr("shb.held.word", { reason: review.text_flag_reason }));
  if (review.photo_flagged || review.ai_flagged) out.push(tr("shb.held.photo"));
  if (review.hold_until) out.push(tr("shb.held.hold", { date: dayLong(review.hold_until) }));
  return out;
}

export default function ShopItemHeldNotice({ review }: { review: MyItemReview | null | undefined }) {
  const { t: tr } = useLanguage();
  const reasons = heldReasons(review, tr);
  return (
    <ShopsNotice title={tr("shb.held.title")}>
      {(reasons.length ? reasons : [tr("shb.held.other")]).map((line) => (
        <p key={line} className="[overflow-wrap:anywhere]">{line}</p>
      ))}
    </ShopsNotice>
  );
}

/**
 * After Publish or Save answers pending_review: one warning toast with the first reason's first sentence (a success
 * toast never shows, src/lib/toastPolicy.ts). A review that can't be read still says it was sent for a check.
 */
export async function toastWhyHeld(itemId: string, tr: Tr): Promise<void> {
  let first = "";
  try {
    const why = heldReasons(await fetchMyItemReview(itemId), tr)[0] ?? "";
    first = why.match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? why;
  } catch (err) {
    console.warn("[shops] couldn't read why the item waits", err);
  }
  toast.warning(tr("shb.held.toast", { why: first || tr("shb.held.other") }));
}
