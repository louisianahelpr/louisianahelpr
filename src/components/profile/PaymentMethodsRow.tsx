/**
 * Settings > Payment methods. Design audit area 09 M14 said where saved cards live; audit V-322 adds the cards
 * themselves: a member opens the list, sees brand, last four and expiry, and removes one (edge function saved-cards).
 * The cards are read only when the member opens the list, so a normal Settings visit makes no Stripe call.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enAccount";
import { cardBrandName, listSavedCards, removeSavedCard, SavedCardError, type SavedCard } from "@/lib/savedCards";

const REMOVE_CARD_HELP = "/profile?tab=support&topic=payments";
const LIST_ID = "saved-cards-list";

/** Each refusal in plain words; anything else is "try again". */
const REMOVE_ERROR: Record<string, MsgKey> = {
  card_in_use: "acct.savedCardsInUse",
  card_not_found: "acct.savedCardsGone",
};

export function PaymentMethodsRow() {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);

  return (
    <div data-settings-row="payment-methods" className="w-full min-h-[56px] px-4 py-3 text-left">
      <span className="block text-ds-15 font-semibold leading-tight text-foreground">{t("acct.paymentMethods")}</span>
      {/* FTU-1417 (Q3-39): "message us from Help" is a link that opens Help on the payments topic. */}
      <span className="block text-ds-13 text-muted-foreground mt-0.5">{t("acct.paymentMethodsKept")}{" "}<Link to={REMOVE_CARD_HELP} className="link-standard" data-remove-card-help="">{t("acct.paymentMethodsRemoveLink")}</Link></span>
      <Button type="button" variant="outline" size="sm" className="mt-3" aria-expanded={open} aria-controls={LIST_ID} onClick={() => setOpen((o) => !o)}>
        {t(open ? "acct.savedCardsHide" : "acct.savedCardsShow")}
      </Button>
      <div id={LIST_ID} aria-live="polite">
        {open && <SavedCardsList />}
      </div>
    </div>
  );
}

/** The list itself, mounted only while it is open: a closed row reads nothing and needs no query client. */
function SavedCardsList() {
  const { t } = useLanguage();
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<SavedCard | null>(null);
  const [removing, setRemoving] = useState(false);
  const queryKey = ["saved-cards", user?.id];
  const cards = useQuery({ queryKey, queryFn: listSavedCards, enabled: !!user, staleTime: 0, retry: false });

  const nameOf = (c: SavedCard) => t("acct.savedCardsName", { brand: cardBrandName(c.brand) ?? t("acct.savedCardsCard"), last4: c.last4 });

  const remove = async (card: SavedCard) => {
    setRemoving(true);
    try {
      await removeSavedCard(card.id);
      toast.success(t("acct.savedCardsRemoved"));
      setAsking(null);
    } catch (e) {
      const code = e instanceof SavedCardError ? e.code : "";
      toast.error(t(REMOVE_ERROR[code] ?? "acct.savedCardsRemoveFailed"));
      setAsking(null);
    } finally {
      setRemoving(false);
      void queryClient.invalidateQueries({ queryKey });
    }
  };

  return (
    <>
      {cards.isPending ? (
        <p className="mt-3 text-ds-13 text-muted-foreground">{t("acct.savedCardsLoading")}</p>
      ) : cards.isError ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-ds-13 text-muted-foreground">{t("acct.savedCardsLoadFailed")}</p>
          <Button type="button" variant="outline" size="sm" disabled={cards.isFetching} onClick={() => void cards.refetch()}>{t("acct.savedCardsRetry")}</Button>
        </div>
      ) : cards.data.length === 0 ? (
        <p className="mt-3 text-ds-13 text-muted-foreground">{t("acct.savedCardsNone")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-border/60">
          {cards.data.map((c) => (
            <li key={c.id} data-saved-card="" className="flex items-center gap-3 py-2">
              <span className="flex-1 min-w-0">
                <span className="block text-ds-15 text-foreground">{nameOf(c)}</span>
                {c.exp_month && c.exp_year ? (
                  <span className="block text-ds-13 text-muted-foreground">
                    {t("acct.savedCardsExpires", { when: `${String(c.exp_month).padStart(2, "0")}/${String(c.exp_year).slice(-2)}` })}
                  </span>
                ) : null}
              </span>
              <Button type="button" variant="outline" size="sm" aria-label={t("acct.savedCardsRemoveNamed", { card: nameOf(c) })} onClick={() => setAsking(c)}>
                {t("acct.savedCardsRemove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <BrandConfirmDialog
        open={!!asking}
        onOpenChange={(o) => { if (!o && !removing) setAsking(null); }}
        title={t("acct.savedCardsConfirmTitle")}
        description={asking ? t("acct.savedCardsConfirmBody", { card: nameOf(asking) }) : ""}
        primaryLabel={t(removing ? "acct.savedCardsRemoving" : "acct.savedCardsConfirmYes")}
        primaryDisabled={removing}
        onPrimary={(e) => { e.preventDefault(); if (asking) void remove(asking); }}
        secondaryLabel={t("acct.savedCardsConfirmNo")}
      />
    </>
  );
}
