import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import type { Dispatch, SetStateAction } from "react";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { InboxView } from "@/lib/inboxDefault";

/**
 * ConversationList's header pieces (Q806 god-component split, 11-05): the hamburger-view chip. ConversationList owns the state and passes it down; these only render.
 */

/* FTU-0457: the Active / All underline strip (InboxFilterTabs) is gone; "Hired & working" is one check item in the
   inbox menu (InboxMenus.tsx). */

/** "Showing pinned only" / "Showing recently deleted": the way back from a hamburger-only view. Moved verbatim out of ConversationList (Q806). */
export function PinnedFilterChip({ inboxTab, setInboxFilter }: { inboxTab: InboxView; setInboxFilter: Dispatch<SetStateAction<string | null>> }) {
  return (inboxTab === "pinned" || inboxTab === "recentlyDeleted") && (
    <div className="shrink-0">
      {/* Area 08 M9 (design audit 11-18): a small "Showing pinned only ×" chip was the only sign of where you were.
          The view now has a header: a back arrow to All and the view's name as its title. */}
      <div className="flex items-center gap-1 pt-1" data-inbox-view-header="">
        <Button
          type="button"
          variant="ghost"
          size="iconCompact"
          onClick={() => setInboxFilter("all")}
          aria-label={t("msg.backToAll")}
          className="ctl-exit shrink-0 text-[hsl(var(--bark))]"
        >
          <ChevronLeft className="w-5 h-5" aria-hidden />
        </Button>
        <h2 className="min-w-0 truncate font-sans font-semibold text-ds-15" style={{ color: "hsl(var(--ink-deep))" }}>
          {inboxTab === "pinned" ? t("msg.viewPinned") : t("msg.viewDeleted")}
        </h2>
      </div>
      {/* Two honesty notes, since "Recently Deleted" as a name implies both
          "temporary" and "complete" and this view is neither: hiding a
          thread never expires it on its own (it stays hidden until you
          restore it, not just for N days), and very old archives can fall
          outside the 200-message fetch window (see the onClick refresh
          above) and simply not be resolvable here yet. */}
      {/* THE HIDDEN-THREADS NOTE IS 0.7, was 0.6 (3.70:1 against a 4.5:1 AA
          floor). 0.7 is the lowest alpha on this token that clears AA (4.90:1)
          and is the same ink the aged-out notice further down this file already
          uses, so the inbox's two explanatory notes now match instead of
          differing by an alpha nobody chose. */}
      {inboxTab === "recentlyDeleted" && (
        <p className="px-4 pb-1 text-ds-12 font-sans" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>
          {t("msg.hiddenNote")}
        </p>
      )}
    </div>
  );
}
