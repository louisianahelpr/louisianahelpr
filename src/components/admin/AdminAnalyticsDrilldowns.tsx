import { lazy, Suspense, useState } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Inbox, Loader2, MapPin } from "lucide-react";
import { HelprSpinner } from "@/components/ui/HelprSpinner";
import { Badge } from "@/components/ui/badge";
import { cn, formatName } from "@/lib/utils";
import type { DrillDown, DrillProfile } from "./adminAnalytics/types";
import type { ReadableJobRow } from "@/lib/jobColumns";
import { jobStatusColorClasses } from "@/lib/statusColors";
import { jobStatusLabel, paymentStatusLabel } from "@/lib/statusLabels";
import { tierDisplayName } from "@/lib/subscriptionTiers";
// formatPriceExact for the payout column: it is budget minus fee to the cent,
// and an admin reconciling against Stripe needs the real figure, not a rounded one.
import { formatCategory, formatPrice, formatPriceExact, formatShortDate } from "@/lib/format";
import { jobDayLabel } from "@/lib/jobDateWindow";
import { floorPayoutDollars } from "@/lib/helperEarnings";
import { PIE_COLORS } from "./adminAnalyticsConstants";
import { toneTextClasses } from "@/components/admin/tones";
import { PAYMENT_TONE } from "@/components/admin/adminJobs/types";
import { EmptyState } from "@/components/ui/EmptyState";
import { NESTED_EMPTY_SURFACE } from "@/components/admin/adminEmptyState";

/**
 * Zero-row state for a drill-down list.
 *
 * Every one of the five drill-downs below is a filter strip over a list, and
 * none of them had a zero-row branch: choosing a filter that matched nothing
 * left the chips (and, on Payouts, a $0.00 total) floating over an empty
 * bordered container with no explanation — the "renders a box with nothing in
 * it" defect this codebase has shipped twice before. One shared component so
 * all five read identically.
 */
const DrillDownEmpty = ({ title, body }: { title: string; body: string }) => (
  <EmptyState surfaceStyle={NESTED_EMPTY_SURFACE} variant="inline" icon={Inbox} title={title} body={body} />
);

type Profile = DrillProfile;
// jobs.offered_to_helper_id is not client-selectable (20260915045110).
type Job = ReadableJobRow;

/**
 * Drill-down detail views for the admin analytics dashboard — the
 * full-list screens opened from a metric tile (all users, subscribers,
 * categories, payout tracking, all jobs).
 *
 * Extracted verbatim from AdminAnalytics.tsx. Categories is the only
 * drill-down with a chart, so the lazy CategoriesBarChart and its
 * loading spinner live here with it.
 */
const CategoriesBarChart = lazy(() =>
  import("./AdminAnalyticsCharts").then((m) => ({ default: m.CategoriesBarChart })),
);

const ChartFallback = () => (
  <div className="flex h-full w-full items-center justify-center">
    <HelprSpinner size={20} />
  </div>
);

// ─── Drill-down: Users ───
const UsersDrillDown = ({ users, roleByUser }: { users: Profile[]; roleByUser: Map<string, string> }) => {
  // No approval-status filter (Q205c): there is no approval review (Q193), so
  // "pending" / "denied" tabs named states that no longer route anyone.
  // Email verification is the only entry gate (Q205b: this badge showed
  // approval_status, which no longer means anything).
  const verifiedColor = (verified: boolean) =>
    verified ? "bg-primary/10 text-primary" : "bg-accent/20 text-[hsl(var(--accent-ink))]";

  return (
    <div className="space-y-3">
      {users.length === 0 ? (
        <DrillDownEmpty title="No users yet" body="Accounts appear here once someone signs up." />
      ) : (
      <div className="space-y-2 max-h-[60vh] overflow-y-auto">
        {users.map(u => (
          <div key={u.id} className="rounded-ds-md liquid-glass p-card">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-foreground text-ds-13">{formatName(u.full_name, "—")}</p>
                <div className="flex flex-wrap gap-2 text-ds-11 text-muted-foreground mt-0.5">
                  {u.email && <span>{u.email}</span>}
                  {u.location && <span className="flex items-center gap-0.5"><MapPin className="w-3 h-3" />{u.location}</span>}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {u.subscription_tier && (
                  <Badge className="text-ds-10 bg-primary/10 text-primary">{tierDisplayName(u.subscription_tier)}</Badge>
                )}
                <Badge className={`text-ds-11 ${verifiedColor(u.email_verified)}`}>{u.email_verified ? "Email verified" : "Unverified"}</Badge>
              </div>
            </div>
            <p className="text-ds-10 text-muted-foreground mt-2">Joined {formatShortDate(u.created_at)} · {roleByUser.get(u.user_id) ?? "—"}</p>
          </div>
        ))}
      </div>
      )}
    </div>
  );
};

// ─── Drill-down: Categories ───
const CategoriesDrillDown = ({ data }: { data: { name: string; count: number; revenue: number }[] }) => (
  <div className="space-y-3">
    <div className="h-[250px]">
      <Suspense fallback={<ChartFallback />}>
        <CategoriesBarChart data={data} />
      </Suspense>
    </div>
    {data.length === 0 ? (
      <DrillDownEmpty title="No categories yet" body="No completed job has been filed under a category in this window." />
    ) : (
    <div className="space-y-2">
      {data.map((cat, i) => (
        <div key={cat.name} className="rounded-ds-md liquid-glass p-card flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
            <span className="text-ds-13 font-medium text-foreground capitalize">{cat.name}</span>
          </div>
          <div className="flex items-center gap-4 text-ds-13">
            <span className="text-muted-foreground">{cat.count} job{cat.count === 1 ? "" : "s"}</span>
            <span className="font-semibold text-foreground">${formatPrice(cat.revenue)} revenue</span>
          </div>
        </div>
      ))}
    </div>
    )}
  </div>
);

// ─── Drill-down: Payouts ───
const PayoutsDrillDown = ({ jobs }: { jobs: Job[] }) => {
  const [filter, setFilter] = useState<string>("all");
  const statuses = ["all", "escrow", "payout_pending", "released", "refunded"];
  const filtered = filter === "all" ? jobs : jobs.filter(j => j.payment_status === filter);

  // Imported, not re-declared. This local copy and the one in
  // adminJobs/types.ts were the two disagreeing payment-status colour maps —
  // see the note on PAYMENT_TONE for which reading won and why.
  const statusDot = (status: string) =>
    cn("bg-current", toneTextClasses[PAYMENT_TONE[status] ?? "neutral"]);

  return (
    <div className="space-y-3">
      <SegmentedControl
        ariaLabel="Filter by payment status"
        layout="wrap"
        options={statuses.map(s => ({
          value: s,
          label: s === "all" ? `All (${jobs.length})` : `${paymentStatusLabel(s)} (${jobs.filter(j => j.payment_status === s).length})`,
        }))}
        value={filter}
        onChange={setFilter}
        haptic={false}
      />

      <div className="rounded-ds-md liquid-glass p-card flex items-center justify-between">
        <span className="text-ds-11 text-muted-foreground">Total for filter ({filtered.length} job{filtered.length === 1 ? "" : "s"})</span>
        <span className="text-ds-17 font-bold text-foreground">
          ${formatPrice(filtered.reduce((s, j) => s + (j.budget || 0), 0))}
        </span>
      </div>

      {filtered.length === 0 ? (
        <DrillDownEmpty title="No jobs at this payment status" body="Nothing matches this filter — switch back to All. The total above is for the whole selection." />
      ) : (
      <div className="space-y-2 max-h-[60vh] overflow-y-auto">
        {filtered.map(j => (
          <div key={j.id} className="rounded-ds-md liquid-glass p-card">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-foreground text-ds-13 truncate">{j.title}</p>
                <p className="text-ds-11 text-muted-foreground mt-0.5">{j.location} · {jobDayLabel(j)}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className={cn("w-2 h-2 rounded-full", statusDot(j.payment_status || ""))} />
                <span className="text-ds-11 text-muted-foreground">{paymentStatusLabel(j.payment_status)}</span>
              </div>
            </div>
            <div className="flex gap-4 mt-2 text-ds-11 text-muted-foreground">
              <span>Budget: ${formatPrice(j.budget)}</span>
              <span>Fee: ${formatPrice(j.platform_fee_amount || 0)}</span>
              <span>Payout: ${formatPriceExact(floorPayoutDollars(j.budget - (j.platform_fee_amount || 0)))}</span>
              {j.payout_scheduled_at && <span>Scheduled: {new Date(j.payout_scheduled_at).toLocaleString("en-US")}</span>}
            </div>
          </div>
        ))}
      </div>
      )}
    </div>
  );
};

// ─── Drill-down: Jobs (existing, cleaned up) ───
const JobsDrillDown = ({ jobs, showFinancials, showFees }: { jobs: Job[]; showFinancials: boolean; showFees: boolean }) => {
  const [filter, setFilter] = useState<string>("all");
  const statusOptions = ["all", "open", "accepted", "in_progress", "completed", "cancelled"];
  const filtered = filter === "all" ? jobs : jobs.filter(j => j.status === filter);
  const total = filtered.reduce((s, j) => s + (showFees ? (j.platform_fee_amount || 0) : j.budget), 0);

  // Job-status pill colors are unified via the canonical
  // `jobStatusColorClasses` map in `@/lib/statusColors` so this admin
  // drilldown reads the same as every other status chip in the app.

  return (
    <div className="space-y-3">
      <SegmentedControl
        ariaLabel="Filter by job status"
        layout="wrap"
        options={statusOptions.map(s => ({
          value: s,
          label: s === "all" ? `All (${jobs.length})` : `${jobStatusLabel(s)} (${jobs.filter(j => j.status === s).length})`,
        }))}
        value={filter}
        onChange={setFilter}
        haptic={false}
      />

      {showFinancials && (
        <div className="rounded-ds-md liquid-glass p-card flex items-center justify-between">
          <span className="text-ds-11 text-muted-foreground">{showFees ? "Total Fees" : "Total Revenue"} ({filtered.length} job{filtered.length === 1 ? "" : "s"})</span>
          <span className="text-ds-17 font-bold text-foreground">${total.toFixed(2)}</span>
        </div>
      )}

      {filtered.length === 0 ? (
        <DrillDownEmpty title="No jobs at this status" body="Nothing matches this filter — switch back to All." />
      ) : (
      <div className="space-y-2 max-h-[60vh] overflow-y-auto">
        {filtered.map(j => (
          <div key={j.id} className="rounded-ds-md liquid-glass p-card">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-foreground text-ds-13 truncate">{j.title}</p>
                <div className="flex flex-wrap gap-2 text-ds-11 text-muted-foreground mt-0.5">
                  <span className="flex items-center gap-0.5"><MapPin className="w-3 h-3" />{j.location}</span>
                  <span>{j.category ? formatCategory(j.category) : ""}</span>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <Badge className={`text-ds-11 ${jobStatusColorClasses(j.status)}`}>{jobStatusLabel(j.status)}</Badge>
                <span className="text-ds-13 font-semibold text-foreground">${j.budget}</span>
              </div>
            </div>
            {showFinancials && (
              <div className="flex gap-4 mt-2 text-ds-11 text-muted-foreground">
                <span>Budget: ${j.budget}</span>
                <span>Fee: ${j.platform_fee_amount || 0}</span>
                <span>Payout: ${formatPriceExact(floorPayoutDollars(j.budget - (j.platform_fee_amount || 0)))}</span>
              </div>
            )}
          </div>
        ))}
      </div>
      )}
    </div>
  );
};

// ─── Drill-down page ───
/** The page a metric tile opens: a breadcrumb back to Analytics, then the
 *  chosen list. Moved out of AdminAnalytics.tsx unchanged (component-size
 *  ratchet, Q806); AdminAnalytics still owns the drill-down state and reads. */
export const DrillDownView = ({
  drillDown,
  onBack,
  loading,
  users,
  jobs,
  roleByUser,
  categoryData,
}: {
  drillDown: Exclude<DrillDown, null>;
  onBack: () => void;
  loading: boolean;
  users: Profile[];
  jobs: Job[];
  roleByUser: Map<string, string>;
  categoryData: { name: string; count: number; revenue: number }[];
}) => (
  <div className="space-y-4">
    <div className="flex items-center gap-1.5 text-ds-13">
      <InlineTextButton
        onClick={onBack}
        className="text-muted-foreground hover:text-foreground transition-colors"
      >
        Analytics
      </InlineTextButton>
      <span className="text-muted-foreground">/</span>
      <span className="font-display font-bold text-foreground">
        {drillDown === "users" ? "All Users" :
         drillDown === "jobs" ? "All Jobs" :
         drillDown === "revenue" ? "Revenue Breakdown" :
         drillDown === "fees" ? "Platform Fee Breakdown" :
         drillDown === "payouts" ? "Payout Tracking" :
         drillDown === "categories" ? "Category Breakdown" : ""}
      </span>
    </div>

    {loading ? (
      <div className="flex items-center gap-2 text-ds-11 text-muted-foreground py-8 justify-center">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading…
      </div>
    ) : drillDown === "users" ? (
      <UsersDrillDown users={users} roleByUser={roleByUser} />
    ) : drillDown === "categories" ? (
      <CategoriesDrillDown data={categoryData} />
    ) : drillDown === "payouts" ? (
      <PayoutsDrillDown jobs={jobs} />
    ) : (
      <JobsDrillDown jobs={jobs} showFinancials={drillDown === "revenue" || drillDown === "fees"} showFees={drillDown === "fees"} />
    )}
  </div>
);
