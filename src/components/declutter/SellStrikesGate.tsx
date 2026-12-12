/**
 * DEC-309 (fix queue 12-03, Q4-79): a seller at 3 or more Declutter strikes is paused (declutter_assert_member raises
 * declutter_strikes_blocked), but the sell screens checked only underAge. A paused seller opened Sell from the FAB,
 * their photos went up at once, the AI panel failed, they filled every field and Post failed with a toast.
 * Now every sell route (one item, Sell a bunch, moving out, the chooser) sits behind this: at 3 or more it shows the
 * paused notice (StrikeCount: each strike's reason, when it goes away and the day Declutter opens again) instead of
 * any sell flow, so nothing is staged. Same read and cache key as the Declutter tabs' strike line, so it is usually
 * warm. A guest has no strikes. A failed read lets the flow through: the server still refuses at Post.
 * Guard: src/test/fixQueue1203/q4-79.test.tsx.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import AppPage from "@/components/AppPage";
import { useAuthReady } from "@/hooks/useAuthReady";
import { fetchMyActiveStrikes } from "@/lib/declutter/api";
import { SellerHiddenNotice, StrikeCount } from "./DeclutterTabHeads";
import "@/lib/i18n/enDeclSellTabs";
import "@/lib/i18n/enDeclSell";
import { t } from "@/lib/i18n/language";

export function SellStrikesGate({ children, skeleton }: { children: ReactNode; skeleton: ReactNode }) {
  const { user } = useAuthReady();
  const userId = user?.id;
  const strikes = useQuery({ queryKey: ["declutter", "strikes", userId], queryFn: () => fetchMyActiveStrikes(userId!), enabled: !!userId, retry: false });
  if (!userId) return <>{children}</>;
  if (strikes.isLoading) return <>{skeleton}</>;
  if ((strikes.data ?? 0) < 3) return <>{children}</>;
  return (
    <AppPage title={t("dsl.strike.sellTitle")} backTo="/declutter?tab=selling" narrow>
      <div className="space-y-4" data-sell-paused="">
        <p className="text-ds-15 text-foreground">{t("dsl.strike.cantSell")}</p>
        <StrikeCount userId={userId} />
        <SellerHiddenNotice userId={userId} />
        <Link to="/declutter?tab=selling" className="inline-block text-ds-14 font-semibold text-[hsl(var(--sage-ink))] underline underline-offset-2" data-sell-paused-back="">
          {t("dsl.strike.toSelling")}
        </Link>
      </div>
    </AppPage>
  );
}
