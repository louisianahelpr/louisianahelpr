import { Suspense } from "react";
import { optionalLazy } from "@/lib/optionalLazy";

// Optional (review 12-03): a failed load of the banner draws nothing instead of the route's error screen.
const GiftGuidesPromo = optionalLazy(() => import("@/components/GiftGuidesPromo"), "GiftGuidesPromo");

/**
 * The end of Declutter's Browse list, after the end card: the Holiday gift guides banner (owner mockup A, 11-18: its own
 * chunk, after the end card, so nothing moves). A guest's "How it works" was here too until owner 12-21 (quiet list)
 * put it behind the foot row (GuestFootRow). Guards: src/test/giftGuidesPromo.test.tsx, src/test/firstLaunchPolish1203.test.tsx.
 */
export function DeclutterBrowseEnd() {
  return (
    <Suspense fallback={null}>
      <GiftGuidesPromo where="declutter" />
    </Suspense>
  );
}
