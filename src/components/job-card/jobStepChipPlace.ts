import { createContext, isValidElement, useContext, type ReactNode } from "react";

/**
 * WHERE A STEP'S CHIP ACTUALLY LANDED (FTU-0533 review, Q3-22). JobStepCard decides it, not the step: every chip it
 * is handed may sit on the row itself (one extra action is not a menu) or go into `More`; on the job page the page
 * draws them (its second button, or its "More options" sheet). A line that tells a stranger where to tap has to read
 * this, never guess it from the width.
 *  - "row": the chip is a button they can see now;
 *  - "more": it is inside More (the card's More button, or the page's More options);
 *  - null: the card is not drawing it at all.
 */
export type JobStepChipPlace = "row" | "more" | null;

export const JobStepChipPlaceContext = createContext<(key: string) => JobStepChipPlace>(() => null);

const keyOf = (c: ReactNode) => (isValidElement(c) && c.key != null ? String(c.key) : null);

/** The card's answer, from the same lists it renders: `row` (chips drawn on the row), `more` (chips handed to More),
 *  and, on the job page, how many of them the page draws (`pageCount`, null off the job page). */
export function jobStepChipPlaceOf({
  row,
  more,
  pageCount,
}: {
  row: ReactNode[];
  more: ReactNode[];
  pageCount: number | null;
}): (key: string) => JobStepChipPlace {
  const rowKeys = new Set(row.map(keyOf));
  const moreKeys = more.map(keyOf);
  return (key) => {
    if (rowKeys.has(key)) return "row";
    if (!moreKeys.includes(key)) return null;
    // On the job page one action is the page's own second button; two or more are its More options.
    if (pageCount !== null) return pageCount === 1 ? "row" : "more";
    // On the card one extra action sits on the row itself (JobStepCard: `moreChips.length === 1`).
    return moreKeys.length === 1 ? "row" : "more";
  };
}

export function useJobStepChipPlace(key: string): JobStepChipPlace {
  return useContext(JobStepChipPlaceContext)(key);
}
