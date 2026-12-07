/**
 * FIX QUEUE 1203 Q3-33: the hired Helpr's job page carries what the Working card has (FTU-0514), and the page says
 * the pay waits on payout setup (FTU-1738).
 *
 * useHelprPageMore: "Directions" (the street in Maps), "Running late" (on the day, before arrival: ConfirmedSection's
 * canSayLate, the same RunningLateSheet) and "Report a problem" (from On my way on, never on a disputed or approved
 * job: ActiveJobSection's showReport, the same DisputeDialog), all in the page's More options. Cancel job and Ask for
 * a new date or time are useHelprPageExits'.
 *
 * HelprPayoutHeldNotice: the Working card's own "Next: finish payout setup · your $35 is held until then" with its
 * outlined Set up payouts (PayoutSetupJobNotice), while the job's money is held (escrow) and the Helpr's payout
 * account is not ready (the notice itself draws nothing once it is). After approval HelprMoneyNotes says it
 * (JOB-286), so it is not said twice.
 */
import { lazy, Suspense, useState, type ReactNode } from "react";
import { PayoutSetupJobNotice } from "@/components/payouts/PayoutSetupJobNotice";
import { formatPriceFloor } from "@/lib/format";
import { mapsSearchUrl } from "@/lib/mapsLink";
import { todayLocalISO } from "@/lib/dateUtils";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import { useHelprMoney } from "./JobPageParts";
import type { RowAction } from "./JobPageActionRow";
import type { JobPageRow } from "./useJobPage";

const RunningLateSheet = lazy(() => import("@/components/job-card/RunningLateSheet").then((m) => ({ default: m.RunningLateSheet })));
const DisputeDialog = lazy(() => import("@/components/DisputeDialog").then((m) => ({ default: m.DisputeDialog })));

/** A booked or under-way job: the states the Working card shows these controls in. */
const LIVE: ReadonlySet<string> = new Set(["accepted", "in_progress"]);

export function useHelprPageMore({ job, userId, hired, posterName, onChanged }: {
  job: JobPageRow | undefined;
  userId: string;
  /** The hired Helpr's page (a crew member's controls are on the crew card). */
  hired: boolean;
  posterName: string;
  onChanged: () => void;
}): { actions: RowAction[]; dialogs: ReactNode } {
  const { t } = useLanguage();
  const [lateOpen, setLateOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  if (!job || !hired || job.is_group_job || job.helper_id !== userId || !LIVE.has(job.status ?? "")) return { actions: [], dialogs: null };
  const actions: RowAction[] = [];
  const where = job.location;
  if (where) {
    actions.push({ key: "directions", label: t("jw.page.directions"), go: () => { window.open(mapsSearchUrl(where), "_blank", "noopener"); }, inMenu: true });
  }
  const posterId = job.customer_id;
  const canSayLate = !!posterId && job.date_needed?.slice(0, 10) === todayLocalISO() && !job.helper_arrived_at;
  if (canSayLate) actions.push({ key: "running-late", label: t("jw.page.runningLate"), go: () => setLateOpen(true), inMenu: true });
  const canReport = !!job.helper_on_the_way_at && !job.has_active_dispute && !job.poster_completed_at;
  if (canReport) actions.push({ key: "report-problem", label: t("jw.page.reportProblem"), go: () => setReportOpen(true), danger: true, inMenu: true });
  const dialogs = (lateOpen && posterId) || reportOpen ? (
    <Suspense fallback={null}>
      {lateOpen && posterId && (
        <RunningLateSheet open onOpenChange={setLateOpen} jobId={job.id} posterId={posterId} posterName={posterName} userId={userId} />
      )}
      {reportOpen && (
        <DisputeDialog jobId={job.id} side="helper" open onClose={() => setReportOpen(false)} onDisputed={onChanged} jobTitle={job.title} />
      )}
    </Suspense>
  ) : null;
  return { actions, dialogs };
}

/** FTU-1738: the hired Helpr's pay is held until payout setup is done, said on the job page as on the Working card. */
export function HelprPayoutHeldNotice({ job, hired }: { job: JobPageRow; hired: boolean }) {
  const { net, noPay, disputed } = useHelprMoney(job);
  if (!hired || job.is_group_job || job.payment_status !== "escrow" || noPay || disputed) return null;
  return (
    <div data-job-payout-held="" className="empty:hidden">
      <PayoutSetupJobNotice amountLabel={`$${formatPriceFloor(net)}`} />
    </div>
  );
}

/** V-112: under Apply, that applying is free and what happens next (the poster picks; the app says if it's you). */
export function ApplyNextLine({ posterFirst }: { posterFirst: string | null }) {
  const { t } = useLanguage();
  const name = (posterFirst ?? "").trim();
  return (
    <p data-apply-next="" className="text-ds-13 text-muted-foreground">
      {name ? t("jw.page.applyNextName", { name }) : t("jw.page.applyNext")}
    </p>
  );
}
