import { ScrollAwaySpacer } from "@/components/sections/ScrollAwayScope";
import { DashboardSkeleton } from "@/components/SkeletonLoaders";
import { useEffect, useState } from "react";
import { wordInLang } from "@/lib/i18n/inLang";

/** JOB-041: after this long still loading, one quiet line says the connection is slow (the read can try for ~16 s). */
export const SLOW_LOAD_MS = 5000;

/**
 * JOB-041 (audit 12-03): the feed's read gets a 4 s try and then a 12 s try before the error card, and all that time
 * the screen was bones with no words, so a newcomer could not tell slow from broken. After 5 s a visible status line
 * says so; it goes when the feed lands (this body unmounts).
 */
export function SlowLoadLine() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), SLOW_LOAD_MS);
    return () => clearTimeout(id);
  }, []);
  if (!slow) return null;
  return (
    <p role="status" data-slow-load="" className="px-4 pt-2 text-center font-sans text-ds-13 text-muted-foreground">
      {wordInLang("jh.slowLoad", "Still loading jobs. Your connection looks slow.")}
    </p>
  );
}

/**
 * What Browse's loading frame draws inside its PageScaffold (moved out of Dashboard.tsx unchanged, 11-15:
 * componentSizeRatchet). The frame itself (the real title card) stays in Dashboard so it matches the loaded page.
 */
export function DashboardLoadingBody({ isWebDesktop, mapVisible }: { isWebDesktop: boolean; mapVisible: boolean }) {
  return (
    <>
      {/* The screen's one <h1> is the section top bar's ("Jobs", in the title card above); this only
          announces the wait. */}
      <p className="sr-only" role="status" aria-live="polite">Loading jobs near you…</p>
      {isWebDesktop ? (
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden" data-testid="dashboard-desktop-loading">
          <div className="flex flex-1 min-h-0 overflow-hidden">
            <div className="flex-1 min-w-0 overflow-hidden flex flex-col">
              <SlowLoadLine />
              <DashboardSkeleton />
            </div>
            {mapVisible && (
              <div
                className="w-[48%] shrink-0 min-h-0"
                style={{ borderLeft: "1px solid hsl(var(--olivewood) / 0.12)" }}
                aria-hidden
              />
            )}
          </div>
        </div>
      ) : (
        <>
          {/* /jobs at 375 (prod-audit run 43691657529, page-settle 0.097 at ~497 ms): the tabs and chips switch to
              overlaying the feed only once a spacer is drawn. The loading frame drew none, so the title card was
              the full 151px, and when the feed's spacer arrived it dropped to 58px and the whole panel moved up
              93px. The loading frame draws the same spacer, so the overlay (and the panel's place) holds from the
              first frame; the feed's spacer takes over in the same commit. Guard:
              src/test/jobsBrowseLoadingKeepsOverlay.test.tsx. */}
          <ScrollAwaySpacer />
          <SlowLoadLine />
          <DashboardSkeleton />
        </>
      )}
    </>
  );
}
