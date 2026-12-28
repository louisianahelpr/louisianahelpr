/**
 * MNO-10 (messages audit 12-27): when the last "pick someone" reminder goes, and the time it names. It ran from 7 AM and
 * looked 6 hours ahead, so an 8 AM job was reminded at 7:14 AM ("a few hours") and closed 46 minutes later with nobody
 * hired. Jobs that close before noon are now reminded the evening before, while a Helpr can still answer.
 */
const TZ = "America/Chicago";
const HOUR = 3_600_000;

const localHour = (at: Date): number => {
  const [h, m] = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at).split(":").map(Number);
  return h + m / 60;
};
const localDay = (at: Date): string => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(at);

/** Jobs closing by this moment get their last reminder now: 6 hours ahead, or from 6 PM on, everything before tomorrow noon. */
export function lastPickWindowEnd(now: Date): Date {
  const hour = localHour(now);
  return new Date(now.getTime() + Math.max(6, hour >= 18 ? 36 - hour : 0) * HOUR);
}

/** "8:00 AM today" / "8:00 AM tomorrow". */
export function closesAtLabel(expiresAt: Date, now: Date): string {
  const time = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(expiresAt).replace(/\u202f/g, " ");
  return `${time} ${localDay(expiresAt) === localDay(now) ? "today" : "tomorrow"}`;
}
