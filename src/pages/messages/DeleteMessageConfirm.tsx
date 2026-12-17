import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";

/** The Messages page's "Delete for everyone?" confirm for one message (moved out of Messages.tsx, size limit). */
export function DeleteMessageConfirm({ messageId, otherUserName, onClose, onDelete }: { messageId: string | null; otherUserName: string | null | undefined; onClose: () => void; onDelete: (id: string) => void }) {
  return (
      <BrandConfirmDialog
        open={!!messageId}
        onOpenChange={(o) => { if (!o) onClose(); }}
        title={t("msg.deleteTitle")}
        // JOB-554 (audit 1216): the row is hard-deleted for both people (and an alert already sent keeps its preview).
        description={t("msg.deleteBody", { name: (otherUserName || t("msg.thisPerson")).replace(/[.!?]+$/, "") })}
        primaryLabel={t("msg.delete")}
        primaryTone="sienna"
        primaryHaptic="warning"
        onPrimary={() => messageId && onDelete(messageId)}
        secondaryLabel={t("msg.cancel")}
      />
  );
}
