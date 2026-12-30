import { getLang } from "@/lib/i18n/language";

/**
 * JOB-486 / JOB-491: the agreed come-back time (accepting moves the job's date and start there), as
 * "Thu, Dec 4 at 2:00 PM", and whether it is still ahead (Louisiana time, as refund_come_back_pending reads it).
 */
export function comeBackWhen(
  job: { date_needed?: string | null; start_time?: string | null },
  now: Date = new Date(),
): { label: string; ahead: boolean; startsAt: number } | null {
  const ymd = job.date_needed?.slice(0, 10);
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const es = getLang() === "es";
  const locale = es ? "es-US" : "en-US";
  const [hh, mm] = (job.start_time ?? "00:00").split(":").map(Number);
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));
  const time = job.start_time
    ? new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, hh || 0, mm || 0)))
    : null;
  // The wall time in Louisiana as an instant: try the CST and CDT offsets and keep the one that reads back the same.
  const wall = `${ymd}T${String(hh || 0).padStart(2, "0")}:${String(mm || 0).padStart(2, "0")}:00`;
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  let at = new Date(`${wall}-06:00`);
  const cdt = new Date(`${wall}-05:00`);
  const read = (d: Date) => fmt.format(d).replace(", ", "T");
  if (read(cdt) === wall.slice(0, 16)) at = cdt;
  return { label: time ? `${day} ${es ? ((hh || 0) % 12 === 1 ? "a la" : "a las") : "at"} ${time}` : day, ahead: now.getTime() < at.getTime(), startsAt: at.getTime() };
}
