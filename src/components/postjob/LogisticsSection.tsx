import { TimePickerWheel } from "@/components/TimePickerWheel";
import { STREET_ADDRESS_RULE } from "@/lib/streetAddressRule";
import { wordInLang } from "@/lib/i18n/inLang";
import { DatePickerField } from "@/components/DatePickerField";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { PetPicker } from "@/components/postjob/PetPicker";
import { MapPin, Shield, SlidersHorizontal, Zap } from "lucide-react";
import { OptionalExtras } from "@/components/postjob/OptionalExtras";
import { useEffect, useRef, useState } from "react";
import { AddressBlock } from "@/components/postjob/AddressBlock";
import { RecurringSchedulePicker } from "@/components/postjob/RecurringSchedulePicker";
import { SectionCard } from "@/components/postjob/SectionCard";
import { formatJobDate, formatJobDateYear, todayLocalISO } from "@/lib/dateUtils";
import { jobStartTimeLabel, todayYmd } from "@/lib/jobDate";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { dayStrip, timeChipOf, timeChipsFor } from "@/components/postjob/whenChoices";
import { samePlace as sameAddress, type SavedAddress } from "@/pages/post-job/useSavedJobAddress";
import { GroupJobCard } from "@/components/postjob/GroupJobCard";

import { FieldError } from "@/components/ui/FieldError";
import { sameTown } from "@/lib/louisianaCities";
import { useAiTownPlace } from "@/components/postjob/useAiTownPlace";
import { AccessNotesField } from "@/components/postjob/AccessNotesField";
import { useWeekWindowFollowsDay } from "@/components/postjob/useWeekWindowFollowsDay";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { GROUP_JOBS_ENABLED } from "@/lib/groupJobs";
import { scheduleTooSoonCopy, todayClosedCopy } from "@/lib/jobScheduleCopy";
import { useSameDayPick } from "@/components/postjob/useSameDayPick";
import { JOB_TYPE_OPTIONS, JOB_TYPE_OPTIONS_NO_CREW } from "@/components/postjob/jobTypeOptions";
import { jobTypeCols } from "@/components/postjob/jobTypeCols";
import { MaterialsToggle } from "@/components/postjob/MaterialsToggle";
import { weekWindowEnd } from "@/lib/jobDateWindow";
import "@/lib/i18n/enPostJob";
import "@/lib/i18n/enPostJobMore";
import { useLanguage } from "@/lib/i18n/language";
import { isLaborTaxable } from "@/lib/salesTax";

interface LogisticsSectionProps {
  /** 1-based chapter number for the section header. */
  stepNumber: number;
  streetAddress: string;
  setStreetAddress: (v: string) => void;
  city: string;
  setCity: (v: string) => void;
  addrState: string;
  setAddrState: (v: string) => void;
  zipCode: string;
  setZipCode: (v: string) => void;
  dateNeeded: string;
  setDateNeeded: (v: string) => void;
  startTime: string;
  setStartTime: (v: string) => void;
  /**
   * The chosen date + start time has already gone by. Rendered as an inline
   * error under the schedule rather than left to the submit handler's toast:
   * the toast fires at the top of a page whose submit button is far below the
   * fold, so from the poster's viewport the button just stopped working.
   */
  scheduleInPast?: boolean;
  isFlexibleSchedule: boolean;
  setIsFlexibleSchedule: (v: boolean) => void;
  /** Q2408 "Any time this week": the window's last day (dateNeeded is its first), or null for one day. */
  dateWindowEnd?: string | null;
  setDateWindowEnd?: (v: string | null) => void;
  /** False when the job asks for quotes: a quote keeps one agreed day, so "Any time this week" is not offered. */
  windowAllowed?: boolean;
  specialRequirements: string;
  setSpecialRequirements: (v: string) => void;
  isRecurring: boolean;
  setIsRecurring: (v: boolean) => void;
  /** Weekdays the series runs, 0=Sun..6=Sat. */
  recurrenceDays: number[];
  setRecurrenceDays: (v: number[]) => void;
  recurrenceWeeks: number;
  setRecurrenceWeeks: (v: number) => void;
  /** Q407 (4): one Helpr for every visit, or OK to split the days. */
  seriesSplitOk: boolean;
  setSeriesSplitOk: (v: boolean) => void;
  isGroupJob: boolean;
  setIsGroupJob: (v: boolean) => void;
  /** Q2081: false on a post opened from a tenant's repair request (`?maintenance=`): no Group. */
  crewAllowed?: boolean;
  helpersNeeded: string;
  setHelpersNeeded: (v: string) => void;
  budgetNum: number;
  logisticsComplete: boolean;
  zipWarning?: string | null; // JOB-050: the ZIP field's warning (post-job/zipCheck.ts)
  /** Active category — drives whether the "I'll provide materials" toggle shows,
      and whether the pet picker appears at all. */
  category?: string;
  /** The poster's taxed-kind answer (jobs.tax_kind): with the category, whether a visit adds sales tax (MOQ-13). */
  taxKind?: string | null;
  /** Pet profile ids attached to this job (pet-care category only). */
  selectedPetIds?: string[];
  onTogglePet?: (petId: string) => void;
  includeMaterials?: boolean;
  setIncludeMaterials?: (v: boolean) => void;
  materialsNote?: string;
  setMaterialsNote?: (v: string) => void;
  /** Board 45's saved address (the poster's last full job address) or null; the WHERE radio shows only with one. */
  savedAddress?: SavedAddress | null;
  /** JOB-092: the town an AI-built job's words name; it wins over a saved address in another town. */
  aiTown?: string | null;
  /** GROW-4: the poster's other places (earlier jobs), newest first; each is one more WHERE card. */
  otherSavedAddresses?: SavedAddress[];
}

const NO_OTHER_PLACES: SavedAddress[] = [];

// Categories where posters often supply their own paint / parts / supplies; the "Materials" toggle renders only for
// these (for pet care or errands it'd be noise).
const MATERIALS_RELEVANT_CATEGORIES = new Set(["painting", "handyman", "assembly", "yard_work", "cleaning"]);

export function LogisticsSection({
  stepNumber,
  streetAddress,
  setStreetAddress,
  city,
  setCity,
  addrState,
  setAddrState,
  zipCode,
  setZipCode,
  dateNeeded,
  setDateNeeded,
  startTime,
  setStartTime,
  scheduleInPast = false,
  isFlexibleSchedule,
  setIsFlexibleSchedule,
  dateWindowEnd = null,
  setDateWindowEnd,
  windowAllowed = true,
  specialRequirements,
  setSpecialRequirements,
  isRecurring,
  setIsRecurring,
  recurrenceDays,
  setRecurrenceDays,
  recurrenceWeeks,
  setRecurrenceWeeks,
  seriesSplitOk,
  setSeriesSplitOk,
  isGroupJob: isGroupJobProp,
  setIsGroupJob,
  crewAllowed = true,
  helpersNeeded,
  setHelpersNeeded,
  budgetNum,
  logisticsComplete,
  zipWarning,
  category,
  taxKind = null,
  selectedPetIds,
  onTogglePet,
  includeMaterials,
  setIncludeMaterials,
  materialsNote,
  setMaterialsNote,
  savedAddress = null,
  otherSavedAddresses = NO_OTHER_PLACES,
  aiTown = null,
}: LogisticsSectionProps) {
  const { t: tr, lang } = useLanguage();
  const materialsToggleRelevant =
    !!category && MATERIALS_RELEVANT_CATEGORIES.has(category);

  // WHEN (board 45). The day strip is Louisiana's next days: jobs.date_needed
  // is a Louisiana calendar day (src/lib/jobDate.ts), so the strip starts on
  // todayYmd(), never the device's today (postJobDayStrip.tz.test.tsx).
  const strip = dayStrip(todayYmd(), undefined, lang === "es" ? "es-US" : "en-US");
  const dateOnStrip = !dateNeeded || strip.some((d) => d.iso === dateNeeded);
  const [moreDates, setMoreDates] = useState(false);
  const showCalendar = moreDates || !dateOnStrip;
  const [otherTime, setOtherTime] = useState(false);
  // FTU-0284: the time question has one answer: a start, "Any time that day" (no start), or "Other time" (the wheel).
  // is_flexible_schedule follows it, except in a week window, which always rides on the flexible start.
  const anyTimePicked = useRef(isFlexibleSchedule && !startTime.trim());
  const answerTime = (anyTime: boolean) => {
    anyTimePicked.current = anyTime;
    if (!weekWindow) setIsFlexibleSchedule(anyTime);
  };
  const pickTime = (v: string) => {
    setOtherTime(false);
    setStartTime(v);
    answerTime(false);
  };
  const pickAnyTime = () => {
    setOtherTime(false);
    setStartTime("");
    answerTime(true);
  };
  // Q2438 "Need it today": today, at the soonest start the server takes (2 hours' notice).
  const today = strip[0]?.iso ?? todayYmd();
  const { sameDayStart, markTodayStart, pickDay } = useSameDayPick({ today, startTime, setDateNeeded, setStartTime });
  // F19: no start left today → today is closed everywhere here (button, strip card, calendar day).
  const todayClosed = !sameDayStart;
  const holdsClosedToday = todayClosed && dateNeeded === today;
  // JPO-15: a saved draft's day that has gone by is a DAY problem, said under Day; Time said "pick a later start".
  const dayPassed = !!scheduleInPast && !!dateNeeded && dateNeeded < today;
  const dayError = holdsClosedToday ? todayClosedCopy() : dayPassed ? tr("pjm.dayPassed", { date: formatJobDateYear(dateNeeded) }) : undefined;
  // JA-44: today offers only the starts it allows (the earliest first); any other day, the board's chips.
  const timeChips = timeChipsFor(dateNeeded, today, sameDayStart);
  const chip = timeChipOf(startTime, timeChips);
  // A stored time no chip names (a draft, a rebook, the wheel) IS "Other time".
  const showWheel = otherTime || (!!startTime.trim() && !chip);
  const anyTime = isFlexibleSchedule && !startTime.trim() && !showWheel;
  // Q2408 (owner: BUILD) "Any day this week works": the picked day starts a 7-day window (date_window_end = day + 6).
  // Any time of day, so it rides on the flexible start (the time stays optional). Not for a repeating job.
  // Lead review 11-04: a single job only. A crew shares one day and a quote keeps its agreed day
  // (jobs_date_window_single_job_only refuses the window on either).
  // Q2081: on a repair-request post a draft's Group reads as One-time everywhere below.
  const isGroupJob = crewAllowed && isGroupJobProp;
  const JOB_TYPE_KEY = { once: "postJob.f.once", recurring: "postJob.f.repeats", group: "postJob.f.group" } as const;
  const jobTypeOptions = (crewAllowed ? JOB_TYPE_OPTIONS : JOB_TYPE_OPTIONS_NO_CREW).map((o) => ({ ...o, label: tr(JOB_TYPE_KEY[o.value]) }));
  const windowOk = !isRecurring && windowAllowed && !(GROUP_JOBS_ENABLED && isGroupJob);
  const weekWindow = windowOk && !!dateWindowEnd;
  // Q2615: Need it today and the week window are one choice, so only one of them ever reads pressed.
  const isToday = !isRecurring && dateNeeded === today && !todayClosed && !weekWindow;
  // JP3-2: in a week window the strip picks the window's first day, so it reads "Start date" as a series does.
  const dateLabel = isRecurring || weekWindow ? tr("postJob.f.startDate") : tr("postJob.w.day");
  const chooseWeek = () => {
    if (weekWindow) {
      // Off again: back to one day, with the time answer the poster gave (or none yet).
      setDateWindowEnd?.(null);
      setIsFlexibleSchedule(anyTimePicked.current);
      return;
    }
    // Walk 12-1 JP3-2: this can be the first tap. With no day picked yet the week starts tomorrow
    // (the day Need it today also hands over to), instead of the tap doing nothing.
    const firstDay = dateNeeded || strip[1]?.iso;
    if (!setDateWindowEnd || !firstDay) return;
    anyTimePicked.current = isFlexibleSchedule && !startTime.trim();
    setIsFlexibleSchedule(true);
    setDateWindowEnd(weekWindowEnd(firstDay));
    if (!dateNeeded) pickDay(firstDay);
    // Need it today is its own choice (Q2615): the week then starts tomorrow (the effect below moves the end).
    if (isToday && strip[1]) pickDay(strip[1].iso);
  };
  useWeekWindowFollowsDay(dateNeeded, dateWindowEnd, windowOk, setDateWindowEnd, !windowAllowed, isFlexibleSchedule);
  const needItToday = () => {
    if (!sameDayStart) return;
    anyTimePicked.current = false;
    setIsFlexibleSchedule(false);
    setDateWindowEnd?.(null);
    setOtherTime(false);
    setMoreDates(false);
    setDateNeeded(today);
    markTodayStart(sameDayStart);
  };

  // WHERE (board 45). The saved address is filled in for the poster only while
  // the form holds no address of its own (a draft or a rebook already did),
  // and "Somewhere else" opens the existing address entry.
  const [whereElse, setWhereElse] = useState(false);
  const applySaved = (a: SavedAddress) => {
    setStreetAddress(a.streetAddress);
    setCity(a.city);
    setAddrState(a.addrState);
    setZipCode(a.zipCode);
  };
  const [savedOffered, setSavedOffered] = useState(false);
  useEffect(() => {
    if (!savedAddress || savedOffered) return;
    setSavedOffered(true);
    if (!streetAddress.trim() && !zipCode.trim() && !(aiTown && !sameTown(aiTown, savedAddress.city))) {
      applySaved(savedAddress);
    }
    // Once, when the saved address first arrives; never again over the poster's own typing.
  }, [savedAddress]);
  useAiTownPlace({ aiTown, city, savedAddress, applySaved, setWhereElse, setStreetAddress, setZipCode, setCity }); // JOB-092
  // GROW-4: the newest place first, then the poster's other places (a rebook for another property is one tap).
  const places = savedAddress ? [savedAddress, ...otherSavedAddresses] : otherSavedAddresses;
  const placeIndex = whereElse ? -1 : places.findIndex((p) => sameAddress({ streetAddress, city, zipCode }, p));
  const onSaved = placeIndex >= 0;
  const chooseWhere = (v: string) => {
    if (places.length === 0) return;
    const picked = v === "saved" ? places[0] : /^saved-\d+$/.test(v) ? places[Number(v.slice(6))] : undefined;
    if (picked) {
      setWhereElse(false);
      applySaved(picked);
      return;
    }
    setWhereElse(true);
    if (places.some((p) => sameAddress({ streetAddress, city, zipCode }, p))) {
      setStreetAddress("");
      setZipCode("");
      setCity("");
    }
  };
  const town = city.trim();

  return (
    <SectionCard
      stepNumber={stepNumber}
      title={wordInLang("pjs.logistics", "Logistics")}
      icon={MapPin}
      complete={logisticsComplete}
    >
      {/* WHEN (board 45; FTU-0284): two questions, Day then Time, then the address. Day: Need it today, the strip,
          More dates, and "Any day this week works". Time: a start, "Any time that day" or "Other time".
          "Any time that day" writes jobs.is_flexible_schedule and is a SUBSTITUTE for a start time (owner 2026-09-19:
          "they also need times unless they were checked off as flexible"). */}
      {/* Day and time sit side by side once THIS GRID is 560px wide (owner,
          2026-10-05: side by side on a wide screen); stacked below that. Keyed
          to the column, not the screen (lead, 2026-10-25): at 1180 the desktop
          rail, step list and preview card leave the form about 370px.
          index.css .pj-when-grid; guard postJobFitsItsColumn.test.ts. */}
      <div className="pj-cq">
      <div className="pj-when-grid grid gap-5">
      <div className="flex flex-col gap-3 min-w-0">
        {/* A repeating job's date is when the series STARTS (owner,
            2026-09-14, VN-51); the same field feeds RecurringSchedulePicker's
            `startDate` above. */}
        <Label id="date-label">{dateLabel}<span aria-hidden className="text-[hsl(var(--destructive-ink))]">{" *"}</span></Label>
        {/* Q2438: same-day jobs. Not for a repeating job (a series starts on a day the cron bills ahead). */}
        {!isRecurring && (
          <div className="flex flex-col gap-2" data-testid="need-it-today">
            {/* A plain toggle button, not a ChoicePill: ChoicePill is role="radio" and
                this sits in no radiogroup. Pressed while the form holds today. */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={isToday}
                onClick={needItToday}
                disabled={!sameDayStart}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 font-sans text-ds-13 font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background ${
                  todayClosed
                    ? "cursor-not-allowed border border-dashed border-border bg-transparent text-muted-foreground"
                    : isToday ? "btn-grad-primary !text-[hsl(var(--parchment))]" : "border border-border bg-card text-foreground"
                }`}
              >
                <Zap className="h-4 w-4" aria-hidden />
                {tr("postJob.f.needToday")}
              </button>
            </div>
            {!sameDayStart ? (
              <p className="text-ds-12 text-muted-foreground leading-snug">{todayClosedCopy()}</p>
            ) : isToday ? (
              <p className="text-ds-12 text-muted-foreground leading-snug" data-testid="need-it-today-note">
                {startTime.trim() ? tr("postJob.w.todayAt", { time: jobStartTimeLabel(startTime) ?? startTime.trim() }) : tr("postJob.w.today")}
              </p>
            ) : (
              <p className="text-ds-12 text-muted-foreground leading-snug">{tr("postJob.w.soonest", { time: jobStartTimeLabel(sameDayStart) ?? sameDayStart })}</p>
            )}
          </div>
        )}
        <div id={showCalendar ? undefined : "date"} role="radiogroup" aria-labelledby="date-label" aria-describedby={dayError ? "date-closed-error" : undefined} aria-required className="grid grid-cols-5 gap-1.5">
          {strip.map((d) => {
            const on = d.iso === dateNeeded;
            const closed = todayClosed && d.iso === today;
            return (
              <button
                key={d.iso}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={d.long}
                disabled={closed}
                onClick={() => pickDay(d.iso)}
                className={`flex min-h-[60px] min-w-0 flex-col items-center justify-center rounded-ds-md px-1 py-2 font-sans transition-transform active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background ${
                  closed
                    ? `cursor-not-allowed border border-dashed bg-transparent text-muted-foreground ${on ? "border-[hsl(var(--destructive-ink))]" : "border-border"}`
                    : on ? "btn-grad-primary !text-[hsl(var(--parchment))]" : "border border-border bg-card text-foreground"
                }`}
              >
                <span className={`text-ds-11 leading-tight ${on ? "" : "text-muted-foreground"}`}>{d.weekday}</span>
                <span className="text-ds-17 font-bold leading-tight tabular-nums">{d.day}</span>
              </button>
            );
          })}
        </div>
        {/* A held-over today: the error sits on the date, the field to change. */}
        <FieldError id="date-closed-error">{dayError}</FieldError>
        {!showCalendar && (
          <Button type="button" variant="link" size="sm" onClick={() => setMoreDates(true)} className="self-start px-0 font-sans text-ds-13 font-semibold text-[hsl(var(--bark))]">
            {tr("postJob.f.moreDates")}
          </Button>
        )}
        {/* "More dates" opens the existing calendar INLINE, on the same field
            (never a popover: the owner's 2026-10-08 "calendar always open" now
            reads "open in place once asked"); a date past the strip keeps it
            open so the chosen day is always on screen. */}
        {showCalendar && (
        <DatePickerField
          id="date"
          inline
          labelledBy="date-label"
          value={dateNeeded}
          onChange={pickDay}
          min={todayLocalISO()}
          isDateDisabled={todayClosed ? (iso) => iso === today : undefined}
        />
        )}
        {windowOk && setDateWindowEnd && (
          <ToggleChip pressed={weekWindow} onClick={chooseWeek} className="self-start">
            {tr("postJob.f.anyWeek")}
          </ToggleChip>
        )}
        {weekWindow && dateNeeded && (
          <p className="text-ds-12 text-muted-foreground leading-snug" data-testid="week-window-note">
            {tr("postJob.w.weekNote", { from: formatJobDate(dateNeeded), to: formatJobDate(dateWindowEnd!) })}
          </p>
        )}
      </div>

      {/* `id="start-time"` is the scroll anchor `scrollToField` targets when
          the submit handler refuses a schedule that has already passed. */}
      <div id="start-time" className="flex flex-col gap-3 min-w-0">
        {/* The `*` is conditional because the requirement is: under "Any time
            that day" the time is optional, and a required marker would contradict it. */}
        <Label id="start-time-label">
          {tr("postJob.w.time")}
          {!isFlexibleSchedule && <span aria-hidden className="text-[hsl(var(--destructive-ink))]">{" *"}</span>}
        </Label>
        <div
          role="radiogroup"
          aria-labelledby="start-time-label"
          aria-required={!isFlexibleSchedule}
          aria-describedby={scheduleInPast && !dayError ? "start-time-error" : undefined}
          className="flex flex-wrap gap-2"
        >
          {timeChips.map((t) => (
            <ChoicePill key={t.value} selected={!showWheel && chip === t.value} onClick={() => pickTime(t.value)}>{t.label}</ChoicePill>
          ))}
          <ChoicePill selected={anyTime} onClick={pickAnyTime}>{tr("postJob.w.flexible")}</ChoicePill>
          <ChoicePill selected={showWheel} onClick={() => { setOtherTime(true); answerTime(false); }}>{tr("postJob.f.otherTime")}</ChoicePill>
        </div>
        {anyTime && !weekWindow && (
          <p className="text-ds-12 text-muted-foreground leading-snug">{tr("postJob.w.flexibleNote")}</p>
        )}
        {/* "Other time" opens the existing wheel; it never picks on its own
            (timeWheelNeverPicksOnItsOwn.test.tsx). */}
        {showWheel && (
        <div className="flex flex-col justify-center rounded-2xl border border-input glass-field p-3">
          <TimePickerWheel value={startTime} onChange={setStartTime} ariaLabel={tr("postJob.f.startTime")} variant="wheels" className="max-w-none w-full" />
        </div>
        )}
        {/* Live, not submit-only: this clears the moment the poster moves the
            date or the time, so fixing it visibly changes the screen. */}
        <FieldError id="start-time-error">
          {scheduleInPast && !dayError ? scheduleTooSoonCopy() : undefined}
        </FieldError>
      </div>
      </div>
      </div>

      {/* WHERE (board 45): the saved address or "Somewhere else" (the existing
          address entry). No saved address: the entry alone, as before. */}
      <div className="space-y-3">
        <Label id="where-label">{tr("postJob.w.where")}</Label>
        {places.length > 0 && (
          <RadioCardList
            label={tr("postJob.w.where")}
            options={[
              ...places.map((p, i) => ({ value: i === 0 ? "saved" : `saved-${i}`, label: p.streetAddress, sub: p.fromSettings ? tr("postJob.w.fromSettings", { city: p.city }) : p === savedAddress ? tr("postJob.w.fromLast", { city: p.city }) : tr("postJob.w.fromEarlier", { city: p.city }) })),
              { value: "else", label: tr("postJob.w.elsewhere"), sub: !onSaved && streetAddress.trim() ? tr("postJob.w.addrBelow") : tr("postJob.w.addAddr") },
            ]}
            value={placeIndex === 0 ? "saved" : placeIndex > 0 ? `saved-${placeIndex}` : "else"}
            onChange={(v) => chooseWhere(v)}
          />
        )}
        {!onSaved && (
          <AddressBlock
            streetAddress={streetAddress}
            setStreetAddress={setStreetAddress}
            city={city}
            setCity={setCity}
            addrState={addrState}
            setAddrState={setAddrState}
            zipCode={zipCode}
            setZipCode={setZipCode}
            zipWarning={zipWarning}
            privacyLine={false}
          />
        )}
        {/* No exact address before hire: Helprs see the town and the distance. */}
        {/* Polish audit 11-27 #10 (and LOW #110): one grey line, not a card. Guard: src/test/postJobNoCardsInCards1127.test.ts. */}
        <div data-flat-row="" className="flex items-start gap-2.5">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--bark))]" aria-hidden />
          <p className="font-sans text-ds-13 leading-snug text-muted-foreground">
            {wordInLang("pjs.seeTown", "Helprs see")}{" "}
            <span className="font-semibold text-foreground">{town || wordInLang("pjs.yourTown", "your town")}</span>{" "}
            {wordInLang("pjs.andDistance", "and the distance.")}{" "}
            {wordInLang("pjs.streetRule", STREET_ADDRESS_RULE)}
          </p>
        </div>
      </div>

      {/* Owner 11-20 (ease batch, item 1): Repeats / Group, pets, access notes and materials are optional, folded
          under one row at the foot of When (it opens by itself when one is already set: a series, a note, a pet).
          The date above still reads "Start date" for a series (dateLabel). */}
      <OptionalExtras
        icon={SlidersHorizontal}
        title={tr("postJob.more.title")}
        summary={tr(crewAllowed ? "postJob.more.sub" : "postJob.more.subNoCrew")}
        filled={isRecurring || (GROUP_JOBS_ENABLED && isGroupJob) || !!specialRequirements.trim() || (selectedPetIds?.length ?? 0) > 0 || !!includeMaterials}
        testId="post-job-more-options"
      >
      {/* Whether a job repeats is the first scheduling fact (owner,
          2026-08-24): it changes what the date below means (single visit vs
          series start), so it stays ABOVE the date, at the top of the screen.
          Board 45 does not draw it; it is kept, not dropped.

          Job type — One-time / Repeats / Group are mutually exclusive (a series
          books one standing helper across many dates; group splits one date
          across many helpers), so a segmented control makes that obvious up
          front instead of toggles that quietly disable each other.

          Repeats: the poster picks weekdays and a number of weeks, the budget is
          PER VISIT, and `charge-recurring-visits` bills the saved card a few days
          before each date, creating the job row only AFTER the money is in
          escrow, so an unfunded visit cannot exist for a helper to walk into.
          One standing helper holds every date and can release a single one they
          can't make. (It was withdrawn once because every visit after the first
          was posted with nothing behind it; see RECURRING_ENABLED above.) */}
      <div className="space-y-3">
        <Label id="job-type-label">{tr("postJob.f.jobType")}</Label>
        {/* With Group withdrawn, a restored draft carrying `isGroupJob: true`
            (useJobEntry:123 rehydrates it) must not leave the whole control
            unselected — One-Time is what that draft now IS, and
            `jobSubmitHelpers` forces the same coercion on the way into the
            insert. */}
        <SegmentedControl
          ariaLabel={tr("postJob.f.jobType")}
          layout="grid"
          gridClassName={jobTypeCols(jobTypeOptions.length)}
          options={jobTypeOptions}
          value={
            isRecurring ? "recurring" : GROUP_JOBS_ENABLED && isGroupJob ? "group" : "once"
          }
          onChange={(next) => {
            setIsRecurring(next === "recurring");
            setIsGroupJob(next === "group");
          }}
        />

        {isRecurring && (
          <RecurringSchedulePicker
            days={recurrenceDays}
            setDays={setRecurrenceDays}
            weeks={recurrenceWeeks}
            setWeeks={setRecurrenceWeeks}
            startDate={dateNeeded}
            budget={budgetNum}
            splitOk={seriesSplitOk}
            setSplitOk={setSeriesSplitOk}
            taxed={isLaborTaxable(category, taxKind)}
          />
        )}

        {GROUP_JOBS_ENABLED && isGroupJob && (
          <GroupJobCard helpersNeeded={helpersNeeded} setHelpersNeeded={setHelpersNeeded} budgetNum={budgetNum} />
        )}
      </div>

      {/* PETS — only on a pet-care job. See PetPicker for why this exists at
          all; in short, a pet profile could not previously reach the person
          holding the leash. It sits directly above the access notes because
          that is the box posters were retyping the pet's details into. */}
      {category === "pet_care" && (
        <PetPicker selectedIds={selectedPetIds ?? []} onToggle={onTogglePet ?? (() => {})} />
      )}

      <AccessNotesField specialRequirements={specialRequirements} setSpecialRequirements={setSpecialRequirements} />

      {materialsToggleRelevant && setIncludeMaterials && (
        <MaterialsToggle includeMaterials={includeMaterials} setIncludeMaterials={setIncludeMaterials} materialsNote={materialsNote} setMaterialsNote={setMaterialsNote} />
      )}

      </OptionalExtras>

    </SectionCard>
  );
}
