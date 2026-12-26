import { useMemo, useState } from "react";
import { format } from "date-fns";
import { Sheet, SheetContent, SheetDestructiveAction, SheetFooter, SheetHero, SheetPrimaryAction } from "@/components/ui/sheet";
import { TimePickerWheel } from "@/components/TimePickerWheel";
import { formatJobDate } from "@/lib/dateUtils";
import { jobStartTimeLabel, todayYmd, JOB_TIMEZONE } from "@/lib/jobDate";
import "@/lib/i18n/enJobWorking";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { FilterChip } from "@/components/ui/FilterChip";
import { useScheduleChangeAct } from "./ScheduleChangeControl";
import { requestScheduleChange } from "@/lib/scheduleChange";

/** 60 days from TODAY in Louisiana (JOBS-19: 14 could not move a job further out; JOB-243: the strip started
 *  tomorrow, so "5 instead of 3" on the job day was impossible; request_job_schedule_change sets only a one-hour
 *  floor). No Helpr availability shown (board 66). */
const DAYS = 60;

/** The wall-clock "HH:MM" of `at` in Louisiana. */
function louisianaHm(at: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: JOB_TIMEZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

/** The strip's days, from `startYmd`, as YYYY-MM-DD. Calendar math at noon UTC, so no zone can shift a day. */
function stripDays(startYmd: string): string[] {
  const [y, m, d] = startYmd.split("-").map(Number);
  return Array.from({ length: DAYS }, (_, i) => new Date(Date.UTC(y, m - 1, d + i, 12)).toISOString().slice(0, 10));
}

/**
 * Board 66 (poster: reschedule or cancel a hired job), one sheet over what
 * already exists:
 *   - "Pick a new time" sends a request through request_job_schedule_change
 *     (the Helpr accepts or declines; nothing moves until then; pay does not
 *     change; the money lock is passed only by that RPC),
 *   - "Cancel the job" hands over to the existing CancellationDialog, which
 *     shows the fee from the shared ladder before anything is confirmed.
 * Names, never pronouns. Nothing is charged by asking for a new time.
 */
export function ChangeJobSheet({
  open,
  onOpenChange,
  jobId,
  jobTitle,
  helperName,
  userId,
  dateNeeded,
  startTime,
  onCancelJob,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  jobId: string;
  jobTitle: string | null;
  /** The hired Helpr's name, or null while it loads or for a deleted Helpr (JOB-624: never a fallback phrase). */
  helperName: string | null;
  userId: string;
  dateNeeded: string;
  startTime: string | null;
  /** Opens the existing cancellation dialog (fee from the shared ladder). */
  onCancelJob: () => void;
  /** For tests: "now". The strip starts on this day; a same-day time must be at least an hour after it. */
  today?: Date;
}) {
  const [choice, setChoice] = useState<"time" | "cancel">("time");
  // JOB-243: the job's own day is picked already, so moving only the time is one step.
  const [date, setDate] = useState(dateNeeded);
  const [time, setTime] = useState((startTime ?? "").slice(0, 5));
  const { busy, act } = useScheduleChangeAct(jobId, userId);
  const { t } = useLanguage();
  const startYmd = today ? format(today, "yyyy-MM-dd") : todayYmd();
  const days = useMemo(() => stripDays(startYmd), [startYmd]);
  // Same day: the server wants at least an hour's notice, so a time sooner than that cannot be sent.
  const nowHm = today ? format(today, "HH:mm") : louisianaHm(new Date());
  const [nh, nm] = nowHm.split(":").map(Number);
  const hourOut = `${String(Math.min(nh + 1, 24)).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
  const tooSoon = date === startYmd && (!time || time < hourOut);
  // JOB-624: a name not loaded yet read "your gets the new time" (the callers passed "your Helpr" as a name).
  const first = helperName?.trim().split(/\s+/)[0] || null;
  const low = first ?? wordInLang("jw.sc.yourHelprLow", "your Helpr");
  const now = [formatJobDate(dateNeeded), jobStartTimeLabel(startTime)].filter(Boolean).join(" · ");
  const unchanged = date === dateNeeded && time === (startTime ?? "").slice(0, 5);
  const card = (on: boolean) =>
    `flex w-full items-start gap-3 rounded-[20px] bg-card px-4 py-3.5 text-left ${on ? "border-2 border-primary" : "border border-border"}`;

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }}
      >
        {/* FTU-0394: the title says what the chip that opened it says. */}
        <SheetHero title={t("jw.askNewDateTimeTitle")} />
        <p className="text-ds-13 text-muted-foreground">{[jobTitle, helperName, now].filter(Boolean).join(" · ")}</p>
        <div role="radiogroup" aria-label={wordInLang("jw.cj.what", "What to change")} className="mt-3 space-y-2">
          <button type="button" role="radio" aria-checked={choice === "time"} className={card(choice === "time")} onClick={() => setChoice("time")}>
            <span aria-hidden className={`mt-1 h-4 w-4 shrink-0 rounded-full border-2 ${choice === "time" ? "border-primary bg-primary" : "border-border"}`} />
            <span className="min-w-0">
              <span className="block text-ds-15 font-semibold">{wordInLang("jw.cj.pick", "Pick a new time")}</span>
              <span className="block text-ds-13 text-muted-foreground">{wordInLang("jw.cj.pickBody", `${first ?? "Your Helpr"} gets the new time and says yes or no. Nothing is charged, and the pay stays the same.`, { name: first ?? wordInLang("jw.sc.yourHelprCap", "Your Helpr") })}</span>
            </span>
          </button>
          <button type="button" role="radio" aria-checked={choice === "cancel"} className={card(choice === "cancel")} onClick={() => setChoice("cancel")}>
            <span aria-hidden className={`mt-1 h-4 w-4 shrink-0 rounded-full border-2 ${choice === "cancel" ? "border-primary bg-primary" : "border-border"}`} />
            <span className="min-w-0">
              <span className="block text-ds-15 font-semibold">{wordInLang("jw.cj.cancel", "Cancel the job")}</span>
              <span className="block text-ds-13 text-muted-foreground">{wordInLang("jw.cj.cancelBody", "Anything that goes to your Helpr for their time is shown before you confirm.")}</span>
            </span>
          </button>
        </div>

        {choice === "time" ? (
          <div className="mt-4 space-y-3">
            <p className="text-ds-14 font-semibold">{wordInLang("jw.cj.newTime", "New time")}</p>
            <div role="group" aria-label={wordInLang("jw.cj.newDay", "New day")} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide">
              {/* The shared chip is 40 px (board 24); this strip is thumbed sideways on a phone: size="tall" meets the 44 px floor. */}
              {days.map((d) => (
                <FilterChip key={d} size="tall" pressed={date === d} className="shrink-0" onClick={() => setDate(d)}>
                  {formatJobDate(d)}
                  {/* FTU-0394: the job's own day is marked, so moving only the time is clear. */}
                  {d === dateNeeded ? <span className="ml-1 text-ds-11 font-medium" data-current-day="">{t("jw.currentDay")}</span> : null}
                </FilterChip>
              ))}
            </div>
            <TimePickerWheel value={time} onChange={setTime} ariaLabel={wordInLang("jw.cj.newStart", "New start time")} />
            {tooSoon && (
              <p className="text-ds-13 text-muted-foreground" data-new-time-hour-out="">{t("jw.newTimeHourOut")}</p>
            )}
            <SheetFooter>
            <SheetPrimaryAction
              disabled={busy || !date || unchanged || tooSoon}
              onClick={() =>
                void act(async () => {
                  await requestScheduleChange(jobId, date, time ? `${time}:00` : null);
                  onOpenChange(false);
                  return wordInLang("jw.cj.sent", `Sent. Nothing changes unless ${low} says yes.`, { name: low });
                })
              }
            >
              {busy ? wordInLang("jw.sending", "Sending…") : wordInLang("jw.cj.sendTo", `Send new time to ${low}`, { name: low })}
            </SheetPrimaryAction>
            </SheetFooter>
          </div>
        ) : (
          <SheetFooter>
            <SheetDestructiveAction
              onClick={() => {
                onOpenChange(false);
                onCancelJob();
              }}
            >
              {wordInLang("jw.cj.review", "Review cancellation")}
            </SheetDestructiveAction>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
