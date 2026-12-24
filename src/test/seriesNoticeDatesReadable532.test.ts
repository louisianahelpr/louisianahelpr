/**
 * JOB-532 (audit 1216): charge-recurring-visits told posters and Helprs '"Lawn care" on 2026-12-05 wasn't booked...'.
 * Every member-facing notice in the file names a visit through listVisitDates ("Sat Dec 5"), never the raw date.
 * Ops alerts (Slack, for us) keep the ISO date on purpose.
 *
 * @mutate supabase/functions/charge-recurring-visits/index.ts | const day = listVisitDates([visitDate]); | const day = visitDate;
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

const src = blankComments(readFileSync("supabase/functions/charge-recurring-visits/index.ts", "utf8"));

/** Each `.from("notifications").insert(` call's argument text, up to its `.select(`. */
function noticeInserts(code: string): string[] {
  const out: string[] = [];
  let at = code.indexOf('.from("notifications").insert(');
  while (at !== -1) {
    const end = code.indexOf(".select(", at);
    out.push(code.slice(at, end === -1 ? at + 1500 : end));
    at = code.indexOf('.from("notifications").insert(', at + 1);
  }
  return out;
}

describe("JOB-532: series notices name the visit as 'Sat Dec 5'", () => {
  it("no notification insert interpolates a bare visit date", () => {
    const inserts = noticeInserts(src);
    expect(inserts.length).toBeGreaterThan(3);
    const bare = inserts.filter((t) => /\$\{\s*(visitDate|row\.visit_date|String\(row\.visit_date\))\s*\}/.test(t));
    expect(bare).toEqual([]);
  });

  it("the card-problem notices use listVisitDates and say what to do in plain words", () => {
    const fn = src.slice(src.indexOf("async function notifyPosterCardProblem("));
    expect(fn).toMatch(/const day = listVisitDates\(\[visitDate\]\);/);
    expect(fn).toContain("Update your card so your next visits can be booked.");
    expect(fn).not.toContain("pick the series back up");
    expect(fn.slice(0, 4000)).not.toContain("—");
  });

  it("the refund notices' sentence names the day the same way", () => {
    expect(src).not.toMatch(/The visit on \$\{row\.visit_date\}/);
    expect(src).toMatch(/The visit on \$\{listVisitDates\(\[String\(row\.visit_date\)\]\)\}/);
  });
});
