/**
 * JOB-264 (deep audit 12-03): "Running late" shows on the job's day, and that day is Louisiana's. The check used the
 * phone's own date (todayLocalISO), so a Helpr whose phone sits in another zone saw the chip a day early or not at
 * all around midnight. Same zone as the server's job day (continueDayWords' louisianaToday).
 */
export function isJobDayInLouisiana(dateNeeded: string | null | undefined, now: Date = new Date()): boolean {
  if (!dateNeeded) return false;
  return dateNeeded.slice(0, 10) === now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}
