/**
 * VD-10 "Bump to the top" in Manage listing (owner OK 2026-12-11, "$1 a day or $5 for 7 days"; on for everyone, no
 * switch). A live listing only. The seller picks 1 day for $1 or 7 days for $5 and pays on Stripe's page (the same
 * useCheckoutPage the delivery tip uses); while bumped it says "Bumped until <date>" and still offers more time (a
 * new bump stacks on the running one, declutter_bump_paid). The amount is SQL's; the webhook is the only "paid".
 * Not in the iPhone app: paid boosts sell on the website only (roadmap F5, Apple's rules; IOS-04, MON-01).
 */
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCheckoutPage } from "@/components/payments/useCheckoutPage";
import { asksForEmbeddedCheckout } from "@/lib/payments/checkoutPage";
import { boostPurchasePausedHere } from "@/lib/storePurchasePause";
import { useFeature } from "@/hooks/useFeature";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { bumpUntilText, fetchBumpedUntil, isBumped, startBump, type BumpDays } from "@/lib/declutter/bump";
import { BUMP_CHOICES } from "@/lib/declutter/bumpPrices";
import "@/lib/i18n/enListingParts";
import { t, useLanguage } from "@/lib/i18n/language";

/** DSE-14: a bump is paid time, and it runs on while the listing is paused, sold or down. Said where a seller does that; nothing with no bump. */
export function BumpKeepsRunning({ itemId, enabled = true }: { itemId: string; enabled?: boolean }) {
  useLanguage();
  const bump = useQuery({ queryKey: ["declutter", "bumped", itemId], queryFn: () => fetchBumpedUntil({ itemId }), enabled });
  const until = bump.data?.get(itemId) ?? null;
  if (!until || !isBumped({ bumped_until: until })) return null;
  return <span className="mt-2 block" data-bump-runs="">{t("lp.m.bumpRuns", { date: bumpUntilText(until) })}</span>;
}

export function BumpRow({ item, rowClassName }: { item: { id: string; status: string }; rowClassName: string }) {
  useLanguage();
  const qc = useQueryClient();
  // This listing's running bump, its own read (the Selling list reads leave bumped_until out).
  const bump = useQuery({ queryKey: ["declutter", "bumped", item.id], queryFn: () => fetchBumpedUntil({ itemId: item.id }), enabled: item.status === "live" && !boostPurchasePausedHere() });
  const until = bump.data?.get(item.id) ?? null;
  const embeddedOn = useFeature("embedded_checkout");
  const checkoutPage = useCheckoutPage();
  const [opening, setOpening] = useState(false);
  // One id per tap of a choice: a retry of the same tap is one page, a new tap a new one.
  const attempt = useRef<{ days: BumpDays; id: string } | null>(null);
  // The bump they paid for is on: the next tap is a new one, on purpose.
  useEffect(() => { attempt.current = null; }, [until]);
  const send = useMutation({
    mutationFn: (days: BumpDays) => {
      if (attempt.current?.days !== days) attempt.current = { days, id: crypto.randomUUID() };
      return startBump(item.id, days, attempt.current.id, asksForEmbeddedCheckout(embeddedOn));
    },
    onSuccess: async (page) => {
      setOpening(true);
      try {
        await checkoutPage.open(page, () => {
          // The same attempt stays, paid or not (as the delivery tip): a new one here was a second bump to pay for
          // before the first was recorded.
          setOpening(false);
          void qc.invalidateQueries({ queryKey: ["declutter"] });
        });
      } catch (err) {
        setOpening(false);
        throw err;
      }
    },
    onError: (err) => {
      // Closed, or paid: that attempt is over. The next tap is a new one, and the server knows one paid moments ago.
      const code = (err as { message?: unknown } | null)?.message;
      if (code === "bump_page_closed" || code === "bump_already_paid") attempt.current = null;
      toast.error(declutterErrorMessage(err));
    },
  });
  if (item.status !== "live" || boostPurchasePausedHere()) return null;
  const bumped = isBumped({ bumped_until: until });
  const busy = send.isPending || opening;
  return (
    <li className={`${rowClassName} flex-col items-stretch`} data-bump-row="">
      <div className="space-y-2">
        <span className="block text-ds-15 font-semibold">{t("lp.bump.title")}</span>
        {bumped
          ? <p className="text-ds-13 font-semibold" data-bump-until="">{t("lp.bump.until", { date: bumpUntilText(until!) })}</p>
          : null}
        <p className="text-ds-13 text-muted-foreground" data-bump-help="">{bumped ? t("lp.bump.more") : t("lp.bump.help")}</p>
        {/* MON-02: what happens to the time they pay for, said before they pay. */}
        <p className="text-ds-13 text-muted-foreground" data-bump-terms="">{t("lp.bump.terms")}</p>
        <div className="flex gap-2" role="group" aria-label={t("lp.bump.group")}>
          {BUMP_CHOICES.map((c) => (
            <Button key={c.days} type="button" size="sm" variant="outline" className="flex-1" disabled={busy}
              data-bump-days={c.days} onClick={() => send.mutate(c.days)}>
              {busy && attempt.current?.days === c.days ? t("lp.bump.opening") : t(c.days === 1 ? "lp.bump.day1" : "lp.bump.day7")}
            </Button>
          ))}
        </div>
      </div>
      {checkoutPage.sheet}
    </li>
  );
}
