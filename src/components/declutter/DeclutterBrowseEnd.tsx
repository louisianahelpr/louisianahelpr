import { Suspense, type ReactNode } from "react";
import { optionalLazy } from "@/lib/optionalLazy";

// Optional (review 12-03): a failed load of the banner draws nothing instead of the route's error screen.
const GiftGuidesPromo = optionalLazy(() => import("@/components/GiftGuidesPromo"), "GiftGuidesPromo");

/**
 * The end of Declutter's Browse list, after the end card: `after` (a guest's lazy "How it works", first launch 12-03)
 * and the Holiday gift guides banner (owner mockup A, 11-18: its own chunk, after the end card, so nothing moves).
 * One Suspense for both (review 12-03), so they appear together and "How it works" never lands above a banner already
 * drawn. The wrapper puts it 8px under the end card, as on Jobs: in the list's space-y-4 stack `!mt-2` wins (its own
 * mt-2 collapses into it); in the zero-items gap-4 column `-mt-4` takes the gap back, leaving its own 8px.
 * Guards: src/test/giftGuidesPromo.test.tsx, src/test/firstLaunchPolish1203.test.tsx.
 */
export function DeclutterBrowseEnd({ after, gap }: { after?: ReactNode; gap: "stack" | "column" }) {
  return (
    <Suspense fallback={null}>
      {after && <div className={gap === "column" ? "-mt-4" : "!mt-2"} data-browse-after="">{after}</div>}
      <GiftGuidesPromo where="declutter" />
    </Suspense>
  );
}
