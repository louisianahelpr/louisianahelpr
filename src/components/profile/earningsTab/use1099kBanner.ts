import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { shouldRetryQuery } from "@/lib/queryRetry";
import { bankDayYear } from "@/lib/bankDays";
import { safeStorage } from "@/lib/safeStorage";
import { fetchPayoutsForYear, pageCoversYear } from "@/components/profile/earningsTab/payoutsForYear";
import { FORM_1099K_GROSS_THRESHOLD_DOLLARS } from "@/lib/moneyLimits";

/** The Money tab's 1099-K banner state (moved out of EarningsTab.tsx unchanged, 11-15: componentSizeRatchet). */
export function use1099kBanner(helperId: string, payouts: { arrival_date: number; amount: number }[] | undefined, hasMore?: boolean) {
  // ─── 1099-K threshold awareness ───────────────────────────────
  // Once YTD payouts cross the FEDERAL gross threshold we surface a quiet,
  // dismissible banner pointing at the tax-export tool. Dismissal is
  // persisted per-user per-year via safeStorage so it doesn't nag once
  // acknowledged.
  //
  // The threshold is $20,000 (with 200+ transactions), from moneyLimits —
  // NOT the $600 this comment and the banner used to claim. That step-down
  // was repealed before it took effect, and the tax note at the bottom of
  // THIS SAME TAB, plus both Legal pages, always said $20,000. Gating on
  // gross alone is deliberate: it is the half of the AND we can measure from
  // payouts, and the banner only ever says a 1099-K "may" be coming.
  const ytdYear = new Date().getFullYear();
  // FTU-1339: the first page is the last 20 payouts (about a month on a daily schedule), so the year-to-date sum was
  // a month's and the banner effectively never showed. When that page does not reach back past Jan 1, the whole year
  // is read (stripe-payouts `{ payouts_year }`, cached an hour); until it answers, or if it fails, the page is used.
  const needYear = payouts !== undefined && !pageCoversYear(payouts, hasMore, ytdYear);
  const yearRead = useQuery({
    queryKey: ["stripe-payouts", helperId, "year", ytdYear],
    queryFn: () => fetchPayoutsForYear(ytdYear),
    enabled: needYear && !!helperId,
    staleTime: 60 * 60_000,
    // The shared policy (Q1164): never resend a refused (4xx) read; one retry, as before, for anything else.
    retry: (count, err) => shouldRetryQuery(count, err, 1),
  });
  const yearPayouts = needYear && yearRead.data?.complete ? yearRead.data.payouts : payouts;
  const ytdPayoutsCents = (yearPayouts ?? [])
    .filter((p) => bankDayYear(p.arrival_date) === ytdYear)
    .reduce((sum, p) => sum + p.amount, 0);
  const ytdPayoutsDollars = ytdPayoutsCents / 100;
  const banner1099Threshold = FORM_1099K_GROSS_THRESHOLD_DOLLARS;
  const bannerKey = `helpr_1099k_banner_dismissed_${helperId}_${ytdYear}`;
  const [banner1099Dismissed, setBanner1099Dismissed] = useState<boolean>(() => {
    try {
      return safeStorage.getItem(bannerKey) === "1";
    } catch {
      // Storage blocked (private mode): the banner shows again, which is harmless.
      return false;
    }
  });
  const show1099Banner =
    ytdPayoutsDollars >= banner1099Threshold && !banner1099Dismissed;
  const dismiss1099Banner = () => {
    setBanner1099Dismissed(true);
    try {
      safeStorage.setItem(bannerKey, "1");
    } catch {
      // Best-effort: storage blocked (private mode) only means the banner can show again next visit.
    }
  };
  return { ytdYear, show1099Banner, dismiss1099Banner };
}
