import { Fragment, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import { Check } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { formatPriceExact } from "@/lib/format";
import { STANDARD_PAYOUT_WINDOW } from "@/lib/payoutTiming";
import { payoutDayLabel } from "../../../supabase/functions/_shared/escrowTiming";
import { useProofPhotoUrls } from "@/hooks/useProofPhotoUrls";
import { ProofPhotoImg } from "@/components/ProofPhotoImg";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { queryKeys } from "@/lib/queryKeys";
import { fetchPayoutStatus, payoutStatusQueryOptions } from "@/lib/payoutSetupQueries";
import { transferredCents, type TransferRow } from "@/lib/jobDonePay";
import { useAgeGate } from "@/hooks/useAgeGate";
import { bookAgainLabel, bookAgainLink } from "@/lib/bookAgain";
import SaveHelperButton from "@/components/SaveHelperButton";
import { paidWaitsOnBankLine, useHelprPayoutWaitsOnBank } from "@/hooks/useHelprTakesTips";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import { firstNameOr, capitalizeFirst } from "@/lib/firstNameOr";
import { wordInLang } from "@/lib/i18n/inLang";
import { useDeclutterJobOrigin } from "@/lib/declutter/jobOrigin";

/**
 * The top of the Job done screen (boards 35 poster / 36 Helpr), under the
 * "Job done" moment title: the job and the other person, the before/after
 * proof photos when the Helpr added them, and the money note for this side.
 *
 * TRUTH RULE (HELPR-DESIGN-SPEC §1.5): every figure is read, never derived,
 * reviewed by lh-money-escrow 2026-10-20 (two changes-needed rounds, all
 * findings fixed; third round: approve).
 *  - Poster: the job price (`jobs.budget`, labelled "Job price") on an
 *    undisputed single-Helpr job; "Paid to X" only at payment_status
 *    'released', "Approved" + the real payout_scheduled_at at
 *    'payout_pending'. The poster never sees the Helpr's take-home (owner
 *    2026-10-20 05:35Z) or what the card was charged.
 *  - Helpr: the headline amount is the transfer itself
 *    (`payout_transfers.amount_cents`, own rows, clawbacks removed). Before a
 *    transfer exists there is no number at all (no fee line either). "To your bank" is never lit: no per-job bank-arrival
 *    state exists; the caption gives the real window. The board's arrival
 *    date and bank last-4 are omitted for the same reason.
 */

type Side = "poster" | "helper";

const RELEASED = new Set(["released", "payout_pending"]);

const MONEY = "hsl(var(--burnt-sienna))";
const DONE_TINT = "hsl(var(--bark) / 0.08)";
const DONE_INK = "hsl(var(--bark))";

interface JobDoneRow {
  title: string;
  helper_id: string | null;
  budget: number | null;
  status: string;
  payment_status: string | null;
  is_group_job: boolean | null;
  helpers_needed: number | null;
  urgent_fee: number | null;
  helper_fee_flat_cents: number | null;
  helper_fee_percent: number | null;
  platform_fee_amount: number | null;
  disputed_at: string | null;
  dispute_status: string | null;
  payout_scheduled_at: string | null;
  proof_before_urls: string[] | null;
  proof_after_urls: string[] | null;
}


export function JobDoneSummary({
  jobId,
  side,
  otherName,
  viewerId,
  children,
}: {
  /** The review card: drawn after the summary and before the rebook card (area 11b M4). */
  children?: ReactNode;
  jobId: string;
  side: Side;
  /** The other person's display name ("Andre L."). */
  otherName: string;
  viewerId: string;
}) {
  // Q1586(c): "Hire again" opens Post a Job, so it is greyed out under 18.
  const { underAge, explain, gatedProps } = useAgeGate();
  // DEC-534: a haul-away job is never copied as a plain moving job by "Book <Helpr> again".
  const haulAway = useDeclutterJobOrigin(jobId).data?.kind === "haul_away";
  const { data: job } = useQuery({
    queryKey: ["job-done-summary", jobId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("jobs")
          .select("title, helper_id, budget, status, payment_status, is_group_job, helpers_needed, urgent_fee, helper_fee_flat_cents, helper_fee_percent, platform_fee_amount, disputed_at, dispute_status, payout_scheduled_at, proof_before_urls, proof_after_urls")
          .eq("id", jobId)
          .maybeSingle(),
      ) as JobDoneRow | null,
    staleTime: 30_000,
  });

  const { data: transfers } = useQuery({
    queryKey: ["job-done-transfers", jobId, viewerId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("payout_transfers")
          .select("amount_cents, status, metadata")
          .eq("job_id", jobId)
          .eq("helper_id", viewerId),
      ) as TransferRow[],
    enabled: side === "helper" && !!viewerId,
    staleTime: 30_000,
  });

  const before = job?.proof_before_urls?.[0] ?? "";
  const after = job?.proof_after_urls?.[0] ?? "";
  const [beforeSrc, afterSrc] = useProofPhotoUrls([before, after]);
  // Owner 11-13 (Yusef's "Mow and Weed Eat" review): a tap opens the photo in the app's own viewer, not Safari.
  const viewerItems = [before ? { src: beforeSrc, alt: `Before photo of ${job?.title ?? "the job"}` } : null, after ? { src: afterSrc, alt: `After photo of ${job?.title ?? "the job"}` } : null].filter((x) => x !== null);
  const { open: openPhoto, viewer } = useInAppPhotoViewer(viewerItems.map((x) => x.src), viewerItems.map((x) => x.alt));
  // F108: a released job whose Helpr has no bank yet never says "on its way to their bank". JOB-286 (audit 12-03): an
  // approved job not yet paid out (payout_pending) never names a pay day the Helpr's missing bank will not keep.
  const waitsOnBank = useHelprPayoutWaitsOnBank(
    side === "poster" && RELEASED.has(job?.payment_status ?? "") && !job?.is_group_job ? job?.helper_id : null,
  );
  const { t } = useLanguage();

  // The review card keeps one keyed place, so it is not remounted (losing focus or a half-typed note) when the job arrives.
  // JOB-304 (audit 12-03): until the job arrives, the title, the two photos and the money note hold their places, so the
  // stars do not drop ~250 px (onto a photo) just as people go to tap them.
  if (!job) {
    return children ? (
      <div className="space-y-3 min-w-0">
        <div aria-hidden="true" data-job-done-skeleton="" className="space-y-3">
          <div className="h-5 w-2/3 rounded-ds-sm bg-muted" />
          <div className="grid grid-cols-2 gap-2">
            <div className="aspect-[16/10] rounded-ds-lg bg-muted" />
            <div className="aspect-[16/10] rounded-ds-lg bg-muted" />
          </div>
          <div className="h-16 rounded-ds-lg bg-muted" />
        </div>
        {/* The same key as the loaded tree's review place, so the stars are not remounted when the job arrives. */}
        <Fragment key={"review"}>{children}</Fragment>
      </div>
    ) : null;
  }

  const released = job.status === "completed" && RELEASED.has(job.payment_status ?? "");
  // FTU-0425: an unknown name ("") reads "your Helpr" / "them", never a first word of a phrase.
  const named = otherName.trim().length > 0;
  const firstName = firstNameOr(otherName, side === "poster" ? wordInLang("jdn.yourHelpr", "your Helpr") : wordInLang("jdn.them", "them"));
  const photos = [
    before ? { label: "Before", src: beforeSrc } : null,
    after ? { label: "After", src: afterSrc } : null,
  ].filter(Boolean) as { label: string; src: string | null | undefined }[];

  return (
    <div className="space-y-3 min-w-0">
      <p className="font-sans text-ds-14" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {!named ? job.title : side === "poster" ? `${job.title} · ${otherName}` : `${job.title} · for ${otherName}`}
      </p>

      {photos.length > 0 && (
        <div className={`grid gap-2 ${photos.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
          {photos.map((p, i) => (
            <PhotoOpenButton
              key={p.label}
              data-job-done-photo=""
              disabled={!p.src}
              onClick={() => openPhoto(i)}
              aria-label={`Open the ${p.label.toLowerCase()} photo`}
              className="relative block w-full aspect-[16/10] rounded-ds-lg overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              style={{ background: "hsl(var(--photo-empty, 40 23% 82%))" }}
            >
              <ProofPhotoImg insideControl src={p.src} alt={`${p.label} photo of ${job.title}`} className="w-full h-full object-cover" />
              <span
                className="absolute top-2 left-2 px-2.5 py-0.5 rounded-full font-sans font-bold text-ds-11"
                style={{ background: "hsl(var(--card))", color: "hsl(var(--ink-deep))" }}
              >
                {p.label}
              </span>
            </PhotoOpenButton>
          ))}
        </div>
      )}
      {viewer}

      {side === "poster" && released && !job.disputed_at && !job.dispute_status && (
        // Only an undisputed job: a dispute split or a crew refund pays out
        // less than the price, and showing what WAS paid would reveal the
        // Helpr's take-home (lh-money-escrow review, findings 3, 4, 6).
        // Area 11b L7: an olive "done" box (the app's done colour), not a pink one; only the price keeps the money rust.
        <div className="rounded-ds-lg px-4 py-3" style={{ background: DONE_TINT }} data-job-done-paid="">
          <div className="flex items-center justify-between gap-3">
            <p className="font-sans font-bold text-ds-15 flex items-center gap-1.5" style={{ color: DONE_INK }}>
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              {job.payment_status === "released"
                ? (job.is_group_job ? "Paid to your crew" : `Paid to ${firstName}`)
                : "Approved"}
            </p>
            {job.budget != null && !job.is_group_job && (
              <p className="font-sans font-bold text-ds-18 tabular-nums text-right leading-tight" style={{ color: MONEY }}>
                ${formatPriceExact(job.budget)}
                <span className="block font-semibold text-ds-11">Job price</span>
              </p>
            )}
          </div>
          <p className="font-sans text-ds-12 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {job.payment_status === "released"
              ? (job.is_group_job ? "It's on its way to their banks." : waitsOnBank ? paidWaitsOnBankLine(waitsOnBank.firstName || (named ? firstName : null)) : "It's on its way to their bank.")
              : waitsOnBank && !job.is_group_job
                ? t("jw.payout.posterWaitsOnBank", { name: capitalizeFirst(waitsOnBank.firstName || firstName) })
              : job.payout_scheduled_at
                ? `${job.is_group_job ? "Your crew's" : `${capitalizeFirst(firstName)}'s`} pay goes out ${formatPayoutDay(job.payout_scheduled_at)}.`
                : `${job.is_group_job ? "Your crew's" : `${capitalizeFirst(firstName)}'s`} pay goes out with the next payout.`}
          </p>
        </div>
      )}

      {side === "helper" && released && transfers && (
        <HelprPayNote
          transfers={transfers}
          held={job.dispute_status === "reversal_hold"}
          scheduledAt={job.payout_scheduled_at}
          viewerId={viewerId}
        />
      )}
      {/* Area 11b M4: the review card (children) comes right after the job and its money note, so the rating is the
          first thing to do; "Book <Helpr> again" waits under it instead of standing between the poster and the stars. */}
      <Fragment key="review">{children}</Fragment>
      {side === "poster" && !job.is_group_job && job.helper_id && named && (
        // Board 185: hire the same Helpr again, for any job. A blank post
        // sent to this Helpr first as a direct offer (the saved-Helpr card's
        // path); owner 2026-10-25: not prefilled from this job, since the
        // next job may be something else.
        <div className="rounded-ds-lg p-4 flex flex-wrap items-center gap-x-3 gap-y-3" style={{ background: "hsl(var(--card))", boxShadow: "0 4px 18px rgba(32,30,26,0.06)" }}>
          <span
            aria-hidden="true"
            className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center font-sans font-bold text-ds-14"
            style={{ background: "hsl(var(--photo-empty, 40 23% 82%))", color: "hsl(var(--ink-deep))" }}
          >
            {initials(otherName)}
          </span>
          <div className="flex-1 min-w-[60%]">
            <p className="font-sans font-bold text-ds-15" style={{ color: "hsl(var(--ink-deep))" }}>Book {firstName} again?</p>
          </div>
          {/* Save this Helpr (Q2471 #3): the heart puts them on Your Helprs, which Post a job offers directly. */}
          <SaveHelperButton helperId={job.helper_id} customerId={viewerId} />
          {/* Book <Helpr> again (Q2471 #3, owner 2026-10-29): THIS job copied, never its date, as a direct
              offer to the same Helpr; Post a job opens at When and where, so only the date is asked. */}
          <div className="w-full pl-14 flex flex-wrap gap-2">
          {!haulAway && <Link
            to={bookAgainLink(jobId, job.helper_id)}
            data-testid="book-again"
            aria-label={`${bookAgainLabel(otherName)} — the same job for ${otherName}, you pick the date`}
            {...gatedProps("post")}
            onClick={(e) => {
              if (!underAge) return;
              e.preventDefault();
              explain("post");
            }}
            // Secondary: "Send review" is this screen's one primary (spec §3).
            className="shrink-0 min-h-11 px-5 rounded-full inline-flex items-center font-sans font-bold text-ds-14"
            style={{ background: "hsl(var(--card))", color: "hsl(var(--ink-deep))", border: "1px solid hsl(var(--olivewood) / 0.22)" }}
          >
            {bookAgainLabel(otherName)}
          </Link>}
          {/* ONE "again" button (audit 11-01 JA-53): "Hire again" (a blank post offered to the same Helpr) sat beside
              "Book <Helpr> again" and read the same. The blank route stays one tap away on Post a job's "Offer to a
              saved Helpr" (the heart above saves them). */}
          </div>
        </div>
      )}
    </div>
  );
}

function HelprPayNote({ transfers, held, scheduledAt, viewerId }: {
  transfers: readonly TransferRow[];
  /** jobs.payout_scheduled_at: before a transfer exists, the headline names the day (A3-59). */
  scheduledAt: string | null;
  /** A clawed-back transfer frozen for review (transferReversed). */
  held: boolean;
  viewerId: string;
}) {
  // THE NUMBER IS THE TRANSFER. Before a transfer row exists no headline
  // amount is shown: account-level deductions (the one-time setup fee, a
  // Helpr-fault fee debt), a missing payout account or a freeze can all make
  // the transfer differ from the job's take-home (lh-money-escrow review,
  // findings 2, 5, 7). No fee breakdown line either: the fee is charged on the
  // urgent share too and on a dispute split's share, and the transfer is
  // floored and can carry the setup fee, so a "job · fee" line would not add
  // up to the headline (re-review findings 1-2).
  const { cents, sent } = transferredCents(transfers);
  // Nothing sent yet and no payout account: say what to do (re-review #3).
  const { data: payout } = useQuery({
    queryKey: queryKeys.payoutSetup.status(viewerId),
    queryFn: fetchPayoutStatus,
    ...payoutStatusQueryOptions,
    enabled: !!viewerId && transfers.length === 0,
  });
  const needsPayoutSetup = transfers.length === 0 && payout != null && !payout.payouts_enabled;
  // Owner ruling 2026-10-23: while payout setup is paused the "Set up payouts"
  // link gives way to the paused notice.
  const setupPaused = usePayoutSetupPaused();
  if (held || (transfers.length > 0 && cents === 0)) {
    return (
      <div className="rounded-ds-lg p-4 text-center" style={{ background: "hsl(var(--card))", boxShadow: "0 4px 18px rgba(32,30,26,0.06)" }}>
        <p className="font-sans font-bold text-ds-18" style={{ color: "hsl(var(--ink-deep))" }}>Your pay for this job is on hold</p>
        {/* JOB-312: the same words as the Helpr's "on hold" notice (stripe-webhook _payoutReversedNotice.ts). */}
        <p className="font-sans text-ds-13 mt-1" style={{ color: "hsl(var(--ink-deep))" }}>
          {PAY_HELD_REASON}
        </p>
        <p className="font-sans text-ds-13 mt-1" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          Questions about it? <Link to="/help" className="font-bold" style={{ color: "hsl(var(--bark))" }}>Get help</Link>
        </p>
      </div>
    );
  }
  const steps = [
    // JOB-315: "Approved" matches the headline ("Approved · your pay goes out ..."). The last step names where the
    // money goes, not a state: no per-job bank-arrival record exists (TRUTH RULE above), so it is never lit.
    { label: "Approved", done: true },
    { label: "Sent", done: sent },
    { label: "To your bank", done: false },
  ];
  return (
    <div
      className="rounded-ds-lg p-4 space-y-3 text-center"
      style={{ background: "hsl(var(--card))", boxShadow: "0 4px 18px rgba(32,30,26,0.06)" }}
    >
      <p className="font-sans font-bold text-ds-24 leading-tight tabular-nums" style={{ color: cents > 0 ? MONEY : "hsl(var(--ink-deep))" }}>
        {helprPayHeadline(cents, sent, scheduledAt)}
      </p>
      {needsPayoutSetup && setupPaused && (
        <>
          <p className="font-sans text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>
            Your pay is kept for you. We'll let you know when you can add where to send it.
          </p>
          <PayoutSetupPausedNotice compact className="text-left" />
        </>
      )}
      {needsPayoutSetup && !setupPaused && (
        <p className="font-sans text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>
          {payout?.connected ? "Finish setting up payouts so it can be sent." : "Add a payout account so it can be sent."}{" "}
          <Link to="/profile?tab=payment" className="font-bold" style={{ color: "hsl(var(--bark))" }}>Set up payouts</Link>
        </p>
      )}
      {/* F288 (audit 11-10): no "The job with <name> is confirmed." here; it read as a job not done yet, and the
          progress row below already starts at Approved. */}
      <ol className="grid grid-cols-3 gap-2" aria-label="Payout progress">
        {steps.map((s) => (
          <li key={s.label} className="space-y-1">
            <span
              aria-hidden="true"
              className="block h-1 rounded-full"
              style={{ background: s.done ? "hsl(var(--bark))" : "hsl(var(--olivewood) / 0.15)" }}
            />
            <span
              className={`block font-sans text-ds-12 ${s.done ? "font-bold" : ""}`}
              style={{ color: s.done ? "hsl(var(--ink-deep))" : "hsl(var(--olivewood) / 0.7)" }}
            >
              {s.label}
              <span className="sr-only">{s.done ? " (done)" : " (not yet)"}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        Once it's sent, it reaches your bank {STANDARD_PAYOUT_WINDOW}.
      </p>
    </div>
  );
}

/**
 * The Helpr's Job done headline (A3-59, audit 11-01). The transfer's amount once one exists. Before that, the day the
 * page already names ("Approved · your pay goes out Tue, Nov 3", payout_scheduled_at in Louisiana time), never an
 * amount: account-level deductions can make the transfer differ from the take-home (lh-money-escrow review, findings
 * 2, 5, 7). No future day: "Your pay is being prepared".
 */
export function helprPayHeadline(cents: number, sent: boolean, scheduledAt: string | null, now: Date = new Date()): string {
  if (cents > 0) return `$${formatPriceExact(cents / 100)} ${sent ? "was sent" : "is on its way"}`;
  const at = scheduledAt ? new Date(scheduledAt) : null;
  if (at && !Number.isNaN(at.getTime()) && at.getTime() > now.getTime()) {
    return `Approved · your pay goes out ${at.toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" })}`;
  }
  return "Your pay is being prepared";
}

/**
 * JOB-316: the DAY the pay goes out, in Louisiana time ("on Sun, Dec 6"), the way the poster's notice says it
 * (escrowTiming payoutDayLabel). Never an exact minute: the transfer goes out on the next payout run that day.
 */
export function formatPayoutDay(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "with the next payout";
  const day = payoutDayLabel(iso);
  const today = payoutDayLabel(now.toISOString());
  if (!day || (d.getTime() < now.getTime() && day !== today)) return "with the next payout";
  return day === today ? "today" : `on ${day}`;
}

/** JOB-312: why a Helpr's pay sits on hold after a reversal (matches the in-app notice). */
export const PAY_HELD_REASON = "The payout for this job was taken back, so our team is checking it. You don't need to do anything. We'll message you about it.";

/** "Andre L." -> "AL". */
function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
}
