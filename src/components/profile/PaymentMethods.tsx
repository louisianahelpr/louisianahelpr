import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronRight, CreditCard, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHero, DialogPrimaryAction, DialogSecondaryAction } from "@/components/ui/dialog";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/ListRow";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { functionErrorMessage, functionInvokeError } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { isNativePlatform } from "@/lib/nativeInit";
import { queryKeys } from "@/lib/queryKeys";
import { shouldRetryQuery } from "@/lib/queryRetry";
import { enAccount } from "@/lib/i18n/enAccount";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

/** Where a member can still ask a person, and the only way in when the cards can't be loaded. */
const REMOVE_CARD_HELP = "/profile?tab=support&topic=payments";
/** After Stripe's card page the webhook sets the new card up; ask again until it has had time to. */
const REFRESH_AFTER_ADD_MS = [2_000, 6_000];

type WalletCard = {
  id: string;
  brand: string | null;
  last4: string | null;
  exp_month: number | null;
  exp_year: number | null;
  is_default: boolean;
  in_use: boolean;
};

const BRANDS: Record<string, string> = {
  visa: "Visa", mastercard: "Mastercard", amex: "American Express", discover: "Discover",
  diners: "Diners Club", jcb: "JCB", unionpay: "UnionPay",
};

/** wallet-cards' own refusal sentences, so a Spanish reader gets them in Spanish. */
const REASON_KEYS = (Object.keys(enAccount) as (keyof typeof enAccount)[]).filter((k) => k.startsWith("acct.cards.why."));

/** SET-20: a card works through the last day of its month. */
export function cardExpired(c: Pick<WalletCard, "exp_month" | "exp_year">, now: Date = new Date()): boolean {
  return !!c.exp_month && !!c.exp_year && new Date(c.exp_year, c.exp_month, 1).getTime() <= now.getTime();
}

async function walletCards<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("wallet-cards", { body });
  if (error) throw await functionInvokeError(error);
  return data as T;
}

/**
 * Settings > Payment methods (JOB-108): the row, and the list it opens. The member sees the cards kept for them, picks
 * the one automatic charges use (card holds, repeat visits, tips they turned on), adds one on Stripe's page, or takes
 * one off. Before this, a card could only be removed by writing to Help. `?cards=1` opens the list (the link in a
 * "your card didn't work" notice); `?cards=added` is the way back from Stripe's page.
 */
export function PaymentMethodsRow() {
  const { t } = useLanguage();
  const [params, setParams] = useSearchParams();
  const asked = params.get("cards");
  const [open, setOpen] = useState(!!asked);
  // The dialog mounts the first time it is asked for, then stays so it can close with its animation.
  const [mounted, setMounted] = useState(!!asked);
  const show = () => { setMounted(true); setOpen(true); };
  useEffect(() => { if (asked) { setMounted(true); setOpen(true); } }, [asked]);
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next && asked) {
      const rest = new URLSearchParams(params);
      rest.delete("cards");
      setParams(rest, { replace: true });
    }
  };
  return (
    <>
      <ListRow variant="flush" data-settings-row="payment-methods" onClick={show}
        className="glass-press w-full min-h-[56px] flex items-center gap-3 px-4 py-3 text-left transition-colors">
        <span className="flex-1 min-w-0">
          <span className="block text-ds-15 font-semibold leading-tight text-foreground">{t("acct.paymentMethods")}</span>
          <span className="block text-ds-13 text-muted-foreground mt-0.5">{t("acct.cards.rowSub")}</span>
        </span>
        <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden />
      </ListRow>
      {mounted && <PaymentMethodsDialog open={open} onOpenChange={onOpenChange} justAdded={asked === "added"} />}
    </>
  );
}

function PaymentMethodsDialog({ open, onOpenChange, justAdded }: { open: boolean; onOpenChange: (open: boolean) => void; justAdded: boolean }) {
  const { t } = useLanguage();
  const { user } = useCurrentUser();
  const qc = useQueryClient();
  const key = queryKeys.walletCards.byUser(user?.id);
  const { data: cards, isLoading, isError, refetch } = useQuery({
    queryKey: key,
    enabled: open && !!user?.id,
    staleTime: 0,
    retry: (count, err) => shouldRetryQuery(count, err),
    queryFn: async () => (await walletCards<{ cards: WalletCard[] }>({ action: "list" })).cards,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<WalletCard | null>(null);

  useEffect(() => {
    if (!open || !justAdded) return;
    const timers = REFRESH_AFTER_ADD_MS.map((ms) => setTimeout(() => void refetch(), ms));
    return () => timers.forEach(clearTimeout);
  }, [open, justAdded, refetch]);

  const nameOf = (c: WalletCard) => t("acct.cards.name", { brand: BRANDS[c.brand ?? ""] ?? t("acct.cards.card"), last4: c.last4 ?? "" });
  const failed = async (err: unknown) => {
    const why = await functionErrorMessage(err, t("acct.cards.tryAgain"));
    const reason = REASON_KEYS.find((k) => enAccount[k] === why);
    toast.error(reason ? t(reason as MsgKey) : why);
  };
  const run = async (mark: string, body: Record<string, unknown>, done: string) => {
    setBusy(mark);
    try {
      await walletCards<{ ok: true }>(body);
      await qc.invalidateQueries({ queryKey: key });
      // Declutter shows the same card ("Visa 4242") on its own screens.
      void qc.invalidateQueries({ queryKey: ["declutter"] });
      toast(done);
    } catch (err) {
      await failed(err);
      report(err, { tags: { source: "PaymentMethods" }, localOnly: true });
    } finally {
      setBusy(null);
    }
  };
  const add = async () => {
    setBusy("add");
    try {
      const { url } = await walletCards<{ url: string }>({ action: "add", native: isNativePlatform });
      await openExternalUrl(url, () => void refetch());
    } catch (err) {
      await failed(err);
      report(err, { tags: { source: "PaymentMethods" }, localOnly: true });
    } finally {
      setBusy(null);
    }
  };
  // The card automatic charges use can only go last (wallet-cards refuses it too); say so before asking "are you sure".
  const askRemove = (c: WalletCard) => {
    if (c.is_default && (cards?.length ?? 0) > 1) toast.error(t("acct.cards.why.default"));
    else setRemoving(c);
  };
  const remove = async () => {
    const card = removing;
    if (!card) return;
    setRemoving(null);
    await run(card.id, { action: "remove", payment_method: card.id }, t("acct.cards.removed", { card: nameOf(card) }));
  };

  return (
    <>
      <Dialog open={open && !removing} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHero title={t("acct.paymentMethods")} />
          <DialogDescription>{t("acct.paymentMethodsKept")}</DialogDescription>
          <DialogBody>
            {isError ? (
              <div role="alert" className="space-y-2">
                <p className="text-ds-14 text-foreground">{t("acct.cards.why.tryAgain")}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>{t("acct.cards.retry")}</Button>
                <p className="text-ds-13 text-muted-foreground"><Link to={REMOVE_CARD_HELP} className="link-standard" data-remove-card-help="">{t("acct.paymentMethodsRemoveLink")}</Link></p>
              </div>
            ) : isLoading || !cards ? (
              <div data-cards-loading="" aria-hidden className="h-14 w-full rounded-ds-sm bg-muted animate-pulse" />
            ) : cards.length === 0 ? (
              <p className="text-ds-14 text-muted-foreground">{t("acct.cards.none")}</p>
            ) : (
              <ul className="divide-y divide-border">
                {cards.map((c) => (
                  <li key={c.id} data-wallet-card={c.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center gap-3">
                      <CreditCard className="w-5 h-5 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="flex-1 min-w-0">
                        <span className="block text-ds-15 font-semibold leading-tight text-foreground">{nameOf(c)}</span>
                        {/* SET-20: a card whose month has passed says so; "Expires 1/25" read as still good. */}
                        <span className={`block text-ds-13 mt-0.5 ${cardExpired(c) ? "font-semibold text-[hsl(var(--alert-ink))]" : "text-muted-foreground"}`}>
                          {c.exp_month && c.exp_year ? t(cardExpired(c) ? "acct.cards.expired" : "acct.cards.expires", { date: `${c.exp_month}/${String(c.exp_year).slice(-2)}` }) : null}
                        </span>
                        {c.is_default && <span className="block text-ds-13 text-foreground mt-0.5">{t("acct.cards.isDefault")}</span>}
                        {c.is_default && cardExpired(c) && <span className="block text-ds-13 text-foreground mt-0.5">{t("acct.cards.expiredFix")}</span>}
                        {c.in_use && <span className="block text-ds-13 text-muted-foreground mt-0.5">{t("acct.cards.inUse")}</span>}
                      </span>
                      {busy === c.id && <Loader2 className="w-4 h-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />}
                    </div>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {!c.is_default && (
                        <Button type="button" variant="outline" size="sm" disabled={!!busy} aria-label={t("acct.cards.useA11y", { card: nameOf(c) })}
                          onClick={() => void run(c.id, { action: "default", payment_method: c.id }, t("acct.cards.nowDefault", { card: nameOf(c) }))}>
                          {t("acct.cards.use")}
                        </Button>
                      )}
                      <Button type="button" variant="ghost" size="sm" disabled={!!busy} aria-label={t("acct.cards.removeA11y", { card: nameOf(c) })} onClick={() => askRemove(c)}>
                        {t("acct.cards.remove")}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </DialogBody>
          <DialogFooter>
            <DialogSecondaryAction onClick={() => onOpenChange(false)}>{t("acct.cards.close")}</DialogSecondaryAction>
            <DialogPrimaryAction disabled={!!busy} onClick={(e) => { e.preventDefault(); void add(); }}>{t("acct.cards.add")}</DialogPrimaryAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <BrandConfirmDialog
        open={!!removing}
        onOpenChange={(next) => { if (!next) setRemoving(null); }}
        title={t("acct.cards.removeTitle")}
        description={removing ? t(removing.is_default ? "acct.cards.removeBodyDefault" : "acct.cards.removeBody", { card: nameOf(removing) }) : ""}
        primaryLabel={t("acct.cards.remove")}
        primaryTone="sienna"
        onPrimary={() => void remove()}
        secondaryLabel={t("acct.cards.keep")}
      />
    </>
  );
}
