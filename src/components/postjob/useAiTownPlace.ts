import { useEffect } from "react";
import { sameTown } from "@/lib/louisianaCities";
import type { SavedAddress } from "@/pages/post-job/useSavedJobAddress";

/**
 * JOB-092: the AI-built job says "...in Broussard" while the last job's address is in Lafayette: start on
 * "Somewhere else" with Broussard in the town, never the other town's street (the poster's job page shows only the
 * town, so a wrong address was easy to miss). Runs when aiTown arrives (LogisticsSection's WHERE).
 */
export function useAiTownPlace(o: {
  aiTown: string | null;
  city: string;
  savedAddress: SavedAddress | null;
  applySaved: (a: SavedAddress) => void;
  setWhereElse: (v: boolean) => void;
  setStreetAddress: (v: string) => void;
  setZipCode: (v: string) => void;
  setCity: (v: string) => void;
}): void {
  const { aiTown, city, savedAddress } = o;
  useEffect(() => {
    if (!aiTown || sameTown(aiTown, city)) return;
    // The saved place IS in that town: use it.
    if (savedAddress && sameTown(aiTown, savedAddress.city)) {
      o.setWhereElse(false);
      o.applySaved(savedAddress);
      return;
    }
    o.setWhereElse(true);
    o.setStreetAddress("");
    o.setZipCode("");
    o.setCity(aiTown);
  }, [aiTown]);
}
