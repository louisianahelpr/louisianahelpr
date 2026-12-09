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

/** The card's answer, from the list it draws its extra actions from: the card's own More list, or on the job page
 *  the actions it hands the page. (Every chip a step passes is a More chip today, JobStepCard's `isMoreOnly`; a chip
 *  that is in neither list gets null, so no line points at it.) One extra action is never a menu: the card puts
 *  it on the row (`moreChips.length === 1`), the page makes it its second button (`menuCount === 1`). */
export function jobStepChipPlaceOf({ more }: { more: ReactNode[] }): (key: string) => JobStepChipPlace {
  const moreKeys = more.map(keyOf);
  return (key) => {
    if (!moreKeys.includes(key)) return null;
    return moreKeys.length === 1 ? "row" : "more";
  };
}

export function useJobStepChipPlace(key: string): JobStepChipPlace {
  return useContext(JobStepChipPlaceContext)(key);
}
