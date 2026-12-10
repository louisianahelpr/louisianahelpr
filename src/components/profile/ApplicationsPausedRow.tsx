import { useQuery } from "@tanstack/react-query";
import { fetchMyApplicationsPausedUntil } from "@/lib/applicationsPausedRead";
import { pausedEndLabel } from "@/lib/applicationsPaused";
import "@/lib/i18n/enAccount";
import { t, useLanguage } from "@/lib/i18n/language";

/**
 * FTU-1658 (Q3-36): an admin's "Restrict applications" (helper_shadowbans) on Warnings and strikes, so a Helpr
 * doesn't learn of it only by trying to apply. Shows "Applications paused until <date CT>" and nothing when there is
 * no active restriction (or the read failed; applicationsPausedRead.ts).
 */
export function ApplicationsPausedRow({ userId }: { userId: string | null | undefined }) {
  useLanguage();
  const paused = useQuery({
    queryKey: ["applications-paused-until", userId ?? ""],
    queryFn: fetchMyApplicationsPausedUntil,
    enabled: !!userId,
  });
  const when = pausedEndLabel(paused.data);
  if (!when) return null;
  return (
    <div className="rounded-ds-md liquid-glass p-card space-y-1" data-applications-paused="">
      <p className="font-sans font-semibold text-ds-14" style={{ color: "hsl(var(--ink-deep))" }}>
        {t("acct.appsPausedUntil", { when })}
      </p>
      <p className="font-sans leading-relaxed text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {t("acct.appsPausedBody")}
      </p>
    </div>
  );
}
