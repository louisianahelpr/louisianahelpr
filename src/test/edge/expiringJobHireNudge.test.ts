/**
 * Hire nudge (owner 2026-10-25: remind posters to hire before their job
 * expires). Measured: three of the owner's paid jobs sat with 43, 27 and 76
 * applicants and nobody hired; the $150 one expired and was refunded.
 * expiring-jobs-push names the applicants waiting a day out, and sends one
 * final reminder in the last 6 hours when someone has applied.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";
import { closesAtLabel, lastPickWindowEnd } from "../../../supabase/functions/_shared/lastPickReminder";

const src = readFileSync("supabase/functions/expiring-jobs-push/index.ts", "utf8");
const copyFn = src.slice(src.indexOf("export function expiringJobCopy"), src.indexOf("/** Pending applications per job"));
// The pure copy helper, evaluated as written (no Deno imports inside it).
const expiringJobCopy = new Function(
  `${copyFn.replace("export function", "function").replace(/: \{ title: string; message: string \}/, "").replace(/\(title: string \| null, waiting: number, when: "day" \| "final", closesAt = ""\)/, "(title, waiting, when, closesAt)")}; return expiringJobCopy;`,
)() as (t: string | null, n: number, w: "day" | "final", at?: string) => { title: string; message: string };

describe("hire nudge", () => {
  it("a job with applicants names how many, a day out and in the last hours", () => {
    expect(expiringJobCopy("Clean a house", 43, "day").message).toBe('43 people have applied to "Clean a house", and it closes in less than 24 hours. Pick someone before it closes.');
    // JOB-451: the day run covers jobs closing in hours, so it never promises "tomorrow".
    expect(expiringJobCopy("Clean a house", 1, "day").message).not.toMatch(/tomorrow/);
    expect(expiringJobCopy("Clean a house", 1, "final", "8:00 AM today")).toEqual({ title: "Pick someone today", message: '1 person has applied to "Clean a house". Pick someone by 8:00 AM today, or it closes.' });
  });

  // MNO-10 (messages audit 12-27): an 8:00 AM job was reminded at 7:14 AM ("a few hours") and closed 46 minutes later.
  // @mutate supabase/functions/_shared/lastPickReminder.ts | Math.max(6, hour >= 18 ? 36 - hour : 0) | 6
  // @mutate supabase/functions/_shared/lastPickReminder.ts | louisianaToday(expiresAt) === louisianaToday(now) ? "today" : "tomorrow" | "today"
  // @mutate supabase/functions/expiring-jobs-push/index.ts | const finalEnd = lastPickWindowEnd(now); | const finalEnd = new Date(now.getTime() + 6 * 3_600_000);
  // @mutate supabase/functions/expiring-jobs-push/index.ts | const lastOneGoesNow = waiting > 0 && new Date(job.expires_at) <= finalEnd; | const lastOneGoesNow = false;
  it("a morning job is reminded the evening before, and the reminder names the time", () => {
    const at = (iso: string) => new Date(iso);
    const evening = at("2026-12-06T00:14:00Z"); // 6:14 PM in Louisiana, Dec 5
    const eightAm = at("2026-12-06T14:00:00Z");
    expect(eightAm <= lastPickWindowEnd(evening)).toBe(true);
    expect(at("2026-12-06T18:30:00Z") <= lastPickWindowEnd(evening)).toBe(false); // 12:30 PM: the morning runs reach it
    expect(lastPickWindowEnd(evening).toISOString()).toBe("2026-12-06T18:00:00.000Z");
    const afternoon = at("2026-12-05T21:14:00Z"); // 3:14 PM: 6 hours ahead, as before
    expect(lastPickWindowEnd(afternoon).toISOString()).toBe("2026-12-06T03:14:00.000Z");
    // Summer time: 6:14 PM CDT reaches noon CDT.
    expect(lastPickWindowEnd(at("2026-07-05T23:14:00Z")).toISOString()).toBe("2026-07-06T17:00:00.000Z");
    expect(closesAtLabel(eightAm, evening)).toBe("8:00 AM tomorrow");
    expect(closesAtLabel(eightAm, at("2026-12-06T13:14:00Z"))).toBe("8:00 AM today");
    const copy = expiringJobCopy("Mow", 19, "final", closesAtLabel(eightAm, evening));
    expect(copy.message).toBe('19 people have applied to "Mow". Pick someone by 8:00 AM tomorrow, or it closes.');
    expect(noticeInSpanish(copy.message)).toBe('19 personas se postularon a "Mow". Elija a alguien antes de las 8:00 AM de mañana, o se cierra.');
    expect(src).toContain("const finalEnd = lastPickWindowEnd(now);");
    expect(src).toContain('.lte("expires_at", finalEnd.toISOString())');
    expect(src).toContain("const lastOneGoesNow = waiting > 0 && new Date(job.expires_at) <= finalEnd;");
  });

  it("the day copy has its Spanish (JOB-451)", () => {
    expect(noticeInSpanish(expiringJobCopy("Mow", 3, "day").message)).toBe('3 personas se postularon a "Mow" y vence en menos de 24 horas. Elija a alguien antes de que cierre.');
    expect(noticeInSpanish(expiringJobCopy("Mow", 1, "day").message)).toBe('1 persona se postuló a "Mow" y vence en menos de 24 horas. Elija a alguien antes de que cierre.');
  });

  it("a job nobody applied to says nobody applied and asks for a share, never a Boost the iPhone app can't sell (FTU-0244, FTU-0568)", () => {
    expect(expiringJobCopy("Mow", 0, "day").message).toBe('Nobody has applied to "Mow" yet, and it closes in less than 24 hours. Share the link so more Helprs see it.');
    expect(expiringJobCopy(null, 0, "day").message).toMatch(/^Nobody has applied to your job yet/);
    expect(expiringJobCopy("Mow", 0, "day").message).not.toMatch(/picked/);
    expect(expiringJobCopy("Mow", 0, "day").message).not.toMatch(/boost/i);
  });

  it("the final reminder only goes when someone applied, is marked before it is sent, and is emailed", () => {
    // @mutate supabase/functions/expiring-jobs-push/index.ts |       if (waiting === 0) continue; |
    expect(src).toMatch(/if \(waiting === 0\) continue;/);
    expect(src.indexOf('.update({ expiring_final_notif_sent: true }')).toBeLessThan(src.indexOf('title: copy.title, message: copy.message, type: "job_updates"'));
    expect(src).toMatch(/await emailPoster\(job\.customer_id, job\.id, copy, emailNotes\);\s+finalSent\+\+;/);
  });
});
