import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { getConnectivity, subscribeConnectivity } from "@/lib/connectivity";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * FTU-1128 / FTU-0091 (audit 12-03): one way every route skeleton (Home, Jobs, Messages, Profile, Declutter, Log in)
 * tells a member the page is slow. Home's bones used to flip to "We couldn't load your Home ... our end is having a
 * hiccup" at 8 s, while a slow phone was still bringing it (the profile read alone has a ~12.5 s budget), and no other
 * skeleton said anything. Now:
 *   - at 10 s a quiet line, no button: "Still loading… slow connection?";
 *   - at 30 s, or at once when the connection is CONFIRMED offline, a card: offline says so and that it loads when
 *     they're back (no button: a reload offline only shows the browser's error); otherwise "{page} is taking too long
 *     to load." with Try again.
 * Import-light on purpose (no Supabase): it sits inside the bones that paint before a route's chunk.
 */
export const ROUTE_SLOW_MS = 10_000;
export const ROUTE_STUCK_MS = 30_000;

type WaitStage = "loading" | "slow" | "stuck";

function useWaitStage(): WaitStage {
  const [stage, setStage] = useState<WaitStage>("loading");
  useEffect(() => {
    const slow = setTimeout(() => setStage("slow"), ROUTE_SLOW_MS);
    const stuck = setTimeout(() => setStage("stuck"), ROUTE_STUCK_MS);
    return () => { clearTimeout(slow); clearTimeout(stuck); };
  }, []);
  return stage;
}

/**
 * The stuck card's title per screen. Words through wordInLang, the English here and the Spanish in es.ts, so none of
 * them rides boot (land #5223, Q178: in enCore they were on every page's first download, though only these bones,
 * lazy, draw them).
 */
const STUCK_TITLES = {
  "route.tooLong": "This page is taking too long to load.",
  "home.tooLong": "Home is taking too long to load.",
} as const;

export function RouteWaitNotice({ titleKey = "route.tooLong", offsetLeft }: { titleKey?: keyof typeof STUCK_TITLES; offsetLeft?: string }) {
  const stage = useWaitStage();
  const { online } = useSyncExternalStore(subscribeConnectivity, getConnectivity, getConnectivity);
  const { t } = useLanguage();
  const wrap = "fixed inset-x-0 top-24 z-20 flex justify-center px-4";
  const style = offsetLeft ? { left: offsetLeft } : undefined;
  if (!online) {
    return (
      <div className={wrap} style={style}>
        <div data-testid="route-wait-card" data-wait="offline" className="liquid-glass p-card flex w-full max-w-md flex-col items-start gap-2 shadow-lg">
          <p className="text-ds-18 font-bold leading-snug">{wordInLang("route.offlineTitle", "You're offline.")}</p>
          <p className="text-ds-14 text-muted-foreground">{wordInLang("route.offlineBody", "This loads as soon as you're back.")}</p>
        </div>
      </div>
    );
  }
  if (stage === "stuck") {
    return (
      <div className={wrap} style={style}>
        <div data-testid="route-wait-card" data-wait="stuck" className="liquid-glass p-card flex w-full max-w-md flex-col items-start gap-2 shadow-lg">
          <p className="text-ds-18 font-bold leading-snug">{wordInLang(titleKey, STUCK_TITLES[titleKey])}</p>
          <Button size="sm" onClick={() => window.location.reload()} className="mt-1 px-5 font-semibold">
            {t("core.tryAgain")}
          </Button>
        </div>
      </div>
    );
  }
  if (stage === "slow") {
    return (
      <div className={wrap} style={style}>
        <p data-testid="route-wait-slow" className="text-ds-13 text-muted-foreground text-center">{wordInLang("route.slow", "Still loading… slow connection?")}</p>
      </div>
    );
  }
  return null;
}
