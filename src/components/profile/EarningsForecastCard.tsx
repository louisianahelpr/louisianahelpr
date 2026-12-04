import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { helperTakeHomeDollars, isSettledForDisplay } from "@/lib/helperEarnings";
import { netAfterFirstPayoutFee } from "@/lib/firstPayoutFee";
import { useFirstPayoutFeeDollars } from "@/hooks/useFirstPayoutFee";
import { Info, Sparkles } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { formatCents } from "@/components/profile/earningsTab/earningsTabHelpers";
import { queryKeys } from "@/lib/queryKeys";
import type { Database } from "@/integrations/supabase/types";
import { isGiveawayFixedPayJob } from "@/lib/helprFlatFee";

type Job = Database["public"]["Tables"]["jobs"]["Row"];

/**
 * Jobs that count toward "in-progress earnings" for the projection.
 *
 * The job_status enum in production is:
 *   open · accepted · in_progress · completed · cancelled
 *   · revision_requested · disputed
 *
 * "Accepted" and "in_progress" are the only pre-payment statuses where
 * the helper is committed to deliver — these are what we project. We
 * deliberately exclude `revision_requested` (uncertain outcome) and
 * `disputed` (might never pay out).
 */
const FORECAST_STATUSES = ["accepted", "in_progress"] as const;

/**
 * "Earned so far this week" is anchored on jobs the helper has fully
 * completed — same status the existing EarningsTab totals use.
 */
const COMPLETED_STATUS = "completed";

/**
 * Return [mondayISO, sundayISO] covering the current week in the user's
 * local timezone. Postgres comparisons against `date_needed` (a `date`,
 * not `timestamptz`) ignore time-of-day, so we send YYYY-MM-DD strings.
 */
function currentWeekRange(now: Date = new Date()): { startISO: string; endISO: string; start: Date; end: Date } {
  const start = new Date(now);
  // Monday = 1, Sunday = 0 in JS — shift Sunday back six days so weeks
  // run Mon-Sun, which is how most US payroll & helper apps frame it.
  const dayOfWeek = start.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  start.setDate(start.getDate() + diffToMonday);
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  end.setHours(23, 59, 59, 999);

  const isoDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  return { startISO: isoDate(start), endISO: isoDate(end), start, end };
}

interface ForecastRow {
  budget: number;
  helpers_needed: number | null;
  is_group_job: boolean | null;
  platform_fee_amount: number | null;
  helper_fee_percent: number | null;
  helper_fee_flat_cents: number | null;
  payment_status: string | null;
  urgent_fee: number | null;
  status: Job["status"];
}

interface ForecastData {
  projectedTotal: number;
  earnedSoFar: number;
  /** Q1272 (6): the parts of each total already paid out (released): the setup fee never comes off them. */
  projectedSettled: number;
  earnedSettled: number;
  feeCanComeOff: boolean;
  inProgressCount: number;
  weekEnd: Date;
}

// FTU-1374: two decimals like every other amount on Money (formatCents); floored to the cent so it never overstates.
const formatUsd = (n: number) => formatCents(Math.floor(n * 100 + 1e-6));

interface EarningsForecastCardProps {
  helperId: string;
  /**
   * When false, the card renders nothing — used to hide the projection
   * for helpers who haven't finished Stripe Connect onboarding yet
   * (they wouldn't have earnings anyway, so showing "$0 projected" is
   * just noise).
   */
  enabled: boolean;
  // Fee % to apply when a job row predates the per-job helper_fee_percent
  // column. Tier-derived by the caller so every earnings surface agrees.
  feeFallbackPercent: number;
  /** FTU-1358: the Earned card's own figure for this week (dollars). When given, "Earned so far" shows it, in cents,
   *  so the two "earned this week" numbers on Money can never disagree. */
  earnedSoFarDollars?: number;
  /**
   * FTU-0702: told whether the card is drawn (true only when it shows a projection), so the
   * summary card's Week caption about it appears only then. Pass a stable function (a setState).
   */
  onShownChange?: (shown: boolean) => void;
}

/** The week's two figures after the one-time setup fee (Q1272 (6), Q753): it comes off only money not yet paid out. */
function weekFigures(
  data: ForecastData,
  firstPayoutFee: number,
  earnedSoFarDollars: number | undefined,
): { projectedTotal: number; earnedSoFar: number } {
  const projectedUnsettled = data.projectedTotal - data.projectedSettled;
  const earnedUnsettled = data.earnedSoFar - data.earnedSettled;
  // Owner 2026-10-30: nor does the giveaway's payout carry it.
  const feeHere = data.feeCanComeOff ? firstPayoutFee : 0;
  const jobsProjected = data.projectedSettled + netAfterFirstPayoutFee(projectedUnsettled, projectedUnsettled > 0 ? feeHere : 0);
  const jobsEarned = data.earnedSettled + netAfterFirstPayoutFee(earnedUnsettled, earnedUnsettled > 0 ? feeHere : 0);
  const earnedSoFar = earnedSoFarDollars ?? jobsEarned;
  // FTU-1358: when "Earned so far" is the summary's week figure (jobs by completion date plus Declutter sales),
  // the projection is built on top of it: that figure plus what is still lined up. Never below what is earned.
  const projectedTotal = earnedSoFarDollars === undefined
    ? jobsProjected
    : earnedSoFarDollars + Math.max(0, jobsProjected - jobsEarned);
  return { projectedTotal, earnedSoFar };
}

export function EarningsForecastCard({ helperId, enabled, feeFallbackPercent, earnedSoFarDollars, onShownChange }: EarningsForecastCardProps) {
  const { startISO, endISO, end } = useMemo(() => currentWeekRange(), []);

  const { data, isLoading, isError } = useQuery<ForecastData>({
    queryKey: queryKeys.earningsForecast.forWindow(helperId, startISO, endISO, feeFallbackPercent),
    queryFn: async () => {
      // Filter at the DB level — never fetch the entire helper history
      // just to slice client-side. RLS already restricts SELECT on
      // jobs to the helper themselves for these statuses.
      const rows = unwrap(
        await supabase
          .from("jobs")
          // platform_fee_amount is required by helperTakeHomeDollars — it's the
          // stamped-fee authority on RELEASED non-group rows. payment_status is
          // required too: this card projects jobs that have NOT been paid out,
          // whose stamped fee is create-payment's escrow-time global rate, not
          // this helper's tier. See isSettledForDisplay in helperEarnings.ts.
          .select("budget, helpers_needed, is_group_job, platform_fee_amount, helper_fee_percent, helper_fee_flat_cents, urgent_fee, status, payment_status")
          .eq("helper_id", helperId)
          .in("status", [...FORECAST_STATUSES, COMPLETED_STATUS])
          .gte("date_needed", startISO)
          .lte("date_needed", endISO),
      ) as ForecastRow[] | null;

      const safeRows = rows ?? [];
      let projectedTotal = 0;
      let earnedSoFar = 0;
      let projectedSettled = 0;
      let earnedSettled = 0;
      let feeCanComeOff = false;
      let inProgressCount = 0;

      for (const row of safeRows) {
        // The one shared take-home definition (helperEarnings.ts) — honors
        // the stamped platform_fee_amount, the frozen per-job percent, the
        // group-roster split and the net urgent bonus, so the projection
        // agrees with every other earnings surface.
        const net = helperTakeHomeDollars(row, feeFallbackPercent);
        const settled = isSettledForDisplay(row);
        if (!settled && !isGiveawayFixedPayJob(row)) feeCanComeOff = true;
        if (settled) projectedSettled += net;
        if (row.status === COMPLETED_STATUS) {
          if (settled) earnedSettled += net;
          earnedSoFar += net;
          // Completed jobs also count toward the projected total — the
          // forecast is "what you'll have by Sunday", and money already
          // earned is part of that.
          projectedTotal += net;
        } else {
          projectedTotal += net;
          inProgressCount += 1;
        }
      }

      return { projectedTotal, earnedSoFar, projectedSettled, earnedSettled, feeCanComeOff, inProgressCount, weekEnd: end };
    },
    enabled: enabled && !!helperId,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  });

  // Q753: the one-time setup fee still due from the viewer's first payout. It
  // comes off the week's money once (the earned part and the projection that
  // contains it), not per job, so it is applied here and not in the queryFn.
  const firstPayoutFee = useFirstPayoutFeeDollars();

  // FTU-0702: drawn with a projection only when every early return below lets it through.
  const shown = enabled && !isError && !isLoading && !!data && weekFigures(data, firstPayoutFee, earnedSoFarDollars).projectedTotal > 0;
  useEffect(() => {
    onShownChange?.(shown);
    return () => onShownChange?.(false);
  }, [shown, onShownChange]);

  if (!enabled) return null;

  // On a hard query error `data` stays undefined, which the condition below
  // would render as a PERMANENT skeleton (a stuck "loading forever" state).
  // Hide the card instead — matches HelperStreakBadge's degrade-silently
  // pattern for these secondary cosmetic cards; react-query still retries.
  if (isError) return null;

  if (isLoading || !data) {
    return (
      <div
        data-testid="earnings-forecast-skeleton"
        className="rounded-2xl liquid-glass p-card space-y-2"
      >
        <Skeleton className="h-3 w-32 rounded" />
        <Skeleton className="h-7 w-40 rounded" />
        <Skeleton className="h-3 w-56 rounded" />
      </div>
    );
  }

  const { inProgressCount } = data;
  // Q1272 (6): the fee comes off only the money still to be paid out. A job
  // already released (paid) never carries it, so a week whose earned part is
  // all settled no longer reads $2 low.
  const { projectedTotal, earnedSoFar } = weekFigures(data, firstPayoutFee, earnedSoFarDollars);

  // Nothing lined up and nothing earned this week: no card at all (Q1177). It
  // used to render a "No jobs lined up yet" card with its own Browse Jobs
  // button, which repeated the empty state the payouts list below already
  // states (owner, 2026-10-01: "messy and repeat itself a lot").
  if (projectedTotal <= 0) return null;

  // Populated state — show projection + caveat + progress comparison.
  const pct = projectedTotal > 0 ? Math.min(100, Math.round((earnedSoFar / projectedTotal) * 100)) : 0;

  return (
    <div className="rounded-2xl liquid-glass p-card">
      <div className="flex items-center gap-2.5 mb-3">
        <div
          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
          style={{ background: "hsl(var(--burnt-sienna) / 0.14)" }}
        >
          <Sparkles className="w-4 h-4" style={{ color: "hsl(var(--burnt-sienna))" }} />
        </div>
        <div className="min-w-0">
          {/* No small-caps eyebrow — matches the convention used elsewhere on
              this tab (see EarningsTab.tsx: "Owner removed the small-caps
              eyebrow"). "By Sunday" below already states what this card is;
              this line is a quiet caption, not a label. */}
          <p
            className="font-sans flex items-center gap-1.5 text-ds-11"
            style={{ color: "hsl(var(--olivewood) / 0.8)" }}
          >
            This week's projection
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="How this projection is calculated"
                  className="inline-flex items-center justify-center rounded-full hover:bg-secondary/60 transition-colors p-0.5 -m-0.5"
                >
                  <Info className="w-3 h-3 not-italic" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                aria-label="How this projection is calculated"
                className="w-72 text-ds-13 leading-relaxed font-sans not-italic"
              >
                <p className="font-semibold text-foreground mb-1">
                  How this is calculated
                </p>
                <p className="text-muted-foreground">
                  We sum what you take home on every job
                  you're accepted on or working through this week, plus
                  anything you've already completed since Monday. It assumes
                  every scheduled job actually completes — cancellations or
                  disputes will lower the real number.
                </p>
              </PopoverContent>
            </Popover>
          </p>
          <h3
            className="font-display font-bold leading-tight text-ds-17"
            style={{ color: "hsl(var(--ink-deep))" }}
          >
            By Sunday
          </h3>
        </div>
      </div>

      <p role="img"
        className="font-sans font-bold tabular-nums leading-none text-ds-28"
        style={{
          color: "hsl(var(--ink-deep))",
          letterSpacing: "-0.02em",
        }}
        aria-label={`Projected ${formatUsd(projectedTotal)} by Sunday`}
      >
        {formatUsd(projectedTotal)}
      </p>

      <p
        className="font-sans mt-1.5 text-ds-12"
        style={{ color: "hsl(var(--olivewood) / 0.8)" }}
      >
        {inProgressCount === 0
          ? "Estimate — assumes all scheduled jobs complete."
          : `Estimate — assumes all ${inProgressCount} scheduled ${inProgressCount === 1 ? "job" : "jobs"} complete.`}
      </p>

      {/* Subtle progress bar — earned vs. projected. Only render when
          there is some scheduled work ahead, otherwise the bar is full
          and meaningless. */}
      {inProgressCount > 0 && (
        <div className="mt-3 space-y-1">
          <div className="flex items-center justify-between text-ds-10">
            <span
              className="font-sans"
              style={{ color: "hsl(var(--olivewood) / 0.8)" }}
            >
              Earned so far · {earnedSoFarDollars === undefined ? formatUsd(earnedSoFar) : formatCents(Math.round(earnedSoFar * 100))}
            </span>
            <span
              className="font-sans tabular-nums"
              style={{ color: "hsl(var(--olivewood) / 0.8)" }}
            >
              {pct}%
            </span>
          </div>
          <div
            className="h-1.5 w-full rounded-full overflow-hidden"
            style={{ background: "hsl(var(--olivewood) / 0.12)" }}
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Earnings progress toward weekly projection"
          >
            <div
              className="h-full rounded-full transition-[width] duration-500"
              style={{
                width: `${pct}%`,
                background: "hsl(var(--burnt-sienna))",
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
