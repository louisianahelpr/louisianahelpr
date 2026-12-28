/**
 * Continue another day, the WORDS (owner 2026-11-01, Yusef's job): pure functions with no Supabase import, so the
 * shared tracker rules (jobProgressState), Home and the chat's job card read the same line as the job page.
 * The calls live in src/lib/continueDay.ts, which re-exports all of this.
 * Guards: src/lib/continueDay.test.ts, src/test/continueDayEverywhere.test.tsx.
 */
import { nextStepWords, type NextStepValue } from "@/lib/nextStepWords";
import { getLang } from "@/lib/i18n/language";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { jobLocalStartMs } from "../../supabase/functions/_shared/cancellationFee";

export type ContinueDay = {
  id: string;
  job_id: string;
  proposed_by: string | null;
  new_date: string;
  new_start_time: string;
  note: string | null;
  status: "proposed" | "set";
  helper_confirmed_at: string | null;
  /**
   * Owner 11-08 (20261108160000): the first after photo added once the day's check-in window opened (2 hours before its
   * start). Mark it done on a set day needs it when the job needs photos. Absent: an older read (no column yet).
   */
  new_after_photo_at?: string | null;
  /**
   * Q2606 (owner): who asked for the day, read with the row (proposed_by against the job's poster). Every new day is
   * a proposal the OTHER side answers (answer_job_continue_day, 20261102102402). Absent (an older read, a gone
   * proposer) reads as the Helpr, the server's own fallback: the poster answers.
   */
  proposer?: "poster" | "helpr";
};

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "Thu, Nov 5 at 9:00 AM" / "Thu, Nov 5 at 1:30 PM": the server's continue_day_label, the same words in every notice. */
export function continueDayLabel(date: string, time: string): string {
  // F175 (owner UI audit 11-09, lead: change the server label and this mirror together): the house date style every
  // other message uses, "Wed, Nov 11 at 9:00 AM" (it read "Wed 11/11 at 9 AM"). Kept identical to continue_day_label
  // (20261109224343): src/test/continueDayLabelParity.test.ts.
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  if (!y || !m || !d || Number.isNaN(hh)) return "";
  const weekday = WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${weekday}, ${MONTH[m - 1]} ${d} at ${h12}:${String(mm || 0).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
}

/**
 * JOB-224: the day as the READER sees it. English is continueDayLabel (the server's own words, unchanged); a Spanish
 * reader gets "jue, 5 nov a las 9:00 a. m." from the same date and time (the day is a calendar day, read in UTC so no
 * zone can move it). Notices and the parity test keep continueDayLabel.
 */
export function continueDayWhen(date: string, time: string): string {
  if (getLang() !== "es") return continueDayLabel(date, time);
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  if (!y || !m || !d || Number.isNaN(hh)) return "";
  const at = new Date(Date.UTC(y, m - 1, d, hh, mm || 0));
  const day = at.toLocaleDateString("es-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  const clock = at.toLocaleTimeString("es-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
  return `${day} a las ${clock}`;
}

/**
 * The job's next-step line while it continues on another day, for the job's two people. Null when there is no
 * active continue day (the tracker's own line stands). Once the Helpr confirms a set day, BOTH sides say so (the
 * poster read "waiting on Yusef" after he had confirmed: Auditor 11, 11-01).
 */
export function continueDayNextStep(
  row: ContinueDay | null | undefined,
  o: { side: "poster" | "helpr"; otherFirst?: string | null; now?: Date },
): NextStepValue | null {
  if (!row) return null;
  // JOB-224: every line in the reader's language (wordInLang: English stays these exact words).
  const when = continueDayWhen(row.new_date, row.new_start_time);
  const other = (o.otherFirst ?? "").trim();
  const asked = w("cd.youAsked", `You asked to finish ${when}`, { when });
  const waitingOn = (name: string) => w("cd.waitingOn", `waiting on ${name}`, { name });
  if (row.status === "proposed") {
    // Q2606 (owner): the poster's day goes to the Helpr to accept, as the Helpr's goes to the poster.
    if (row.proposer === "poster") {
      return o.side === "poster"
        ? { who: "them", text: asked, by: waitingOn(other || w("cd.yourHelprLow", "your Helpr")) }
        : { who: "you", text: other ? w("cd.acceptNamed", `Accept ${other}'s new day`, { name: other }) : w("cd.acceptThe", "Accept the new day"), by: when };
    }
    return o.side === "poster"
      ? { who: "you", text: other ? w("cd.confirmNamed", `Confirm ${other}'s new day`, { name: other }) : w("cd.confirmHelpr", "Confirm your Helpr's new day"), by: when }
      : { who: "them", text: asked, by: waitingOn(other || w("cd.thePoster", "the person who posted it")) };
  }
  const helpr = other || w("cd.yourHelpr", "Your Helpr");
  const helprLow = other || w("cd.yourHelprLow", "your Helpr");
  if (o.side === "poster") {
    // Audit 11-21 (G17): a SET day gone by with the Helpr's done still missing read "Your Helpr comes back Wed, Nov 11 ·
    // nothing for you to do" on Home (a past day), so Home's Jobs to-do left it out while Posted's Needs you counted it
    // (15 vs 16 for one account). The poster's moves are finishing it or setting another day, as the Helpr's are.
    if (row.new_date && louisianaToday(o.now ?? new Date()) > row.new_date) {
      return { who: "you", text: w("cd.passed", "The new day passed"), by: w("cd.passedPoster", "mark it done or set another day") };
    }
    return row.helper_confirmed_at
      ? { who: "info", text: w("cd.confirmedWhen", `${helpr} confirmed ${when}`, { name: helpr, when }) }
      : // F289a (audit 11-10): "Continuing … · waiting on Hallie to confirm" over Change day and Message left a
        // first-time poster unsure whether they owed something. It names the visit and says they owe nothing.
        {
          who: "them",
          text: w("cd.comesBack", `${helpr} comes back ${when}`, { name: helpr, when }),
          by: w("cd.nothingToDo", `nothing for you to do; ${helprLow} confirms next`, { name: helprLow }),
        };
  }
  // Area 04 #18 (11-18): a SET day whose date has gone by (Louisiana's date after it) no longer says "You're set" or
  // "Confirm you'll be there"; the Helpr's two ways forward are finishing or asking for another day.
  if (row.new_date && louisianaToday(o.now ?? new Date()) > row.new_date) {
    return { who: "you", text: w("cd.passed", "The new day passed"), by: w("cd.passedHelpr", "mark it done or ask for another day") };
  }
  // JOBS-14: once the day's check-in opens there is nothing left to confirm; the tracker's own button leads.
  return !continueDayToConfirm(row, o.now)
    ? { who: "info", text: w("cd.setFor", `You're set for ${when}`, { when }), by: w("cd.markWhenFinish", "mark it done when you finish") }
    : // Area 08 L7 (design audit 11-18): "continuing Wed, Nov 11" read as half a sentence. The day it is for, plainly.
      // Not "Day 2": a job can continue more than once and the row carries no day number.
      { who: "you", text: w("cd.confirmThere", "Confirm you'll be there"), by: w("cd.forWhen", `for ${when}`, { when }) };
}

/** The same line as one string, for a list row (Home, a chat's job card). */
export function continueDayWords(
  row: ContinueDay | null | undefined,
  o: { side: "poster" | "helpr"; otherFirst?: string | null },
): string | null {
  const step = continueDayNextStep(row, o);
  return step ? nextStepWords(step) : null;
}

/** Today in Louisiana ("2026-11-01"), the day the server's continue_day_ahead check reads. */
function louisianaToday(now: Date): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/**
 * A SET day still ahead (Louisiana's date before it): the server refuses "done" until that day
 * (refuse_done_before_continue_day, continue_day_ahead), so no screen leads with it.
 */
export function continueDayAhead(row: ContinueDay | null | undefined, now: Date = new Date()): boolean {
  return !!row && row.status === "set" && !!row.new_date && louisianaToday(now) < row.new_date;
}

/** The new day's check-in ("I'm on my way") opens this long before its start: the server's continue_day_not_yet. */
const CHECK_IN_OPENS_MS = 2 * 60 * 60 * 1000;

/**
 * JWO-17: from the SET day's check-in until the day is over, the tracker's own line speaks (on the way back, there,
 * working, waiting on the done). The plan line ("Eli confirmed Sun at 1:00 PM") stayed on the page all that day.
 */
export function continueDayUnderway(row: ContinueDay | null | undefined, now: Date = new Date()): boolean {
  if (!row || row.status !== "set" || !row.new_date) return false;
  const start = jobLocalStartMs(row.new_date, row.new_start_time);
  return Number.isFinite(start) && now.getTime() >= start - CHECK_IN_OPENS_MS && louisianaToday(now) <= row.new_date;
}

/**
 * JOBS-14: "Confirm I'll be there" is asked only until the day's own check-in opens (2 hours before the start). From
 * then on the tracker's real step leads (I'm on my way, I've arrived, Mark it done). It used to stay the only button
 * for weeks after the day had gone; the server now refuses it once the start has passed (continue_day_passed).
 */
export function continueDayToConfirm(row: ContinueDay | null | undefined, now: Date = new Date()): boolean {
  if (!row || row.status !== "set" || row.helper_confirmed_at) return false;
  const start = jobLocalStartMs(row.new_date, row.new_start_time);
  return !Number.isFinite(start) || now.getTime() < start - CHECK_IN_OPENS_MS;
}

/**
 * While a SET day is ahead, the Helpr's note where "Mark job complete" would be: "You can mark it done on Thu 11/5,
 * the day you set to finish." (null: the day has come, or there is none). The job page, the Working card face and
 * the open card's tracker all use it.
 */
export function continueDayDoneNote(row: ContinueDay | null | undefined, now: Date = new Date()): string | null {
  if (!row || !continueDayAhead(row, now)) return null;
  return `You can mark it done on ${continueDayLabel(row.new_date, row.new_start_time).replace(/ at .*$/, "")}, the day you set to finish.`;
}

/**
 * JOB-486: the same note after a refund request ends in "come back and finish": the server refuses the Helpr's done
 * until the agreed start (completion_before_come_back), and accepting moved the job's date and start to it.
 */
export function comeBackDoneNote(job: { date_needed: string; start_time?: string | null }): string {
  const full = continueDayWhen(job.date_needed.slice(0, 10), job.start_time ?? "00:00");
  const when = job.start_time ? full : full.replace(/ (at|a las) .*$/, "");
  return w("cd.comeBackDone", `You can mark it done on ${when}, when you agreed to come back.`, { when });
}

/**
 * Owner 11-08: a SET day turns the tracker into the new day's (On my way, I've arrived, Start working, Mark it done
 * again; day 1's stamps stay as history). The server reset the tracking row when the day was agreed.
 */
export function onContinueDay(row: Pick<ContinueDay, "status"> | null | undefined): boolean {
  return row?.status === "set";
}

/**
 * The job as its tracker should read it while it continues on a SET day (B118 follow-up, lead 11-01): the new day
 * and start time stand in for day 1's, so the bar and its "late" checks measure the next visit, never the first
 * day that has passed (the bar read "Late" on Arrived with a day set). A proposed day is not agreed yet: day 1 stands.
 */
export function jobOnContinueDay<J extends { date_needed?: string | null; start_time?: string | null }>(
  job: J,
  row: Pick<ContinueDay, "status" | "new_date" | "new_start_time" | "new_after_photo_at"> | null | undefined,
  trackingStatus?: string | null,
): J & { continue_day_finish?: "done" | "after_photo" } {
  if (!row || row.status !== "set" || !row.new_date) return job;
  // JWO-16: once that day has gone by, the Helpr's step is finishing it ("mark it done", its photo first when one is
  // owed), never "I'm on my way", which told the poster days later that they were heading back. helperFaceNextStep and
  // the tracker read this, so the page, the card and its tracker offer the same button.
  const passed = louisianaToday(new Date()) > row.new_date;
  const owesPhoto = (job as { require_photo_proof?: boolean | null }).require_photo_proof !== false && row.new_after_photo_at === null;
  const dated = { ...job, date_needed: row.new_date, start_time: row.new_start_time.slice(0, 5) };
  const onDay = passed ? { ...dated, continue_day_finish: owesPhoto ? "after_photo" as const : "done" as const } : dated;
  return trackingStatus === undefined ? onDay : withNewDayCheckIns(onDay, trackingStatus);
}

/**
 * Q2789 (Yusef's job 7b1da54b, ledger a0597e872e21): the job row keeps day 1's "On the way" and "Arrived" stamps for good
 * (the no-show rule reads them; the RPCs COALESCE them), so on a SET continue day the job page drew day 1's ticks and the
 * Helpr's face never offered "I'm on my way" or "I've arrived" again. The new day's check-ins live on the tracking row:
 * agreeing a day puts it back to 'job_confirmed' (continue_day_on_agreed, 20261108160000), and On my way / I've arrived
 * move it on. So a day-1 stamp counts only once the tracking row says the new day reached that step. `trackingStatus`
 * null = no check-in yet on the new day; leave it out (undefined) where the tracking row is not read at all.
 */
const ON_THE_WAY_OR_LATER = new Set(["on_the_way", "arrived", "working", "done"]);
const ARRIVED_OR_LATER = new Set(["arrived", "working", "done"]);
const ARRIVAL_STAMPS = ["helper_arrived_at", "helper_arrival_verified_at", "poster_confirmed_arrival_at"] as const;
function withNewDayCheckIns<J extends object>(job: J, trackingStatus: string | null): J {
  const out = { ...job } as Record<string, unknown>;
  const st = trackingStatus ?? "";
  if (!ON_THE_WAY_OR_LATER.has(st) && "helper_on_the_way_at" in out) out.helper_on_the_way_at = null;
  if (!ARRIVED_OR_LATER.has(st)) for (const k of ARRIVAL_STAMPS) if (k in out) out[k] = null;
  return out as J;
}
