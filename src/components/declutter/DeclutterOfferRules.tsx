/**
 * Smart offers (d), owner 2026-10-29 (builder 33, on builder 28's server slice 20261029162620):
 *   "Accept offers"         on/off -> declutter_set_offer_rules (off = Buy only; the item page hides Make an offer)
 *   "Lowest you'll take"    only while offers are on; Claude's suggestion (declutter-ai-reply, mode "floor") is a
 *                           tap away and saved only when the seller taps "Use" (declutter_set_listing_price)
 *   "Answer offers for me"  only while offers are on -> declutter_set_offer_rules(auto): offers at or above the
 *                           lowest price are accepted at once, lower ones get a counter at it
 * The seller's switch reads back through declutter_seller_item_private.auto_offers (20261029170419).
 * DEC-078 (deep audit 12-03): the server answers for the seller only while the lowest price is BELOW the price, and a
 * listing posted with drops off saves lowest = price. So "Answer offers for me" stays off and greyed until a usable
 * lowest price is set (typed here, or Claude's suggestion), and the server refuses it too (floor_required).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { setListingPrice, setOfferRules } from "@/lib/declutter/api";
import { itemPrivateRow } from "@/lib/declutter/itemPrivateRow";
import { requestSuggestedFloor, suggestedReplyErrorMessage, type SuggestedFloor } from "@/lib/declutter/aiReply";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { dollarsInputToCents } from "@/lib/declutter/money";
import { Input } from "@/components/ui/input";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

export function DeclutterOfferRules({
  itemId,
  priceCents,
  acceptsOffers,
  floorCents,
  floorReady = true,
  rowClassName,
}: {
  itemId: string;
  priceCents: number;
  /** declutter_items.accepts_offers; undefined (before the column is live) reads as on, the column's default. */
  acceptsOffers: boolean | undefined;
  floorCents: number | null;
  /** DEC-380: false until the manage state has landed, so "Not set" never flashes before the real floor. */
  floorReady?: boolean;
  rowClassName: string;
}) {
  const qc = useQueryClient();
  const priv = useQuery({ queryKey: ["declutter", "item-private", itemId], queryFn: () => itemPrivateRow(itemId) });
  const on = acceptsOffers !== false;
  const auto = priv.data?.auto_offers === true;
  const [suggestion, setSuggestion] = useState<SuggestedFloor | null>(null);
  // DEC-078: a lowest price the server can answer with: at least $1 and below the price.
  const floorUsable = floorCents != null && floorCents < priceCents;
  const [floorTyped, setFloorTyped] = useState("");
  const typedCents = dollarsInputToCents(floorTyped);
  const typedOk = typedCents != null && typedCents >= 100 && typedCents < priceCents;
  const done = (msg: string) => {
    toast(msg);
    void qc.invalidateQueries({ queryKey: ["declutter"] });
  };
  const rules = useMutation({
    mutationFn: (v: { accepts: boolean; auto: boolean }) => setOfferRules(itemId, v.accepts, v.auto),
    onSuccess: (_d, v) => done(!v.accepts ? t("lp.or.offersOff") : v.auto ? t("lp.or.offersAuto") : t("lp.or.offersOn")),
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const suggest = useMutation({
    mutationFn: () => requestSuggestedFloor(itemId),
    onSuccess: setSuggestion,
    onError: (err) => toast.error(suggestedReplyErrorMessage(err)),
  });
  const saveFloor = useMutation({
    mutationFn: (cents: number) => setListingPrice(itemId, priceCents, cents),
    onSuccess: (_d, cents) => {
      setSuggestion(null);
      setFloorTyped("");
      done(t("lp.or.floorSet", { price: formatPrice(cents) }));
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const busy = rules.isPending || saveFloor.isPending;

  return (
    <>
      <li className={rowClassName} data-offer-rules="">
        <span className="flex-1 min-w-0">
          <span id={`offers-on-${itemId}`} className="block text-ds-15 font-semibold">{t("lp.ld.offersTitle")}</span>
          <span className="block text-ds-13 text-muted-foreground">{on ? t("lp.or.onLine") : t("lp.or.offLine")}</span>
        </span>
        <Switch aria-labelledby={`offers-on-${itemId}`} checked={on} disabled={busy} onCheckedChange={(v) => rules.mutate({ accepts: v, auto: v && auto && floorUsable })} />
      </li>
      {/* Area 06 M9 (11-18): a set lowest price shows once, on Change price ("Now $40 · lowest $30"); this row is only
          the way to set a first one. */}
      {/* DEC-078: also when the lowest price is not below the price (drops off saves lowest = price), so it can be set. */}
      {on && floorReady && !floorUsable && (
        <li className={`${rowClassName} flex-wrap`} data-offer-floor="">
          <span className="flex-1 min-w-0">
            <span className="block text-ds-15 font-semibold">{t("lp.or.floor")}</span>
            <span className="block text-ds-13 text-muted-foreground">{t("lp.or.notSet")}</span>
          </span>
          {!suggestion && (
            <InlineTextButton className="shrink-0 text-ds-14 font-semibold text-[hsl(var(--accent-ink))] underline-offset-2" onClick={() => suggest.mutate()} disabled={suggest.isPending || busy}>
              {suggest.isPending ? t("lp.or.thinking") : t("lp.or.suggest")}
            </InlineTextButton>
          )}
          <form
            className="basis-full flex items-center gap-2"
            data-floor-typed=""
            onSubmit={(e) => {
              e.preventDefault();
              if (typedOk && !busy) saveFloor.mutate(typedCents as number);
            }}
          >
            <Input
              inputMode="decimal"
              className="h-9 w-28"
              placeholder="$"
              aria-label={t("lp.or.floorField")}
              value={floorTyped}
              onChange={(e) => setFloorTyped(e.target.value)}
            />
            <InlineTextButton type="submit" className="shrink-0 text-ds-14 font-semibold text-[hsl(var(--accent-ink))]" disabled={!typedOk || busy}>
              {t("lp.or.floorSave")}
            </InlineTextButton>
          </form>
          {suggestion && (
            <span className="basis-full flex items-center justify-between gap-3 rounded-xl bg-muted px-3 py-2 text-ds-13" data-floor-suggestion="">
              <span className="min-w-0">
                {t("lp.or.suggested")} <span className="font-semibold tabular-nums">{formatPrice(suggestion.floorCents)}</span>
                {suggestion.reason ? `. ${suggestion.reason}` : ""}
              </span>
              <InlineTextButton className="shrink-0 font-semibold text-[hsl(var(--accent-ink))]" onClick={() => saveFloor.mutate(suggestion.floorCents)} disabled={busy}>
                {t("lp.or.use", { price: formatPrice(suggestion.floorCents) })}
              </InlineTextButton>
            </span>
          )}
        </li>
      )}
      {on && (
        <li className={rowClassName} data-offer-auto="">
          <span className="flex-1 min-w-0">
            <span id={`offers-auto-${itemId}`} className="block text-ds-15 font-semibold">{t("lp.or.auto")}</span>
            <span className="block text-ds-13 text-muted-foreground">{t("lp.or.autoLine")}</span>
            {!floorUsable && (
              <span className="block text-ds-13 text-muted-foreground" data-offer-auto-needs-floor="">
                {t("lp.or.floorFirst", { price: formatPrice(priceCents) })}
              </span>
            )}
          </span>
          {/* DEC-078: can always be turned OFF; turned on only with a usable lowest price. */}
          <Switch aria-labelledby={`offers-auto-${itemId}`} checked={auto} disabled={busy || !priv.isSuccess || (!auto && !floorUsable)} onCheckedChange={(v) => rules.mutate({ accepts: true, auto: v })} />
        </li>
      )}
    </>
  );
}
