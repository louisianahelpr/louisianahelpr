/**
 * Audit 12-16 lane job-09: copy fixes from the Jobs deep audit (1203), each
 * checked against the words a member actually reads.
 * @mutate src/lib/i18n/enMoneyPages.ts | This usually takes a few minutes, sometimes a day. | This usually takes a minute.
 */
import { describe, it, expect } from "vitest";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const EN = en as Record<string, string>;
const ES = es as Record<string, string>;

describe("JOB-357: the bank check never promises a time Stripe doesn't keep", () => {
  it("says a few minutes, sometimes a day, in both languages", () => {
    expect(EN["mny.ps.checkingBody"]).toContain("a few minutes, sometimes a day");
    expect(EN["mny.ps.checkingBody"]).not.toMatch(/a minute\b/);
    expect(ES["mny.ps.checkingBody"]).toContain("unos minutos, a veces un día");
  });
});
