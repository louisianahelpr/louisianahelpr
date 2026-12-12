/**
 * Q2106 S5: the buyer's own gift cards at Declutter checkout (the jobs shape: usePostJobGiftCard + GiftCardTeaser).
 *
 * Only gifts the server would take are offered: claimed by this buyer (recipient_id), funded, sent/available and
 * unexpired (useSpendableGiftCards, the redeem gate; no new read rights). The split is shown before Pay, from the same
 * total the Pay button carries: "$X from your gift card, $Y on your card", or "Your gift card covers it all".
 * redeem_gift_card_for_declutter_order refuses a card remainder under $0.50 (Stripe's floor), so the screen says so
 * first and Pay waits for another choice. Any refusal the server still sends (expired meanwhile, set aside for another
 * order, not funded) is shown here in its own words, never as "Something went wrong".
 */
import type { QueryClient } from "@tanstack/react-query";
import type { SpendableGift } from "@/hooks/useSpendableGiftCards";
import { formatPrice } from "@/lib/declutter/distance";
import { formatShortDate } from "@/lib/format";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { getLang, t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclBuy";
import { InlineTextButton } from "@/components/ui/InlineTextButton";

/** Stripe's smallest card charge (USD), the server's floor for what is left after a gift. */
const CARD_MINIMUM_CENTS = 50;

export interface GiftSplit {
  /** What the gift card pays. */
  fromGiftCents: number;
  /** What goes on the card (0 = the gift covers it all, no card page). */
  onCardCents: number;
  /** What stays on the gift card for later. */
  leftOnGiftCents: number;
  /** A card part above 0 but under $0.50: the server refuses it. */
  cardPartTooSmall: boolean;
}

/** The redeem's own arithmetic (20261105030604): applied = least(cost, gift); the card pays the difference. */
export function giftSplit(payCents: number, giftCents: number): GiftSplit {
  const fromGiftCents = Math.max(0, Math.min(payCents, giftCents));
  const onCardCents = Math.max(0, payCents - fromGiftCents);
  return {
    fromGiftCents,
    onCardCents,
    leftOnGiftCents: Math.max(0, giftCents - fromGiftCents),
    cardPartTooSmall: onCardCents > 0 && onCardCents < CARD_MINIMUM_CENTS,
  };
}

/**
 * FTUD-80: what the Pay button shows. A gift that would leave under $0.50 on the card cannot be used (Pay waits on
 * another choice), so the button shows the full total, never "Pay $0.30" beside a $25.30 total.
 */
export function payButtonCents(split: GiftSplit | null, payCents: number): number {
  return split && !split.cardPartTooSmall ? split.onCardCents : payCents;
}

/** The gifts this buyer can spend here: claimed by them, with something on them. */
export function giftsForCheckout(cards: SpendableGift[], now = Date.now()): SpendableGift[] {
  // The read already drops expired gifts; checked again here so a gift that expired while the screen sat open is
  // never offered (the redeem refuses it: "This gift has expired").
  return cards.filter((c) => c.claimed && c.amountCents > 0 && (!c.expiresAt || new Date(c.expiresAt).getTime() > now));
}

/** FTU-0789: the gift to apply until the buyer chooses: the one that expires first, skipping any the server refused or that would leave under $0.50 on the card. */
export function soonestUsableGift(gifts: SpendableGift[], refused: Record<string, string>, payCents: number): SpendableGift | null {
  const at = (g: SpendableGift) => (g.expiresAt ? new Date(g.expiresAt).getTime() : Infinity);
  return [...gifts].filter((g) => !(g.id in refused) && !giftSplit(payCents, g.amountCents).cardPartTooSmall).sort((a, b) => at(a) - at(b))[0] ?? null;
}

/** DEC-154: a gift spent here moves the balance Profile > Gift cards shows too, not only the count and the picker. */
export function invalidateGiftBalances(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["gift-card-count"] });
  void qc.invalidateQueries({ queryKey: ["gift-cards-received"] });
}

/** A refusal about the gift itself (not "a card payment is already open"): the gift is marked unavailable here. */
export function refusalRetiresGift(words: string): boolean {
  return !words.startsWith("A card payment for this order is already open");
}

/**
 * The redeem's refusals, written for the buyer (P0001 / 42501 / PT404 in redeem_gift_card_for_declutter_order;
 * declutter-checkout passes the sentence through as its error). Anything else is not a gift refusal: null.
 */
const GIFT_REFUSALS: RegExp[] = [
  /^This gift has expired$/,
  /^This gift is set aside for something else$/,
  /^This gift has not been funded yet$/,
  /^This gift is no longer available$/,
  /^This gift has nothing left to spend$/,
  /^This gift is not yours to redeem$/,
  /^Gift not found$/,
  /^Your gift covers all but \$\d+\.\d{2} of this order, and a card payment has to be at least \$0\.50\./,
  /^A card payment for this order is already open\. Finish it or wait a moment, then use the gift\.$/,
];

/** The dictionary key for each GIFT_REFUSALS entry, in the same order (DEC-143). */
const GIFT_REFUSAL_KEYS = [
  "dbuy.gift.refuse.expired", "dbuy.gift.refuse.setAside", "dbuy.gift.refuse.notFunded", "dbuy.gift.refuse.unavailable",
  "dbuy.gift.refuse.empty", "dbuy.gift.refuse.cantUse", "dbuy.gift.refuse.cantUse", "dbuy.gift.refuse.tooSmall", "dbuy.gift.refuse.cardOpen",
] as const;

export function giftPayErrorMessage(err: unknown): string | null {
  const message = typeof (err as { message?: unknown } | null)?.message === "string" ? (err as { message: string }).message.trim() : "";
  const at = message ? GIFT_REFUSALS.findIndex((re) => re.test(message)) : -1;
  if (at < 0) return null;
  // DEC-143: the server's refusals are English sentences; a Spanish reader gets the same refusal in Spanish.
  if (getLang() === "es") {
    return t(GIFT_REFUSAL_KEYS[at] as MsgKey, { left: /\$(\d+\.\d{2})/.exec(message)?.[0] ?? "" });
  }
  // Two refusals name no next step: give the buyer one.
  if (message === "Gift not found" || message === "This gift is not yours to redeem") return "This gift card can't be used here. Choose another, or pay by card.";
  return message;
}

/** The split in one sentence, from the total the Pay button carries (null total: not complete yet). */
export function giftSplitWords(split: GiftSplit | null): string {
  if (!split) return t("dbuy.gift.paysFirst");
  if (split.cardPartTooSmall) {
    return t("dbuy.gift.tooSmall", { left: formatPrice(split.onCardCents), min: formatPrice(CARD_MINIMUM_CENTS) });
  }
  const kept = split.leftOnGiftCents > 0 ? t("dbuy.gift.kept", { amount: formatPrice(split.leftOnGiftCents) }) : "";
  if (split.onCardCents === 0) return `${t("dbuy.gift.coversAll")}${kept}`;
  return `${t("dbuy.gift.split", { gift: formatPrice(split.fromGiftCents), card: formatPrice(split.onCardCents) })}${kept}`;
}

export function DeclutterGiftPicker({ gifts, refused = {}, value, onChange, split, error, setAside = null, holding = false, readFailed = null }: {
  /** giftsForCheckout(...): the picker is not drawn without one. */
  gifts: SpendableGift[];
  /** Gifts the server refused in this checkout, with its words: shown unavailable, never picked again. */
  refused?: Record<string, string>;
  /** The picked gift's id, or null to pay by card only. */
  value: string | null;
  onChange: (id: string | null) => void;
  /** giftSplit for the picked gift, or null while the total is not complete. */
  split: GiftSplit | null;
  /** A refusal from the server (giftPayErrorMessage), shown under the choice. */
  error: string | null;
  /** DEC-123: the gift already set aside on this buyer's open order (offered first, picked); null with none. */
  setAside?: SpendableGift | null;
  /** DEC-147: the spendable read is pending and a gift is cached; keep the picker's place so Pay does not jump. */
  holding?: boolean;
  /** FTUD-319: the gift read failed; shown with a Try again (this retries it), never hidden silently. */
  readFailed?: (() => void) | null;
}) {
  useLanguage();
  if (holding && gifts.length === 0) return <div className="h-[88px] animate-pulse rounded-2xl border border-border bg-muted" data-gift-loading="" aria-hidden="true" />;
  if (readFailed && gifts.length === 0) {
    return (
      <p className="text-ds-13 text-muted-foreground" data-gift-read-failed="">
        {t("dbuy.gift.readFailed")}{" "}
        <InlineTextButton className="font-semibold text-foreground" onClick={readFailed}>{t("dbuy.gift.tryAgain")}</InlineTextButton>
      </p>
    );
  }
  if (gifts.length === 0 && !error) return null;
  const usable = gifts.filter((g) => !(g.id in refused));
  const retired = gifts.filter((g) => g.id in refused);
  // RadioCardList's values are strings: "" is "Pay by card only".
  const options = [
    ...usable.map((g) => ({ value: g.id, label: t("dbuy.gift.useMy", { amount: formatPrice(g.amountCents) }),
      sub: g.expiresAt ? t("dbuy.gift.useBy", { date: formatShortDate(g.expiresAt) }) : undefined })),
    { value: "", label: t("dbuy.gift.cardOnly") },
  ];
  return (
    <div className="space-y-2" data-gift-picker="">
      <p className="mb-2 text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground" aria-hidden="true">{t("dbuy.gift.heading")}</p>
      {setAside && (
        <p className="text-ds-14 text-foreground" data-gift-set-aside={setAside.id}>
          {t("dbuy.gift.setAside", { amount: formatPrice(setAside.amountCents) })}
        </p>
      )}
      <RadioCardList label={t("dbuy.gift.heading")} options={options} value={value ?? ""} onChange={(v) => onChange(v === "" ? null : v)} />
      {retired.map((g) => (
        <div key={g.id} aria-disabled="true" className="rounded-2xl border border-border px-4 py-3" data-gift-unavailable={g.id}>
          <p className="text-ds-15 font-semibold text-muted-foreground">{t("dbuy.gift.cantUse", { amount: formatPrice(g.amountCents) })}</p>
          <p className="text-ds-13 text-muted-foreground">{refused[g.id]}</p>
        </div>
      ))}
      {value !== null && (
        <p className={`text-ds-14 ${split?.cardPartTooSmall ? "font-semibold text-foreground" : "text-muted-foreground"}`} aria-live="polite" data-gift-split="">
          {giftSplitWords(split)}
        </p>
      )}
      {error && <p role="alert" className="text-ds-14 font-semibold text-destructive-ink" data-gift-error="">{error}</p>}
    </div>
  );
}
