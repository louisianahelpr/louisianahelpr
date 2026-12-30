import { ListRow } from "@/components/ui/ListRow";
import { useState } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { MessageApplicantButton } from "@/components/jobs/MessageApplicantButton";
import { formatJobDate } from "@/lib/dateUtils";
import { endSentence } from "@/lib/utils";
import { hapticError } from "@/lib/haptics";
import { userFacingError } from "@/lib/userFacingError";
import {
  claimSeriesDates,
  claimSetupStep,
  fetchSeriesDates,
  fetchSeriesOfferCandidates,
  giveUpSeriesDates,
  offerSeriesDates,
  type SeriesDate,
} from "@/lib/seriesDates";
import { todayYmd } from "@/lib/jobDate";
import { NextStep, type NextStepValue } from "@/components/ui/NextStep";
import { seriesDateBack } from "@/lib/crewMoneyCopy";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";

/**
 * Visit dates of a recurring series, per date (docs/OPEN.md Q407 (5), (6) and
 * the pick-up addendum, 2026-09-25).
 *
 * A Helpr on the series sees their dates (and can give some up), and the open
 * dates they may take: any open date once they have an offer (the first hired
 * Helpr always does), or a date another Helpr gave up ("A date opened up:
 * pick it up"). The person who posted it sees how many upcoming dates have a
 * Helpr and, once the first Helpr is hired, can offer the open ones to someone who
 * applied or who finished a job for them before.
 *
 * Collapsed by default: one line on the card, the list on demand. Renders
 * nothing until the database has the series tables (deploy lag).
 */
export function SeriesDatesPanel({
  jobId,
  jobTitle,
  dateNeeded,
  recurrenceDays,
  recurrenceWeeks,
  userId,
  isPoster,
  firstHelpr,
  firstVisitHasHelpr = false,
  hiredOnce,
  splitOk,
  inset = true,
  nextStep = false,
}: {
  jobId: string;
  jobTitle: string | null;
  dateNeeded: string;
  recurrenceDays: number[];
  recurrenceWeeks: number;
  userId: string | null;
  isPoster: boolean;
  /** recurring_helper_id when it is still the Helpr hired on the parent. */
  firstHelpr: string | null;
  /** The first visit (the series' own job row) has a Helpr hired on it: jobs.helper_id is set. */
  firstVisitHasHelpr?: boolean;
  /** The series has had its first Helpr (jobs.recurring_helper_id): dates can be offered only after that (JOB-520). */
  hiredOnce: boolean;
  splitOk: boolean;
  /** Card-edge margins (the poster's card); false inside an already padded footer. */
  inset?: boolean;
  /** A3-44: the job page leads the panel with the series' next step (the cards have their own next-step line). */
  nextStep?: boolean;
}) {
  // Drawn again when the language or its words arrive (wordInLang below).
  useLanguage();
  // null = the viewer has not toggled it: closed, except for a Helpr who must pick their dates (JOB-524, below).
  const [openChoice, setOpen] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  // Owner ruling 2026-10-23: payout setup is paused; a claim that waits on it
  // says so instead of "Add your bank" (claimSetupStep).
  const setupPaused = usePayoutSetupPaused();
  const key = ["series-dates", jobId, userId];

  const { data: view, isError } = useQuery({
    queryKey: key,
    staleTime: 30_000,
    queryFn: () =>
      fetchSeriesDates({ jobId, dateNeeded, recurrenceDays, recurrenceWeeks, viewer: userId, firstHelpr }),
  });

  const { data: candidates } = useQuery({
    queryKey: ["series-applicants", jobId],
    enabled: isPoster && openChoice === true && hiredOnce,
    staleTime: 60_000,
    queryFn: () => fetchSeriesOfferCandidates(jobId),
  });

  if (!view || isError) return null;

  const mine = view.dates.filter((d) => d.state === "mine");
  const openDates = view.dates.filter((d) => d.state === "open" || d.state === "released");
  // JOB-520: on a one-Helpr series the poster can offer only a date that Helpr gave up (the server refuses the rest).
  const offerable = splitOk ? openDates : openDates.filter((d) => d.state === "released" || d.vacated);
  // What this viewer may take: any open date with an offer; otherwise, if they
  // are on the series, a date someone ELSE gave up.
  const onSeries = mine.length > 0 || view.offered;
  const takeable = isPoster
    ? []
    : openDates.filter((d) => view.offered ? d.releasedBy !== userId : d.state === "released" && d.releasedBy !== userId && onSeries);
  const pickUpCount = takeable.filter((d) => d.state === "released").length;
  const held = view.dates.filter((d) => d.state === "mine" || d.state === "taken").length;

  if (!isPoster && mine.length === 0 && takeable.length === 0) return null;

  // JOB-524 (audit 12-03): the first Helpr on a split series holds no date until they pick, and a date never picked is
  // never booked. Their card said only "Visit dates · 0 yours · 11 open", folded: open it and say the step.
  const mustPick = !isPoster && view.offered && mine.length === 0 && takeable.length > 0;
  const open = openChoice ?? mustPick;
  const pickLine = wordInLang("jw.seriesPickYourDates", `Pick your visit dates · ${takeable.length} open`, { n: takeable.length });

  const refresh = async () => {
    setPicked([]);
    await queryClient.invalidateQueries({ queryKey: ["series-dates", jobId] });
  };

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    try {
      toast(await action());
      await refresh();
    } catch (err) {
      hapticError();
      toast.error(userFacingError(err, wordInLang("jw.seriesFailed", "Couldn’t update your visit dates. Check your connection and try again.")));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (d: string) => setPicked((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]));
  const pickedMine = picked.filter((d) => mine.some((m) => m.date === d));
  const pickedOpen = picked.filter((d) => takeable.some((t) => t.date === d));

  // The poster's count includes the FIRST visit (the series' own job row) while it is still ahead: the dates read
  // lists only the later visits, so a 4-visit series posted on Review read "0 of 3 upcoming dates" (audit 2026-10-28
  // A2-C37). Guard: src/components/series/SeriesDatesPanel.test.tsx.
  const firstAhead = isPoster && dateNeeded >= todayYmd();
  const allDates = view.dates.length + (firstAhead ? 1 : 0);
  const allHeld = held + (firstAhead && firstVisitHasHelpr ? 1 : 0);
  const allOpen = openDates.length + (firstAhead && !firstVisitHasHelpr ? 1 : 0);
  const summary = isPoster
    // JOB-535 (audit 1216): "0 of 12 upcoming dates have a Helpr · 12 open" was cut off at 375 (the Helpr's line was
    // shortened the same way, A3-43); the open count moved into the open list's header.
    ? `${allHeld} of ${allDates} ${allDates === 1 ? "has" : "have"} a Helpr`
    : pickUpCount > 0
      ? "A date opened up: pick it up"
      // A3-43: short enough for 375 ("6 op…" was cut off), and the viewer's own booked visit counts as theirs.
      : `${mine.length} yours${takeable.length ? ` · ${takeable.length} open` : ""}`;
  // JWO-20: the same line in the reader's language.
  const heading = `${wordInLang("jw.series.visitDates", "Visit dates")} · ${wordInLang(
    isPoster ? "jw.series.haveHelpr" : pickUpCount > 0 ? "jw.series.pickUp" : takeable.length ? "jw.series.yoursOpen" : "jw.series.yours",
    summary, { held: allHeld, all: allDates, mine: mine.length, open: takeable.length })}`;

  // A3-44 (audit 11-01): on the job page, the open dates are a next step for both sides.
  const step: NextStepValue | null = mustPick
    ? { who: "you", text: wordInLang("jw.seriesPickStep", "Pick the dates you'll take"), by: wordInLang("jw.seriesOpenCount", `${takeable.length} open`, { n: takeable.length }) }
    : !nextStep
    ? null
    : isPoster
      ? (allOpen > 0 ? { who: "you", text: wordInLang("jw.series.findHelpr", "Find a Helpr for the open visits"), by: wordInLang(allOpen === 1 ? "jw.series.needOne" : "jw.series.needMany", `${allOpen} still need${allOpen === 1 ? "s" : ""} a Helpr`, { n: allOpen }) } : null)
      : (takeable.length > 0 ? { who: "you", text: wordInLang("jw.seriesPickStep", "Pick the dates you'll take"), by: wordInLang("jw.seriesOpenCount", `${takeable.length} open`, { n: takeable.length }) } : null);

  // Board 118 (restyle only, owner 2026-10-21): each visit is a row, the day in bold and its real state
  // under it, in sentence case. Only the states the series read has (no "Done · paid", no Skip/Pause).
  const stateWords = (d: SeriesDate) =>
    // JOB-521: a Helpr's unbooked date says when it books (charge-recurring-visits' FUND_LEAD_DAYS = 3), not "Yours".
    d.state === "mine" ? (d.booked ? wordInLang("jw.seriesYoursBooked", "Yours · booked") : wordInLang("jw.seriesYoursBooks", "Yours · books 3 days ahead")) : d.state === "taken" ? wordInLang("jw.seriesHasHelpr", "Has a Helpr") : d.state === "released" ? wordInLang("jw.seriesOpenedUp", "Opened up") : wordInLang("jw.seriesOpen", "Open");
  const row = (d: SeriesDate, selectable: boolean) => (
    <li key={d.date} className="flex items-center gap-2 min-h-[52px] border-b border-border last:border-b-0">
      {selectable ? (
        <label className="flex items-center gap-2 min-h-[44px] flex-1 cursor-pointer">
          <input
            type="checkbox"
            className="h-[18px] w-[18px] min-h-0 min-w-0 shrink-0"
            checked={picked.includes(d.date)}
            onChange={() => toggle(d.date)}
            aria-label={formatJobDate(d.date)}
          />
          <span className="flex flex-col">
            <span className="text-ds-15 font-semibold text-foreground">{formatJobDate(d.date)}</span>
            <span className="text-ds-12 font-semibold text-primary">{stateWords(d)}</span>
          </span>
        </label>
      ) : (
        <span className="flex flex-1 flex-col">
          <span className="text-ds-15 font-semibold text-foreground">{formatJobDate(d.date)}</span>
          <span className={`text-ds-12 font-semibold ${d.state === "open" || d.state === "released" ? "text-muted-foreground" : "text-primary"}`}>{stateWords(d)}</span>
        </span>
      )}
    </li>
  );

  return (
    <>
    {step && <NextStep value={step} className="!text-ds-14 mb-1" />}
    <div className={`${inset ? "mx-4 mb-2 " : ""}rounded-ds-md`} style={{ border: "0.5px solid hsl(var(--bark) / 0.18)" }} data-series-dates>
      <ListRow variant="flush"
        className="w-full min-h-[44px] px-3 flex items-center gap-1.5 text-ds-11 font-semibold text-left py-0"
        style={{ color: "hsl(var(--bark))" }}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
      >
        <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden />
        {mustPick ? (
          <span className="truncate flex-1 min-w-0" title={pickLine}>{pickLine}</span>
        ) : (
          <span className="truncate flex-1 min-w-0" title={heading}>{heading}</span>
        )}
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </ListRow>

      {open && (
        <div className="px-3 pb-3 space-y-3" onClick={(e) => e.stopPropagation()}>
          {/* JOB-521 (audit 12-03): the money line is the poster's ("comes back to your card"); a Helpr pays nothing and
              reads their own rule instead. JOB-511: the poster's sentence is the shared SERIES_DATE_BACK. */}
          <p className="text-ds-11 text-muted-foreground leading-snug" data-series-rule="">
            {isPoster
              ? `${splitOk ? wordInLang("jw.seriesSplit", "Different Helprs can take different dates.") : wordInLang("jw.seriesOneHelpr", "One Helpr for every visit.")} ${seriesDateBack()}`
              : wordInLang("jw.seriesHelprRule", "These are the visit dates on this series. You can give up a date you can't make. Giving one up within 24 hours of its start counts as a reliability strike.")}
          </p>

          {!isPoster && mine.length > 0 && (
            <section className="space-y-1">
              <h4 className="text-ds-12 font-semibold text-foreground">{wordInLang("jw.seriesYourDates", "Your dates")}</h4>
              {/* A booked visit is cancelled from its own card, so it is listed but not picked here. */}
              <ul>{mine.map((d) => row(d, !d.booked))}</ul>
              <InlineTextButton
                disabled={busy || pickedMine.length === 0}
                onClick={() => setConfirmGiveUp(true)}
                className="text-ds-11 font-semibold underline underline-offset-2 disabled:opacity-40"
                // Not money, so not rust (spec §1.1): giving a date up is the alert text action.
                style={{ color: "hsl(var(--alert, 4 71% 41%))" }}
              >
                {pickedMine.length === 1 ? wordInLang("jw.seriesGiveUpOne", "Give up 1 date") : pickedMine.length ? wordInLang("jw.seriesGiveUpMany", "Give up {n} dates", { n: pickedMine.length }) : wordInLang("jw.seriesGiveUpNone", "Give up dates")}
              </InlineTextButton>
            </section>
          )}

          {!isPoster && takeable.length > 0 && (
            <section className="space-y-1">
              <h4 className="text-ds-12 font-semibold text-foreground">
                {pickUpCount > 0 ? wordInLang("jw.series.pickUp", "A date opened up: pick it up") : wordInLang("jw.seriesOpenDates", "Open dates you can pick")}
              </h4>
              <ul>{takeable.map((d) => row(d, true))}</ul>
              <button
                type="button"
                disabled={busy || pickedOpen.length === 0}
                onClick={() =>
                  run(async () => {
                    const r = await claimSeriesDates(jobId, pickedOpen);
                    // ID once (20261020043346): what the Helpr's setup still lacks.
                    const step = claimSetupStep(r, setupPaused);
                    if (r.claimed.length === 0 && r.alreadyYours.length > 0 && r.taken.length + r.refused.length + r.needsSetup.length === 0) {
                      return r.alreadyYours.length === 1 ? wordInLang("jw.seriesAlreadyOne", "That date is already yours.") : wordInLang("jw.seriesAlreadyMany", "Those dates are already yours.");
                    }
                    if (r.claimed.length === 0) {
                      throw new Error(step ?? wordInLang("jw.seriesTaken", "Those dates were taken or can't be booked in time any more."));
                    }
                    const lost = r.taken.length + r.refused.length + r.needsSetup.length;
                    const got = r.claimed.length === 1 ? wordInLang("jw.seriesGotOne", "You have 1 more date.") : wordInLang("jw.seriesGotMany", "You have {n} more dates.", { n: r.claimed.length });
                    return [got, lost ? wordInLang("jw.seriesLost", "{n} couldn't be added.", { n: lost }) : null, step].filter(Boolean).join(" ");
                  })
                }
                className="btn-grad-primary min-h-[44px] px-4 rounded-full text-ds-12 font-semibold disabled:opacity-40"
              >
                {pickedOpen.length === 1 ? wordInLang("jw.seriesPickOne", "Pick 1 date") : pickedOpen.length ? wordInLang("jw.seriesPickMany", "Pick {n} dates", { n: pickedOpen.length }) : wordInLang("jw.seriesPickNone", "Pick dates")}
              </button>
            </section>
          )}

          {isPoster && (
            <section className="space-y-2">
              <h4 className="text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {wordInLang("jw.seriesVisits", "Visits")}{allOpen > 0 && <span data-series-open-count="" className="normal-case tracking-normal">{` · ${wordInLang(allOpen === 1 ? "jw.series.needOne" : "jw.series.needMany", `${allOpen} still need${allOpen === 1 ? "s" : ""} a Helpr`, { n: allOpen })}`}</span>}
              </h4>
              <ul>{view.dates.map((d) => row(d, false))}</ul>
              {/* JOB-520 (audit 12-03): "Offer dates" beside the normal hire gave away every later visit but not the
                  first, so nothing is offered until the first Helpr is hired. */}
              {openDates.length > 0 && !hiredOnce && (
                <p className="text-ds-11 text-muted-foreground" data-series-hire-first="">
                  {splitOk
                    ? wordInLang("jw.seriesHireFirstSplit", "Hire someone from your applicants first. They pick their dates, then you can offer the rest here.")
                    : wordInLang("jw.seriesHireFirst", "Hire someone from your applicants first. They get every visit.")}
                </p>
              )}
              {offerable.length > 0 && hiredOnce && candidates && (
                <div className="space-y-1">
                  <h4 className="text-ds-12 font-semibold text-foreground">{wordInLang("jw.seriesOfferOpen", "Offer the open dates")}</h4>
                  {candidates.length === 0 ? (
                    <p className="text-ds-11 text-muted-foreground">
                      {wordInLang("jw.seriesNobodyToOffer", "Nobody to offer them to yet. Anyone who applied to this series, or finished a job for you before, shows up here.")}
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {candidates.map((a) => (
                        <li key={a.id} className="flex items-center gap-2 min-h-[44px]">
                          <span className="flex flex-1 min-w-0 flex-col">
                            <span className="text-ds-12 text-foreground truncate">{a.name}</span>
                            {!a.waiting && (
                              <span className="text-ds-11 text-muted-foreground">
                                {a.applied
                                  ? wordInLang("jw.seriesAppliedBefore", "Applied to this series")
                                  : wordInLang("jw.seriesWorkedBefore", "Finished a job for you")}
                              </span>
                            )}
                          </span>
                          {/* Poster-first messages open only with a waiting applicant. */}
                          {a.waiting && <MessageApplicantButton jobId={jobId} helperId={a.id} helperName={a.name} appearance="row" />}
                          <button
                            type="button"
                            disabled={busy || view.offeredTo.includes(a.id)}
                            onClick={() =>
                              run(async () => {
                                const r = await offerSeriesDates(jobId, a.id);
                                return r.openDates === 1
                                  ? wordInLang("jw.seriesOfferedOne", "Offered 1 open date to {name}", { name: endSentence(a.name) })
                                  : wordInLang("jw.seriesOfferedMany", "Offered {n} open dates to {name}", { n: r.openDates, name: endSentence(a.name) });
                              })
                            }
                            className="min-h-[44px] px-3 rounded-full text-ds-11 font-semibold border border-border disabled:opacity-40"
                          >
                            {view.offeredTo.includes(a.id) ? wordInLang("jw.seriesOffered", "Offered") : wordInLang("jw.seriesOfferDates", "Offer dates")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <BrandConfirmDialog
        open={confirmGiveUp}
        onOpenChange={(next) => {
          if (!busy) setConfirmGiveUp(next);
        }}
        title={pickedMine.length === 1
          ? wordInLang("jw.seriesGiveUpAskOne", `Give up 1 date on "{job}"?`, { job: jobTitle ?? wordInLang("jw.seriesThis", "this series") })
          : wordInLang("jw.seriesGiveUpAskMany", `Give up {n} dates on "{job}"?`, { n: pickedMine.length, job: jobTitle ?? wordInLang("jw.seriesThis", "this series") })}
        description={splitOk
          ? wordInLang("jw.seriesGiveUpSplit", "They go back to the series: another Helpr on it can pick them up, or the person who posted it can offer them to someone new. Giving up a date that starts within 24 hours counts as a reliability strike, the same as a late cancel.")
          : wordInLang("jw.seriesGiveUpSingle", "They go back to the series: the person who posted it can offer them to someone new. Giving up a date that starts within 24 hours counts as a reliability strike, the same as a late cancel.")}
        primaryLabel={busy ? wordInLang("jw.seriesGivingUp", "Giving up…") : wordInLang("jw.seriesGiveUp", "Give up")}
        primaryTone="sienna"
        primaryHaptic="warning"
        primaryDisabled={busy}
        onPrimary={(e) => {
          e.preventDefault();
          void run(async () => {
            const r = await giveUpSeriesDates(jobId, pickedMine);
            setConfirmGiveUp(false);
            const n = r.released.length;
            const gave = n === 1 ? wordInLang("jw.seriesGaveOne", "Gave up 1 date.") : wordInLang("jw.seriesGaveMany", "Gave up {n} dates.", { n });
            return r.strike ? `${gave} ${wordInLang("jw.seriesGaveStrike", "One started within 24 hours, so it counts as a reliability strike.")}` : gave;
          });
        }}
        secondaryLabel={wordInLang("jw.refund.cancel", "Cancel")}
      />
    </div>
    </>
  );
}
