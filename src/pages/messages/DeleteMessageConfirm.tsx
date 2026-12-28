import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";

/** An unsent message's id: this and its nonce (sendHandlers.sendMessage). */
export const UNSENT_ID = "optimistic-";

/** The Messages page's "Delete for everyone?" confirm for one message (moved out of Messages.tsx, size limit). */
export function DeleteMessageConfirm({ messageId, otherUserName, onClose, onDelete }: { messageId: string | null; otherUserName: string | null | undefined; onClose: () => void; onDelete: (id: string) => void }) {
  const unsent = !!messageId?.startsWith(UNSENT_ID); // MNO-05: nobody else ever had it
  return (
      <BrandConfirmDialog
        open={!!messageId}
        onOpenChange={(o) => { if (!o) onClose(); }}
        title={t(unsent ? "msg.unsent.deleteTitle" : "msg.deleteTitle")}
        // JOB-554 (audit 1216): the row is hard-deleted for both people (and an alert already sent keeps its preview).
        description={unsent ? t("msg.unsent.deleteBody") : t("msg.deleteBody", { name: (otherUserName || t("msg.thisPerson")).replace(/[.!?]+$/, "") })}
        primaryLabel={t("msg.delete")}
        primaryTone="sienna"
        primaryHaptic="warning"
        onPrimary={() => messageId && onDelete(messageId)}
        secondaryLabel={t("msg.cancel")}
      />
  );
}
