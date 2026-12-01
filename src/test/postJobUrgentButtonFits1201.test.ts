/**
 * Audit 12-1 #32 (jobs-poster, Medium): with Mark as urgent on, Post a job's sticky button read
 * "Review, the… · $120 + $5 urgent" at 375: the action was cut. With a bonus on and nothing left to fill, the label is
 * the short "Review" (postJob.review, "Revisar"), and the "+ $5 urgent" words follow the language (postJob.ctaUrgent).
 *
 * @mutate src/pages/post-job/FormStep.tsx |   } else if (form.urgentFeeNum > 0) { |   } else if (false) {
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const form = blankComments(readFileSync(join(process.cwd(), "src/pages/post-job/FormStep.tsx"), "utf8"));

describe("audit 12-1 #32: the urgent Price button keeps its action readable", () => {
  it("an urgent bonus switches the ready label to the short Review, after every blocker", () => {
    const chain = form.slice(form.indexOf('let submitLabel = t("postJob.reviewThenPay");'));
    const block = chain.slice(0, chain.indexOf("const page = form.formPage"));
    expect(block.length).toBeGreaterThan(200);
    expect(block).toMatch(/\} else if \(form\.isGuest\) \{[\s\S]*?\} else if \(form\.urgentFeeNum > 0\) \{\s*submitLabel = t\("postJob\.review"\);/);
  });

  it("the bonus words have both languages", () => {
    expect(en["postJob.ctaUrgent"]).toBe("+ ${amount} urgent");
    expect(es["postJob.ctaUrgent"]).toBe("+ ${amount} urgente");
    expect(es["postJob.review"].length).toBeLessThan(en["postJob.reviewThenPay"].length);
  });
});
