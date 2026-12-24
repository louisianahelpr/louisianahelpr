// @mutate src/pages/jobs/JobsSettings.tsx | "jset.auto-tip.releaseOn" : "jset.auto-tip.releaseOff" | "jset.auto-tip.releaseOff" : "jset.auto-tip.releaseOn"
/** JOB-393: the Jobs settings "After a job" row says what is set, from the cached own profile. */
import { describe, it, expect } from "vitest";
import { autoTipRowDesc } from "@/pages/jobs/JobsSettings";
import { enJobsSettings } from "@/lib/i18n/enJobsSettings";

const t = (k: string, v?: Record<string, string | number>) =>
  ((enJobsSettings as Record<string, string>)[k] ?? k).replace(/\{(\w+)\}/g, (_, n: string) => String(v?.[n] ?? ""));

describe("JOB-393: After a job row", () => {
  it("names the tip and the approve switch", () => {
    expect(autoTipRowDesc({ auto_tip_mode: "percent", auto_tip_value: 15, auto_release_on_complete: false }, t)).toBe("Auto-tip 15% · Approve for me off");
    expect(autoTipRowDesc({ auto_tip_mode: "fixed", auto_tip_value: 5, auto_release_on_complete: true }, t)).toBe("Auto-tip $5 · Approve for me on");
    expect(autoTipRowDesc({ auto_tip_mode: "off", auto_tip_value: null, auto_release_on_complete: false }, t)).toBe("Auto-tip off · Approve for me off");
  });
  it("no profile yet: the row keeps its plain line", () => {
    expect(autoTipRowDesc(null, t)).toBeNull();
  });
});
