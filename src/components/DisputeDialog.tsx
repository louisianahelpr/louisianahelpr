import { EvidenceThumbs } from "@/components/disputeTimeline/EvidenceThumbs";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { storageExtFor } from "@/lib/storageExt";
import { useRef, useState } from "react";
import { lifecycleErrorMessage, rpcErrorMessage } from "@/lib/lifecycleErrors";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Upload } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
// Reasons, the description floor and the stored-string format live in their
// own module so disputeFiling.test.ts can read them without importing the
// Supabase client and the haptics bridge to compare two strings.
import {
  type DisputeSide,
  disputeReasonsFor,
  composeDisputeReason,
  DISPUTE_DETAILS_MIN,
} from "@/components/disputeReasons";
import { queryKeys } from "@/lib/queryKeys";
import { supabase } from "@/integrations/supabase/client";
import { shrinkDisputePhotos } from "@/lib/disputeEvidencePhotos";
import { toast } from "sonner";
import { PROOF_PHOTO_TYPES, isAllowedUploadType, unsupportedUploadCopy } from "@/lib/uploadTypes";
import { report } from "@/lib/errorLogger";
import { hapticHeavy, hapticSuccess, hapticError } from "@/lib/haptics";
import { userFacingError } from "@/lib/userFacingError";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { wordInLang } from "@/lib/i18n/inLang";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";

interface DisputeDialogProps {
  jobId: string;
  /** Whose card this was opened from — drives the reasons AND the consequence copy. */
  side: DisputeSide;
  // `jobTitle` used to be here, read by exactly one thing: the Slack ops alert
  // this component fired from the browser, which 401'd on every call. The
  // server builds that message from `jobs.title` itself now
  // (notify_ops_dispute_filed, 20260902035447), so the prop had no reader left.
  // `userId` went the same way: its one reader was the removed direct-write
  // fallback's `disputed_by` (the RPC takes the filer from auth.uid()).
  open: boolean;
  onClose: () => void;
  onDisputed: () => void;
  /** Board 54's context card: which job this is about. Optional; hidden when absent. */
  jobTitle?: string | null;
  /** JWO-23: a crew's poster reporting ONE member's part (CrewProblem). The server names them in the report. */
  crewMember?: { id: string; name: string; /** JWO-05: they say they arrived and nobody proved it. */ notHere?: boolean } | null;
}

export const DisputeDialog = ({ jobId, side, open, onClose, onDisputed, jobTitle, crewMember }: DisputeDialogProps) => {
  // Re-render when the language or the Spanish words arrive (the titles and lines below read wordInLang).
  useLanguage();
  const [reason, setReason] = useState(crewMember?.notHere ? "no_show" : "");
  const [details, setDetails] = useState("");
  // Set once the member left the box too short or pressed Send without
  // enough words: only then does the hint turn --alert.
  const [detailsFlagged, setDetailsFlagged] = useState(false);
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const queryClient = useQueryClient();
  const reasons = disputeReasonsFor(side);
  const detailsOk = details.trim().length >= DISPUTE_DETAILS_MIN;

  // Known precondition codes get human copy; anything else keeps the raw
  // message (still more useful than a generic string when it is an RLS or
  // network failure). Raw Postgres codes like "dispute_already_open" were
  // reaching the toast verbatim — owner, 2026-08-25: "I'm trying to file a
  // dispute but it's not letting me".
  const getErrorMessage = (error: unknown) =>
    lifecycleErrorMessage(error) ??
    userFacingError(error, "Couldn’t file the dispute. Try again.");

  // Audit 11-20 night #17: photos are shrunk first (as job photos are); 5 MB is only the after-shrinking backstop.
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    const allowed = files.filter((f) => {
      if (!isAllowedUploadType(f, PROOF_PHOTO_TYPES)) {
        toast.error(unsupportedUploadCopy(f, "a JPG, PNG, WebP or HEIC photo"));
        return false;
      }
      return true;
    });
    const { ready, tooBig } = await shrinkDisputePhotos(allowed);
    for (const f of tooBig) {
      toast.error(`"${f.name}" is too large to attach, even after we shrank it. Try a screenshot of the photo instead.`);
    }
    setEvidenceFiles((prev) => [...prev, ...ready].slice(0, 5));
    input.value = "";
  };

  const removeFile = (index: number) => {
    setEvidenceFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // Synchronous in-flight guard. `submitting` is React state, so it does not
  // land until the NEXT render — two clicks inside one JS task both passed it
  // and both called `rpc_open_dispute`. The second blocked on the RPC's own
  // FOR UPDATE, then took its existing-dispute branch and stored every evidence
  // url a second time. The server is set-like about that now
  // (open_dispute_as, 20260915034822), and that is the guarantee; this stops
  // the second call being made at all, and is the same ref guard Apply Now,
  // hire, review, tip and the admin dispute actions already carry.
  const submittingRef = useRef(false);
  const handleSubmit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await submitOnce();
    } finally {
      submittingRef.current = false;
    }
  };

  /** One crew member's part goes through rpc_report_crew_member_problem (20261228154153), which checks them, opens the same
   *  report, and keeps their name and these words from the rest of the crew. So it never falls back to the ordinary
   *  report, which the whole crew reads: until it is deployed the poster is asked to try again. */
  const fileReport = async (words: string, evidence: string[]) => {
    if (crewMember) {
      const res = await supabase.rpc("rpc_report_crew_member_problem", { _job_id: jobId, _member_id: crewMember.id, _reason: words, _evidence_urls: evidence });
      if (isMissingRpcNamed(res.error, "rpc_report_crew_member_problem")) {
        throw new Error(wordInLang("jw.crewProblemNotYet", "Reporting one Helpr's part isn't ready yet. Try again in a few minutes."));
      }
      return { ...res, known: rpcErrorMessage("rpc_report_crew_member_problem", res.error) };
    }
    const res = await supabase.rpc("rpc_open_dispute", { _job_id: jobId, _reason: words, _evidence_urls: evidence });
    return { ...res, known: rpcErrorMessage("rpc_open_dispute", res.error) };
  };

  const submitOnce = async () => {
    if (!reason) {
      hapticError();
      toast.error("Select a reason.");
      return;
    }
    // The Submit button is already disabled without this, so reaching here
    // means the state changed under the click. Kept because the consequence of
    // filing short is not cosmetic — see DISPUTE_DETAILS_MIN.
    if (!detailsOk) {
      setDetailsFlagged(true);
      hapticError();
      toast.error("Tell us what happened. Our team decides from your words.");
      return;
    }
    hapticHeavy();
    setSubmitting(true);
    try {
      // Upload evidence photos. The proof-photos INSERT policy requires the
      // FIRST path segment to be the uploader's uid, so evidence must live
      // under `<uid>/disputes/<jobId>/…` — the old `disputes/<jobId>/…` shape
      // was rejected 400 by RLS on every single file, and the per-file
      // `continue` swallowed it, so disputes were filed with zero evidence and
      // the admin resolved them blind. Failures are now surfaced, not skipped.
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData?.user?.id;
      const evidenceUrls: string[] = [];
      let failedUploads = 0;
      for (const file of evidenceFiles) {
        // Extension comes from the file's MIME type, never its name — both
        // because a client-chosen name must never set a storage key's
        // extension (docs/OPEN.md LIVE DEFECT #5), and because the MIME map's
        // values are always plain [a-z0-9], which also keeps the stored URL's
        // path segment inside the server's anchored evidence check
        // ([^/?#]+…): a filename like "photo.jp#g" could otherwise put a `#`
        // in the object path, and the upload would succeed while the dispute
        // RPC then refused the URL with a misleading "not your upload" error.
        const ext = storageExtFor(file, "jpg");
        const path = `${uid}/disputes/${jobId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const { error: uploadError } = await supabase.storage.from("proof-photos").upload(path, file, { cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
        if (uploadError) {
          report(uploadError, { tags: { source: "DisputeDialog.uploadEvidence" } });
          failedUploads += 1;
          continue;
        }
        // Store the PATH, never a signed URL. A signed URL carries an `exp`
        // (this used to mint 365 days), so the row is correct the day it is
        // written and 400s forever after — no error at write, none at read,
        // just an empty box on the screen an admin decides the money from.
        // Both readers sign at display time via useProofPhotoUrls, and
        // dispute_evidence_url_ok accepts this shape as of 20260922172945.
        evidenceUrls.push(path);
      }
      // Evidence decides the dispute, so a silent partial upload is not
      // acceptable: stop and let them retry rather than filing short.
      if (failedUploads > 0) {
        hapticError();
        toast.error(
          `${failedUploads} of ${evidenceFiles.length} photo${evidenceFiles.length === 1 ? "" : "s"} didn’t upload. Try again.`,
        );
        setSubmitting(false);
        return;
      }

      const reasonText = composeDisputeReason(side, reason, details);

      // rpc_open_dispute is the ONE filing path: it writes the disputes row,
      // mirrors the jobs.dispute_* columns and flips status to 'disputed' in
      // one server transaction. There used to be a PGRST202 ("RPC not
      // deployed") fallback here that wrote status / disputed_at / disputed_by
      // straight onto jobs. It was unreachable (the RPC has been live since
      // long before this dialog shipped) and, since
      // 20260915033734_dispute_markers_server_owned, the database refuses
      // exactly that write from a client, so it could only ever fail.
      const { data: disputeId, error: rpcError, known } = await fileReport(reasonText, evidenceUrls);

      if (rpcError) throw known ? new Error(known) : rpcError;

      // The RPC returns the dispute's uuid. A null error is not proof it
      // filed — this is the one screen where "we said it worked and it did
      // not" freezes someone's money on a promise the database never made, so
      // the returned id is checked rather than discarded.
      if (!disputeId) {
        throw new Error(
          "This job couldn't be disputed — it may have already been resolved or closed. Refresh and try again.",
        );
      }

      // NO client-side admin fan-out. There used to be one here — read
      // `user_roles` for every admin, then bulk-INSERT a notification for
      // each — and it could never have worked. Both halves are refused by
      // RLS, and both refusals are silent:
      //
      //   1. `user_roles` has no SELECT policy for an ordinary user, so the
      //      read returns `{ data: [], error: null }`. The `if
      //      (adminRoles?.length)` guard then skipped the insert entirely, so
      //      even the error path never ran.
      //   2. The insert itself is 403 / 42501 — the only surviving
      //      `notifications` INSERT policies are admin-only and
      //      service-role-only (the two user-facing ones were dropped in
      //      20260403180249 and 20260412180149 and never recreated).
      //
      // Both verified against production on 2026-08-31 with an ordinary
      // authenticated account: the role read returned 0 rows, and a direct
      // insert for another user returned 42501. So no admin has ever received
      // an in-app notification for a filed dispute, and the `report()` on the
      // insert error never fired because the insert was never reached.
      //
      // Notifying is the SERVER's job, and it is the only place that can do
      // it: `rpc_open_dispute` is SECURITY DEFINER and already holds the job's
      // both-party ids. Routing it through `create-notification` would not
      // work either — that function allows self, admin, or a shared-job
      // counterparty, and a filer shares no job with an admin.
      //
      // That fan-out now lives in `rpc_open_dispute` (20260901032007).
      //
      // NO client-side Slack alert either, for exactly the same reason one
      // layer down. There used to be a `fireSlackAlert({ kind:
      // "dispute_filed" ... })` here; it invoked the `slack-ops-alert` edge
      // function from the browser with the filer's user JWT, and that function
      // accepts only `Bearer <CRON_SECRET>` or `Bearer <service-role key>`
      // (slack-ops-alert/index.ts:122-134). So every filing since launch got a
      // 401, inside a `.catch(report)` that kept the dialog reporting success,
      // and the ops channel has never seen a single dispute. A browser can
      // never hold either credential — the only way to make the call work
      // would be to remove the gate that stops anyone on the internet posting
      // into the ops channel.
      //
      // The alert is posted from `rpc_open_dispute` via pg_net instead
      // (20260902035447), which already holds the vaulted service-role key,
      // and it now also fires on a re-file that re-freezes escrow — a case the
      // browser call had no way to distinguish. `src/lib/slackAlerts.ts` was
      // deleted with this change rather than left behind: a helper that cannot
      // authenticate by construction is a trap, and it had already produced
      // this bug and the identical one in the cancel survey (20260831153813).

      hapticSuccess();
      // FILING CHANGED NOTHING ON SCREEN UNTIL A RELOAD (external QA,
      // 2026-09-06): the dialog closed, the card stayed in Done and still
      // offered "Open a Dispute", while the job was already `disputed`
      // server-side.
      //
      // `onDisputed` is Activity's `refresh`, and refresh() refetches the
      // VISIBLE tab's two queries only — the other tab's cached copy of the
      // same job, and every other cached surface that renders it, keep the
      // pre-dispute row until they are remounted. Worse, it is not awaited, so
      // the dialog unmounts before the round-trip lands and nothing is left to
      // report a failed refetch.
      //
      // Invalidate the whole `["activity"]` prefix instead — both tabs, cores
      // and details, active AND inactive — and AWAIT it before closing, so the
      // card the user is looking at when the dialog goes away is the card that
      // reflects the write. `onDisputed()` is still called: it is the caller's
      // own hook and may do more than refetch.
      //
      // Its own try/catch: the dispute IS filed by this point, and letting a
      // refetch failure fall into the handler below would toast "Couldn't file
      // the dispute" over a dispute that exists — the worst possible lie on
      // this screen. A stale card is recoverable; that message is not.
      try {
        await queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
      } catch (refreshErr) {
        report(refreshErr, { tags: { source: "DisputeDialog.invalidateAfterFile" }, context: { jobId } });
      }
      onDisputed();
      onClose();
    } catch (err: unknown) {
      hapticError();
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    // Escape, the overlay and Cancel do nothing while the filing is in
    // flight: closing mid-upload hid whether the dispute was filed.
    <Dialog open={open} onOpenChange={(o) => { if (!o && !submitting) onClose(); }}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
        {/* JOB-469: titled after the chip that opened it. "Something's not right" is the fix request's link, not this. */}
        <DialogHero title={crewMember?.notHere ? wordInLang("jw.crewNotHereTitle", `${crewMember.name} isn't here?`, { name: crewMember.name }) : crewMember ? wordInLang("jw.crewProblemTitle", `Something's not right with ${crewMember.name}'s work`, { name: crewMember.name }) : side === "helper" ?wordInLang("jw.dispute.titleHelpr", "Report a problem") : wordInLang("jw.dispute.titlePoster", "Dispute this job")} />
        <div className="space-y-3.5">
          {/* Board 54. The lede says what filing does to the money, per side
              (the per-side detail is in the box below). */}
          <p className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.9)" }}>
            {/* FTU-0527: the Helpr's chip says "Report a problem"; this says what it turns into. */}
            {crewMember?.notHere
              ? wordInLang("jw.crewNotHereLede", `${crewMember.name} said they arrived. Tell us what you see. ${crewMember.name} is told and can answer. The others can finish their parts, and your whole crew's pay stays on hold until our team decides.`, { name: crewMember.name })
              : crewMember
              ? wordInLang("jw.crewProblemLede", `Tell us what went wrong with ${crewMember.name}'s part. Only ${crewMember.name} and our team read it. The others can finish their parts, and your whole crew's pay stays on hold until our team decides.`, { name: crewMember.name })
              : side === "helper"
              ? wordInLang("jw.dispute.helprLede", "This opens a dispute on the job. Tell us what went wrong. Nothing moves while this is open.")
              : wordInLang("jw.dispute.posterLede", "Our team looks at what happened and decides who gets the money. Tell us what went wrong.")}
          </p>
          {jobTitle && (
            <div className="rounded-2xl bg-card border border-border px-4 py-3">
              <p className="font-sans font-semibold text-ds-14 leading-snug truncate" style={{ color: "hsl(var(--ink-deep))" }}>{jobTitle}</p>
            </div>
          )}

          <RadioCardList
              required
            label="What happened?"
            options={reasons.map((r) => ({ value: r.value, label: r.label }))}
            value={reason}
            onChange={setReason}
          />

          <div className="space-y-1.5">
            <Label htmlFor="dispute-details" className="font-sans font-semibold text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>
              Tell us a little more
            </Label>
            <Textarea
              id="dispute-details"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              onBlur={() => { if (details.trim().length > 0) setDetailsFlagged(true); }}
              placeholder="The more specific you are, the faster we can help…"
              rows={3}
              maxLength={1000}
              aria-required="true"
              aria-describedby="dispute-details-requirement"
              className="rounded-2xl bg-card border-border focus-visible:border-primary/40 font-sans text-ds-14 leading-relaxed"
            />
            {/* Says WHY it is required rather than just that it is. The
                requirement is not a form rule, it is the whole basis of the
                decision — and it is the only field an admin actually reads. */}
            <p
              id="dispute-details-requirement"
              className="font-sans text-ds-11"
              style={{ color: !detailsOk && detailsFlagged ? "hsl(var(--alert-ink))" : "hsl(var(--olivewood) / 0.8)" }}
            >
              {/* Neutral until the member has tried and come up short (lead,
                  2026-10-21): red before anyone typed read as an error they
                  had not made. */}
              {detailsOk
                ? "Our team reads this to decide."
                : detailsFlagged
                ? "Add a sentence or two. Our team decides from your words, so a reason on its own isn't enough."
                : "Our team decides from your words, so add a sentence or two."}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label className="font-sans font-semibold text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>
              Photos, up to 5
            </Label>
            <EvidenceThumbs files={evidenceFiles} onRemove={removeFile} />
            {evidenceFiles.length < 5 && (
              <label
                className="inline-flex items-center gap-1.5 text-ds-12 font-sans font-semibold cursor-pointer active:opacity-70 focus-within:ring-2 focus-within:ring-[hsl(var(--bark)/0.45)]"
                style={{ color: "hsl(var(--bark))" }}
              >
                <Upload className="w-3.5 h-3.5" /> {evidenceFiles.length === 0 ? "Add photos" : "Add more"}
                <HiddenFileInput accept="image/*" multiple onChange={handleFileChange} />
              </label>
            )}
          </div>

          <div
            className="rounded-2xl p-3 bg-card border border-border"
          >
            {/* CONSEQUENCE COPY IS PER-SIDE, because the consequence is.
                Since Q2362 (owner: never auto-release) `auto-resolve-disputes`
                never pays by silence: an expired dispute goes to Helpr support
                and the money stays held, whoever filed it. Both lists say so;
                the Helpr's used to promise the payment released on its own
                (JOBS2-31), the poster's "72 hours only" (JOBS2-32).

                No hour literal in the helper set, deliberately: the helper's
                own card renders the job's ACTUAL `dispute_deadline` via
                DeadlineCountdown, and a second hardcoded "72 hours" here is the
                pair that escrowTiming.copyParity.test.ts exists to stop
                drifting apart. */}
            <ul
              className="font-sans space-y-0.5 list-disc pl-4 leading-snug text-ds-12"
              style={{ color: "hsl(var(--olivewood) / 0.85)" }}
            >
              {side === "helper" ? (
                <>
                  <li>Nothing moves while this is open: the payment is <strong className="not-italic font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>frozen for both of you</strong>.</li>
                  <li>Filing does not speed your payout up. If nobody settles it by the deadline, our team decides, and the payment stays on hold until then.</li>
                  <li>If the person who posted this job asks support to decide, our team decides and nothing releases until then.</li>
                  <li>Evidence (photos, messages) makes your case stronger.</li>
                </>
              ) : (
                <>
                  <li>Payment <strong className="not-italic font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>stays on hold</strong> while this is open.</li>
                  <li>If unresolved in 72 hours, our team decides, and the payment stays on hold until then.</li>
                  {/* JOB-476: what can come back, before filing. refundAmount.ts keeps the card cost (owner 2026-10-14).
                      The one-time setup fee is retired (owner 2026-12-15, Q2895), so filing never names one. */}
                  <li>{wordInLang("jw.dispute.posterRefundBullet", "Our team can refund some or all of the job price. The card cost isn't refunded.")}</li>
                  <li>Evidence (photos, messages) makes your case stronger.</li>
                </>
              )}
            </ul>
            {/* JOB-493 (audit 1216): the two warning bullets ("False or frivolous..." and "3+ disputes...") closed both
                lists and read as a threat to the person who was wronged. They are one closing line now, after what
                matters (the hold, the deadline, what can come back, evidence). Same rules, same numbers
                (consequenceCopyParity.test.ts pins "3+ disputes in 30 days" to check_dispute_velocity). */}
            <p data-dispute-fair-use className="font-sans mt-2 leading-snug text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
              Please only file for a real problem. False disputes can lead to warnings or suspension, and 3+ disputes in 30 days flags an account for review.
            </p>
          </div>
        </div>
        <DialogFooter>
          <DialogSecondaryAction onClick={onClose} disabled={submitting}>Cancel</DialogSecondaryAction>
          {/* Board 54: "Open dispute" (FTU-0527; was "Send to Helpr support", JOBS3-53: "Helpr" alone is the other person here) is the olive commit, not the red
              destructive one. Filing deletes nothing; what it does to the
              money (held, frozen, the deadline) is stated in the box above.
              `!detailsOk` stays in the disable set, matching the RESPONSE box
              on the other side of this dispute (DisputedSection's Submit). */}
          <DialogPrimaryAction
            onClick={handleSubmit}
            disabled={submitting || !reason || !detailsOk}
          >
            {/* FTU-0527: it opens a dispute; our team decides only if nobody settles it (or someone asks). */}
            {submitting ? "Sending…" : wordInLang("jw.dispute.openDispute", "Open dispute")}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
