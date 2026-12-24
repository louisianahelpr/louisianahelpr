/**
 * Audit 12-1 High #4 part (2) (jobs-poster): Post a job's When and where step stayed English in Español: "When",
 * "Flexible", "Today, from 8:00 AM at the earliest. Jobs need 2 hours' notice.", "Where", "Baton Rouge · from your
 * last job", "Somewhere else / Add an address", "Access & parking notes". LogisticsSection draws them from
 * enPostJob / es.ts now (postJob.w.*). Read from the section's source (it needs the whole Post a job form to mount).
 *
 * @mutate src/components/postjob/LogisticsSection.tsx | <Label id="where-label">{tr("postJob.w.where")}</Label> | <Label id="where-label">Where</Label>
 * @mutate src/components/postjob/AccessNotesField.tsx | <Label htmlFor="requirements">{tr("postJob.w.access")}</Label> | <Label htmlFor="requirements">Access &amp; parking notes</Label>
 */
import { afterEach, describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { __resetLangForTests } from "@/lib/i18n/language";

afterEach(() => __resetLangForTests());
// The access notes moved to AccessNotesField.tsx (component size limit); the step is both files.
const src = ["src/components/postjob/LogisticsSection.tsx", "src/components/postjob/AccessNotesField.tsx"].map((f) => blankComments(readFileSync(join(process.cwd(), f), "utf8"))).join("\n");
const KEYS = ["day", "time", "flexible", "weekNote", "today", "todayAt", "soonest", "where", "fromLast", "fromEarlier", "elsewhere", "addrBelow", "addAddr", "access", "accessPh"] as const;

describe("audit 12-1 #4 (2): When and where reads the member's language", () => {
  it("none of the step's English sentences is a literal in the section any more", () => {
    expect(src.length).toBeGreaterThan(20000);
    for (const english of ["Jobs need 2 hours' notice", ">Day<", ">Time<", ">Where<", "· from your last job", '"Somewhere else"', "Access &amp; parking notes", "Gate codes, where to park", "Helprs say which day suits them", ">Any time that day<"]) {
      expect(src, english).not.toContain(english);
    }
    for (const k of KEYS) expect(src).toContain(`tr("postJob.w.${k}"`);
  });

  it("every key has its English (word for word as before) and a different Spanish", () => {
    expect(en["postJob.w.soonest"]).toBe("Today, from {time} at the earliest. Jobs need 2 hours' notice.");
    expect(en["postJob.w.fromLast"]).toBe("{city} · from your last job");
    for (const k of KEYS) {
      expect(es[`postJob.w.${k}`]).toBeTruthy();
      expect(es[`postJob.w.${k}`]).not.toBe(en[`postJob.w.${k}`]);
    }
  });
});
