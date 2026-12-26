import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";

/**
 * JOBS-24: "Mark fix done" asks first, as "Mark it done" does. It was sent on the tap, so one stray tap told the poster
 * the fix was finished and started their time to check it. One sheet for the job page and the Working card.
 */
export function MarkFixDoneConfirm({ open, onOpenChange, posterFirst, busy, onConfirm }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  posterFirst: string | null;
  busy: boolean;
  onConfirm: () => void;
}) {
  return (
    <BrandConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!busy) onOpenChange(next); }}
      title={wordInLang("jw.fixDone.title", "Is the fix done?")}
      description={posterFirst
        ? wordInLang("jw.fixDone.body", `${posterFirst} will be asked to check it. You can't take this back from here.`, { name: posterFirst })
        : wordInLang("jw.fixDone.bodyAnon", "The person who posted this job will be asked to check it. You can't take this back from here.")}
      primaryLabel={wordInLang("jw.fixDone.yes", "Mark fix done")}
      primaryDisabled={busy}
      onPrimary={(e) => { e.preventDefault(); onOpenChange(false); onConfirm(); }}
      secondaryLabel={wordInLang("jw.fixDone.no", "Not yet")}
    />
  );
}
