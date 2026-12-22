import type { ReactNode } from "react";
import { EyeOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { useLanguage } from "@/lib/i18n/language";
import { BulkDismissBar } from "@/pages/posts/BulkDismissBar";
import { BulkDismissibleWrapper } from "@/pages/posts/postedJobs/BulkDismissibleWrapper";
import type { useBulkDismiss } from "@/pages/posts/useBulkDismiss";
import "@/lib/i18n/enJobPoster";

/**
 * Hiding finished cards, drawn the same on Jobs > Posted and Jobs > Working (JOB-211). Which cards may hide is
 * postedCardCanHide / workingCardCanHide (activityFilters); the hidden set is useAccountHiddenCards.
 */
type Hidden = ReturnType<typeof useBulkDismiss>;
const LINK = "self-end px-1 -my-2 text-ds-11 font-semibold text-muted-foreground";

/** The two quiet links over the list: start hiding, and bring the hidden ones back. */
export function HideCardsLinks({ hidden, canHideAny, hiddenCount, anyVisible }: { hidden: Hidden; canHideAny: boolean; hiddenCount: number; anyVisible: boolean }) {
  const { t } = useLanguage();
  if (hidden.selectionMode) return null;
  return (
    <>
      {/* FTU-0247: a visible way in, not only a long-press (a mouse can't long-press), grouped All view included. */}
      {canHideAny && (
        <Button type="button" variant="link" size="sm" data-bulk-hide-start="" onClick={() => hidden.enterSelectionMode()} className={LINK}>
          {t("jp.bulkSelect")}
        </Button>
      )}
      {/* JOB-218: the way back. */}
      {hiddenCount > 0 && anyVisible && (
        <Button type="button" variant="link" size="sm" data-bulk-show-hidden="" onClick={hidden.undismissAll} className={LINK}>
          {t("jp.bulkShowHidden", { n: hiddenCount })}
        </Button>
      )}
    </>
  );
}

/** JOB-218 (audit 12-03): every card in this view is one the member hid; say so, with the way back. */
export function AllCardsHidden({ hidden, hiddenCount }: { hidden: Hidden; hiddenCount: number }) {
  const { t } = useLanguage();
  return (
    <EmptyState
      variant="inline"
      icon={EyeOff}
      title={t("jp.bulkAllHidden")}
      body={null}
      action={
        <Button type="button" variant="outline" size="sm" data-bulk-show-hidden="" onClick={hidden.undismissAll}>
          {t("jp.bulkShowHidden", { n: hiddenCount })}
        </Button>
      }
    />
  );
}

/** A card that may be hidden: press and hold it, or tap it while selecting. */
export function HideableCard({ hidden, jobId, children }: { hidden: Hidden; jobId: string; children: ReactNode }) {
  return (
    <BulkDismissibleWrapper
      selectionMode={hidden.selectionMode}
      selected={hidden.selected.has(jobId)}
      onLongPress={() => hidden.enterSelectionMode(jobId)}
      onTapInSelection={() => hidden.toggleSelected(jobId)}
    >
      {children}
    </BulkDismissibleWrapper>
  );
}

/** The bar while selecting. FTU-0247: the toast says what happened and lets it be taken back. */
export function HideCardsBar({ hidden }: { hidden: Hidden }) {
  const { t } = useLanguage();
  if (!hidden.selectionMode) return null;
  return (
    <BulkDismissBar
      selectedCount={hidden.stats.selectedCount}
      onDismiss={() => {
        const ids = [...hidden.selected];
        hidden.dismissSelected();
        toast(t("jp.bulkHidden"), { action: { label: t("jp.bulkUndo"), onClick: () => hidden.undismissIds(ids) } });
      }}
      onCancel={hidden.exitSelectionMode}
    />
  );
}
