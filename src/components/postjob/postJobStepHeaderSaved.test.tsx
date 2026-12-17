/**
 * FTU-0306: nothing on the post form said the job was being saved. Once this visit's autosave has written the draft,
 * the step header says so, quietly.
 *
 * @mutate src/pages/post-job/usePostJobForm.ts | saveAnyDraft(d); setDraftSavedThisVisit(true); | saveAnyDraft(d);
 * @mutate src/components/postjob/PostJobStepHeader.tsx |       {saved && ( |       {false && (
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PostJobStepHeader } from "./PostJobStepHeader";
import { blankComments } from "@/test/helpers/blankNonCode";

describe("FTU-0306: the post form says the draft is saved", () => {
  it("saved: a quiet Saved line; not saved: nothing", () => {
    const { rerender } = render(<PostJobStepHeader screen="details" question="Q" helper="H" saved />);
    expect(screen.getByText(/Saved\. You can finish later\./)).toBeTruthy();
    rerender(<PostJobStepHeader screen="details" question="Q" helper="H" />);
    expect(document.querySelector("[data-draft-saved]")).toBeNull();
  });

  it("the form's autosave turns it on, and the three form steps pass it", () => {
    expect(blankComments(readFileSync(join(process.cwd(), "src/pages/post-job/usePostJobForm.ts"), "utf8"))).toContain("saveAnyDraft(d); setDraftSavedThisVisit(true);");
    const step = blankComments(readFileSync(join(process.cwd(), "src/pages/post-job/FormStep.tsx"), "utf8"));
    expect(step.match(/saved=\{form\.draftSavedThisVisit\}/g)).toHaveLength(3);
  });
});
