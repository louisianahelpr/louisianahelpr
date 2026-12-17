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

const src = readFileSync("supabase/functions/expiring-jobs-push/index.ts", "utf8");
const copyFn = src.slice(src.indexOf("export function expiringJobCopy"), src.indexOf("/** Pending applications per job"));
// The pure copy helper, evaluated as written (no Deno imports inside it).
const expiringJobCopy = new Function(
  `${copyFn.replace("export function", "function").replace(/: \{ title: string; message: string \}/, "").replace(/\(title: string \| null, waiting: number, when: "day" \| "final"\)/, "(title, waiting, when)")}; return expiringJobCopy;`,
)() as (t: string | null, n: number, w: "day" | "final") => { title: string; message: string };

describe("hire nudge", () => {
  it("a job with applicants names how many, a day out and in the last hours", () => {
    expect(expiringJobCopy("Clean a house", 43, "day").message).toBe('43 people have applied to "Clean a house", and it closes in less than 24 hours. Pick someone before it closes.');
    // JOB-451: the day run covers jobs closing in hours, so it never promises "tomorrow".
    expect(expiringJobCopy("Clean a house", 1, "day").message).not.toMatch(/tomorrow/);
    expect(expiringJobCopy("Clean a house", 1, "final")).toEqual({ title: "Pick someone today", message: '1 person has applied to "Clean a house", and it expires in a few hours. Pick someone before it closes.' });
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
