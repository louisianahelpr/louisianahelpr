/**
 * Jobs deep audit 12-03, lane job-02 (audit-ml-1216): small copy and logic guards. Each block names its finding.
 */
import { describe, it, expect } from "vitest";
import { enJobsHelpr as en } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr as es } from "@/lib/i18n/esJobsHelpr";

describe("JOB-044: the urgent filter hint says the price already includes the bonus", () => {
  it("en and es", () => {
    expect(en["jh.f.urgentHint"]).toBe("Pays extra to get it done fast. The price you see includes it.");
    expect(es["jh.f.urgentHint"]).toBe("Paga extra para hacerlo rápido. El precio que ve ya lo incluye.");
    expect(en["jh.f.urgentHint"]).not.toMatch(/on top of/i);
  });
});
