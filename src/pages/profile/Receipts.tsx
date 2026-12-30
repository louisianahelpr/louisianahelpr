import { useRef, useState } from "react";
import { ListRow } from "@/components/ui/ListRow";
import { ChevronRight, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { useFeedPhase } from "@/hooks/useFeedPhase";
import { useAgeGate } from "@/hooks/useAgeGate";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { unwrap } from "@/lib/supabaseResult";
import { getLang } from "@/lib/i18n/currentLang";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";
import { moneyNote, moneyShortDate, moneyWord } from "@/components/profile/earningsTab/moneyWords";

/** "Nov 9, 2026" in Central time: the day a receipt was paid, written out on the opened receipt (F090). */
function formatLongDate(d: Date): string {
  return d.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
}
import { CARD_COST_NOT_REFUNDED } from "@/lib/refundWords";
import { cancelledStatusWord } from "@/lib/expiredListing";
import { jobReceiptLines, jobRefundLines, refundedReceiptNote, setupFeeReceiptNote, spentRows } from "@/lib/posterSpend";
import { usePosterSpendData, type SpentJobRow } from "@/components/profile/earningsTab/usePosterSpendData";
import type { PosterGiftRow } from "@/lib/posterSpend";
import { posterPaidDollars } from "@/lib/posterJobCost";
import { CAPTURED_PAYMENT_STATUSES } from "@/lib/capturedPayment";
import { rowDay as spentRowDay, rowMs as spentRowMs } from "@/components/profile/earningsTab/SpentSection";
import { formatCents } from "@/components/profile/earningsTab/earningsTabHelpers";
import { useFeesOwed } from "@/components/money/payoutProblems";
import { fetchPurchaseTitles } from "@/lib/declutter/purchaseSpend";
import { fetchMyPaidCents } from "@/lib/declutter/paidCents";
import { fetchMyRefundedCents, netOfRefund } from "@/lib/declutter/refundedCents";
import { cardExtrasKey, cardPartOf, extraPurchases, fetchCardExtras, keptOnCard, type ExtraPurchase, type OrderGift } from "@/lib/declutter/cardExtras";
import { giftPurchases, type GiftPurchase } from "@/lib/giftPurchases";
import { fetchSentGiftCards } from "@/pages/profile/giftCards/giftCardQueries";
import { fetchMyShopPurchases, shopPurchasesKey, type ShopPurchase } from "@/lib/shops/shopPurchases";
import { shopPurchaseTitle } from "@/components/profile/earningsTab/ShopPurchasesSpent";
import { SaveReceiptButton } from "@/pages/profile/receipts/SaveReceiptButton";
import type { ReceiptDocumentInput } from "@/lib/receiptDocument";

/**
 * Board 177, RECEIPTS, FEES OWED, TAX FORMS (You → Money → Receipts).
 *
 * Receipts are what left this member's card: the jobs they paid for, as the
 * Spent half counts them (posterSpend.spentRows, the same read and the same
 * figures), and the Declutter orders they paid for. Fees owed are the debts the
 * payout runs take (useFeesOwed, the same read as the Money tab's line). The
 * tax row says only what is true: Stripe issues a 1099-K in January to anyone
 * who passes the federal threshold; nothing is generated here.
 *
 * Audit 2026-10-30 DB-13: a Declutter receipt said only "Declutter purchase" and a total, and did nothing when
 * tapped. It now names the items (from the order's own lines, whatever their age: DBU-08) and opens to its lines: items, delivery, tax, the total, and the service fee in
 * words only (owner 2026-10-25: members never see a fee name or number), with a way to the order.
 *
 * B96 (from B93's DB-13 note): a first purchase's one-time account setup fee is charged OUTSIDE total_cents
 * (declutter-checkout adds it as its own Stripe line, "One-time account setup fee"), and its columns are not granted
 * to members, so the receipt said ~$2 less than the card was charged. The figure is now the card charge from
 * declutter_my_paid_cents (20261029161237, the read every "You paid" line uses), and the setup fee is said under the
 * total in the cart's own words ("Includes the one-time $2 account setup fee.", board 161: never a fee line).
 *
 * F380 (audit 11-10; owner 11-11 ~12:25 AM, an exception to the 10-25 rule for receipts only): the opened Declutter
 * receipt shows a "Service fee" line (the order's premium_cents, the figure checkout charged) and the one-time setup
 * fee as its own line, so the lines add up to "Total paid", the card charge, to the cent; a refund shows under it.
 */

interface Receipt {
  key: string;
  title: string;
  ms: number;
  /** PRO-07: which day `ms` is; "Paid on" unless a job was paid before the charge day was stored. */
  day?: ReturnType<typeof spentRowDay>;
  /** null: no figure (a refunded order). */
  cents: number | null;
  note: string;
  /** A Declutter order's lines (what the order row holds), shown when the receipt is opened. */
  lines?: { label: string; cents: number }[];
  /** F380: what the order cost in all (declutter_my_paid_cents: order total plus a standing setup fee), the sum of its lines ("Total paid"). On a gift-card order the card itself was charged less; this is not the card charge. */
  chargedCents?: number;
  /** F380: what came back to the card for that order (declutter_my_refunded_cents), 0 when nothing did. */
  refundedCents?: number;
  /** MOQ-11: the part of that a gift card paid, and what of it went back to the gift balance. */
  gift?: OrderGift;
  /** F089: the amount's caption ("You paid") when the row is net of a refund, so the figure is never a bare number. */
  amountCaption?: string;
  /** Where the opened receipt links (a Declutter order: the Buying list). */
  detailLink?: { to: string; label: string };
  /** A plain line under the breakdown (owner 2026-11-09: why a part-refunded job kept some of the charge). */
  detailNote?: string;
  /** V-379: what the money was for, shown as a small tag on the row (a job you paid for, a tip, something you bought). */
  kind?: ReceiptKind;
}

/** FTU-1365: the opened receipt's own rows, in the reader's words, for its PDF (SaveReceiptButton). */
function receiptDocInput(r: Receipt, t: (k: "mny.rc.paidOn" | "mny.rc.finishedOn" | "mny.rc.cancelledOn" | "mny.rc.postedOn" | "mny.rc.totalPaid" | "mny.rc.refunded" | "mny.rc.youPaid" | "mny.rc.total") => string): ReceiptDocumentInput {
  const rows: ReceiptDocumentInput["rows"] = (r.lines ?? []).map((l) => ({ label: moneyWord(l.label), value: formatCents(l.cents) }));
  if (r.chargedCents != null) {
    rows.push({ label: t("mny.rc.totalPaid"), value: formatCents(r.chargedCents), strong: true });
    if (r.gift) rows.push({ label: moneyWord("Paid with gift card"), value: `-${formatCents(r.gift.giftCents)}` });
    if (r.refundedCents) rows.push({ label: t("mny.rc.refunded"), value: `-${formatCents(r.refundedCents)}` });
    if ((r.refundedCents || r.gift) && r.cents != null) rows.push({ label: r.gift ? moneyWord("On your card") : t("mny.rc.youPaid"), value: formatCents(r.cents), strong: true });
    if (r.gift?.giftBackCents) rows.push({ label: moneyWord("Back on your gift card balance"), value: formatCents(r.gift.giftBackCents) });
  } else if (r.cents != null) {
    rows.push({ label: r.amountCaption ? moneyWord(r.amountCaption) : t("mny.rc.total"), value: formatCents(r.cents), strong: true });
  }
  return {
    title: r.title,
    paidOn: r.ms > 0 ? formatLongDate(new Date(r.ms)) : null,
    dayLabel: t(`mny.rc.${r.day ?? "paidOn"}`),
    rows,
    note: r.detailNote ? moneyWord(r.detailNote) : null,
    generatedOn: formatLongDate(new Date()),
  };
}

/** V-379: every receipt is money that left this member's card; the tag says what for. */
type ReceiptKind = "job" | "tip" | "order" | "gift";
const KIND_KEY = { job: "mny.rc.kindJob", tip: "mny.rc.kindTip", order: "mny.rc.kindBought", gift: "mny.rc.kindGift" } as const;


/** A Declutter order this member paid for (RLS: the two sides read). */
export interface PaidOrderRow {
  id: string;
  status: string;
  total_cents: number;
  paid_at: string | null;
  /** The items after any bundle discount, and the delivery, shipping and tax the order froze (absent in older reads). */
  items_cents?: number | null;
  /** F380: the service fee the order froze and checkout charged (absent in older reads). */
  premium_cents?: number | null;
  delivery_cents?: number | null;
  shipping_cents?: number | null;
  tax_cents?: number | null;
}

/**
 * F091 (owner UI audit 11-09): job titles showed exactly as typed ("GIVE AWAY!!", "clean"), so the list looked messy.
 * On receipts only (the original stays everywhere else), a title in all capitals reads in lower case, and every title
 * starts with a capital: "Give away!!", "Clean", "Clean my house". Mixed case is left as typed (names, "TV mount").
 */
export function receiptTitle(raw: string): string {
  const t = raw.trim();
  if (!t) return raw;
  const letters = t.replace(/[^A-Za-z]/g, "");
  const shouting = letters.length > 1 && letters === letters.toUpperCase();
  const base = shouting ? t.toLowerCase() : t;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** "Blue mug", "Blue mug and 1 more", or the plain title when the items aren't known. */
function itemsTitle(titles: readonly string[] | undefined): string {
  if (!titles?.length) return tr("mny.rc.purchase");
  return titles.length === 1 ? titles[0] : tr("mny.rc.andMore", { first: titles[0], n: titles.length - 1 });
}

export function orderReceipts(
  orders: readonly PaidOrderRow[],
  titles: ReadonlyMap<string, string[]> = new Map(),
  /** What the card was charged per order (declutter_my_paid_cents); null before that read is deployed. */
  paid: ReadonlyMap<string, number> | null = null,
  /** What came back per order (declutter_my_refunded_cents): a part refund is netted and said. Null: not deployed. */
  refundedBack: ReadonlyMap<string, number> | null = null,
  /** MOQ-11: the gift card's part per order, taken off what the card paid. */
  gifts: ReadonlyMap<string, OrderGift> = new Map(),
): Receipt[] {
  return orders
    .filter((o) => o.paid_at && (o.status === "paid" || o.status === "handed_over" || o.status === "refunded"))
    .map((o) => {
      const charged = paid?.get(o.id) ?? o.total_cents;
      const gift = gifts.get(o.id);
      const cardPart = cardPartOf(charged, refundedBack?.get(o.id), gift);
      const back = Math.max(0, cardPart.refunded ?? 0);
      const gone = o.status === "refunded" && !keptOnCard(cardPart, refundedBack?.get(o.id));
      // F380 (owner 11-11): the receipt's lines add up to what the card was charged, to the cent. Each figure is the
      // order row's own frozen column (declutter_orders, the buyer's granted read), never a recomputed rule:
      //   items_cents (after any bundle discount) + premium_cents (the service fee checkout charged) + delivery_cents
      //   (Helpr or seller delivery) + shipping_cents + tax_cents = total_cents (CHECK declutter_orders_total,
      //   20261020024605), and the card charge (declutter_my_paid_cents) = total_cents + the one-time setup fee that
      //   stood, so the setup line is that charge less total_cents.
      // Without items_cents or premium_cents (an older read) the parts can't be proven, so only the total shows.
      const known = o.items_cents != null && o.premium_cents != null;
      const setup = Math.max(0, charged - o.total_cents);
      const lines = known
        ? [
            { label: "Items", cents: o.items_cents ?? 0 },
            { label: "Service fee", cents: o.premium_cents ?? 0 },
            { label: "Delivery", cents: o.delivery_cents ?? 0 },
            { label: "Shipping", cents: o.shipping_cents ?? 0 },
            { label: "Tax", cents: o.tax_cents ?? 0 },
            { label: "One-time account setup fee", cents: setup },
          ].filter((l) => l.cents > 0)
        : [];
      return {
        key: `order-${o.id}`,
        title: itemsTitle(titles.get(o.id)),
        ms: Date.parse(o.paid_at!),
        // DBU-14: a refunded order shows what the card paid and did not get back, the same figure as Money > Spent;
        // "Refunded" when all of it came back or the refund is still on its way.
        cents: gone ? null : netOfRefund(cardPart.charged, cardPart.refunded).cents,
        note: gone ? " · Refunded" : netOfRefund(cardPart.charged, cardPart.refunded).note,
        gift,
        amountCaption: gift && !gone ? "On your card" : undefined,
        lines,
        chargedCents: charged,
        refundedCents: Math.min(back, charged),
        detailLink: { to: `/declutter?tab=buying&order=${encodeURIComponent(o.id)}`, label: "See the order" }, // FTU-0699: that order, not the whole Buying list
        kind: "order" as const,
      };
    });
}

/**
 * FTU-1364: a job a gift card paid for in full charged the card nothing, so spentRows (card money) leaves it out.
 * Captured money only (src/lib/capturedPayment.ts): a held card (Q2399) was never charged, so it has no receipt.
 */
const GIFT_PAID_STATUSES: readonly string[] = CAPTURED_PAYMENT_STATUSES;

/**
 * FTU-1364: the receipts for jobs a gift card covered in full. The job page offers "See your receipt" on every
 * released job, and Receipts said "No card receipt for this job yet." for these. Each shows $0.00 on the card, and
 * opens to "Paid with gift card" and the gift's part (capped at what the job cost, as redeem_gift_card caps it).
 * Jobs already on the list (a card charge too) are left alone.
 */
export function giftPaidJobReceipts(
  jobs: readonly SpentJobRow[],
  gifts: readonly PosterGiftRow[],
  have: ReadonlySet<string>,
): Receipt[] {
  const giftByJob = new Map<string, number>();
  for (const g of gifts) if (g.job_id) giftByJob.set(g.job_id, (giftByJob.get(g.job_id) ?? 0) + (Number(g.amount) || 0));
  const out: Receipt[] = [];
  for (const job of jobs) {
    const key = `job-${job.id}`;
    const gift = giftByJob.get(job.id) ?? 0;
    if (gift <= 0 || have.has(key) || !GIFT_PAID_STATUSES.includes(job.payment_status ?? "")) continue;
    const giftCents = Math.min(Math.round(gift * 100), Math.round(posterPaidDollars(job) * 100));
    if (giftCents <= 0) continue;
    const row = { job, tip: null, cents: 0, tipCents: 0, tipGivenCents: 0, refundedCents: 0, adminRefunded: false, refundedInFull: false };
    out.push({
      key,
      title: receiptTitle(job.title ?? tr("mny.s.job")),
      ms: spentRowMs(row),
      day: spentRowDay(row),
      cents: 0,
      note: "",
      lines: [{ label: "Paid with gift card", cents: giftCents }],
      amountCaption: "On your card",
      detailLink: { to: `/jobs/${job.id}`, label: "See the job" },
      kind: "job",
    });
  }
  return out;
}

/**
 * FTU-0676 / FTU-1354: the gift cards this member bought (src/lib/giftPurchases.ts). Each opens to "Total paid", the
 * card charge, with no fee line; a refunded one says "Refunded" on the row, as a refunded Declutter order does.
 */
function giftPurchaseReceipts(gifts: readonly GiftPurchase[]): Receipt[] {
  return gifts.map((g) => ({
    key: `gift-${g.id}`,
    title: g.title,
    ms: g.ms,
    cents: g.refunded ? null : g.chargedCents,
    note: g.refunded ? " · Refunded" : "",
    lines: [],
    chargedCents: g.chargedCents,
    detailLink: { to: "/profile?tab=gift_card", label: "See your gift cards" },
    kind: "gift" as const,
  }));
}

/** MOQ-11: listing bumps, raises on a delivery, delivery tips and job boosts, each what the card paid, less what came back. */
export function extraReceipts(extras: readonly ExtraPurchase[]): Receipt[] {
  return extras.map((x) => ({
    key: x.key,
    title: x.title,
    ms: x.ms,
    cents: x.cents === 0 ? null : x.cents,
    note: x.note,
    lines: [],
    chargedCents: x.chargedCents,
    refundedCents: x.refundedCents,
    detailLink: { to: x.to, label: x.kind === "bump" ? "See your items" : x.kind === "job_boost" ? "See the job" : "See the order" },
    kind: x.kind === "delivery_tip" ? "tip" as const : "order" as const,
  }));
}

/** SSH-07: a Shops order the card paid for, opening to its lines, what came back and the order itself. */
export function shopReceipts(purchases: readonly ShopPurchase[]): Receipt[] {
  return purchases.map((p) => ({
    key: `shop-${p.id}`,
    title: shopPurchaseTitle(p.titles, tr),
    ms: p.ms,
    cents: p.refunded ? null : p.cents,
    note: p.refunded ? " · Refunded" : p.refundedCents > 0 ? ` · ${formatCents(p.refundedCents)} refunded` : "",
    gift: p.gift,
    amountCaption: p.gift && !p.refunded ? "On your card" : undefined,
    lines: p.lines,
    chargedCents: p.chargedCents,
    refundedCents: p.refundedCents,
    kind: "order" as const, detailLink: { to: `/shops/orders?order=${encodeURIComponent(p.id)}`, label: "See the order" },
  }));
}

const card = "rounded-2xl liquid-glass";
const ink = { color: "hsl(var(--ink-deep))" };
const quiet = { color: "hsl(var(--olivewood) / 0.7)" };
const rust = { color: "hsl(var(--accent-ink))" };
// FTU-1366: sentence-case labels like the rest of the page (the uppercase eyebrow is gone elsewhere).
const label = "text-ds-13 font-semibold";

export default function Receipts({ onBack }: { onBack?: () => void }) {
  const { user, profile } = useCurrentUser();
  const uid = user?.id;
  const spend = usePosterSpendData(uid);
  const orders = useQuery<PaidOrderRow[]>({
    queryKey: ["declutter", "paidOrders", uid],
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: async () =>
      (unwrap(
        await supabase
          .from("declutter_orders")
          .select("id, status, total_cents, paid_at, items_cents, premium_cents, delivery_cents, shipping_cents, tax_cents")
          .eq("buyer_id", uid!)
          .not("paid_at", "is", null),
      ) ?? []) as PaidOrderRow[],
  });
  // Q571: offline with nothing loaded says so, never "No receipts yet" (V-381's empty card is a real empty state now).
  const phase = useFeedPhase(orders);
  const { underAge, explain: explainAgeGate, gatedProps: ageGatedProps } = useAgeGate();
  const owed = useFeesOwed();
  // F276: the job page's "See your receipt" sends ?job=<id>; that job's receipt opens on arrival, not the bare list.
  const [params] = useSearchParams();
  const jobParam = params.get("job");
  const [open, setOpen] = useState<string | null>(jobParam ? `job-${jobParam}` : null);
  const scrolled = useRef(false);
  const scrollOnce = (el: HTMLLIElement | null) => {
    if (!el || scrolled.current) return;
    scrolled.current = true;
    el.scrollIntoView?.({ block: "center" });
  };
  // The card charge per paid order (the "You paid" lines' read and cache key). A failed read is a failed load: never a
  // receipt $2 under what Stripe charged. Null (not deployed) falls back to total_cents.
  const paidIds = [...new Set((orders.data ?? []).filter((o) => o.paid_at).map((o) => o.id))].sort();
  const paid = useQuery({
    queryKey: ["declutter", "my-paid-cents", paidIds.join(",")],
    queryFn: () => fetchMyPaidCents(paidIds),
    enabled: paidIds.length > 0,
  });

  // DBU-08: the names from the order's own lines, as Money > Spent reads them. The cart read stops at 30 days, so an older
  // receipt (the one kept for insurance or taxes) said only "Declutter purchase". A failed read keeps that plain title.
  const titles = useQuery({
    queryKey: ["declutter", "purchase-titles", paidIds.join(",")],
    queryFn: () => fetchPurchaseTitles(uid!, paidIds),
    enabled: !!uid && paidIds.length > 0,
    staleTime: 60_000,
  });

  // A3-112 follow-up: what came back per order, so a part refund is netted (Spent reads the same, purchaseSpend.ts).
  const back = useQuery({
    queryKey: ["declutter", "my-refunded-cents", paidIds.join(",")],
    queryFn: () => fetchMyRefundedCents(paidIds),
    enabled: paidIds.length > 0,
  });

  // FTU-0676: the gift cards this member bought, from the gift card page's own read and cache key. A failed read is a
  // failed load, never a list missing a real card charge.
  const sentGifts = useQuery({ queryKey: ["gift-cards-sent", uid], queryFn: () => fetchSentGiftCards(uid!), enabled: !!uid });

  // MOQ-11: bumps, raises, delivery tips and the gift part of an order. A failed read is a failed load too.
  const extras = useQuery({ queryKey: cardExtrasKey(uid), queryFn: fetchCardExtras, enabled: !!uid, staleTime: 60_000 });
  // SSH-07: the Shops orders (Spent's read and key). A failed read is a failed load too.
  const shopBuys = useQuery({ queryKey: shopPurchasesKey(uid), queryFn: () => fetchMyShopPurchases(uid!), enabled: !!uid });

  const loading = spend.isLoading || shopBuys.isLoading || extras.isLoading || orders.isLoading || sentGifts.isLoading || (paidIds.length > 0 && (paid.isLoading || back.isLoading));
  const failed = spend.isError || shopBuys.isError || orders.isError || paid.isError || back.isError || sentGifts.isError || extras.isError;

  const receipts: Receipt[] = [];
  if (spend.data) {
    const { jobs, refunds, tips, gifts, blockFees } = spend.data;
    for (const r of spentRows(jobs, refunds, gifts, tips, blockFees)) {
      // AUD31-55 (lead decision 10-31): a job refunded in full stays, "Refunded in full", at its $0 net.
      if (r.cents <= 0 && !r.refundedInFull) continue;
      // FTU-0666: with no refund, the receipt still opens to what its total is made of (jobReceiptLines).
      const refundLines = r.job ? jobRefundLines(r) ?? jobReceiptLines(r) : undefined;
      const refunded = r.job ? jobRefundLines(r) !== undefined : false;
      receipts.push({
        key: r.job ? `job-${r.job.id}` : `tip-${r.tip?.id}`,
        title: r.job ? receiptTitle(r.job.title ?? tr("mny.s.job")) : tr("mny.s.tip"),
        ms: spentRowMs(r),
        day: spentRowDay(r),
        cents: r.cents,
        // F104 (owner UI audit 2026-11-09): a listing that expired with nobody hired is "Expired", never "Cancelled"
        // (owner 10-31: expired jobs are not cancellations), the word the poster's Jobs list and job page use.
        // FTU-0666: the tip and the setup fee in the note too, as the Spent row says them (SpentSection).
        note: `${r.job && r.job.status === "cancelled" ? ` · ${cancelledStatusWord(r.job)}` : ""}${refundedReceiptNote(r)}${r.job && r.tipGivenCents > 0 ? ` · includes ${formatCents(r.tipGivenCents)} tip` : ""}${r.job ? setupFeeReceiptNote(r.job, r.refundedCents, r.adminRefunded) : ""}`,
        // F090 (owner UI audit 11-09): every job receipt opens (it could not be opened at all): the lines when there was
        // a refund, the total, the day it was paid and a link to the job. Display only: the same figures as the row.
        lines: r.job ? refundLines ?? [] : undefined,
        detailLink: r.job ? { to: `/jobs/${r.job.id}`, label: "See the job" } : undefined,
        amountCaption: refunded ? "You paid" : refundLines ? "Total paid" : undefined,
        // Only when nobody was owed for their time: a late cancel keeps the Helpr's part too, said on the cancel screen.
        detailNote: refunded && !(Number(r.job?.cancellation_fee ?? 0) > 0) ? CARD_COST_NOT_REFUNDED : undefined,
        kind: r.job ? "job" : "tip",
      });
    }
  }
  if (spend.data) receipts.push(...giftPaidJobReceipts(spend.data.jobs, spend.data.gifts, new Set(receipts.map((r) => r.key))));
  receipts.push(...orderReceipts(orders.data ?? [], titles.data, paid.data ?? null, back.data ?? null, extras.data?.gifts));
  receipts.push(...extraReceipts(extraPurchases(extras.data?.rows ?? [])));
  receipts.push(...shopReceipts(shopBuys.data ?? []));
  receipts.push(...giftPurchaseReceipts(giftPurchases(sentGifts.data ?? [])));
  receipts.sort((a, b) => b.ms - a.ms);

  const hasPayoutAccount = !!profile?.stripe_account_id;
  const { t, lang } = useLanguage();

  return (
    <ProfileTabBody>
      <ProfileTabHeader title={t("mny.receipts")} onBack={onBack} />
      {/* V-379: nothing said whether these were purchases or sales. They are what you paid for, and the line says so. */}
      <p className="-mt-3 mb-3 px-1 text-ds-14" style={quiet} data-receipts-intro="">{t("mny.rc.intro")}</p>
      {/* The same clothes the tab's chunk waited in (ProfileTabFallback's TAB_SHAPES), so one placeholder, not two. */}
      {loading ? <ProfileTabBodyReserve tab="receipts" /> : (
      <div className="space-y-3">
        {failed ? (
          <ErrorState
            variant="inline"
            title={t("mny.rc.failed")}
            body={t("mny.rc.failedBody")}
            onRetry={() => { void spend.refetch(); void shopBuys.refetch(); void orders.refetch(); void paid.refetch(); void sentGifts.refetch(); void extras.refetch(); }}
          />
        ) : phase === "offline-empty" && receipts.length === 0 ? (
          <OfflineEmptyState title={t("mny.rc.offlineTitle")} retryLabel={t("core.tryAgain")} body={t("mny.rc.offlineBody")}
            onRetry={() => { void spend.refetch(); void orders.refetch(); void sentGifts.refetch(); }} />
        ) : receipts.length === 0 ? (
          // V-381: the same empty card the other You tabs use, in plain words, with a way to start.
          <EmptyState variant="inline" icon={ReceiptText} title={t("mny.rc.emptyTitle")} body={t("mny.rc.emptyBody")}
            action={<Button asChild className="btn-grad-primary rounded-full"><Link to="/post-job" {...ageGatedProps("post")}
              onClick={(e) => { if (underAge) { e.preventDefault(); explainAgeGate("post"); } }}>{t("mny.rc.postJob")}</Link></Button>} />
        ) : (
          <>
          {jobParam && !receipts.some((r) => r.key === `job-${jobParam}`) && (
            <p data-receipt-job-missing="" className="text-ds-13 px-1" style={quiet}>{t("mny.rc.noJobUnpaid")}</p>
          )}
          <ul data-receipts="" className={`${card} px-4 divide-y`} style={{ borderColor: "hsl(var(--border))" }}>
            {receipts.map((r) => {
              const row = (
                <>
                  <span className="min-w-0 flex-1">
                    {/* V-382: a long item name wraps to two lines before it is cut (it was cut on one line at 375). */}
                    <span className="block text-ds-14 font-semibold line-clamp-2 break-words" style={ink} title={r.title} data-receipt-title="">{r.title}</span>
                    <span className="block text-ds-12 mt-0.5" style={quiet}>
                      {r.kind && <span className="mr-1.5 inline-block rounded-full border border-border px-1.5 text-ds-11 font-semibold" style={ink} data-receipt-kind={r.kind}>{t(KIND_KEY[r.kind])}</span>}
                      {r.ms ? moneyShortDate(new Date(r.ms), lang) : ""}{moneyNote(r.note, lang)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    {r.amountCaption && <span className="block text-ds-12" style={quiet} data-receipt-amount-caption="">{moneyWord(r.amountCaption)}</span>}
                    <span className="block font-bold tabular-nums text-ds-15" style={rust}>{r.cents == null ? t("mny.rc.refunded") : formatCents(r.cents)}</span>
                  </span>
                </>
              );
              if (!r.lines) return <li key={r.key} className="py-3 flex items-center justify-between gap-3">{row}</li>;
              const shown = open === r.key;
              return (
                <li key={r.key} className="py-3" ref={shown && r.key === `job-${jobParam}` ? scrollOnce : undefined}>
                  <ListRow className="-mx-2 w-[calc(100%+1rem)] gap-3 px-2 py-0" aria-expanded={shown}
                    onClick={() => setOpen(shown ? null : r.key)} data-receipt-toggle=""
                    /* V-380: rows read as plain text, so nobody knew they open. A chevron after the price says it,
                       and turns down while the receipt is open. */
                    trailing={<ChevronRight aria-hidden data-receipt-chevron="" className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none ${shown ? "rotate-90" : ""}`} />}>
                    {row}
                  </ListRow>
                  {shown && (
                    <div className="mt-2 space-y-1.5 text-ds-13" data-receipt-detail="">
                      <dl className="space-y-1">
                        {r.ms > 0 && (
                          <div className="flex justify-between gap-3" data-receipt-paid-on=""><dt style={quiet}>{t(`mny.rc.${r.day ?? "paidOn"}`)}</dt><dd style={ink}>{formatLongDate(new Date(r.ms))}</dd></div>
                        )}
                        {r.lines.map((l) => (
                          <div key={l.label} className="flex justify-between gap-3"><dt style={quiet}>{moneyWord(l.label)}</dt><dd className="tabular-nums" style={ink}>{formatCents(l.cents)}</dd></div>
                        ))}
                        {r.chargedCents != null ? (
                          <>
                            {/* F380: the lines above add up to this, what the card was charged. */}
                            <div className="flex justify-between gap-3 font-semibold" data-receipt-total-paid=""><dt style={ink}>{t("mny.rc.totalPaid")}</dt><dd className="tabular-nums" style={ink}>{formatCents(r.chargedCents)}</dd></div>
                            {r.gift && (
                              <div className="flex justify-between gap-3" data-receipt-gift=""><dt style={quiet}>{moneyWord("Paid with gift card")}</dt><dd className="tabular-nums" style={ink}>−{formatCents(r.gift.giftCents)}</dd></div>
                            )}
                            {!!r.refundedCents && (
                              <div className="flex justify-between gap-3"><dt style={quiet}>{t("mny.rc.refunded")}</dt><dd className="tabular-nums" style={ink}>−{formatCents(r.refundedCents)}</dd></div>
                            )}
                            {(!!r.refundedCents || !!r.gift) && r.cents != null && (
                              <div className="flex justify-between gap-3 font-semibold"><dt style={ink}>{r.gift ? moneyWord("On your card") : t("mny.rc.youPaid")}</dt><dd className="tabular-nums" style={ink}>{formatCents(r.cents)}</dd></div>
                            )}
                            {/* After the card's figure: it is not part of the sum above it. */}
                            {!!r.gift?.giftBackCents && (
                              <div className="flex justify-between gap-3" data-receipt-gift-back=""><dt style={quiet}>{moneyWord("Back on your gift card balance")}</dt><dd className="tabular-nums" style={ink}>{formatCents(r.gift.giftBackCents)}</dd></div>
                            )}
                          </>
                        ) : r.cents != null && (
                          <div className="flex justify-between gap-3 font-semibold"><dt style={ink}>{r.amountCaption ? moneyWord(r.amountCaption) : t("mny.rc.total")}</dt><dd className="tabular-nums" style={ink}>{formatCents(r.cents)}</dd></div>
                        )}
                      </dl>
                      {r.detailNote && <p className="text-ds-12" style={quiet} data-receipt-detail-note="">{moneyWord(r.detailNote)}</p>}
                      {r.detailLink && <Link to={r.detailLink.to} className="link-standard text-ds-13 font-medium">{moneyWord(r.detailLink.label)}</Link>}
                      {/* FTU-1365: the opened receipt can be saved, shared or printed (a one-page PDF). */}
                      <div className="pt-1"><SaveReceiptButton input={() => receiptDocInput(r, t)} /></div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          </>
        )}

        {owed.data && owed.data.length > 0 && (
          <div data-receipts-fees-owed="" className={`${card} px-4 py-3`}>
            <p className={label} style={quiet}>{t("mny.rc.owed")}</p>
            <ul className="mt-1.5 space-y-1.5">
              {owed.data.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block text-ds-14 font-semibold" style={ink}>
                      {d.kind === "fault" && d.jobTitle
                        ? t("mny.rc.owedFaultJob", { title: d.jobTitle })
                        : moneyWord(d.kind === "fault" ? "Card cost from one of your jobs, after our team's decision" : "Amount owed from a refunded sale")}
                    </span>
                    <span className="block text-ds-12 mt-0.5" style={quiet}>{t("mny.rc.owedFrom")}</span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-ds-15" style={rust}>{formatCents(d.cents)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* FTU-0675: the form Stripe really sends, and only to a member with a payout account (Stripe issues the
            1099-K to connected accounts; nothing is generated here). */}
        {hasPayoutAccount && (
          <div data-receipts-tax="" className={`${card} px-4 py-3`}>
            <p className={label} style={quiet}>{t("mny.rc.taxForms")}</p>
            <p className="mt-1.5 text-ds-14 font-semibold" style={ink}>{t("mny.rc.summary")}</p>
            <p className="text-ds-12 mt-0.5" style={quiet}>{t("mny.rc.january")}</p>
            {/* FTU-1366: the export that does exist, in Money's earnings statement dialog. */}
            <Link to="/profile?tab=earnings&export=1" data-receipts-tax-export="" className="mt-1 inline-flex min-h-11 items-center text-ds-13 font-semibold underline" style={ink}>
              {t("mny.rc.taxExport")}
            </Link>
          </div>
        )}
      </div>
      )}
    </ProfileTabBody>
  );
}
