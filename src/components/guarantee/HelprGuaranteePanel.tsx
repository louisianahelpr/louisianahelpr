/**
 * Helpr Guarantee on the job page (owner 2026-10-27, "Redo first, then refund"; migration 20261027200455).
 *
 * The poster sees a short explainer, and for 48 hours after the job is done, "Not done right" (a note and up to 6
 * photos). The hired Helpr then sees the note and photos and answers: Accept fix with a day (today to 3 days out)
 * or Can't fix; after the fix, Mark fixed. The poster says It's fixed or Still not right. Each side sees where it
 * stands. While it is open the Helpr's pay waits; an admin decides anything not fixed, and a refund is of the job
 * price. No fee numbers anywhere (owner rule).
 */
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { endSentence } from "@/lib/endSentence";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ImagePlus, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useProofPhotoUrls } from "@/hooks/useProofPhotoUrls";
import { queryKeys } from "@/lib/queryKeys";
import {
  GUARANTEE_RULES,
  canAskForFix,
  fetchGuaranteeClaim,
  fetchGuaranteeDispute,
  guaranteeDisputeStage,
  fixDateChoices,
  fixDateLabel,
  guaranteeErrorText,
  helprAnswerGuarantee,
  markGuaranteeFixed,
  openGuaranteeClaim,
  posterAnswerGuarantee,
  uploadGuaranteePhotos,
  type GuaranteeClaim,
  type GuaranteeJob,
  guaranteeExplainerApplies,
  guaranteeClaimBy,
} from "@/lib/guarantee";
import { getLang, useLanguage } from "@/lib/i18n/language";
import { rpcErrorMessage } from "@/lib/guarantee/errorCopy";
import { shrinkDisputePhotos } from "@/lib/disputeEvidencePhotos";
import { formatUsd } from "@/components/money/MoneyNote";
import { outcomeHeadline } from "@/components/disputeTimeline/DisputeDecisionCard";
import "@/lib/i18n/enJobs";

// The summary panel's own card style (JobPageParts CARD): a card on a phone, a ruled section inside the panel from lg.
const CARD = "space-y-3 rounded-2xl border border-border bg-card p-4 lg:rounded-none lg:border-0 lg:border-t lg:!border-border lg:bg-transparent lg:p-0 lg:pt-4 lg:!shadow-none";

const laWhen = (d: Date) =>
  new Intl.DateTimeFormat(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
// JOB-483: answer-by times in Louisiana time, the clock the server enforces (laWhen), never the device's zone.
const when = (iso: string | null) => (iso ? laWhen(new Date(iso)) : "");

/** The poster's one-paragraph explainer (also in the Terms). A3-40: once the job is done, the window's end as a date. */
function GuaranteeExplainer({ job }: { job: GuaranteeJob }) {
  // Area 03 H4 (design audit 11-18): the poster's explainer in Spanish too (enJobs gu.*). Guard: src/test/area03JobsPosterPass2.test.tsx.
  const { t } = useLanguage();
  const by = guaranteeClaimBy(job);
  return (
    <p data-guarantee-explainer="" className="text-ds-13 text-muted-foreground">
      {/* Audit 12-1 #130: es-US times end in "a.m." / "p.m.", so the sentence ends once (endSentence), not "a.m..". */}
      {by ? endSentence(t("gu.tellBy", { when: laWhen(by) })) : t("gu.tellWithin")} {t("gu.explain")}
    </p>
  );
}

/** The card's title row, "Helpr Guarantee" in the reader's language. */
function GuaranteeTitle() {
  const { t } = useLanguage();
  return <p className="flex items-center gap-2 text-ds-15 font-semibold"><ShieldCheck className="h-4 w-4 text-primary" aria-hidden />{t("gu.title")}</p>;
}

function ClaimPhotos({ paths }: { paths: string[] }) {
  const { t } = useLanguage();
  const urls = useProofPhotoUrls(paths);
  if (paths.length === 0) return null;
  return (
    <div role="group" className="flex flex-wrap gap-2" aria-label={t("gu.photos")}>
      {urls.map((u, i) =>
        u ? <img key={paths[i]} src={u} alt={t("gu.photo", { n: i + 1 })} className="h-20 w-20 rounded-xl object-cover" /> : null,
      )}
    </div>
  );
}

/** JOB-473: a 56 px thumbnail of each picked photo, with an X to take it off. */
function PickedPhotos({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  const { t } = useLanguage();
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const made = files.map((f) => (typeof URL.createObjectURL === "function" ? URL.createObjectURL(f) : ""));
    setUrls(made);
    return () => made.forEach((u) => u && URL.revokeObjectURL?.(u));
  }, [files]);
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" data-guarantee-picked="">
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="relative h-14 w-14">
          {urls[i] ? <img src={urls[i]} alt={t("gu.photo", { n: i + 1 })} className="h-14 w-14 rounded-xl object-cover" /> : <span className="block h-14 w-14 rounded-xl bg-muted" />}
          <button
            type="button"
            aria-label={t("gu.removePhoto", { n: i + 1 })}
            onClick={() => onRemove(i)}
            className="absolute -right-2 -top-2 inline-flex h-6 w-6 items-center justify-center rounded-full border border-border bg-card shadow-sm"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** JOB-473: while the note is short, say how much more it needs (the server's 15-character minimum). */
function shortNoteHint(t: ReturnType<typeof useLanguage>["t"], note: string): string | null {
  const more = GUARANTEE_RULES.noteMin - note.trim().length;
  if (more <= 0) return null;
  return more === 1 ? t("gu.noteMoreOne") : t("gu.noteMore", { n: more });
}

function useGuaranteeAction(jobId: string) {
  const qc = useQueryClient();
  return (fn: () => Promise<unknown>, done: string, failed?: (e: unknown) => string) =>
    ({
      mutationFn: fn,
      onSuccess: () => {
        toast(done);
        void qc.invalidateQueries({ queryKey: ["guarantee", jobId] });
        void qc.invalidateQueries({ queryKey: queryKeys.jobs.all });
        // JOB-457: the guarantee RPCs never touch the jobs row and only notify the OTHER side, so the person who
        // tapped gets no realtime wake-up. Needs You, the card's line and Home's to-do read the activity cores
        // (60 s staleTime): refresh them now, and Home's badge read with them.
        void qc.invalidateQueries({ queryKey: queryKeys.activity.all });
        void qc.invalidateQueries({ queryKey: ["needs-you"] });
      },
      onError: (e: unknown) => toast.error(failed ? failed(e) : guaranteeErrorText(e)),
    }) as const;
}

function AskForFix({ job, userId }: { job: GuaranteeJob; userId: string }) {
  const { t } = useLanguage();
  // JOB-461: the Done card's "Not done right" lands here with #guarantee-fix: the form is already open, and in view.
  const [open, setOpen] = useState(() => typeof window !== "undefined" && window.location.hash === "#guarantee-fix");
  useEffect(() => {
    if (window.location.hash === "#guarantee-fix") document.getElementById("guarantee")?.scrollIntoView({ block: "center" });
  }, []);
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const action = useGuaranteeAction(job.id);
  const badPhoto = rpcErrorMessage("rpc_guarantee_open", "guarantee_bad_photo");
  const send = useMutation(
    action(
      async () => {
        const paths = await uploadGuaranteePhotos(userId, job.id, files);
        return openGuaranteeClaim(job.id, note.trim(), paths);
      },
      t("gu.sentAsk"),
      // JOB-473: the photo failure points at the X each photo now has.
      (e) => (guaranteeErrorText(e) === badPhoto ? t("gu.photoNotUploaded") : guaranteeErrorText(e)),
    ),
  );
  // JOB-473 / JOB-480: photos are shrunk first (as the dispute dialog does), and a second pick ADDS to the first.
  const pick = async (input: HTMLInputElement) => {
    const picked = Array.from(input.files ?? []);
    input.value = "";
    const { ready, tooBig } = await shrinkDisputePhotos(picked);
    for (const f of tooBig) toast.error(t("gu.photoTooBig", { name: f.name }));
    setFiles((prev) => [...prev, ...ready].slice(0, GUARANTEE_RULES.maxPhotos));
  };
  const hint = shortNoteHint(t, note);
  if (!open) {
    return (
      <Button type="button" variant="outline" className="w-full rounded-full" onClick={() => setOpen(true)}>
        {t("gu.notDoneRight")}
      </Button>
    );
  }
  return (
    <div className="space-y-3" data-guarantee-form="">
      <div className="space-y-1.5">
        <Label htmlFor="guarantee-note">{t("gu.whatWrong")}</Label>
        <Textarea
          id="guarantee-note"
          value={note}
          maxLength={GUARANTEE_RULES.noteMax}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("gu.notePlaceholder")}
          aria-describedby={hint ? "guarantee-note-hint" : undefined}
        />
        {hint && <p id="guarantee-note-hint" className="text-ds-13 text-muted-foreground" data-guarantee-hint="">{hint}</p>}
      </div>
      <div className="space-y-1.5">
        <p className="text-ds-14 font-medium">{t("gu.photosUpTo", { n: GUARANTEE_RULES.maxPhotos })}</p>
        <PickedPhotos files={files} onRemove={(i) => setFiles((prev) => prev.filter((_, k) => k !== i))} />
        {files.length < GUARANTEE_RULES.maxPhotos && (
          <label
            htmlFor="guarantee-photos"
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-4 text-ds-14 font-semibold focus-within:ring-2 focus-within:ring-ring"
          >
            <ImagePlus className="h-4 w-4" aria-hidden />
            {t("gu.addPhotos")}
            <HiddenFileInput id="guarantee-photos" accept="image/*" multiple onChange={(e) => void pick(e.target)} />
          </label>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" className="rounded-full" disabled={send.isPending} onClick={() => setOpen(false)}>
          {t("gu.cancel")}
        </Button>
        <Button type="button" variant="primary" className="rounded-full" disabled={!!hint || send.isPending} onClick={() => send.mutate()}>
          {send.isPending ? t("gu.sending") : t("gu.askFix")}
        </Button>
      </div>
    </div>
  );
}

/**
 * JOB-460: 'disputed' is a claim's final status, so once our team took it over the panel reads the linked dispute:
 * still deciding, decided with the money not moved yet, or settled with the amounts execute-dispute-split stamped.
 */
function TakenOver({ claim, side }: { claim: GuaranteeClaim; side: "poster" | "helpr" }) {
  const { t } = useLanguage();
  const dispute = useQuery({
    queryKey: ["guarantee", claim.job_id, "dispute", claim.dispute_id],
    queryFn: () => fetchGuaranteeDispute(claim.dispute_id as string),
    enabled: claim.status === "disputed" && !!claim.dispute_id,
  });
  const d = claim.status === "disputed" ? dispute.data : null;
  const stage = guaranteeDisputeStage(d);
  if (stage === "closed") return <p className="text-ds-14">{t("gu.closed")}</p>;
  if (stage === "processing") return <p className="text-ds-14" data-guarantee-outcome="processing">{t("gu.processing")}</p>;
  if (stage === "settled" && d) {
    const cents = side === "poster" ? d.execution_refund_cents : d.execution_helper_cents;
    const line =
      side === "poster"
        ? cents && cents > 0 ? t("gu.p.backToYou", { amount: formatUsd(cents) }) : cents === 0 ? t("gu.p.noRefund") : null
        : cents && cents > 0 ? t("gu.h.takeHome", { amount: formatUsd(cents) }) : cents === 0 ? t("gu.h.noPay") : null;
    return (
      <div className="space-y-1" data-guarantee-outcome="settled">
        <p className="text-ds-15 font-semibold">{outcomeHeadline(side, d.payout_split, cents != null)}</p>
        {line && <p className="text-ds-14 tabular-nums">{line}</p>}
      </div>
    );
  }
  return <p className="text-ds-14">{side === "poster" ? t("gu.p.deciding") : t("gu.h.deciding")}</p>;
}

function PosterView({ claim, jobId }: { claim: GuaranteeClaim; jobId: string }) {
  const { t } = useLanguage();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const action = useGuaranteeAction(jobId);
  const fixed = useMutation(action(() => posterAnswerGuarantee(claim.id, true, null), t("gu.p.settledToast")));
  const reject = useMutation(action(() => posterAnswerGuarantee(claim.id, false, note.trim()), t("gu.sentTeam")));
  const hint = shortNoteHint(t, note);
  switch (claim.status) {
    case "awaiting_helpr":
      return <p className="text-ds-14">{endSentence(t("gu.p.awaiting", { when: when(claim.helpr_answer_by) }))}</p>;
    case "fix_scheduled":
      return <p className="text-ds-14">{t("gu.p.fixOn", { day: claim.fix_date ? fixDateLabel(claim.fix_date) : t("gu.p.dayPicked") })}</p>;
    case "fixed":
      return (
        <div className="space-y-3">
          <p className="text-ds-14">{endSentence(t("gu.p.fixedLook", { when: when(claim.poster_answer_by) }))} {t("gu.p.fixedDefault")}</p>
          {rejecting ? (
            <div className="space-y-2">
              <Label htmlFor="guarantee-reject">{t("gu.p.stillWhat")}</Label>
              <Textarea
                id="guarantee-reject"
                value={note}
                maxLength={GUARANTEE_RULES.noteMax}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("gu.p.stillPlaceholder")}
                aria-describedby={hint ? "guarantee-reject-hint" : undefined}
              />
              {hint && <p id="guarantee-reject-hint" className="text-ds-13 text-muted-foreground">{hint}</p>}
              <Button type="button" variant="primary" className="rounded-full" disabled={!!hint || reject.isPending} onClick={() => reject.mutate()}>
                {reject.isPending ? t("gu.sending") : t("gu.p.sendTeam")}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="rounded-full" onClick={() => setRejecting(true)}>
                {t("gu.p.stillNotRight")}
              </Button>
              <Button type="button" variant="primary" className="rounded-full" disabled={fixed.isPending} onClick={() => fixed.mutate()}>
                {t("gu.p.itsFixed")}
              </Button>
            </div>
          )}
        </div>
      );
    case "escalating":
    case "disputed":
      return <TakenOver claim={claim} side="poster" />;
    default:
      return claim.close_reason === "job_moved_on" ? null : <p className="text-ds-14">{t("gu.p.settledFixed")}</p>;
  }
}

function HelprView({ claim, jobId }: { claim: GuaranteeClaim; jobId: string }) {
  const { t } = useLanguage();
  const days = fixDateChoices();
  const [day, setDay] = useState<string>(days[1] ?? days[0]);
  const [cantFix, setCantFix] = useState(false);
  const action = useGuaranteeAction(jobId);
  const accept = useMutation(action(() => helprAnswerGuarantee(claim.id, true, day), t("gu.h.acceptToast")));
  const decline = useMutation(action(() => helprAnswerGuarantee(claim.id, false, null), t("gu.sentTeam")));
  const fixed = useMutation(action(() => markGuaranteeFixed(claim.id), t("gu.h.fixedToast")));
  switch (claim.status) {
    case "awaiting_helpr":
      return (
        <div className="space-y-3">
          <p className="text-ds-14 font-semibold">{t("gu.h.saysNot")}</p>
          <p className="whitespace-pre-line text-ds-14 [overflow-wrap:anywhere]">{claim.note}</p>
          <ClaimPhotos paths={claim.photo_paths} />
          {/* F31: helpr_answer_by is when the ANSWER is due (the Terms: "48 hours to pick a day to fix it (within 3
              days)"); it read "fix it by <that time>" over chips running past it. */}
          <p className="text-ds-13 text-muted-foreground">{endSentence(t("gu.h.answerBy", { when: when(claim.helpr_answer_by) }))} {t("gu.h.pickDay")}</p>
          <div role="radiogroup" aria-label={t("gu.h.dayToFix")} className="flex flex-wrap gap-2">
            {days.map((d) => (
              // JOB-492 (audit 1216): the picked day was a solid "primary" button beside the "Accept fix" primary, so the
              // Helpr saw two primaries. It is an outline chip with a check now; "Accept fix" is the only primary.
              <Button key={d} type="button" size="sm" role="radio" aria-checked={day === d} variant="outline" data-fix-day-selected={day === d ? "" : undefined}
                className={day === d ? "rounded-full border-2 border-primary text-foreground" : "rounded-full"} onClick={() => setDay(d)}>
                {day === d ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
                {fixDateLabel(d)}
              </Button>
            ))}
          </div>
          {cantFix ? (
            <div className="space-y-2">
              <p className="text-ds-13">{t("gu.h.cantFixNote")}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" className="rounded-full" disabled={decline.isPending} onClick={() => decline.mutate()}>
                  {t("gu.h.yesCant")}
                </Button>
                <Button type="button" variant="ghost" className="rounded-full" onClick={() => setCantFix(false)}>
                  {t("gu.back")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="rounded-full" onClick={() => setCantFix(true)}>
                {t("gu.h.cantFix")}
              </Button>
              <Button type="button" variant="primary" className="rounded-full" disabled={accept.isPending} onClick={() => accept.mutate()}>
                {t("gu.h.acceptFix")}
              </Button>
            </div>
          )}
        </div>
      );
    case "fix_scheduled":
      return (
        <div className="space-y-3">
          <p className="text-ds-14">{t("gu.h.fixingOn", { day: claim.fix_date ? fixDateLabel(claim.fix_date) : t("gu.h.dayYouPicked") })}</p>
          <Button type="button" variant="primary" className="rounded-full" disabled={fixed.isPending} onClick={() => fixed.mutate()}>
            {t("gu.h.markFixed")}
          </Button>
        </div>
      );
    case "fixed":
      return <p className="text-ds-14">{endSentence(t("gu.h.posterLooks", { when: when(claim.poster_answer_by) }))} {t("gu.h.noAnswerFixed")}</p>;
    case "escalating":
    case "disputed":
      return <TakenOver claim={claim} side="helpr" />;
    default:
      return claim.close_reason === "job_moved_on" ? null : <p className="text-ds-14">{t("gu.h.settled")}</p>;
  }
}

export function HelprGuaranteePanel({ job, userId, side }: { job: GuaranteeJob; userId: string; side: "poster" | "helpr" | null }) {
  const { t } = useLanguage();
  // A claim exists only on a finished one-Helpr job: nothing to read before that (the poster still sees the explainer).
  const enabled = !!side && job.status !== "open" && !job.is_group_job;
  const claim = useQuery({ queryKey: ["guarantee", job.id], queryFn: () => fetchGuaranteeClaim(job.id), enabled });
  // JOB-457 (fix queue 12-03 Q3-27): Home's Guarantee to-do opens /jobs/:id#guarantee; once the request has loaded,
  // bring this panel into view (JobPage's wrapper carries the id).
  useEffect(() => {
    if (claim.data && window.location.hash === "#guarantee") document.getElementById("guarantee")?.scrollIntoView({ block: "center" });
  }, [claim.data]);
  if (side === "poster" && !job.is_group_job && !enabled) {
    // JA-28: an open job (posted, not yet worked) cannot use the guarantee: no explainer yet.
    if (!guaranteeExplainerApplies(job)) return null;
    return (
      <section aria-label={t("gu.title")} data-guarantee-panel="poster" className={CARD}>
        <GuaranteeTitle />
        <GuaranteeExplainer job={job} />
      </section>
    );
  }
  if (!enabled || claim.isLoading) return null;
  const c = claim.data ?? null;
  if (side === "helpr") {
    if (!c) return null;
    return (
      <section aria-label={t("gu.title")} data-guarantee-panel="helpr" className={CARD}>
        <GuaranteeTitle />
        <HelprView claim={c} jobId={job.id} />
      </section>
    );
  }
  const ask = !claim.isError && canAskForFix(job, userId, c);
  // JA-28: with no claim, the explainer only where the guarantee applies (Working to 48 h after Done, no open dispute).
  if (!c && !ask && !guaranteeExplainerApplies(job)) return null;
  return (
    <section aria-label={t("gu.title")} data-guarantee-panel="poster" className={CARD}>
      <GuaranteeTitle />
      {c ? <PosterView claim={c} jobId={job.id} /> : <GuaranteeExplainer job={job} />}
      {ask && <AskForFix job={job} userId={userId} />}
    </section>
  );
}
