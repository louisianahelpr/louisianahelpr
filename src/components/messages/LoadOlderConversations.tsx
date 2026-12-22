import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import "@/lib/i18n/enMessages";
import { t } from "@/lib/i18n/language";
import { Button } from "@/components/ui/button";
import { queryKeys } from "@/lib/queryKeys";
import { askForOlderConversations, useOlderConversations } from "@/lib/olderConversations";

/** FTU-0475: the end of the inbox list, while threads older than the ones it holds are still on the server. */
export function LoadOlderConversations({ userId, searching }: { userId: string | null | undefined; searching: boolean }) {
  const { more, failed } = useOlderConversations(userId);
  return userId && more ? <LoadOlderButton userId={userId} failed={failed} searching={searching} /> : null;
}

function LoadOlderButton({ userId, failed, searching }: { userId: string; failed: boolean; searching: boolean }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    askForOlderConversations(userId);
    try {
      await queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(userId) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex justify-center py-3">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => { void load(); }}
        className="text-ds-13 font-medium text-[hsl(var(--bark))]"
      >
        {busy ? t("msg.olderConvosBusy") : failed ? t("msg.olderConvosFailed") : searching ? t("msg.olderConvosSearch") : t("msg.olderConvos")}
      </Button>
    </div>
  );
}
