import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { loadModule } from "@/lib/loadModule";
import { isNativePlatform } from "@/lib/nativeInit";
import { report } from "@/lib/errorLogger";

/**
 * ForceUpdateGate: the app, unless this binary or bundle is too old to run.
 *
 * Only the app itself can be too old (hooks/useVersionCheck.ts says why the website never is), so the check and the
 * block screen load there and nowhere else (ForceUpdateScreen.tsx). They were in every web page's first download until
 * 2026-12-25. The app renders while they load and while the check runs; once blocked, it is unmounted, not hidden.
 * A check that cannot load lets people in: every uncertainty here fails open (lib/minSupportedBuild.ts).
 */
export function ForceUpdateGate({ children }: { children: ReactNode }) {
  const [Watch, setWatch] = useState<ComponentType<{ onBlocked: (blocked: boolean) => void }> | null>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    // The dev harness (?force_update_demo=1) stands in for the app; a production build drops that half.
    if (!isNativePlatform && !(import.meta.env.DEV && window.location.search.includes("force_update_demo"))) return;
    void (async () => {
      try {
        const m = await loadModule(() => import("@/components/ForceUpdateScreen"));
        if (m) setWatch(() => m.ForceUpdateWatch);
      } catch (err) {
        report(err, { severity: "warning", tags: { source: "ForceUpdateGate" } });
      }
    })();
  }, []);

  return (
    <>
      {Watch && <Watch onBlocked={setBlocked} />}
      {!blocked && children}
    </>
  );
}
