/**
 * MOQ-11 (audit 12-27): what a member's card paid for in Declutter besides the orders themselves (listing bumps, raises
 * on a delivery, delivery tips), the job boosts they paid for (owner 2026-12-30), and the part of an order a gift card
 * paid. Receipts and Spent both read it, so the two list the same purchases. my_card_extras (20261230150343) answers for
 * the caller's own rows only.
 * Empty before the function is on the server; any other failure throws (a failed load, never a list missing a charge).
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { wordInLang } from "@/lib/i18n/inLang";
import { netOfRefund, partlyKept } from "@/lib/declutter/refundedCents";

type ExtraKind = "bump" | "delivery_raise" | "delivery_tip" | "job_boost";
/** `order_id`: the order, or on a job boost the job. */
interface CardExtraRow { kind: string; id: string; order_id: string | null; title: string | null; paid_at: string; charged_cents: number; refunded_cents: number }
export interface OrderGift { giftCents: number; giftBackCents: number }
export interface CardExtras { rows: CardExtraRow[]; gifts: Map<string, OrderGift> }

export async function fetchCardExtras(): Promise<CardExtras> {
  const res = await supabase.rpc("my_card_extras");
  if (res.error && isMissingRpcNamed(res.error, "my_card_extras")) return { rows: [], gifts: new Map() };
  const all = (unwrap(res) ?? []) as CardExtraRow[];
  return {
    rows: all.filter((r) => r.kind !== "order_gift"),
    gifts: new Map(all.filter((r) => r.kind === "order_gift").map((r) => [r.id, { giftCents: Number(r.charged_cents), giftBackCents: Number(r.refunded_cents) }])),
  };
}
export const cardExtrasKey = (userId: string | undefined) => ["declutter", "card-extras", userId ?? ""] as const;

/**
 * What the CARD paid for an order, and what came back to the card, once the gift card's part is taken out.
 * `charged` and `refunded` are the order's whole figures (declutter_my_paid_cents, declutter_my_refunded_cents).
 */
export function cardPartOf(charged: number, refunded: number | undefined, gift: OrderGift | undefined): { charged: number; refunded: number | undefined } {
  if (!gift || gift.giftCents <= 0) return { charged, refunded };
  return { charged: Math.max(0, charged - gift.giftCents), refunded: Math.max(0, (refunded ?? 0) - gift.giftBackCents) };
}

/**
 * DBU-14 with MOQ-11: on a refunded order, did the card pay for something that did not come back? Tested on the CARD's part.
 * What is kept comes out of the card part first and the gift goes back whole (declutter_record_refund), so a small card part
 * can be kept whole: the refund is in (`back`, all of it) and none of it went to the card. False while nothing is back yet.
 */
export const keptOnCard = (part: { charged: number; refunded: number | undefined }, back: number | undefined): boolean =>
  partlyKept(part.charged, part.refunded) || (part.charged > 0 && part.refunded === 0 && (back ?? 0) > 0);

export interface ExtraPurchase { key: string; kind: ExtraKind; title: string; ms: number; chargedCents: number; refundedCents: number; cents: number; note: string; to: string }

/** The bumps, raises, delivery tips and job boosts as one row each: what it was for, what the card paid, what came back. */
export function extraPurchases(rows: readonly CardExtraRow[]): ExtraPurchase[] {
  const words: Record<ExtraKind, (title: string) => string> = {
    bump: (title) => wordInLang("mny.x2.bump", "Bump for {title}", { title }),
    delivery_raise: (title) => wordInLang("mny.x2.raise", "Extra delivery pay for {title}", { title }),
    delivery_tip: (title) => wordInLang("mny.x2.tip", "Delivery tip for {title}", { title }),
    job_boost: (title) => wordInLang("mny.x2.boost", "Boost for {title}", { title }),
  };
  return rows.filter((r): r is CardExtraRow & { kind: ExtraKind } => r.kind in words).map((r) => {
    const charged = Number(r.charged_cents), back = Math.min(charged, Math.max(0, Number(r.refunded_cents)));
    const net = netOfRefund(charged, back);
    return {
      key: `${r.kind}-${r.id}`,
      kind: r.kind,
      title: words[r.kind](r.title?.trim() || (r.kind === "job_boost" ? wordInLang("mny.x2.job", "a job") : wordInLang("mny.x2.item", "a Declutter item"))),
      ms: Date.parse(r.paid_at) || 0,
      chargedCents: charged,
      refundedCents: back,
      cents: net.cents,
      note: back > 0 && back === charged ? " · Refunded" : net.note,
      to: r.kind === "job_boost" ? (r.order_id ? `/jobs/${r.order_id}` : "/posts") : r.kind === "bump" ? "/declutter?tab=selling" : r.order_id ? `/declutter?tab=buying&order=${encodeURIComponent(r.order_id)}` : "/declutter?tab=buying",
    };
  });
}
