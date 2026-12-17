import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useInRouterContext, useNavigate } from "react-router-dom";
import { posterPaidDollars } from "@/lib/posterJobCost";
import { CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TabsContent } from "@/components/ui/tabs";
import { jobStatusColorClasses } from "@/lib/statusColors";
import { jobStatusLabel, jobPaymentStatusLabel } from "@/lib/statusLabels";
import { formatTimestamp } from "@/lib/format";
import { helperFeePercentOrLegacy } from "@/lib/legacyFeeFallback";
import { helperTakeHomeDollars } from "@/lib/helperEarnings";
import type { Profile } from "../adminUserHelpers";
import type { AdminProfileJob } from "../adminusers/useOpenProfile";

/** JOB-588: the only rows that carry an earned / spent amount: completed, paid out or paying out. */
const moneyMovedOn = (j: AdminProfileJob) => j.status === "completed" && ["released", "payout_pending"].includes(j.payment_status ?? "");

const ROW_CLASS = "block h-auto w-full text-left font-normal p-3 rounded-2xl bg-secondary/30 border border-border hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** JOB-588: each row opens the job in Admin > Jobs (Remove, Refund, Override live there). */
function AdminJobRowButton({ jobId, title, children }: { jobId: string; title: string; children: ReactNode }) {
  return useInRouterContext()
    ? <RoutedRow href={`/admin?view=jobs&job=${encodeURIComponent(jobId)}`} title={title}>{children}</RoutedRow>
    : <Button type="button" variant="ghost" size="wrap" className={ROW_CLASS} aria-label={`Open ${title} in Jobs`} onClick={() => window.location.assign(`/admin?view=jobs&job=${encodeURIComponent(jobId)}`)}>{children}</Button>;
}
function RoutedRow({ href, title, children }: { href: string; title: string; children: ReactNode }) {
  const navigate = useNavigate();
  return <Button type="button" variant="ghost" size="wrap" className={ROW_CLASS} aria-label={`Open ${title} in Jobs`} onClick={() => navigate(href)}>{children}</Button>;
}

interface JobsTabProps {
  viewProfile: Profile;
  profileJobs: AdminProfileJob[];
}

export function JobsTab({ viewProfile, profileJobs }: JobsTabProps) {
  // `jobsSort` is currently fixed to "recent" (no UI control yet) but kept as
  // state so a sort control can be wired up later without re-threading props.
  const [jobsRole, setJobsRole] = useState<"all" | "worked" | "posted">("all");
  const [jobsSort] = useState<"recent" | "earnings_desc" | "earnings_asc">("recent");

  const calcEarning = (j: AdminProfileJob) => {
    const isHelper = j.helper_id === viewProfile.user_id;
    const isCustomer = j.customer_id === viewProfile.user_id;
    if (isHelper) {
      // The helper's own Earnings screen and this tab share ONE formula
      // (helperEarnings.ts): roster split, the stamped fee on a released row,
      // and the net urgent bonus (Q765). The fallback percent is the row's own
      // stamped rate (legacy 10% only when unstamped); `??`-semantics keep a
      // stamped 0% comped job at 0%.
      return helperTakeHomeDollars(j, helperFeePercentOrLegacy(j.helper_fee_percent));
    }
    if (isCustomer) {
      // What the poster was charged: the ONE function (posterJobCost) the
      // Users list's "charged" chip reads too, so the two never disagree
      // (it counts the urgent bonus and the setup fee this sum left out).
      return posterPaidDollars(j);
    }
    return 0;
  };

  const filtered = profileJobs.filter((j) => {
    if (jobsRole === "worked") return j.helper_id === viewProfile.user_id;
    if (jobsRole === "posted") return j.customer_id === viewProfile.user_id;
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (jobsSort === "earnings_desc") return calcEarning(b) - calcEarning(a);
    if (jobsSort === "earnings_asc") return calcEarning(a) - calcEarning(b);
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  // JOB-588: earned counts only jobs whose pay went out or is going out (a refunded completed job paid nothing).
  const workedCompleted = profileJobs.filter((j) => j.helper_id === viewProfile.user_id && moneyMovedOn(j));
  // Spent counts only charges that stand on a card (the Users list's "charged" rule): completed,
  // card-captured (a PaymentIntent), not refunded; a job without a PaymentIntent charged no card.
  const postedCompleted = profileJobs.filter((j) => j.customer_id === viewProfile.user_id && j.status === "completed"
    && !!j.stripe_payment_intent_id && ["released", "payout_pending"].includes(j.payment_status ?? ""));
  const totalEarned = workedCompleted.reduce((s, j) => s + calcEarning(j), 0);
  const totalSpent = postedCompleted.reduce((s, j) => s + calcEarning(j), 0);

  const hasStripe = !!viewProfile.stripe_account_id;

  return (
    <TabsContent value="jobs" className="space-y-4 mt-4 flex-1 min-h-0 overflow-y-auto pr-1">
      {/* Stripe payout connection status */}
      <div className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-ds-11 font-medium ${
        hasStripe
          ? "bg-primary/5 border-primary/20 text-primary"
          : "bg-muted/50 border-border text-muted-foreground"
      }`}>
        {hasStripe ? (
          <CheckCircle2 className="w-3.5 h-3.5" />
        ) : (
          <XCircle className="w-3.5 h-3.5" />
        )}
        {hasStripe ? "Stripe payout connected" : "Stripe payout not connected"}
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-ds-md bg-secondary/30 border border-border p-3">
          <p className="text-ds-10 uppercase tracking-wider text-muted-foreground font-medium mb-0.5">Earned (Worked)</p>
          <p className="text-ds-17 font-semibold text-foreground">${totalEarned.toFixed(2)}</p>
          <p className="text-muted-foreground text-ds-11">{workedCompleted.length} completed</p>
        </div>
        <div className="rounded-ds-md bg-secondary/30 border border-border p-3">
          <p className="text-ds-10 uppercase tracking-wider text-muted-foreground font-medium mb-0.5">Spent (Posted)</p>
          <p className="text-ds-17 font-semibold text-foreground">${totalSpent.toFixed(2)}</p>
          <p className="text-muted-foreground text-ds-11">{postedCompleted.length} completed</p>
        </div>
      </div>

      {/* Filters */}
      <div className="w-full">
        <Select value={jobsRole} onValueChange={(v) => setJobsRole(v as typeof jobsRole)}>
          <SelectTrigger aria-label="Job role filter" className="h-9 text-ds-11 w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Jobs</SelectItem>
            <SelectItem value="worked">Worked (Helpr)</SelectItem>
            <SelectItem value="posted">Posted (Poster)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* List */}
      {sorted.length === 0 ? (
        <p className="text-ds-11 text-muted-foreground">No jobs found.</p>
      ) : (
        <div className="space-y-2">
          {sorted.map((j) => {
            const isHelper = j.helper_id === viewProfile.user_id;
            const earning = calcEarning(j);
            const dateRef = j.poster_completed_at || j.helper_completed_at || j.created_at;
            // JOB-588: a signed amount only where money really moved (completed and paid out or paying out); a
            // cancelled or refunded job showed "+$90.00" earned. Its payment label beside the date says what happened.
            const moneyMoved = moneyMovedOn(j);
            return (
              <AdminJobRowButton key={j.id} jobId={j.id} title={j.title}>
                <div className="flex items-start justify-between gap-2 mb-1">
                  <p className="text-ds-13 font-medium text-foreground line-clamp-1">{j.title}</p>
                  <span className={`text-ds-10 px-2 py-0.5 rounded-full font-medium flex-shrink-0 ${jobStatusColorClasses(j.status)}`}>{jobStatusLabel(j.status)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-ds-11 text-muted-foreground">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className="text-ds-10 h-5">{isHelper ? "Worked" : "Posted"}</Badge>
                    {j.parish && <span>{j.parish}</span>}
                    <span>·</span>
                    <span>{formatTimestamp(dateRef)}</span>
                    {j.payment_status && (
                      <>
                        <span>·</span>
                        <span>{jobPaymentStatusLabel(j.status, j.payment_status)}</span>
                      </>
                    )}
                  </div>
                  {moneyMoved && (
                    <span className="text-ds-13 font-semibold text-foreground">
                      {isHelper ? "+" : "-"}${earning.toFixed(2)}
                    </span>
                  )}
                </div>
              </AdminJobRowButton>
            );
          })}
        </div>
      )}
    </TabsContent>
  );
}
