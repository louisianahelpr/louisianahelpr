import { useState } from "react";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction } from "@/components/ui/sheet";
import { TimePickerWheel } from "@/components/TimePickerWheel";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { RemoveFilterChip } from "@/components/ui/RemoveFilterChip";
import { formatJobDate } from "@/lib/dateUtils";
import { visitLocal } from "@/lib/jobVisits";
import { addDaysYmd, jobLastDay } from "@/lib/jobDateWindow";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";

/** The server's own window: 1 hour to 30 days out (job_visit_parse_time). */
const DAYS = 30;
/** Today is offered only while a time an hour out still fits in it. */
const LAST_HOUR_TODAY = 22;

/** The job's days and start, so no visit is offered once the work was to begin (JFI-18; the server checks it too). */
export interface VisitJobDays {
  date_needed?: string | null;
  date_window_end?: string | null;
  start_time?: string | null;
}

/** The days a visit can still be: today (Louisiana's) to 30 days out, never past the job's last day. */
export function visitDays(job: VisitJobDays | undefined, now: Date): string[] {
  const at = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => at.find((p) => p.type === type)?.value ?? "";
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  const last = jobLastDay(job)?.slice(0, 10) ?? null;
  const days = Array.from({ length: DAYS }, (_, i) => addDaysYmd(today, i)).slice(Number(part("hour")) < LAST_HOUR_TODAY ? 0 : 1);
  return last ? days.filter((d) => d <= last) : days;
}

/** The picked time is at or after the start on the job's last day. No start time: any time that day is fine. */
function afterStart(job: VisitJobDays | undefined, local: string | null): boolean {
  const last = jobLastDay(job)?.slice(0, 10);
  return !!last && !!job?.start_time && !!local && local >= visitLocal(last, job.start_time.slice(0, 5));
}

/** "2026-12-10 15:00" -> "Thu, Dec 10 at 3:00 PM" for the list of picked times (the server re-labels it once sent). */
export function pickedLabel(local: string): string {
  const [d, t] = local.split(" ");
  const [h, m] = t.split(":").map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${formatJobDate(d)}${wordInLang("jh.ap.at", " at ")}${hour}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/**
 * Pick 1 to `max` times for a visit to see a job (a day strip and the time wheel, ContinueDaySheet's own parts), and
 * for the Helpr's first ask a short note. The Helpr's ask sends up to 3; the poster's "Suggest another time" sends 1.
 */
export function VisitTimesSheet({
  open,
  onOpenChange,
  title,
  intro,
  max,
  withNote,
  sendLabel,
  onSend,
  today = new Date(),
  job,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  intro: string;
  max: 1 | 3;
  withNote: boolean;
  sendLabel: string;
  /** Resolves when sent (the sheet closes); throws with the words to show (the sheet stays open). */
  onSend: (slots: string[], note: string) => Promise<void>;
  /** For tests: the first day of the strip. */
  today?: Date;
  job?: VisitJobDays;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const days = visitDays(job, today);
  const chosen = date && time ? visitLocal(date, time) : null;
  const tooLate = afterStart(job, chosen);
  const current = tooLate ? null : chosen;
  // One time: the pick itself. Up to 3: the list, and the pick on the wheel when it is not in the list yet.
  const slots = max === 1
    ? (current ? [current] : [])
    : [...picked, ...(current && !picked.includes(current) && picked.length < max ? [current] : [])];
  const canAdd = max > 1 && !!current && !picked.includes(current) && picked.length < max - 1;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSend(slots, note);
      onOpenChange(false);
      setPicked([]);
      setDate("");
      setNote("");
    } catch (e) {
      // Shown to the member in the sheet (role="alert"), which stays open so they can change the time and send again.
      setError(e instanceof Error ? e.message : wordInLang("jw.visit.sendFailed", "Couldn't send that. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <SheetContent
        side="bottom"
        data-visit-sheet={max === 1 ? "suggest" : "ask"}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }}
      >
        <SheetHero title={title} />
        <p className="text-ds-13 text-muted-foreground">{intro}</p>
        <div className="mt-4 space-y-3">
          <p className="text-ds-14 font-semibold">{wordInLang("jw.visit.day", "Day")}</p>
          <div role="radiogroup" aria-label={wordInLang("jw.visit.dayAria", "Day for the visit")} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide">
            {days.map((d) => (
              <ChoicePill key={d} selected={date === d} className="shrink-0" onClick={() => setDate(d)}>
                {formatJobDate(d)}
              </ChoicePill>
            ))}
          </div>
          <TimePickerWheel value={time} onChange={setTime} ariaLabel={wordInLang("jw.visit.timeAria", "Visit time")} />
          {tooLate && <p role="status" data-visit-too-late="" className="text-ds-13 text-muted-foreground">{wordInLang("jw.visit.beforeStart", "Pick a time before the job starts.")}</p>}
          {max > 1 && (
            <div data-visit-picked="" className="space-y-2">
              <p className="text-ds-14 font-semibold">{wordInLang("jw.visit.times", `Times you can come (${slots.length} of ${max})`, { n: slots.length, max })}</p>
              {picked.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {picked.map((p) => (
                    <li key={p}>
                      <RemoveFilterChip aria-label={wordInLang("jw.visit.removeAria", `Remove ${pickedLabel(p)}`, { when: pickedLabel(p) })} onClick={() => setPicked((all) => all.filter((x) => x !== p))}>
                        {pickedLabel(p)}
                      </RemoveFilterChip>
                    </li>
                  ))}
                </ul>
              )}
              {canAdd && current && (
                <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setPicked((all) => [...all, current])}>
                  {wordInLang("jw.visit.addTime", "Add another time")}
                </Button>
              )}
            </div>
          )}
          {withNote && (
            <label className="block space-y-1">
              <span className="text-ds-14 font-semibold">{wordInLang("jw.visit.note", "Note (optional)")}</span>
              <Textarea value={note} maxLength={300} rows={2} onChange={(e) => setNote(e.target.value)}
                placeholder={wordInLang("jw.visit.notePh", "What you'd like to look at")} />
            </label>
          )}
          {error && <p role="alert" className="text-ds-13 text-destructive-ink">{error}</p>}
          <SheetFooter>
            <SheetPrimaryAction disabled={busy || slots.length === 0} onClick={() => void send()}>
              {busy ? wordInLang("jw.sending", "Sending…") : sendLabel}
            </SheetPrimaryAction>
          </SheetFooter>
        </div>
      </SheetContent>
    </Sheet>
  );
}
