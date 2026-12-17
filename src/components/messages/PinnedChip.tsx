import { Pin } from "lucide-react";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";

/**
 * A pinned thread's chip, beside the row's timestamp. It used to overlay the
 * avatar's top-left corner, the corner the unread mark took, and covered it on
 * a pinned + unread thread (Q1090, owner 2026-10-07: the unread mark keeps its
 * spot, the Pinned chip moves beside the timestamp). Hidden in select mode.
 *
 * V-265 (visual audit 12-3): a white pin in a filled olive disc matched the unread count pill beside it and read as a
 * second number. A plain grey outline pin, no disc.
 */
export function PinnedChip() {
  return (
    <span
      role="img"
      aria-label={t("msg.pinnedOne")}
      data-testid="pinned-chip"
      className="inline-flex items-center justify-center w-4 h-4 shrink-0"
      style={{ color: "hsl(var(--muted-foreground))" }}
    >
      <Pin className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
    </span>
  );
}
