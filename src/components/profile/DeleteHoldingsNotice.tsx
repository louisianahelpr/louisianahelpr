import { useId, type ReactNode } from "react";
import { Link, useInRouterContext, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useLanguage } from "@/lib/i18n/language";
import { formatPriceExact } from "@/lib/format";
import { moneyLostCents, type AccountHoldings } from "@/lib/deleteHoldings";
import "@/lib/i18n/enScreens"; // registers the deleteAccount.* words

const money = (cents: number): string => `$${formatPriceExact(cents / 100)}`;

/**
 * SET-01: deleting an account used to wipe out unspent gift card money without a word. Step 1 of the delete dialog now
 * opens with the exact amount, a way to use it first, and a box to tick before Continue works. Nothing shows when the
 * account holds no money. delete-own-account checks the same amount again.
 */
export function DeleteMoneyWarning({ holdings, accepted, onAccept, onLeave }: {
  holdings: AccountHoldings;
  accepted: boolean;
  onAccept: (accepted: boolean) => void;
  onLeave: () => void;
}) {
  const { t } = useLanguage();
  const id = useId();
  const lost = moneyLostCents(holdings);
  if (lost === 0) return null;
  return (
    <div
      data-delete-money=""
      className="my-1 space-y-2 rounded-2xl px-4 py-3 text-ds-14 leading-snug text-foreground"
      // Inline, not `bg-card`: the T2 card rule makes every .bg-card border transparent (!important).
      style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--alert-ink) / 0.5)" }}
    >
      <p className="font-semibold" style={{ color: "hsl(var(--alert-ink))" }}>{t("deleteAccount.moneyTitle", { amount: money(lost) })}</p>
      {holdings.giftCents > 0 && <p>{t("deleteAccount.moneyGift", { amount: money(holdings.giftCents) })}</p>}
      {holdings.referralCents > 0 && <p>{t("deleteAccount.moneyReferral", { amount: money(holdings.referralCents) })}</p>}
      <p>{t("deleteAccount.moneyGone")}</p>
      <FromSettings>
        <div className="flex flex-wrap gap-2">
          {holdings.giftCents > 0 && (
            <Button asChild variant="outline" size="sm" className="rounded-full">
              <Link to="/profile?tab=gift_card&show=received" onClick={onLeave}>{t("deleteAccount.moneyUseGift")}</Link>
            </Button>
          )}
          {holdings.referralCents > 0 && (
            <Button asChild variant="outline" size="sm" className="rounded-full">
              <Link to="/profile?tab=referral" onClick={onLeave}>{t("deleteAccount.moneyCashOut")}</Link>
            </Button>
          )}
        </div>
      </FromSettings>
      <div className="flex items-start gap-3 pt-1">
        <Checkbox id={id} checked={accepted} onCheckedChange={(v) => onAccept(v === true)} className="mt-0.5" />
        <label htmlFor={id} className="min-h-11 flex-1">{t("deleteAccount.moneyAccept", { amount: money(lost) })}</label>
      </div>
    </div>
  );
}

/** The screens the buttons open are closed to a suspended or half-signed-up member, so only Settings shows them. */
function FromSettings({ children }: { children: ReactNode }) {
  return useInRouterContext() ? <FromSettingsRouted>{children}</FromSettingsRouted> : null;
}

function FromSettingsRouted({ children }: { children: ReactNode }) {
  return useLocation().pathname.startsWith("/profile") ? <>{children}</> : null;
}

/** The posts, listings and boost time that end with the account, in plain numbers; none when there are none. */
export function holdingLines(holdings: AccountHoldings | null, t: ReturnType<typeof useLanguage>["t"]): string[] {
  if (!holdings) return [];
  const lines: string[] = [];
  if (holdings.openPosts > 0) lines.push(holdings.openPosts === 1 ? t("deleteAccount.onePost") : t("deleteAccount.posts", { n: holdings.openPosts }));
  if (holdings.liveListings > 0) lines.push(holdings.liveListings === 1 ? t("deleteAccount.oneListing") : t("deleteAccount.listings", { n: holdings.liveListings }));
  if (holdings.boosts > 0) lines.push(t("deleteAccount.boosts"));
  return lines;
}
