import { useEffect, useState } from "react";
import { report } from "@/lib/errorLogger";
import { fetchPayoutsForYear, pageMayMissYear } from "./payoutPagesRead";
import { safeStorage } from "@/lib/safeStorage";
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
  // JOB-335: the summary is the newest 20 payouts (about three weeks of daily payouts). When that page may stop
  // inside this year, the year's own read (every page) is summed instead, after the page has drawn.
  const needsYear = pageMayMissYear(payouts, hasMore, ytdYear);
  const [yearPayouts, setYearPayouts] = useState<{ arrival_date: number; amount: number }[] | null>(null);
  useEffect(() => {
    if (!needsYear || !helperId) return;
    let live = true;
    fetchPayoutsForYear(ytdYear)
      .then((rows) => { if (live) setYearPayouts(rows); })
      // The banner then sums the page it has (never more than it should), and the read is reported.
      .catch((err) => report(err, { severity: "warning", tags: { source: "EarningsTab.1099kYear" } }));
    return () => { live = false; };
  }, [needsYear, helperId, ytdYear]);
  const ytdPayoutsCents = (needsYear ? yearPayouts ?? payouts ?? [] : payouts ?? [])
    .filter((p) => new Date(p.arrival_date * 1000).getFullYear() === ytdYear)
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
