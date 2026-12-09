import { useMemo, useState } from "react";
import { addDays, format } from "date-fns";
import { X } from "lucide-react";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction } from "@/components/ui/sheet";
import { TimePickerWheel } from "@/components/TimePickerWheel";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { formatJobDate } from "@/lib/dateUtils";
import { visitLocal } from "@/lib/jobVisits";

/** The server's own window: 1 hour to 30 days out (job_visit_parse_time). */
const DAYS = 30;
/** Today is offered only while a time an hour out still fits in it. */
const LAST_HOUR_TODAY = 22;

/** "2026-12-10 15:00" -> "Thu, Dec 10 at 3:00 PM" for the list of picked times (the server re-labels it once sent). */
export function pickedLabel(local: string): string {
  const [d, t] = local.split(" ");
  const [h, m] = t.split(":").map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${formatJobDate(d)} at ${hour}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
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
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offerToday = today.getHours() < LAST_HOUR_TODAY;
  const days = useMemo(
    () => Array.from({ length: DAYS }, (_, i) => format(addDays(today, i), "yyyy-MM-dd")).slice(offerToday ? 0 : 1),
    [today, offerToday],
  );
  const current = date && time ? visitLocal(date, time) : null;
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
      setError(e instanceof Error ? e.message : "Couldn't send that. Try again.");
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
          <p className="text-ds-14 font-semibold">Day</p>
          <div role="radiogroup" aria-label="Day for the visit" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide">
            {days.map((d) => (
              <ChoicePill key={d} selected={date === d} className="shrink-0" onClick={() => setDate(d)}>
                {formatJobDate(d)}
              </ChoicePill>
            ))}
          </div>
          <TimePickerWheel value={time} onChange={setTime} ariaLabel="Visit time" />
          {max > 1 && (
            <div data-visit-picked="" className="space-y-2">
              <p className="text-ds-14 font-semibold">Times you can come ({slots.length} of {max})</p>
              {picked.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {picked.map((p) => (
                    <li key={p} className="flex items-center gap-1 rounded-full border border-border bg-card py-1 pl-3 pr-1 text-ds-13">
                      {pickedLabel(p)}
                      <button type="button" aria-label={`Remove ${pickedLabel(p)}`} onClick={() => setPicked((all) => all.filter((x) => x !== p))}
                        className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-muted">
                        <X className="h-4 w-4" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {canAdd && current && (
                <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setPicked((all) => [...all, current])}>
                  Add another time
                </Button>
              )}
            </div>
          )}
          {withNote && (
            <label className="block space-y-1">
              <span className="text-ds-14 font-semibold">Note (optional)</span>
              <Textarea value={note} maxLength={300} rows={2} onChange={(e) => setNote(e.target.value)}
                placeholder="What you'd like to look at" />
            </label>
          )}
          {error && <p role="alert" className="text-ds-13 text-destructive">{error}</p>}
          <SheetFooter>
            <SheetPrimaryAction disabled={busy || slots.length === 0} onClick={() => void send()}>
              {busy ? "Sending…" : sendLabel}
            </SheetPrimaryAction>
          </SheetFooter>
        </div>
      </SheetContent>
    </Sheet>
  );
}
