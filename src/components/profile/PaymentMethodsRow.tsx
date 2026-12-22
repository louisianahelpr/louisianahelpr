import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import "@/lib/i18n/enAccount";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { cardLabel, listSavedCards, removeSavedCard, savedCardsKey, type RemoveCardProblem, type SavedCard } from "@/lib/savedCards";

/** Why a card could not be removed, in the member's words. */
const PROBLEM: Record<RemoveCardProblem, MsgKey> = {
  job: "acct.cards.useJob",
  shop_order: "acct.cards.useShop",
  series: "acct.cards.useSeries",
  membership: "acct.cards.useMembership",
  other: "acct.cards.removeFailed",
};

/**
 * Settings > Payment methods. Design audit area 09 M14 said where cards live; FTU-1716 adds the cards themselves,
 * each with Remove. They are asked for only when the member opens the list, so Settings never waits on Stripe.
 */
const REMOVE_CARD_HELP = "/profile?tab=support&topic=payments";
export function PaymentMethodsRow() {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <div data-settings-row="payment-methods" className="w-full min-h-[56px] px-4 py-3 text-left">
      <span className="block text-ds-15 font-semibold leading-tight text-foreground">{t("acct.paymentMethods")}</span>
      <span className="block text-ds-13 text-muted-foreground mt-0.5">{t("acct.paymentMethodsKept")}</span>
      <Button variant="outline" size="sm" className="mt-2" aria-expanded={open} aria-controls="saved-cards" onClick={() => setOpen((v) => !v)}>
        {t(open ? "acct.cards.hide" : "acct.cards.show")}
      </Button>
      {open && <SavedCards />}
    </div>
  );
}

function SavedCards() {
  const { t } = useLanguage();
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<SavedCard | null>(null);
  const [problem, setProblem] = useState<RemoveCardProblem | null>(null);
  const key = savedCardsKey(user?.id);
  const cards = useQuery({ queryKey: key, queryFn: listSavedCards, enabled: !!user, staleTime: 0, retry: 1 });
  const remove = useMutation({
    mutationFn: (card: SavedCard) => removeSavedCard(card.id),
    onSuccess: (result, card) => {
      if (!result.removed) {
        setProblem(result.problem);
        return;
      }
      queryClient.setQueryData<SavedCard[]>(key, (now) => (now ?? []).filter((c) => c.id !== card.id));
      // Declutter shows its own copy of the saved card.
      void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] === "declutter" });
      toast.success(t("acct.cards.removed"));
    },
    onError: () => setProblem("other"),
  });

  return (
    <div id="saved-cards" className="mt-2">
      {cards.isPending ? (
        <p className="flex items-center gap-2 text-ds-13 text-muted-foreground" role="status">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t("acct.cards.loading")}
        </p>
      ) : cards.isError ? (
        <p className="text-ds-13 text-muted-foreground" role="alert">
          {t("acct.cards.loadFailed")}{" "}
          <button type="button" className="link-standard tap-44" onClick={() => void cards.refetch()}>{t("acct.cards.retry")}</button>
        </p>
      ) : cards.data.length === 0 ? (
        <p className="text-ds-13 text-muted-foreground">{t("acct.cards.none")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {cards.data.map((card) => {
            const label = cardLabel(card, t("acct.cards.card"));
            return (
              <li key={card.id} className="flex items-center gap-3 py-1" data-saved-card="">
                <span className="flex-1 min-w-0">
                  <span className="block text-ds-15 text-foreground">{label}</span>
                  {card.exp_month && card.exp_year ? (
                    <span className="block text-ds-13 text-muted-foreground">
                      {t("acct.cards.expires", { date: `${String(card.exp_month).padStart(2, "0")}/${String(card.exp_year).slice(-2)}` })}
                    </span>
                  ) : null}
                </span>
                <Button
                  variant="ghost" size="sm" className="shrink-0" disabled={remove.isPending}
                  aria-label={t("acct.cards.removeNamed", { card: label })}
                  onClick={() => { setProblem(null); setAsking(card); }}
                >
                  {remove.isPending && remove.variables?.id === card.id ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : t("acct.cards.remove")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {problem && <p className="mt-2 text-ds-13 text-destructive" role="alert">{t(PROBLEM[problem])}</p>}
      {/* FTU-1417 (Q3-39): Help stays one tap away for a card that will not come off here. */}
      <p className="mt-2 text-ds-13 text-muted-foreground"><Link to={REMOVE_CARD_HELP} className="link-standard" data-remove-card-help="">{t("acct.paymentMethodsRemoveLink")}</Link></p>
      <BrandConfirmDialog
        open={asking !== null}
        onOpenChange={(next) => { if (!next) setAsking(null); }}
        title={t("acct.cards.confirmTitle")}
        description={asking ? t("acct.cards.confirmBody", { card: cardLabel(asking, t("acct.cards.card")) }) : null}
        primaryLabel={t("acct.cards.confirmYes")}
        primaryTone="sienna"
        onPrimary={() => {
          if (asking) remove.mutate(asking);
          setAsking(null);
        }}
        secondaryLabel={t("acct.cards.confirmNo")}
      />
    </div>
  );
}
