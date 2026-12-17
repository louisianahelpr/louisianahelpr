import { EyeOff } from "lucide-react"; import { t } from "@/lib/i18n/language"; import "@/lib/i18n/enJobPoster";
import { hapticLight } from "@/lib/haptics"; import { inLang } from "@/components/job-card/cardLineLang";
import { SelectBarExitButton } from "@/components/ui/SelectBarExitButton";
import { useStickyActionTopRef } from "@/components/ui/stickyActionHeight";

/**
 * BulkDismissBar — sticky bottom action bar shown when the user enters
 * selection mode on the Cancelled section. Reports the selection count
 * and offers Hide + Cancel: a UI-only hide (localStorage, this device), never a server delete.
 * FTU-0247 (audit 12-03): it was "Dismiss" on a red trash button, which read like a permanent delete;
 * now a neutral "Hide" with EyeOff.
 */
interface BulkDismissBarProps {
  selectedCount: number;
  onDismiss: () => void;
  onCancel: () => void;
}

export function BulkDismissBar({
  selectedCount,
  onDismiss,
  onCancel,
}: BulkDismissBarProps) {
  // FTU-1623: a toast (a failed Dismiss) clears this bar instead of covering it.
  const barRef = useStickyActionTopRef<HTMLDivElement>();
  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Bulk dismiss action bar"
      data-rail-inset
      // Sit above the bottom-nav dock on the shared `safe-nav` token
      // (tailwind.config.ts: --safe-area-bottom + --bottom-nav-h + 1rem), the
      // same clearance every other dock-adjacent surface reads (Q214). It was
      // a hand-typed env() + 80px that ignored --bottom-nav-h.
      className="fixed inset-x-0 bottom-safe-nav z-40 px-4"
    >
      <div
        className="mx-auto max-w-xl flex items-center justify-between gap-3 px-4 py-3 rounded-ds-md"
        style={{
          background: "hsl(var(--ink-deep))",
          boxShadow: "0 12px 28px hsl(var(--ink-deep) / 0.32)",
        }}
      >
        <span
          className="text-ds-13 font-semibold truncate"
          style={{ color: "hsl(var(--parchment))" }}
        >
          {selectedCount === 0
            ? inLang("cl.bulk.tapToSelect", "Tap to select")
            : inLang("cl.bulk.selected", `${selectedCount} selected`, { n: selectedCount })}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <SelectBarExitButton
            onClick={() => { hapticLight(); onCancel(); }}
            aria-label="Cancel selection"
          />
          <button
            type="button"
            onClick={onDismiss}
            disabled={selectedCount === 0}
            aria-label={t(selectedCount === 1 ? "jp.bulkHideAria1" : "jp.bulkHideAria", { n: selectedCount })}
            className="h-9 px-3 rounded-ds-md inline-flex items-center gap-1.5 text-ds-13 font-semibold btn-press transition disabled:opacity-40"
            style={{
              color: "hsl(var(--parchment))",
              background: selectedCount === 0
                ? "hsl(var(--parchment) / 0.10)"
                : "hsl(var(--parchment) / 0.20)",
            }}
          >
            <EyeOff className="w-4 h-4" aria-hidden />
            {t("jp.bulkHide")}
          </button>
        </div>
      </div>
    </div>
  );
}
