/**
 * JOB-121 (audit 12-03): the fee files' headers described models that are not live (the Helpr "5% + $0.70 ... $94.30"
 * after the 10-25 move to 10%, and posterJobFee.ts read as the current model after the owner's 11-01 KEEP HELPR PAYS).
 * A reviewer reading them would "fix" code toward the wrong model. The headers now state the live percent and the
 * on-a-$100-job take-home computed from the constants, and the poster-pays files say PARKED.
 *
 * @mutate src/lib/helprFlatFee.ts | // the Helpr receives $89.30. | // the Helpr receives $94.30.
 * @mutate src/lib/posterJobFee.ts | // PARKED (JOB-121, audit 12-03) | // NOTE (JOB-121, audit 12-03)
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELPR_FLAT_FEE_CENTS, HELPR_FLAT_FEE_PERCENT } from "@/lib/helprFlatFee";

const header = (path: string) => readFileSync(path, "utf8").split("\nexport ")[0];

describe("JOB-121: fee comments describe the live model", () => {
  it("both helprFlatFee headers state the live percent and the $100 take-home from the constants", () => {
    const takeHome = (10000 - 100 * HELPR_FLAT_FEE_PERCENT - HELPR_FLAT_FEE_CENTS) / 100;
    for (const p of ["src/lib/helprFlatFee.ts", "supabase/functions/_shared/helprFlatFee.ts"]) {
      const h = header(p);
      expect(h).toContain("HELPR_FLAT_FEE_PERCENT (" + HELPR_FLAT_FEE_PERCENT + "%) + $0.70");
      expect(h).toContain("the Helpr receives $" + takeHome.toFixed(2) + ".");
      expect(h).toContain("KEEP HELPR PAYS");
    }
  });

  it("the poster-pays files say PARKED, and the decisions log records 10-25 and 11-01", () => {
    for (const p of ["src/lib/posterJobFee.ts", "supabase/functions/_shared/posterJobFee.ts"]) {
      expect(header(p)).toContain('// PARKED (JOB-121, audit 12-03): owner 2026-11-01 "KEEP HELPR PAYS".');
    }
    const log = readFileSync("docs/OWNER-DECISIONS.md", "utf8");
    expect(log).toContain("## Jobs fee model");
    expect(log).toMatch(/2026-10-25 \(owner\): the Helpr's jobs fee is 10% \+ \$0\.70/);
    expect(log).toContain("KEEP HELPR PAYS");
  });

  it("create-payment's Helpr-fee comments no longer say 5% + 70c", () => {
    const src = readFileSync("supabase/functions/create-payment/index.ts", "utf8");
    expect(src.split("\n").filter((l) => /\/\/.*Helpr/.test(l)).length).toBeGreaterThan(120);
    const helprFiveLines = src.split("\n").filter((l) => /\/\/.*Helpr.*\b5% \+ (\$0\.)?70c?\b/.test(l) && !/poster/i.test(l));
    expect(helprFiveLines).toEqual([]);
  });
});
