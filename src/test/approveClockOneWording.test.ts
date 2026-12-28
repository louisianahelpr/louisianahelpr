/**
 * JOB-300: the poster's 24 h approve clock was worded three ways and the live versions never said the money stays
 * held. Card, page and collapsed line now share "left to check" and the full lines say the money stays held.
 * @mutate src/lib/i18n/enJobLines.ts | left to check the work. Tap Approve, or tap the three dots at the top if something's not right. After that, Helpr support steps in. Your money stays held until you approve.", | left to check the work.",
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { enJobLines as en } from "@/lib/i18n/enJobLines";
import { esJobLines as es } from "@/lib/i18n/esJobLines";
import { blankComments } from "./helpers/blankNonCode";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));

describe("JOB-300", () => {
  it("the job page line says the money stays held, in both languages", () => {
    expect(en["jl.approveLeftV2"]).toContain("Your money stays held until you approve.");
    expect(en["jl.approveLeftV2"]).not.toMatch(/then Helpr support steps in/);
    expect(es["jl.approveLeftV2"]).toContain("Su dinero sigue retenido");
  });
  it("the open card's clock says it too, with no em dash", () => {
    const step = src("src/pages/posts/postedJobCard/steps/InProgressStep.tsx");
    expect(step).toContain('consequenceText="left to check the work. Your money stays held until you approve."');
    expect(step).not.toContain("to review — then Helpr support steps in");
  });
  it("the collapsed line uses the same verb", () => {
    expect(src("src/components/job-card/jobStatusLine.ts")).toContain('consequenceText: "left to check it"');
  });
});
