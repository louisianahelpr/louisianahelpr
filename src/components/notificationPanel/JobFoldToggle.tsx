import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Notification } from "@/components/notificationPanel/types";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifications";

/**
 * Q2037: the "N more on this job" control under a notification that has
 * other notices about the same job folded beneath it (foldByJob). It names
 * how many of the hidden ones are unread, so folding never hides an unread
 * notice without saying so. A tap opens or closes the fold; it never opens
 * the row's job (the title's button does that; this is drawn above its tap area, UI-19).
 */
export function JobFoldToggle({ more, open, onToggle, jobsPosted = false, similar = false }: { more: Notification[]; open: boolean; onToggle: () => void; jobsPosted?: boolean; similar?: boolean }) {
  // Audit 12-1 #47: the words follow the member's language ("1 más de este trabajo (1 sin leer)").
  const { t } = useLanguage();
  if (more.length === 0) return null;
  const unread = more.filter((m) => !m.read).length;
  // FTU-0486: the day's "{n} new jobs posted" row opens with "Show all {n}".
  const label = open
    ? t("notif.fold.hide")
    : jobsPosted
      ? t("notif.fold.showAllJobs", { n: more.length })
      // Vinted vs Declutter 12-11 #13: repeats of one Declutter notice about one item.
      : similar
      ? unread > 0 ? t("notif.fold.similarUnread", { n: more.length, unread }) : t("notif.fold.similar", { n: more.length })
      // V-286 (visual audit 12-3): "Show 1 earlier update", one or many, never "1 more on this job (1 unread)".
      : more.length === 1
      ? unread > 0 ? t("notif.fold.moreOneUnread") : t("notif.fold.moreOne")
      : unread > 0
      ? t("notif.fold.moreUnread", { n: more.length, unread })
      : t("notif.fold.more", { n: more.length });
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-expanded={open}
      data-job-fold=""
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className="relative z-[1] mt-1 -ml-2 px-2 text-ds-12 font-semibold"
      style={{ color: "hsl(var(--bark))" }}
    >
      {label}
      <ChevronDown className={`w-4 h-4 transition-transform${open ? " rotate-180" : ""}`} aria-hidden />
    </Button>
  );
}
