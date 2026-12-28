import { useEffect, useState, useRef, type ReactNode } from "react";
import { ID_VERIFIED_LABEL, ID_VERIFIED_PILL_STYLE, IdVerifiedShield } from "@/components/profile/IdVerifiedPill";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { scanMessage, type DetectedViolation } from "@/lib/messageScanner";
import { ViolationDialog } from "@/components/richMessageInput/ViolationDialog";
import { MessageSquare, TriangleAlert } from "lucide-react";
import { userFacingError } from "@/lib/userFacingError";
import { bookableDays, offerResponseDeadline, jobOfferCutoff, OFFER_MAX_WINDOW_HOURS, windowBookedDay } from "@/lib/offerDeadline";
import { UserAvatar } from "@/components/UserAvatar";
import { formatJobDate } from "@/lib/dateUtils";
import { jobStartTimeLabel } from "@/lib/jobDate";
import { formatPriceExact, seriesSummary } from "@/lib/format";
import { STAR_ON_CLS } from "@/lib/starColor";
import { Star } from "lucide-react";
import { readCardHoldLine } from "@/lib/cardHoldRead";
import { hasDateWindow, jobDayLabel, jobLastDay } from "@/lib/jobDateWindow";
import "@/lib/i18n/enJobPoster";
import { useLanguage, type t as tFn } from "@/lib/i18n/language";
import { clearOfferDraft, clearOfferResume, isPosterIdRefusalOrItsWords, noteOfferResume, openPosterIdCheckForRefusalOrWords, posterIdFirstLine, readOfferDraft, saveOfferDraft, usePosterIdComesFirst, whenPosterVerifiedAfterIdSheet } from "@/lib/posterIdAtOffer";

type Props = {
  open: boolean;
  helperName: string;
  /** `day`: the one picked on an "any day this week" job (JPO-09); left out on every other job. */
  onConfirm: (deadlineHours: number, message?: string, day?: string) => Promise<void> | void;
  onClose: () => void;
  /** The job being hired into. The answer-by time never runs past its start
   *  (server rule, accept_application 20261005184940), so the line under the
   *  picker says so when the start comes first. */
  job?: {
    id?: string | null;
    date_needed?: string | null;
    /** Q2408: an "Any time this week" job's last day; the posted "when" prints the window. */
    date_window_end?: string | null;
    start_time?: string | null;
    title?: string | null;
    budget?: number | null;
    is_group_job?: boolean | null;
    urgent_fee?: number | null;
    is_flexible_schedule?: boolean | null;
    recurrence_days?: number[] | null;
    recurrence_interval?: string | null;
    recurrence_weeks?: number | null;
    recurrence_end_date?: string | null;
    payment_status?: string | null;
  } | null;
  /** The day/time this applicant suggested when applying (owner 2026-10-23). Hiring them agrees to it:
   *  the dialog says so plainly before the button, and the server moves the job
   *  (accept_application_at_suggested_time, 20261023134752). null = they said the job's time works. */
  suggestedTime?: { date: string; time: string | null } | null;
  /** Board 29: who is being hired, as the applicant card already has it (no new read). */
  helper?: { userId?: string | null; avatarUrl?: string | null; idVerified?: boolean | null; avgRating?: number | null; reviewCount?: number | null } | null;
  /** FTU-1701 (audit 12-03): the application being hired. A send that does not go out (the poster's ID check, a
   *  dropped connection) keeps the message and window under it, and this sheet fills them back in next time. */
  draftKey?: string | null;
};

/** JOB-178 (fix queue 1203 Q4-58): the windows in the reader's language; `window` is the bare label the line under the
 *  picker says back, `label` adds the "(recommended)" tag on 24 hours. */
const DEADLINE_HOURS = [1, 2, 4, 8, 12, 24, 48];
function deadlineOptionsIn(t: typeof tFn) {
  return DEADLINE_HOURS.map((h) => {
    const window = h === 1 ? t("jp.hire.hour1") : t("jp.hire.hoursN", { n: h });
    return { value: String(h), window, label: h === 24 ? t("jp.hire.recommended", { window }) : window };
  });
}

/** Bold the one {slot} of a translated sentence without splitting it into pieces a translator can't reorder. */
const SLOT = "\u0001";
function withBold(text: string, bold: ReactNode): ReactNode {
  const [before, after = ""] = text.split(SLOT);
  return <>{before}{bold}{after}</>;
}

/**
 * The windows a poster can pick, as the server will apply them (F16, audit 2026-10-28). The server
 * sets min(chosen, 48 h, the start) (offerResponseDeadline), so a window that runs past the start
 * was never really on offer: listing "24 hours" for a job 10 hours out showed two deadlines for one
 * offer. Only the windows that end before the start are listed, and when the start cuts any of
 * them off, one "Until it starts, <time>" choice stands for all of those. It sends 48, which the
 * server reads as "until the start".
 */
function deadlineChoices(hoursLeft: number, startLabel: string | null, t: typeof tFn) {
  const deadlineOptions = deadlineOptionsIn(t);
  const fit = deadlineOptions.filter((o) => Number(o.value) < hoursLeft);
  if (fit.length === deadlineOptions.length || !startLabel) return fit.length ? fit : deadlineOptions;
  const until = t("jp.hire.untilStarts", { when: startLabel });
  return [...fit, { value: String(OFFER_MAX_WINDOW_HOURS), window: until, label: until }];
}

/**
 * JOB-181 (fix queue 1203 Q4-58): the window picked for the poster. 24 hours when it ends at least 2 hours before the
 * start; else the longest listed window that does, so there is still time to hire someone else if they don't answer;
 * "Until it starts" (the last choice) only when nothing shorter leaves that room.
 */
export function defaultDeadlineHours(options: { value: string }[], hoursLeft: number): string {
  const roomy = options.map((o) => Number(o.value)).filter((h) => h <= 24 && h <= hoursLeft - 2);
  return roomy.length ? String(Math.max(...roomy)) : options[options.length - 1].value;
}

/** The refusal already starts "Couldn't send" (JOBS3-49), in either language. JPO-28: with a straight or a curly mark. */
const SAYS_COULDNT_SEND = /^(couldn['’]t send|no se pudo enviar)/i;
/** "Tue 3:00 PM" in Louisiana time, as the Helpr's notice says the answer-by. */
function louisianaTime(at: Date, lang: string): string {
  return at.toLocaleString(lang === "es" ? "es-US" : "en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }).replace(",", "");
}

export const ResponseDeadlineDialog = ({ open, helperName, onConfirm, onClose, job: postedJob, helper, suggestedTime, draftKey }: Props) => {
  const { t, lang } = useLanguage();
  const posterIdFirst = usePosterIdComesFirst(open);
  // Hiring someone who suggested another day/time agrees to it, so everything below (the
  // "when" line, the answer-by clamp to the start) reads the job as it will be once hired.
  // JPO-09: a hire books ONE day. On an "any day this week" job the poster picks it. It opens on the
  // first day they could still cancel free (windowBookedDay), a nearer one being theirs to choose.
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const picksDay = !suggestedTime && hasDateWindow(postedJob);
  const days = picksDay ? bookableDays(postedJob) : [];
  const day = days.length === 0 ? null : pickedDay && days.includes(pickedDay) ? pickedDay : days.find((d) => d === windowBookedDay(postedJob)) ?? days[0];
  const job = postedJob && suggestedTime
    ? { ...postedJob, date_needed: suggestedTime.date, start_time: suggestedTime.time ?? postedJob.start_time ?? null }
    : postedJob && day
    ? { ...postedJob, date_needed: day, date_window_end: null }
    : postedJob && picksDay
    ? { ...postedJob, date_needed: jobLastDay(postedJob), date_window_end: null }
    : postedJob;
  // Built from the suggestion alone too, so the note never hides when the job row is missing.
  const suggestedLabel = suggestedTime
    ? [formatJobDate(suggestedTime.date), suggestedTime.time ? jobStartTimeLabel(suggestedTime.time) : null].filter(Boolean).join(" at ")
    : null;
  const postedWhen = postedJob?.date_needed
    ? [jobDayLabel(postedJob), jobStartTimeLabel(postedJob.start_time, postedJob.is_flexible_schedule)].filter(Boolean).join(" at ")
    : null;
  const first = helperName.trim().split(/\s+/)[0] || helperName;
  // The job price shown only when it is the whole charge for this Helpr: not a crew (split) and no
  // urgent bonus on top (truth rule: never a number that isn't what was paid for this hire).
  const price = job && !job.is_group_job && !(Number(job.urgent_fee) > 0) && Number(job.budget) > 0 ? Number(job.budget) : null;
  // A series charges its first visit at post and each later visit before it comes (charge-recurring-visits).
  const series = !!job?.recurrence_days?.length;
  // A2-C41: "Weekly · 4 visits until Nov 21": every visit this hire covers, not only the first date.
  const seriesLine = job ? seriesSummary(job) : null;
  // Only a funded job can be hired into (trg_job_funded_before_award); the note claims payment only then.
  const funded = !job?.payment_status || ["escrow", "payout_pending", "released"].includes(job.payment_status);
  const them = first === "Helpr" ? t("jp.hire.yourHelpr") : first;
  const when = job?.date_needed ? [hasDateWindow(job) ? formatJobDate(job.date_needed) : jobDayLabel(job), jobStartTimeLabel(job.start_time, job.is_flexible_schedule)].filter(Boolean).join(" · ") : null;
  // The job's start (or the end of its day), and the windows that end before it.
  const cutoff = job ? jobOfferCutoff(job.date_needed, job.start_time) : null;
  const startLabel = cutoff
    ? cutoff.toLocaleString(lang === "es" ? "es-US" : "en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" })
    : null;
  const hoursLeft = cutoff ? (cutoff.getTime() - Date.now()) / 3_600_000 : Infinity;
  const options = deadlineChoices(hoursLeft, startLabel, t);
  const defaultHours = defaultDeadlineHours(options, hoursLeft);
  const [picked, setHours] = useState<string | null>(null);
  const hours = picked && options.some((o) => o.value === picked) ? picked : defaultHours;
  const [message, setMessage] = useState("");
  // FTU-0260 (audit 12-16): the optional message sits behind one link so Hire fits on a phone; words kept from a
  // draft show the box at once.
  const [messageOpen, setMessageOpen] = useState(false);
  // FTU-1701: back from the ID check (Stripe on the web leaves this page), the poster's words and window are still here.
  useEffect(() => {
    if (!open) return;
    const draft = readOfferDraft(draftKey);
    if (!draft) return;
    if (draft.message) setMessage(draft.message);
    if (draft.hours) setHours(draft.hours);
  }, [open, draftKey]);
  const [submitting, setSubmitting] = useState(false);
  // The failure reason, rendered INSIDE the dialog. onConfirm throws on any
  // failure (server award gate, job no longer open, missing state) — a toast
  // alone is transient and sits behind this open dialog, which is how a poster
  // tapped Send four times against the jobs_award_gate refusal with no visible
  // response at all. The dialog stays open and Send re-enables for a retry.
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // JOB-170: a refusal for the poster's own ID is a step, shown as a plain line, gone once they are verified.
  const [idStep, setIdStep] = useState<string | null>(null);
  useEffect(() => (idStep ? whenPosterVerifiedAfterIdSheet(() => setIdStep(null)) : undefined), [idStep]);
  // JOBS3-46: the amount on a held card is the hold's own (job_card_holds.amount_cents, what capture_hold charges,
  // less a setup fee already paid elsewhere). Not on a crew: its total is not this one Helpr's. Unread: no amount.
  const holdJobId = open && postedJob?.payment_status === "held" && !postedJob.is_group_job ? postedJob.id ?? null : null;
  // JOB-200 (audit 12-03): undefined while the hold is being read, so the line keeps its shape and the amount fills
  // in place (it used to reflow from "charged when" to "charged $42.30 when" under the poster's eyes).
  const [heldCents, setHeldCents] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    setHeldCents(undefined);
    if (!holdJobId) return;
    let alive = true;
    void readCardHoldLine(holdJobId).then((line) => { if (alive) setHeldCents(line.amountCents); });
    return () => { alive = false; };
  }, [holdJobId]);
  const [violations, setViolations] = useState<DetectedViolation[] | null>(null);
  // The line under the picker says the window back without the picker's "(recommended)" tag (area 11b M9).
  const selectedLabel = options.find((o) => o.value === hours)?.window ?? t("jp.hire.hoursN", { n: hours });
  const planned = job ? offerResponseDeadline(parseInt(hours), job) : null;
  const capped = !!planned?.ok && planned.cappedByStart;
  // Sentence start: "Hallie can…", "Your Helpr can…".
  const They = them.charAt(0).toUpperCase() + them.slice(1);

  // Synchronous in-flight guard: `disabled={state}` cannot stop two clicks in one frame (see useApplyFlow).
  const sendingRef = useRef(false);
  const handleConfirm = async () => {
    if (sendingRef.current) return;
    // SAME CONTRACT AS MESSAGES. The server scans this offer message the way
    // it scans a chat message and, when it trips a rule, withholds it: the
    // text moves to a server-only column and `offer_message_flagged_hidden` is
    // set (Q1206; `flagged_hidden` is the applicant's note) — the helpr never
    // sees it. The poster got a success
    // path and no hint that the sentence they wrote had been withheld. Messages
    // has always blocked the same content BEFORE sending and named the words
    // that caused it; this is that scanner and that dialog. The server-side
    // scan is untouched — a direct API call, a stale client and a race all
    // still hit it.
    if (message.trim()) {
      const found = scanMessage(message);
      if (found.length > 0) {
        setViolations(found);
        return;
      }
    }
    sendingRef.current = true;
    setSubmitting(true);
    setErrorMessage(null);
    setIdStep(null);
    try {
      if (day) await onConfirm(parseInt(hours), message.trim() || undefined, day);
      else await onConfirm(parseInt(hours), message.trim() || undefined);
      clearOfferDraft(draftKey);
      clearOfferResume();
    } catch (err) {
      // FTU-1701: the offer did not go out; keep what was typed for the next try (the ID check may leave this page).
      saveOfferDraft(draftKey, { message, hours });
      // Refused for the poster's ID: once verified, the Posted list reopens this sheet for the same application.
      const posterIdRefused = isPosterIdRefusalOrItsWords(err);
      if (draftKey && postedJob?.id && posterIdRefused) noteOfferResume({ jobId: postedJob.id, applicationId: draftKey });
      // FTU-0741 / FTU-0236: not a red "Couldn't send:" under the ID sheet (two modals, two messages). This sheet closes
      // and the ID sheet is the one thing on screen; what was typed is kept above. Only when the ID sheet really opened:
      // otherwise the words below say why, so the poster is never left with nothing.
      // A sheet module that failed to load answers false: the refusal's words then stay in this sheet.
      if (posterIdRefused && (await openPosterIdCheckForRefusalOrWords(err).catch(() => false))) {
        setErrorMessage(null);
        onClose();
        return;
      }
      // Surface the thrown reason inline. The confirm callback throws
      // human-readable messages (award-gate refusals via
      // posterAwardBlockMessage, RPC guard copy); anything without one gets
      // the generic backstop so a failure never dies silently with the
      // dialog stuck open and no explanation.
      const msg = userFacingError(err, t("jp.hire.sendFailed"));
      // Inline only (role="alert" announces it): a toast said the same words again on top (audit 2026-10-30).
      if (isPosterIdRefusalOrItsWords(err)) setIdStep(msg);
      else setErrorMessage(msg);
    } finally {
      sendingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setErrorMessage(null);
    setIdStep(null);
    onClose();
  };

  return (
    <>
      {/* Portalled sibling, not a child of this dialog's content: a nested
          Radix modal inside an open one inherits `pointer-events: none` from
          <body> and renders inert. */}
      <ViolationDialog violations={violations} onOpenChange={(o) => { if (!o) setViolations(null); }} />
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent>
        <DialogHero title={t("jp.hire.title", { name: them })} />
        <div className="space-y-4">
          {/* Lede in the same serif-italic olivewood every other money/offer
              dialog opens with (TipDialog, InstantPayoutDialog). This dialog
              was the one all-grayscale member of that set. It now says so
              through DialogBody rather than restating the tokens, which is
              how it had drifted to olivewood/0.85 while the confirm sheet
              beside it used /0.8. */}
          {/* Board 29: the job and the Helpr, then what was paid. Charged at post (owner 2026-10-21,
              friction 2), so hiring charges nothing new: the note says so, the amount in rust. */}
          {(job?.title || when) && (
            <div className="rounded-ds-md border border-border bg-card p-3">
              {job?.title && <p className="font-sans text-ds-15 font-bold text-foreground">{job.title}</p>}
              {when && <p className="font-sans text-ds-13 text-muted-foreground">{when}</p>}
              {day && (
                <div className="mt-2 space-y-1.5" data-hire-pick-day="">
                  <p className="font-sans text-ds-13 text-foreground">{t("jp.hire.whichDay")}</p>
                  <Select value={day} onValueChange={setPickedDay}>
                    <SelectTrigger aria-label={t("jp.hire.whichDay")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {days.map((d) => (
                        <SelectItem key={d} value={d}>{formatJobDate(d)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="font-sans text-ds-13 text-muted-foreground">{t("jp.hire.otherDaysBack")}</p>
                </div>
              )}
              {seriesLine && <p className="font-sans text-ds-13 text-muted-foreground" data-hire-series="">{seriesLine}</p>}
              <div className="mt-3 flex items-center gap-3 border-t border-border pt-3">
                <UserAvatar userId={helper?.userId} src={helper?.avatarUrl} name={helperName} pixelSize={40} aria-hidden className="h-10 w-10 shrink-0" />
                <div className="min-w-0">
                  <p className="font-sans text-ds-15 font-semibold text-foreground">{helperName}</p>
                  <p className="flex flex-wrap items-center gap-x-2 font-sans text-ds-12 text-muted-foreground">
                    {helper?.idVerified && (
                      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5" style={ID_VERIFIED_PILL_STYLE}><IdVerifiedShield className="h-3.5 w-3.5" />{ID_VERIFIED_LABEL}</span>
                    )}
                    {Number(helper?.reviewCount) > 0 && Number(helper?.avgRating) > 0 && (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Star className={`h-3.5 w-3.5 ${STAR_ON_CLS}`} aria-hidden />
                        {Number(helper!.avgRating).toFixed(1)} · {helper!.reviewCount === 1 ? t("jp.hire.review1") : t("jp.hire.reviewN", { n: Number(helper!.reviewCount) })}
                      </span>
                    )}
                  </p>
                </div>
              </div>
            </div>
          )}
          {suggestedTime && (when || suggestedLabel) && (
            <div
              role="note"
              className="rounded-ds-md border-2 p-3 font-sans text-ds-14 text-foreground"
              style={{ borderColor: "hsl(var(--bark) / 0.5)", background: "hsl(var(--bark) / 0.06)" }}
              data-hire-agrees-to-suggestion=""
            >
              <p className="font-semibold">{t("jp.hire.agreeTitle", { name: them })}</p>
              <p className="mt-1 text-ds-16 font-bold">{when ? when.replace(" · ", " at ") : suggestedLabel}</p>
              <p className="mt-1 text-ds-13 text-muted-foreground">
                {postedWhen ? t(hasDateWindow(postedJob) ? "jp.hire.windowComesBack" : "jp.hire.movesFrom", { from: postedWhen }) : t("jp.hire.movesTo")}
              </p>
            </div>
          )}
          {job?.payment_status === "held" && (
            // Q2399: the card is held (or, for a job more than 6 days out, only saved) and charged when the
            // hire completes (their accept); "on hold" would be false for a saved card (round 4, silent #8).
            <p className="rounded-ds-md px-3 py-2 font-sans text-ds-13 text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-hire-card-held="">
              {holdJobId && heldCents === undefined
                ? withBold(t("jp.hire.heldAmount", { amount: SLOT, name: them }), <span aria-hidden className="inline-block h-[1em] w-[4.5ch] animate-pulse rounded-sm bg-muted align-[-2px]" data-hire-card-held-amount-loading="" />)
                : heldCents != null && heldCents > 0
                ? withBold(t("jp.hire.heldAmount", { amount: SLOT, name: them }), <strong className="tabular-nums text-[hsl(var(--sienna-ink))]">${formatPriceExact(heldCents / 100)}</strong>)
                : t("jp.hire.heldNoAmount", { name: them })}
              {/* FTU-0241 (fix queue 1203 Q4-58): the same safety sentence the paid note carries. The hold is only
                  captured at their accept (capture_hold), so a no or no answer charges nothing. Not on a crew. */}
              {/* JOB-181: an answer-by that runs to the start leaves no time to rehire, so no reopen is promised. */}
              {!job?.is_group_job && <>{" "}{t(capped ? "jp.hire.heldSafetyCapped" : "jp.hire.heldSafety", { name: them })}</>}
            </p>
          )}
          {funded && (
          <p className="rounded-ds-md px-3 py-2 font-sans text-ds-13 text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-hire-no-new-charge="">
            {/* lh-money-escrow review 2026-10-21: say the JOB PRICE was paid (the card also paid the fee, a
                gift may have paid part), a series' first visit only, and a crew member's share. */}
            {price !== null
              ? withBold(t(series ? "jp.hire.paidSeriesPrice" : "jp.hire.paidPrice", { price: SLOT }), <strong className="tabular-nums text-[hsl(var(--sienna-ink))]">${formatPriceExact(price)}</strong>)
              : t(series ? "jp.hire.paidSeries" : "jp.hire.paid")}{" "}
            {job?.is_group_job
              ? t("jp.hire.crewRelease")
              // A no or no answer reopens the job and leaves payment_status alone (decline_job_offer, expire_unanswered_offers).
              : t(capped ? "jp.hire.soloReleaseCapped" : "jp.hire.soloRelease", { name: them })}
          </p>
          )}
          <DialogBody>
            <p>
              {withBold(t("jp.hire.howLong", { name: SLOT }), <span className="font-sans font-bold" style={{ color: "hsl(var(--ink-deep))" }}>{them}</span>)}
            </p>
          </DialogBody>
          <div className="space-y-2">
            <Select value={hours} onValueChange={setHours}>
              <SelectTrigger aria-label={t("jp.hire.deadlineAria")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Says the window back to you the way JobBoostDialog says
                "runs for 24 hours" — the choice you just made, in display type,
                rather than a grey "in time". */}
            <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-offer-deadline-line="">
              {planned && !planned.ok ? (
                t("jp.hire.tooSoon")
              ) : capped && startLabel ? (
                // JOB-181: at the start nobody else can be hired, so this never promises the job reopens.
                withBold(t("jp.hire.cappedLine", { name: They, when: SLOT }), <span className="font-sans font-bold" style={{ color: "hsl(var(--ink-deep))" }}>{startLabel}</span>)
              ) : (
                // JOB-190 (audit 12-03): the one answer-by time the Helpr's notice and the card count down to.
                planned?.ok
                  ? withBold(t("jp.hire.untilLine", { when: SLOT }), <span className="font-sans font-bold" style={{ color: "hsl(var(--ink-deep))" }}>{louisianaTime(planned.deadline, lang)}</span>)
                  : withBold(t("jp.hire.windowLine", { window: SLOT }), <span className="font-sans font-bold" style={{ color: "hsl(var(--ink-deep))" }}>{selectedLabel}</span>)
              )}
            </p>
          </div>

          {/* Optional message with offer */}
          {!messageOpen && !message ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="self-start px-0 font-sans text-ds-13 font-semibold text-[hsl(var(--bark))]"
              onClick={() => setMessageOpen(true)}
              data-offer-add-message=""
            >
              <MessageSquare className="w-4 h-4" aria-hidden />
              {t("jp.hire.addMsg")}
            </Button>
          ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-ds-13 font-medium text-foreground">
              <MessageSquare className="w-4 h-4" />
              {t("jp.hire.includeMsg")} <span className="text-muted-foreground font-normal">{t("jp.hire.optional")}</span>
            </div>
            <Textarea
              autoFocus={messageOpen && !message}
              aria-label={t("jp.hire.msgAria")}
              value={message}
              onChange={(e) => { setMessageOpen(true); setMessage(e.target.value); }}
              placeholder={t("jp.hire.msgPlaceholder", { name: them })}
              rows={3}
              className="resize-none"
            />
          </div>
          )}

          {/* F16 (audit 2026-10-28): this was the Helpr strike ladder under "Denial policy", rules about
              the other person's account on the poster's money screen. What the poster needs is that an
              unanswered or refused offer costs the Helpr nothing (Q1281), so it is no surprise. */}
          <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-offer-no-strike="">
            {t("jp.hire.noStrike", { name: They })}
          </p>
          {/* FTU-1436 / FTU-1701 (audit 12-03): an unverified poster hears about their ID check here, before they tap
              Hire, not from a refusal after it. Information only: the server still decides. */}
          {posterIdFirst && (
            <p className="font-sans text-ds-13 font-semibold text-foreground" data-offer-poster-id-first="">
              {posterIdFirstLine()}
            </p>
          )}
          {idStep && (
            <p role="status" className="font-sans text-ds-13 text-foreground" data-offer-id-step="">
              {idStep}
            </p>
          )}
          {/* Inline failure block in the destructive tokens (text on --destructive-ink), so a refusal
              reads in the dialog instead of a toast lost behind it. */}
          {errorMessage && (
            <div
              role="alert"
              className="rounded-ds-sm border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.06)] p-3"
            >
              <p className="text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
                <span
                  className="inline-flex items-center gap-1.5 font-semibold align-[-2px]"
                  style={{ color: "hsl(var(--destructive-ink))" }}
                >
                  <TriangleAlert aria-hidden className="w-3.5 h-3.5 shrink-0" />
                  {/* The generic refusal already says "Couldn't send" (JOBS3-49). */}
                  {SAYS_COULDNT_SEND.test(errorMessage) ? errorMessage : t("jp.hire.couldntSend")}
                </span>{" "}
                {SAYS_COULDNT_SEND.test(errorMessage) ? null : errorMessage}
              </p>
            </div>
          )}
        </div>
        <DialogFooter>
          <DialogSecondaryAction onClick={handleClose} disabled={submitting}>{t("jp.hire.cancel")}</DialogSecondaryAction>
          <DialogPrimaryAction onClick={handleConfirm} disabled={submitting}>
            {/* A3-46 (audit 2026-11-01): the poster tapped Hire, so the sheet's button says Hire too, one word for one step;
                the note above says the Helpr can still say no and the job reopens. */}
            {/* FTU-0741: an unverified poster's first offer says the ID comes first, on the button they tap. */}
            {submitting ? t("jp.hire.hiring") : suggestedTime ? t("jp.hire.agreeHire", { name: them }) : posterIdFirst ? t("jp.hire.verifyHire", { name: them }) : t("jp.hire.send")}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
};
