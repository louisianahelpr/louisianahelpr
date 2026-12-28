import { useState } from "react";
import { useDisputeFromGuarantee } from "./useDisputeFromGuarantee";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { CheckCircle2, XCircle, AlertTriangle, Scale, RefreshCw, Star } from "lucide-react";
import { slaBadge } from "./adminDisputesHelpers";
import type { DisputedJob, DisputeRecord, FilterTab } from "./types";
import { formatPriceExact, formatShortDate } from "@/lib/format";
import { hasPerk } from "@/lib/subscriptionTiers";
import { previewDisputeSplit } from "@/lib/disputeSplitPreview";
import { isUnsettled, unsettledReason } from "./unsettled";
import { partitionEvidenceUrls } from "@/lib/evidenceUrl";
import { AdminGuaranteeNote } from "@/components/guarantee/AdminGuaranteeNote";
import { useProofPhotoUrls, PENDING_PHOTO_SRC } from "@/hooks/useProofPhotoUrls";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import { EarlierDisputes } from "./EarlierDisputes";
import { DisputeAppRecord, DisputeSides } from "./DisputeAppRecord";
import { CrewDecision } from "./CrewDecision";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useViewerIsJobParty } from "../useViewerIsJobParty";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";

/**
 * The split readout is ONE money column — net, gross and deduction stacked.
 * `formatPriceExact` drops a zero cent part by design, which put "$90 gross"
 * beside "$79.20 paid" in the same column. Mixed precision in a column of
 * amounts an admin is comparing reads as two different kinds of number, so
 * this column alone always shows cents. Everywhere else keeps the house rule.
 */
const money2 = (n: number): string => {
  const safe = Number.isFinite(n) ? n : 0;
  // A remainder like −0.0000001 (posterGross − posterNet at 0%) would print
  // "-0.00". Anything that rounds to zero IS zero — no sign, ever.
  const cents = Math.round(safe * 100);
  return (cents === 0 ? 0 : safe).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/**
 * The deduction line: "−$10.80 commission". At the extremes (100/0, 0/100)
 * the losing column withholds nothing, and "−$0.00 Stripe keeps" reads as a
 * charge that does not exist. A deduction that rounds to zero drops the sign.
 */
const deduction2 = (n: number): string =>
  Math.round((Number.isFinite(n) ? n : 0) * 100) === 0 ? `$${money2(0)}` : `\u2212$${money2(n)}`;

interface DisputeCardProps {
  job: DisputedJob;
  filter: FilterTab;
  disputeRecords: Record<string, DisputeRecord>;
  /** Q1327: the job's earlier disputes, newest first (undefined when none). */
  earlierDisputes?: DisputeRecord[];
  profiles: Record<string, string>;
  tiers: Record<string, string | null>;
  activePanelJobId: string | null;
  resolving: string | null;
  decisionText: string;
  helperShare: number;
  submittingDecision: boolean;
  openDecisionPanel: (job: DisputedJob) => void;
  setConfirm: (confirm: { job: DisputedJob; action: "release" | "refund" }) => void;
  setDecisionText: (text: string) => void;
  setHelperShare: (share: number) => void;
  setActivePanelJobId: (id: string | null) => void;
  decide: (job: DisputedJob) => void;
  /** Re-invoke `execute-dispute-split` for a decision whose money never moved. */
  retrySettlement: (job: DisputedJob) => void;
  /** Close a decided dispute whose job has no payment on file (Q235). */
  closeWithoutPayment: (job: DisputedJob, note: string) => void;
  /**
   * Q1732: un-stick a decided dispute that ran in Stripe TEST mode: clear its
   * test-mode refund/transfer records (each checked at Stripe server-side) and
   * re-open it to decide again. Optional: the card renders without it.
   */
  clearTestModeRecords?: (job: DisputedJob, note: string) => void;
  /**
   * Q1769: close a decided dispute on a Stripe TEST-mode payment between test
   * accounts as a test, no money moved. Optional: the card renders without it.
   */
  closeAsTest?: (job: DisputedJob, note: string) => void;
  /** job.id currently being retried, if any. */
  retrying: string | null;
  /**
   * Q2082 (b): open the "Helpr at fault" refund for this dispute (a poster's
   * no-show or backout report). Optional: the card renders without it.
   */
  openHelprFault?: (job: DisputedJob) => void;
  /** JWO-23: a crew was decided (CrewDecision): read the list again. */
  onCrewDecided?: () => void;
}

// Renders one card. Shared between Open and Decided so the visual
// layout stays consistent; resolution actions only appear for Open.
export const DisputeCard = ({
  job,
  filter,
  disputeRecords,
  earlierDisputes,
  profiles,
  tiers,
  activePanelJobId,
  resolving,
  decisionText,
  helperShare,
  submittingDecision,
  openDecisionPanel,
  setConfirm,
  setDecisionText,
  setHelperShare,
  setActivePanelJobId,
  decide,
  retrySettlement,
  closeWithoutPayment,
  clearTestModeRecords,
  closeAsTest,
  retrying,
  openHelprFault,
  onCrewDecided,
}: DisputeCardProps) => {
  const record = disputeRecords[job.id];
  // The record's evidence when it has any, else the legacy job array — the same
  // precedence as before, filtered to URLs the app will actually load.
  const evidence = partitionEvidenceUrls(
    record?.evidence_urls?.length ? record.evidence_urls : (job.dispute_evidence_urls ?? []),
  );
  // Evidence is STORED as a storage path; the renderable URL is minted here,
  // for the ten minutes this card is open. Same length and order as
  // `evidence.trusted`, so the two zip. A legacy full URL still resolves.
  const evidenceSrcs = useProofPhotoUrls(evidence.trusted);
  const { open: openEvidence, viewer: evidenceViewer } = useInAppPhotoViewer(evidenceSrcs, evidenceSrcs.map((_, i) => `Evidence photo ${i + 1}`));
  // JOB-564: the admin looking is this job's poster, Helpr or on its crew.
  const viewerIsParty = useViewerIsJobParty(job) === true;
  // A decision on record whose money never moved. The card MUST say so: the
  // green DECIDED badge alone told an admin the case was closed while $180 of
  // a poster's escrow sat unmoved with no id, no reason and no retry anywhere
  // on the screen.
  const unsettled = isUnsettled(record);
  const crewJob = job.is_group_job === true;
  // A crew decision is settled by the payout run, about 24 hours later: nothing here can hurry it.
  const waitsOnPayoutRun = unsettled && record?.execution_status === "crew_fanout";
  // No PaymentIntent and no session to find one through: the split can never
  // settle this (it refuses "no payment intent on file"), so the retry alone
  // was a dead end (Q235). The server also refuses a gift-funded job.
  const noPaymentOnFile = !job.stripe_payment_intent_id && !job.stripe_session_id;
  const [closeNote, setCloseNote] = useState("");
  // Q1732: the split refused because this job's money ran in Stripe TEST mode
  // (execute-dispute-split's refusals all say "Stripe test mode"). The server
  // re-checks every recorded id at Stripe before clearing anything.
  const ranInTestMode = unsettled && /Stripe test mode|test-mode records cleared by an admin/i.test(record?.execution_error ?? "");
  const [testModeNote, setTestModeNote] = useState("");
  // Q1769: paid in Stripe TEST mode (a cs_test_ Checkout Session). The server
  // closes it only when every party is a test account and nothing moved.
  const paidInTestMode = unsettled && (job.stripe_session_id ?? "").startsWith("cs_test_");
  const [testCloseNote, setTestCloseNote] = useState("");
  // What each side actually receives at the current slider position.
  // JOB-465 / JOB-474: from a Guarantee request, the executor refunds the price share and Quick Refund is refused.
  const { known: guaranteeKnown, fromGuarantee } = useDisputeFromGuarantee(job.id);
  const preview = previewDisputeSplit(job, helperShare / 100, job.helper_id ? tiers[job.helper_id] : null, { guaranteeClaim: fromGuarantee });
  const isActivePanel = activePanelJobId === job.id;
  const helperName = job.helper_id ? profiles[job.helper_id] || "Unknown" : null;
  const posterName = job.customer_id ? profiles[job.customer_id] || "Unknown" : ADMIN_DELETED_ACCOUNT_LABEL;

  return (
    <div key={job.id} className="rounded-ds-md border border-destructive/30 bg-card p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-semibold text-foreground">{job.title}</h3>
            
            {filter === "open" && slaBadge(job.disputed_at)}
            {record?.decided_at && !unsettled && (
              <span className="inline-flex items-center gap-1 text-ds-10 px-2 py-0.5 rounded-full bg-primary/15 text-primary font-semibold uppercase tracking-wide">
                <CheckCircle2 className="w-3 h-3" /> Settled
              </span>
            )}
            {/* The loudest thing on the card, because it is the only thing on
                it that is still costing someone money. */}
            {unsettled && (
              <span className="inline-flex items-center gap-1 text-ds-10 px-2 py-0.5 rounded-full bg-destructive/15 text-destructive-ink font-semibold uppercase tracking-wide">
                <AlertTriangle className="w-3 h-3" /> {waitsOnPayoutRun ? "Paying out" : "Unsettled"}
              </span>
            )}
            {/* Derived from the Priority Support perk, not `=== "elite"`: Plus
                holds it too since VN-44 (owner, 2026-09-14). Pre-existing gap
                left as is: `tiers` carries the raw tier with no expiry. */}
            {[job.customer_id, job.helper_id].some((id) => id && hasPerk(tiers[id], "dedicatedSupport")) && (
              <span className="inline-flex items-center gap-1 text-ds-10 px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-semibold"><Star className="w-3 h-3" aria-hidden /> Priority</span>
            )}
          </div>
          <p className="text-ds-11 text-muted-foreground">${formatPriceExact(Number(job.budget ?? 0))}</p>
          <p className="text-ds-11 text-muted-foreground mt-1">
            Poster: <span className="font-medium text-foreground">{posterName}</span>
            {helperName && <> · Helpr: <span className="font-medium text-foreground">{helperName}</span></>}
          </p>
          {job.disputed_at && (
            <p className="text-ds-11 text-muted-foreground">
              Disputed {formatShortDate(job.disputed_at)} by {profiles[job.disputed_by || ""] || "Unknown"}
            </p>
          )}
        </div>
      </div>

      {/* Timeline — keeps both parties' contributions visible in one place. */}
      <div className="space-y-2">
        <div className="p-3 rounded-ds-sm bg-destructive/5 border border-destructive/20">
          <p className="text-ds-13 text-foreground font-medium flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" /> Filed
            {record && (
              <span className="ml-1 text-ds-10 text-muted-foreground">
                · {new Date(record.created_at).toLocaleString("en-US")}
              </span>
            )}
          </p>
          {(record?.reason ?? job.dispute_reason) && (
            <p className="text-ds-11 text-muted-foreground mt-1">
              "{record?.reason ?? job.dispute_reason}"
            </p>
          )}
        </div>

        <AdminGuaranteeNote jobId={job.id} />

        <DisputeSides job={job} record={record} posterName={posterName} helperName={helperName} />
        <DisputeAppRecord job={job} />

        {evidence.trusted.length + evidence.withheld > 0 && (
          <div className="space-y-1">
            <p className="text-ds-11 font-medium text-muted-foreground">Evidence photos:</p>
            {/* Only this project's signed proof-photo URLs render as a link or
                image; anything else a party stored is counted, never loaded. */}
            {evidence.withheld > 0 && (
              <p className="text-ds-11 text-muted-foreground">
                {evidence.withheld} attachment{evidence.withheld === 1 ? "" : "s"} not shown (not an uploaded photo).
              </p>
            )}
            <div className="flex gap-2 flex-wrap">
              {evidence.trusted.map((_, i) => {
                const src = evidenceSrcs[i];
                return (
                  <PhotoOpenButton key={i} disabled={!src} aria-label={`Open evidence photo ${i + 1}`} onClick={() => openEvidence(i)} className="block w-20 h-20 rounded-ds-sm overflow-hidden border border-border hover:border-primary transition-colors disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <img loading="lazy" decoding="async" src={src ?? PENDING_PHOTO_SRC} alt={`Evidence ${i + 1}`} className="w-full h-full object-cover" />
                  </PhotoOpenButton>
                );
              })}
              {evidenceViewer}
            </div>
          </div>
        )}

        {record?.decided_at && (
          <div className="p-3 rounded-ds-sm bg-primary/5 border border-primary/20">
            <p className="text-ds-13 text-foreground font-medium flex items-center gap-1">
              {/* A green tick on a case whose escrow never moved is the console
                  asserting a success that did not happen. */}
              {unsettled
                ? <AlertTriangle className="w-3.5 h-3.5 text-destructive-ink" />
                : <CheckCircle2 className="w-3.5 h-3.5 text-primary" />} Decided
              <span className="ml-1 text-ds-10 text-muted-foreground">
                · {new Date(record.decided_at).toLocaleString("en-US")}
              </span>
            </p>
            {record.decision_text && (
              <p className="text-ds-11 text-muted-foreground mt-1">"{record.decision_text}"</p>
            )}
            {record.payout_split && (
              <p className="text-ds-11 text-muted-foreground mt-1">
                Split: Poster <span className="font-semibold text-foreground tabular-nums">{Math.round((record.payout_split.poster ?? 0) * 100)}%</span>
                {" · "}
                Helpr <span className="font-semibold text-foreground tabular-nums">{Math.round((record.payout_split.helper ?? 0) * 100)}%</span>
              </p>
            )}
            {/* What actually moved. `execution_status` is undefined on rows read
                before the migration deployed — that's "not attempted", so it
                renders nothing rather than a scary empty settlement line. */}
            {record.execution_status === "executed" && (
              <p className="text-ds-11 text-muted-foreground mt-1">
                Settled:
                {" "}
                <span className="font-semibold text-foreground tabular-nums">
                  ${((record.execution_helper_cents ?? 0) / 100).toFixed(2)}
                </span>
                {" to the Helpr · "}
                <span className="font-semibold text-foreground tabular-nums">
                  ${((record.execution_refund_cents ?? 0) / 100).toFixed(2)}
                </span>
                {" refunded"}
              </p>
            )}
          </div>
        )}

        <EarlierDisputes records={earlierDisputes} />
      </div>

          {/* Every unsettled state, named — with the ids an admin needs to
              reconcile by hand and the retry that used to exist nowhere. */}
          {unsettled && (
            <div className="mt-2 rounded-ds-sm border border-destructive/30 bg-destructive/5 p-2.5 space-y-2">
              <p className="text-ds-11 font-medium text-destructive-ink">
                {unsettledReason(record)}
              </p>
              <p className="text-ds-10 text-muted-foreground tabular-nums break-all">
                dispute {record.id}
                {" · job "}{job.id}
                {job.stripe_payment_intent_id ? ` · ${job.stripe_payment_intent_id}` : " · no PaymentIntent on file"}
                {record.execution_transfer_id ? ` · transfer ${record.execution_transfer_id}` : ""}
                {record.execution_refund_id ? ` · refund ${record.execution_refund_id}` : ""}
              </p>
              {!waitsOnPayoutRun && <Button
                size="sm"
                variant="outline"
                className="w-full sm:w-auto"
                onClick={() => retrySettlement(job)}
                disabled={retrying === job.id}
              >
                <RefreshCw className={`w-4 h-4 mr-1 ${retrying === job.id ? "animate-spin" : ""}`} />
                {retrying === job.id ? "Settling…" : "Retry settlement"}
              </Button>}
              {noPaymentOnFile && (
                <div className="space-y-1.5 border-t border-destructive/20 pt-2">
                  <Label htmlFor={`close-note-${job.id}`} className="text-ds-11">
                    No payment on file, so there is nothing to split. Close it and say why:
                  </Label>
                  <Textarea
                    id={`close-note-${job.id}`}
                    value={closeNote}
                    onChange={(e) => setCloseNote(e.target.value)}
                    maxLength={500}
                    rows={2}
                    placeholder="e.g. the job was never paid for"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full sm:w-auto"
                    onClick={() => closeWithoutPayment(job, closeNote)}
                    disabled={retrying === job.id || closeNote.trim().length === 0}
                  >
                    Close with no payment
                  </Button>
                </div>
              )}
              {ranInTestMode && clearTestModeRecords && (
                <div className="space-y-1.5 border-t border-destructive/20 pt-2">
                  <Label htmlFor={`test-mode-note-${job.id}`} className="text-ds-11">
                    The split says this ran in Stripe test mode. Every record is checked at Stripe first; if any is live money, nothing is cleared. Otherwise they are cleared and the dispute re-opens. Say how you checked:
                  </Label>
                  <Textarea
                    id={`test-mode-note-${job.id}`}
                    value={testModeNote}
                    onChange={(e) => setTestModeNote(e.target.value)}
                    maxLength={500}
                    rows={2}
                    placeholder="e.g. paid before Stripe went live on 2026-09-27"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full sm:w-auto"
                    onClick={() => clearTestModeRecords(job, testModeNote)}
                    disabled={retrying === job.id || testModeNote.trim().length < 10}
                  >
                    Clear test-mode records and re-open
                  </Button>
                </div>
              )}
              {paidInTestMode && closeAsTest && (
                <div className="space-y-1.5 border-t border-destructive/20 pt-2">
                  <Label htmlFor={`test-close-note-${job.id}`} className="text-ds-11">
                    This job was paid in Stripe test mode. If everyone on it is a test account, close it as a test: no real money moves. Say why:
                  </Label>
                  <Textarea
                    id={`test-close-note-${job.id}`}
                    value={testCloseNote}
                    onChange={(e) => setTestCloseNote(e.target.value)}
                    maxLength={500}
                    rows={2}
                    placeholder="e.g. a test journey between the shared test accounts"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full sm:w-auto"
                    onClick={() => closeAsTest(job, testCloseNote)}
                    disabled={retrying === job.id || testCloseNote.trim().length === 0}
                  >
                    Close as a test, no money moved
                  </Button>
                </div>
              )}
            </div>
          )}

      {/* Three actions, one shape.
          `flex-wrap` gave the primary its content width and the two secondaries
          the full row each, so at 375 the most important control — the one that
          opens the split panel — was a half-width stub labelled "Decide…" above
          two full-width buttons, reading as the least important of the three.
          Now all three are full-width and stacked on a phone and share one row
          from `sm` up, with the primary named for what it opens. */}
      {/* Not on a decided-but-unsettled card. Every one of these three is
          refused server-side once a decision is on record: rpc_decide_dispute
          raises "dispute already decided", and both quick actions go through
          create-payment's `job.status !== "disputed"` guard, which the decision
          already flipped to completed/cancelled. The only live control for
          that card is "Retry settlement" above — offering a Decide form with a
          fresh 50/50 slider beside a recorded 50/50 decision was three ways
          to earn an error toast (driven live 2026-09-07). */}
      {/* JOB-564 (fix queue 12-03 Q1-14 review): an admin who is this job's poster, Helpr or on its crew can't decide
          it (rpc_decide_dispute, create-payment and the status trigger all refuse her), so she gets the reason, not
          the decision buttons. */}
      {filter === "open" && !isActivePanel && !unsettled && viewerIsParty && (
        <p role="status" className="pt-2 border-t border-border text-ds-13 text-foreground" data-testid="admin-dispute-party">{t("jp.adminParty")}</p>
      )}
      {filter === "open" && !isActivePanel && !unsettled && !viewerIsParty && (
        <div className="flex flex-col gap-2 pt-2 border-t border-border sm:flex-row sm:flex-wrap">
          <Button size="sm" className="w-full sm:w-auto" onClick={() => openDecisionPanel(job)}>
            <Scale className="w-4 h-4 mr-1" /> Decide Outcome…
          </Button>
          {/* The release pays one Helpr and refuses a crew: never a button the server can only refuse (JWO-23). */}
          {!crewJob && (
            <Button size="sm" variant="outline" className="w-full sm:w-auto" onClick={() => setConfirm({ job, action: "release" })} disabled={resolving === job.id}>
              <CheckCircle2 className="w-4 h-4 mr-1" /> Quick: Release to Helpr
            </Button>
          )}
          {/* JOB-474: never a button the server can only refuse (hidden while unsure, too). */}
          {guaranteeKnown && !fromGuarantee && (
            <Button size="sm" variant="outline" className="w-full sm:w-auto text-destructive-ink" onClick={() => setConfirm({ job, action: "refund" })} disabled={resolving === job.id}>
              <XCircle className="w-4 h-4 mr-1" /> Quick: Refund Poster
            </Button>
          )}
          {openHelprFault && !crewJob && (
            <Button size="sm" variant="outline" className="w-full sm:w-auto text-destructive-ink" onClick={() => openHelprFault(job)} disabled={resolving === job.id}>
              <XCircle className="w-4 h-4 mr-1" /> Helpr at fault…
            </Button>
          )}
        </div>
      )}

      {/* JWO-23: a crew is decided member by member; the split below pays one Helpr. */}
      {filter === "open" && isActivePanel && crewJob && (
        <CrewDecision job={job} disputeId={record?.id ?? null} onCancel={() => setActivePanelJobId(null)}
          onDecided={() => { setActivePanelJobId(null); onCrewDecided?.(); }} />
      )}
      {filter === "open" && isActivePanel && !crewJob && (
        <div className="pt-2 border-t border-border space-y-3">
          <div className="space-y-1.5">
            <Label className="text-ds-11 font-medium">Decision note (recorded for both parties)</Label>
            <Textarea
              aria-label="Decision note (recorded for both parties)"
              value={decisionText}
              onChange={(e) => setDecisionText(e.target.value)}
              placeholder="Explain the outcome — what tipped the call, what each party should expect."
              rows={3}
              maxLength={1000}
            />
          </div>

          <div className="space-y-2">
            <Label className="text-ds-11 font-medium">Payout split</Label>
            {/* Range input — 0 = 100% poster (full refund), 100 = 100% helper (full release). */}
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={helperShare}
              onChange={(e) => setHelperShare(Number(e.target.value))}
              className="w-full accent-primary"
              aria-label="Helpr's share of the payout"
            />
            {/* Every position on this slider now settles for real: recording the
                decision hands it to `execute-dispute-split`, which transfers the
                Helpr's share and refunds the poster's off the original charge.
                Each column's "gross" is that leg's OWN basis, because the
                executor's two legs draw on different money: the Helpr's share of
                the budget (plus the net urgent fee) arrives minus the platform
                commission, and the poster's share of the whole CAPTURE — budget,
                service fee, urgent fee and tax, all of which they paid — arrives
                minus the card-processing fee Stripe keeps on a refund. Quoting
                both against the budget is what printed a net ABOVE its own gross
                ($31.90 refunded under "$30.00 gross") until 2026-09-07. */}
            {/* GROSS ON TOP, NET UNDERNEATH — and net is the emphasised number,
                because it is the only one either party will ever see. The panel
                used to show gross alone, so an admin approving a "fair 50/50"
                on a $180 job was approving $90/$90 while $79.20 and $86.60
                actually landed. `previewDisputeSplit` reuses the same tier
                ladder and Stripe-fee modules the executor does. */}
            {/* TWO ALIGNED COLUMNS, not a justify-between row. Right-aligning
                one side made the four lines zig-zag against each other at 375
                — the poster's net landed beside the Helpr's commission and the
                pair read as one jumbled paragraph instead of two comparable
                offers. Same left edge, same line order, one row per fact. */}
            <div className="grid grid-cols-2 gap-3 text-ds-11 tabular-nums">
              {[
                {
                  side: "Poster",
                  percent: 100 - helperShare,
                  gross: preview.posterGross,
                  net: preview.posterNet,
                  netVerb: "refunded",
                  deduction: preview.posterProcessingCost,
                  deductionLabel: "Stripe keeps",
                },
                {
                  side: "Helpr",
                  percent: helperShare,
                  gross: preview.helperGross,
                  net: preview.helperNet,
                  netVerb: "paid",
                  deduction: preview.helperCommission,
                  deductionLabel: `commission (${preview.helperFeePercent}%)`,
                },
              ].map((c) => (
                <div key={c.side} className="min-w-0">
                  <p className="text-muted-foreground">
                    {c.side} <span className="font-semibold text-foreground">{c.percent}%</span>
                  </p>
                  <p className="text-ds-13 font-semibold text-foreground">
                    ${money2(c.net)}
                  </p>
                  <p className="text-ds-10 text-muted-foreground">{c.netVerb}</p>
                  <p className="text-ds-10 text-muted-foreground mt-1">
                    ${money2(c.gross)} gross
                  </p>
                  <p className="text-ds-10 text-muted-foreground">
                    {deduction2(c.deduction)} {c.deductionLabel}
                  </p>
                </div>
              ))}
            </div>
            <p className="text-ds-10 mt-1.5" style={{ color: "hsl(var(--amber-ink))" }}>
              This moves real money. The Helpr's figure is exact. The poster's is
              computed from this job's line items — the refund is taken off the
              actual charge, so a job part-paid with a gift card will
              differ.
            </p>
          </div>

          {/* Same shape rule as the action row above — three equal presets,
              stacked on a phone, three across from `sm`. */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              onClick={() => setHelperShare(0)}
              disabled={submittingDecision}
            >
              {/* The readout above reads POSTER · HELPR, so a parenthetical on
                  a "Resolve for Poster" button that says (0/100) reads as
                  "poster 0, helper 100" — the exact opposite of what the
                  button does. Both presets were labelled backwards. */}
              Resolve for Poster (100% poster)
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              onClick={() => setHelperShare(50)}
              disabled={submittingDecision}
            >
              Split 50/50
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              onClick={() => setHelperShare(100)}
              disabled={submittingDecision}
            >
              Resolve for Helpr (100% Helpr)
            </Button>
          </div>

          <div className="flex gap-2 pt-1">
            <Button
              size="sm"
              variant="ghost"
              className="shrink-0"
              onClick={() => {
                setActivePanelJobId(null);
                setDecisionText("");
                setHelperShare(50);
              }}
              disabled={submittingDecision}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              className="flex-1 sm:flex-none"
              onClick={() => decide(job)}
              disabled={submittingDecision || !decisionText.trim()}
            >
              {submittingDecision ? "Settling…" : "Record & Settle"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
