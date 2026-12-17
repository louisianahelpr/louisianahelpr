/**
 * FTU-1709 (audit 12-16, /jobs?tab=posted at 375): the collapsed Posted card's "More options" only opened the card;
 * Edit and Cancel sat behind a second control, "More", whose sheet is also titled "More options". The face's
 * "More options" now leaves a one-shot ask that the card's own More sheet takes when it draws.
 *
 * @mutate src/components/job-card/JobActionRow.tsx |     if (openAsk?.take()) setOpen(true); |     void openAsk?.take();
 * @mutate src/pages/posts/postedJobCard/posterFaceAction.ts |       setMoreRequest((n) => n + 1); |       void setMoreRequest;
 */
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { JobStepOverflowChip, OpenMoreSheetContext } from "@/components/job-card/JobActionRow";

function withAsk(n: number) {
  let taken = 0;
  return { n, take: () => (n > taken ? ((taken = n), true) : false) };
}

describe("FTU-1709: More options opens the options sheet", () => {
  it("the card's More sheet opens itself when the face asked", () => {
    render(
      <OpenMoreSheetContext.Provider value={withAsk(1)}>
        <JobStepOverflowChip count={2}><button type="button">Edit job</button><button type="button">Cancel job</button></JobStepOverflowChip>
      </OpenMoreSheetContext.Provider>,
    );
    expect(screen.getByText("Edit job")).toBeTruthy();
    expect(screen.getByText("Cancel job")).toBeTruthy();
  });

  it("with no ask the sheet stays closed", () => {
    render(
      <OpenMoreSheetContext.Provider value={withAsk(0)}>
        <JobStepOverflowChip count={2}><button type="button">Edit job</button><button type="button">Cancel job</button></JobStepOverflowChip>
      </OpenMoreSheetContext.Provider>,
    );
    expect(screen.queryByText("Edit job")).toBeNull();
  });

  it("the face's More options asks for the sheet, and the card hands the ask down", () => {
    const face = readFileSync("src/pages/posts/postedJobCard/posterFaceAction.ts", "utf8");
    expect(face).toMatch(/manage: \(\) => \{\s*if \(!a\.isExpanded\) toggle\(job\.id\);\s*setMoreRequest\(\(n\) => n \+ 1\);/);
    const card = readFileSync("src/pages/posts/PostedJobCard.tsx", "utf8");
    expect(card).toContain("<OpenMoreSheetContext.Provider value={openMore}>");
  });
});
