import { lazy, Suspense } from "react";
import type { NewcomerSection } from "./sectionUsed";

// FTU-0167: its own chunk, fetched after the screen draws, so Browse's first paint carries none of it.
const SectionNewcomerLine = lazy(() => import("./SectionNewcomerLine"));

/** The section's "what this is" line under the top bar, for a member who has not used it yet (SectionNewcomerLine). */
export function SectionNewcomerSubtitle({ section }: { section: NewcomerSection }) {
  return (
    <Suspense fallback={null}>
      <SectionNewcomerLine section={section} />
    </Suspense>
  );
}
