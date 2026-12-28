/**
 * DEC-413: a NEW listing made from a Wanted post ("List it now" on I have this, or a profile's I have this). The sell
 * page says which post it answers, and after Post (DEC-440: a listing in review too) the seller sees the offer's price and says Send
 * before anything goes to the poster (it used to be sent by itself at the lower of the two prices, even under the
 * seller's own lowest price). The server checks every rule again (declutter_wanted_reply).
 */
import { cleanAmount } from "@/lib/moneyInput";
import { useState } from "react";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { dollarsToCents } from "@/lib/declutter/money";
import type { WantedAnswer } from "@/lib/declutter/wanted";
import { Input } from "@/components/ui/input";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import "@/lib/i18n/enSellForm";
import { t } from "@/lib/i18n/language";

/** At the top of the sell page: which Wanted post this listing answers, and that nothing is sent until they say so. */
export function WantedAnswerCard({ answer }: { answer: WantedAnswer }) {
  const vars = { who: answer.who ?? "", what: answer.what.trim(), max: formatPrice(answer.maxCents) };
  return (
    <div role="status" className="space-y-1 rounded-[20px] border border-border bg-card p-4" data-sell-wanted-answer="">
      <p className="text-ds-14 font-semibold text-foreground [overflow-wrap:anywhere]">
        {t(answer.who ? "sf.wa.card" : "sf.wa.cardNoName", vars)}
      </p>
      <p className="text-ds-13 text-muted-foreground">{t("sf.wa.cardNote")}</p>
    </div>
  );
}

/** After Post, for a live priced listing: the offer's price (at most the lower of the two prices), then Send or not. */
export function WantedAnswerConfirm({ answer, offer, sending, onSend, onSkip }: {
  answer: WantedAnswer;
  offer: { limitCents: number; floorCents: number | null; status?: "live" | "pending_review" } | null;
  sending: boolean;
  onSend: (cents: number) => void;
  onSkip: () => void;
}) {
  const [price, setPrice] = useState<string | null>(null);
  const shown = price ?? (offer ? String(offer.limitCents / 100) : "");
  const cents = dollarsToCents(shown);
  const tooHigh = !!offer && cents !== null && cents > offer.limitCents;
  const underFloor = !!offer && offer.floorCents !== null && cents !== null && cents < offer.floorCents;
  const ready = !!offer && cents !== null && cents >= 100 && !tooHigh;
  // DEC-440: a listing still in review: the Send waits on the server and goes out once the listing is live.
  const later = offer?.status === "pending_review";
  return (
    <ConfirmSheet
      open={!!offer}
      title={t(answer.who ? "sf.wa.askTitle" : "sf.wa.askTitleNoName", { who: answer.who ?? "" })}
      confirmLabel={ready && cents !== null ? t(later ? "sf.wa.sendLaterAt" : "sf.wa.sendAt", { price: formatPrice(cents) }) : t("sf.wa.send")}
      cancelLabel={t("sf.wa.skip")}
      pending={sending}
      confirmDisabled={!ready}
      onConfirm={() => { if (ready && cents !== null) onSend(cents); }}
      onClose={onSkip}
      testId="sell-wanted-answer"
      plain
    >
      <span className="block">{t(later ? "sf.wa.askBodyLater" : "sf.wa.askBody")}</span>
      <label htmlFor="sell-wanted-answer-price" className="mt-3 block text-ds-15 font-semibold">{t("sf.wa.price")}</label>
      <span className="mt-1 flex h-12 items-center gap-1 rounded-2xl border border-input bg-background px-4 focus-within:ring-2 focus-within:ring-ring">
        <span aria-hidden className="font-semibold tabular-nums text-[hsl(var(--sienna-ink))]">$</span>
        <Input look="bare" id="sell-wanted-answer-price" inputMode="decimal" value={shown} onChange={(e) => setPrice(cleanAmount(e.target.value))}
          className="font-semibold tabular-nums text-[hsl(var(--sienna-ink))] outline-none focus-visible:ring-0" />
      </span>
      {offer && (
        <span className={`mt-1 block text-ds-13 ${tooHigh ? "text-destructive-ink" : "text-muted-foreground"}`} role={tooHigh ? "alert" : undefined} data-wanted-answer-limit="">
          {t("sf.wa.upTo", { max: formatPrice(offer.limitCents) })}
        </span>
      )}
      {underFloor && offer?.floorCents != null && (
        <span className="mt-1 block text-ds-13 font-semibold text-destructive-ink" role="alert" data-wanted-answer-under-floor="">
          {t("sf.wa.underFloor", { floor: formatPrice(offer.floorCents) })}
        </span>
      )}
    </ConfirmSheet>
  );
}
