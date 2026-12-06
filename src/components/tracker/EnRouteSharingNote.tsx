import { Button } from "@/components/ui/button";
import type { EnRouteMode } from "@/lib/enRouteLocation";
import "@/lib/i18n/enTracker";
import type { MsgKey } from "@/lib/i18n/en";
import { t } from "@/lib/i18n/language";

/**
 * JOB-256 (12-03): what the en-route watch actually got, so the Helpr knows whether the poster can see them, and a
 * way back when Location is off. JobTrackingView shows it only while on the way; nothing is claimed before the watch
 * reports (mode null renders nothing).
 */
export function EnRouteSharingNote({ mode, posterName, onRetry }: { mode: EnRouteMode | null; posterName?: string | null; onRetry: () => void }) {
  if (!mode) return null;
  const name = posterName?.trim().split(/\s+/)[0] || t("trk.share.posterFallback");
  const off = mode === "denied" || mode === "unavailable";
  return (
    <div data-en-route-sharing={mode} role={off ? "status" : undefined} className="space-y-1">
      <p className="font-sans text-ds-13" style={{ color: off ? "hsl(var(--amber-ink))" : "hsl(var(--olivewood))" }}>
        {t(`trk.share.${mode}` as MsgKey, { name })}
      </p>
      {mode === "denied" && (
        <Button type="button" variant="link" size="sm" className="h-auto px-0 text-ds-13 font-semibold" onClick={onRetry}>
          {t("trk.share.retry")}
        </Button>
      )}
    </div>
  );
}
