/**
 * F7 (review of the messages batch): a chat sheet closed and opened again on a slow line forgot its send was still under
 * way, so Send worked again on the same words and they went twice. The sending is kept by the query client under the
 * chat's own key, so every opening of that chat sees it, and a second one never starts.
 */
import { useIsMutating, useQueryClient } from "@tanstack/react-query";

export const talkSendKey = (kind: "order" | "handover" | "delivery", id: string) => ["declutter", "talk-send", kind, id] as const;

/** Whether this chat has a send under way, and a start that does nothing while it does. */
export function useSendOnce<T>(sendKey: readonly unknown[], start: (what: T) => void): { sending: boolean; sendOnce: (what: T) => void } {
  const qc = useQueryClient();
  const sending = useIsMutating({ mutationKey: sendKey }) > 0;
  return { sending, sendOnce: (what) => { if (qc.isMutating({ mutationKey: sendKey }) === 0) start(what); } };
}
