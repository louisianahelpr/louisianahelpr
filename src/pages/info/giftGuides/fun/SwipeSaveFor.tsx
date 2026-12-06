import { useEffect, useState } from "react";
import { report } from "@/lib/errorLogger";
import { loadModule, untilReload } from "@/lib/loadModule";

/**
 * FTU-1016 (audit 12-3): the done grid's hearts open the same "Save for someone" sheet as a guide's (they wrote to My
 * Wish List with no picker mounted, so a filled heart for a planner gift added it instead of removing it). The picker
 * loads in its own chunk once the done grid shows, never on the page's first paint.
 */
const loadSaveFor = () => loadModule(() => import("../SaveForSomeone"));
export function SwipeSaveFor() {
  const [mod, setMod] = useState<typeof import("../SaveForSomeone") | null>(null);
  useEffect(() => {
    let live = true;
    void loadSaveFor()
      .then((m) => m ?? untilReload())
      .then(
        (m) => { if (live) setMod(m); },
        (e) => report(e as Error, { tags: { source: "SwipeGifts.loadSaveFor" } }),
      );
    return () => { live = false; };
  }, []);
  if (!mod) return null;
  const { SaveForSomeone, SAVE_FOR_CSS } = mod;
  return (
    <>
      <style data-savefor-ready="">{SAVE_FOR_CSS}</style>
      <SaveForSomeone />
    </>
  );
}
