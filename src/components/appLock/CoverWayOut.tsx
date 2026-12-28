import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { nextLoadIsAFreshStart } from "@/lib/appLock";
import { report } from "@/lib/errorLogger";
import { useLanguage } from "@/lib/i18n/language";
import { loadModule } from "@/lib/loadModule";

const WAY_OUT_AFTER_S = 10;

/**
 * The way out of AppLockGate's wordless cover. It is up for a moment by design; if it ever stays, the only cure used to be
 * a force-quit. After 10 seconds on screen it offers "Log in again".
 *
 * It never takes the cover or the lock down, so it cannot show anything private: it signs this phone out and starts the
 * app over at the log-in page, as a real opening. If signing out failed, that opening asks for Face ID as any does.
 * Guard: src/test/appLockCoverNeverStuck.test.tsx.
 */
export function CoverWayOut() {
  const { t } = useLanguage();
  const [offered, setOffered] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    let seconds = 0;
    let last = Date.now();
    const tick = setInterval(() => {
      // Only time on screen counts: the cover is up all the while the app is away, and a frozen page ticks late.
      const frozen = Date.now() - last > 3_000 || document.visibilityState === "hidden";
      last = Date.now();
      seconds = frozen ? 0 : seconds + 1;
      if (seconds >= WAY_OUT_AFTER_S) setOffered(true);
    }, 1_000);
    return () => clearInterval(tick);
  }, []);
  if (!offered) return null;

  const logInAgain = async () => {
    setLeaving(true);
    try {
      const m = await loadModule(() => import("@/lib/authSignOut"));
      await m?.signOutWithPushCleanup();
    } catch (err) {
      report(err, { tags: { area: "app-lock", op: "cover-way-out" } });
    }
    nextLoadIsAFreshStart(true);
    window.location.replace("/login");
  };
  return createPortal(
    <div className="fixed inset-x-0 bottom-0 z-[101] flex justify-center px-6 pb-[calc(var(--safe-area-bottom,0px)+24px)]" style={{ pointerEvents: "auto" }} data-app-lock-way-out="">
      <Button type="button" variant="outline" disabled={leaving} onClick={() => void logInAgain()}>{t("lock.logInAgain")}</Button>
    </div>,
    document.body,
  );
}
