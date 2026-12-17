/**
 * JOB-227 (Jobs deep audit 12-03): a successful withdraw only refreshed and closed the sheet. No toast, no success
 * haptic, and the card stayed until the refetch landed, so the Helpr could not tell it worked. Now the card leaves the
 * applied cache at once, a success haptic fires and a toast names the job, in the reader's language.
 *
 * @mutate src/pages/jobs/AppliedJobsTab.tsx |     hapticSuccess();\n    const title | const title
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

const ROOT = resolve(__dirname, "../..");
const code = blankComments(readFileSync(resolve(ROOT, "src/pages/jobs/AppliedJobsTab.tsx"), "utf8"));

describe("JOB-227: a withdraw confirms itself", () => {
  it("after the delete succeeds: drops the card, success haptic, toast naming the job", () => {
    const start = code.indexOf("const confirmWithdraw");
    const body = code.slice(start, code.indexOf("const handleAddAttachment"));
    const ok = body.slice(body.indexOf("if (error || !removed || removed.length === 0)"));
    const afterFail = ok.slice(ok.indexOf("return;"));
    expect(afterFail).toMatch(/setQueryData<AppliedActivity>\(queryKeys\.activity\.applied\(userId\)/);
    expect(afterFail).toMatch(/filter\(\(a\) => a\.id !== appId\)/);
    expect(afterFail).toContain("hapticSuccess();");
    expect(afterFail).toContain('wordInLang("jw.withdrawnFrom"');
    expect(afterFail.indexOf("hapticSuccess();")).toBeLessThan(afterFail.indexOf("onRefresh();"));
  });

  it("the words have Spanish twins", () => {
    expect(enJobWorking["jw.withdrawnFrom"]).toBe("Withdrawn from {title}.");
    expect(esJobWorking["jw.withdrawnFrom"]).toContain("{title}");
    expect(esJobWorking["jw.withdrawnDone"]).toBeTruthy();
  });
});
