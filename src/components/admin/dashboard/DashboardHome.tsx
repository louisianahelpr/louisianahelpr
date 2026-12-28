import {
  Users, Briefcase, DollarSign, ShieldAlert, AlertTriangle,
  CheckCircle2, TrendingUp, X,
} from "lucide-react";
import { type DashboardStats, type DateRange } from "./types";
import { HOME_STANDING_LINE, type HomeStanding } from "./homeStanding";
import { cn } from "@/lib/utils";
import { KpiCard, computeTrend } from "./KpiCard";
import { PriorityAlert } from "./PriorityAlert";
import { TaxReserveCard } from "./TaxReserveCard";
import { DateRangeBar } from "./DateRangeBar";
import { AdminViewShell, AdminCard } from "@/components/admin/AdminViewShell";
import type { ReactNode } from "react";

interface DashboardHomeProps {
  stats: DashboardStats;
  statsLoading: boolean;
  onNavigate: (v: string) => void;
  dateRange: DateRange;
  setDateRange: (r: DateRange) => void;
  customDays: number;
  setCustomDays: (n: number) => void;
  rangeLabel: string;
  prevLabel: string;
  // True when one or more of the parallel stats/badge-count queries failed.
  // The other, successful numbers still render — this just flags that the
  // picture may be incomplete, instead of silently showing misleading zeros.
  dataError?: boolean;
  /** The greeting's line: homeStanding, from every queue and the alert ledger. */
  standing: HomeStanding;
  /** Problems that touched members or money in the last 7 days (ownerAlerts.ts); undefined while loading or unreadable. */
  seriousAlerts: number | undefined;
  /**
   * True while the reads that decide the Priority Alerts card (stats, the queue counts, the serious-alert count) are
   * still out. The card then holds one row's space, so the KPI grid below it is not pushed down when they land (Q2706
   * Admin CLS 0.209, Builder 3 11-05: the card arriving moved the grid 148 px at 375).
   */
  alertsPending?: boolean;
  /** What needs attention, named (attentionLine); shown in place of the generic line when standing is "attention". */
  attention?: string | null;
  /** FTU-1677: open Stuck jobs (held escrow) and Ban review cases, shown as Priority Alerts beside disputes. */
  stuckJobs?: number;
  banReviews?: number;
  payoutsOnHold?: number;
  idReviews?: number;
  /** Cards that read their own data, shown last (Admin.tsx passes the App sign-ins card, owner 2026-11-20). */
  children?: ReactNode;
}

export const DashboardHome = ({
  stats, statsLoading, onNavigate,
  dateRange, setDateRange, customDays, setCustomDays,
  rangeLabel, prevLabel, dataError, standing, seriousAlerts, alertsPending = false, attention = null, stuckJobs = 0, banReviews = 0, payoutsOnHold = 0, idReviews = 0, children,
}: DashboardHomeProps) => {
  // Design audit r2 #47: "There are items needing attention today." named nothing; the line names what is waiting.
  const standingLine = standing === "attention" && attention ? attention : HOME_STANDING_LINE[standing];
  const v = (val: number | string) => statsLoading ? "—" : val;
  const healthAlerts = seriousAlerts ?? 0;
  const alertCount = [stats.disputedJobs, stats.openReports, stats.supportTickets, healthAlerts, stuckJobs, payoutsOnHold, idReviews, banReviews].filter((n) => n > 0).length;
  const hasAlerts = alertCount > 0;
  // A SUM OF NULLS IS NOT ZERO PROFIT.
  // `totalFees` adds up `jobs.platform_fee_amount + customer_fee_amount` across
  // captured jobs, and both columns are nullable — `Number(null || 0)` folds an
  // unwritten fee into the total as a zero. So a platform that has collected
  // real money and recorded no fee on any of it renders "$0.00 Platform Profit"
  // beside "$3295.00 Payments Collected", which is what prod showed on
  // 2026-08-24 (all 23 captured jobs carry platform_fee_amount = NULL).
  //
  // Collected money with exactly zero recorded fee is not a business outcome,
  // it is a missing write — so this tile says "unknown" instead of inventing a
  // zero an operator might reconcile against. The same flag mutes the tax
  // reserve, which is a percentage OF this number and inherits its falsehood.
  const feesUnknown = !statsLoading && stats.totalRevenue > 0 && stats.totalFees === 0;
  const feesUnknownHint =
    "Money was collected but no platform fee is recorded on any captured job — jobs.platform_fee_amount was never written. This is a data gap, not $0 of profit.";
  const revenueTrend = computeTrend(stats.revenueInRange, stats.revenuePrev);
  const newUsersTrend = computeTrend(stats.newUsersInRange, stats.newUsersPrev);
  const completedTrend = computeTrend(stats.completedJobsInRange, stats.completedJobsPrev);
  const compareCopy = `vs ${prevLabel}`;

  return (
    <AdminViewShell className="w-full">
      {/* Date range selector — top of the dashboard. Drives every
          range-sensitive tile (revenue, new users, completed jobs) and
          the sparklines under each. */}
      {/* Greeting — editorial 3-line header on its own glass plate.
          Matches the dashboard / activity / messages top-box pattern. */}
      <div
        className="liquid-glass relative overflow-hidden px-5 py-4 sm:px-6 sm:py-5"
        style={{
          backgroundImage:
            // Design audit r2 #47: the burnt-sienna corner glow read pink and off-palette; only the sage wash stays.
            "radial-gradient(60% 80% at 0% 100%, hsl(165 18% 78% / 0.18) 0%, transparent 60%)",
          boxShadow:
            "inset 0 1px 1px 0 rgba(255, 255, 255, 0.4), " +
            "inset 0 -1px 1px 0 rgba(0, 0, 0, 0.04), " +
            "0 1px 2px hsl(var(--olivewood) / 0.05), " +
            "0 8px 18px -6px hsl(var(--olivewood) / 0.1), " +
            "0 18px 32px -10px hsl(var(--olivewood) / 0.12)",
        }}
      >
        {/* Range picker sits BESIDE the greeting (owner: "move to right of
            welcome"). It was a floating segmented control above the card,
            attached to nothing — while the numbers it actually governs are all
            below. Inside the plate it reads as a control ON this dashboard
            rather than a stray bar between the nav and the content, and it
            reclaims the row it used to occupy on its own.

            BESIDE only from `sm` up. At 375 the four pills claimed ~200 of 343
            available points and squeezed "Welcome back" into a two-line stack
            with its subtitle broken across four, which is the exact cramp
            AdminCard's stacked header exists to prevent — so this now follows
            AdminCard's rule: column on a phone, row with the action on the
            right from `sm`. `sm:items-start` so the picker aligns to the
            heading's cap-height, not to the centre of a two-line greeting. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <h1
              // font-display, like every other h1 in the product — admin no
              // longer sets its own heading face (see AdminSectionHeader).
              className="font-display font-bold leading-tight text-headline-hero"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}
            >
              Welcome back
            </h1>
            <p className="font-sans mt-0.5 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {standingLine}
            </p>
          </div>
          <div className="shrink-0">
            <DateRangeBar
              dateRange={dateRange}
              setDateRange={setDateRange}
              customDays={customDays}
              setCustomDays={setCustomDays}
            />
          </div>
        </div>
      </div>

      {dataError && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-ds-11 text-[hsl(var(--destructive-ink))]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Some stats may be outdated — a data request failed. Refresh to retry.</span>
        </div>
      )}

      {/* Priority alerts sit FIRST, under the greeting and above the KPI
          tiles (owner, 2026-10-08: "alerts should be under welcome back ... i
          should see that first"). No subtitle: "Queues with something waiting on you"
          was a paraphrase of "Priority alerts", and each row below already names
          its own queue and count — three tellings of one fact. */}
      {/* The card is ALWAYS drawn (Admin CLS, Builder 3 11-05, lead rule: same as the Money tiles). While the counts are
          out it holds one PriorityAlert row's box; with nothing open it says so in that same box. A card that arrived
          late pushed the KPI grid 148 px at 375, and one that left would pull everything up. */}
      <AdminCard
        title={<span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-accent" /> Priority alerts</span>}
      >
        {/* Column count follows the ALERT count. A fixed 2-up grid meant one
              open alert sat in the left half of a 1128px card with the right
              half blank — a dead band on the one card an admin is meant to act
              on first. `[grid-template-columns:repeat(auto-fit,minmax(...))]`
              would over-stretch a lone row, so the count drives it directly. */}
        {!hasAlerts ? (
          <div
            data-testid={alertsPending ? "priority-alerts-reserved" : "priority-alerts-none"}
            className="flex items-center gap-2.5 rounded-ds-md border border-border/40 p-2.5 sm:p-3.5"
          >
            <span aria-hidden className={cn("w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-ds-sm flex items-center justify-center", alertsPending ? "bg-muted/40 animate-pulse" : "bg-primary/10 text-primary")}>
              {!alertsPending && <CheckCircle2 className="w-4 h-4" />}
            </span>
            {!alertsPending && <span className="text-ds-11 sm:text-ds-13 font-semibold text-muted-foreground leading-tight">No priority alerts right now</span>}
          </div>
        ) : (
          <div className={cn("grid gap-2.5 sm:gap-3", alertCount > 1 && "sm:grid-cols-2")}>
            {stats.disputedJobs > 0 && (
              <PriorityAlert label="Open disputes" count={stats.disputedJobs} color="destructive" onClick={() => onNavigate("disputes")} />
            )}
            {stuckJobs > 0 && (
              <PriorityAlert label="Stuck jobs, money held" count={stuckJobs} color="destructive" onClick={() => onNavigate("stalled")} />
            )}
            {payoutsOnHold > 0 && (
              <PriorityAlert label="Payouts on hold" count={payoutsOnHold} color="destructive" onClick={() => onNavigate("payouts")} />
            )}
            {idReviews > 0 && (
              <PriorityAlert label="ID reviews waiting" count={idReviews} color="accent" onClick={() => onNavigate("idvreview")} />
            )}
            {banReviews > 0 && (
              <PriorityAlert label="Ban reviews" count={banReviews} color="destructive" onClick={() => onNavigate("banreview")} />
            )}
            {stats.openReports > 0 && (
              <PriorityAlert label="Open reports" count={stats.openReports} color="destructive" onClick={() => onNavigate("reports")} />
            )}
            {stats.supportTickets > 0 && (
              <PriorityAlert label="Support tickets" count={stats.supportTickets} color="accent" onClick={() => onNavigate("support")} />
            )}
            {healthAlerts > 0 && (
              <PriorityAlert label={healthAlerts === 1 ? "App problem to look at" : "App problems to look at"} count={healthAlerts} color="destructive" onClick={() => onNavigate("health")} />
            )}
          </div>
        )}
      </AdminCard>

      {/* KPI Summary cards. Tiles in a row are the SAME HEIGHT (owner,
          2026-09-12: siblings match). `items-start` let each tile take its own
          content height, which left rows ragged: New Users 151px beside Active
          Jobs 137px, Revenue beside a much shorter Pending Disputes. The grid
          stretches again; KpiCard is a flex column that pins its sparkline lane
          to the bottom edge, so the extra height sits under the content as
          card padding, not between the number and its label. */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">

        <KpiCard
          label={`New Users (${rangeLabel})`}
          value={v(stats.newUsersInRange.toLocaleString())}
          icon={Users}
          accent="accent"
          trend={newUsersTrend}
          compareLabel={compareCopy}
          sparkline={stats.newUsersSeries}
          pending={statsLoading}
          onClick={() => onNavigate("people")}
        />
        <KpiCard
          label="Active Jobs"
          value={v(stats.activeJobs.toLocaleString())}
          icon={Briefcase}
          accent="primary"
          sparkline={stats.activeJobsSeries}
          pending={statsLoading}
          onClick={() => onNavigate("jobs")}
        />
        <KpiCard
          label={`Fees (${rangeLabel})`}
          // Cents, like every other revenue figure in this grid. This tile was
          // toFixed(0) while "Captured Revenue (all-time)" directly below it was
          // toFixed(2), so one screen showed "$0" and "$1255.00" side by side.
          //
          // Resolved toward cents rather than whole dollars because these are
          // RECONCILIATION figures — an admin ties them back to Stripe, where a
          // rounded total will not match. The round-to-the-dollar rule applies
          // to user-facing cards, not to this grid. (TaxReserveCard keeps whole
          // dollars on purpose: it is an explicit estimate, not a ledger.)
          value={v(`$${stats.revenueInRange.toFixed(2)}`)}
          icon={DollarSign}
          trend={revenueTrend}
          compareLabel={compareCopy}
          sparkline={stats.revenueSeries}
          pending={statsLoading}
          accent="accent"
          onClick={() => onNavigate("analytics")}
        />
        <KpiCard
          label="Open disputes"
          value={v(stats.disputedJobs.toLocaleString())}
          icon={ShieldAlert}
          accent="destructive"
          onClick={() => onNavigate("disputes")}
        />
      </div>


      {/* Financial Health — full width */}
      {/* Likewise no subtitle — the tiles inside carry "(all-time)" in their own
          labels, so a header line saying "All-time totals" said it twice. */}
      <AdminCard title="Financial health">
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          {/* Same figure, same name as Analytics — it was "Captured Revenue
              (all-time)" here and "Collected Revenue" there. And it is gross
              volume, not revenue: budget + poster fee, most of it owed out. */}
          <KpiCard label="Payments Collected (all-time)" value={v(`$${stats.totalRevenue.toFixed(2)}`)} icon={DollarSign} accent="primary" onClick={() => onNavigate("analytics")} />
          <KpiCard
            // ADM-09: the fees, before Stripe's card cost comes out. It is not profit.
            label={feesUnknown ? "Fees Collected (not recorded)" : "Fees Collected (before card costs)"}
            value={feesUnknown ? "—" : v(`$${stats.totalFees.toFixed(2)}`)}
            hint={feesUnknown ? feesUnknownHint : undefined}
            icon={TrendingUp}
            accent="primary"
            onClick={() => onNavigate("analytics")}
          />
          {/* Two to a row: without the Late Cancel tile this is the third of three and sat alone
              beside an empty cell (audit 2026-10-28 P5-12, 1440), so it takes the whole row then. */}
          <div className={stats.lateCancellationRevenue > 0 ? undefined : "col-span-2"} data-testid="financial-health-completed">
            <KpiCard
              label={`Completed Jobs (${rangeLabel})`}
              value={v(stats.completedJobsInRange)}
              icon={CheckCircle2}
              accent="primary"
              trend={completedTrend}
              compareLabel={compareCopy}
              sparkline={stats.completedJobsSeries}
              pending={statsLoading}
              onClick={() => onNavigate("analytics")}
            />
          </div>
          {stats.lateCancellationRevenue > 0 && (
            <KpiCard label="Late Cancel Revenue" value={v(`$${stats.lateCancellationRevenue.toFixed(2)}`)} icon={X} accent="destructive" onClick={() => onNavigate("analytics")} />
          )}
        </div>
      </AdminCard>

      {/* Tax obligations — running reserve estimate so the platform-fee
          income tax never lands as an April surprise. */}
      <TaxReserveCard
        totalFees={stats.totalFees}
        feesThisQuarter={stats.feesThisQuarter}
        statsLoading={statsLoading}
        feesUnknown={feesUnknown}
      />
      {children}
    </AdminViewShell>
  );
};
