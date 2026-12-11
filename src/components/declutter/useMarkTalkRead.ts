/**
 * B112 (B110 leftover 4, lead 11-01): an open Declutter chat marks the viewer's side read (markTalkRead), so the
 * unread reminders (sweep_declutter_talk_reminders: 15 minutes, then 2 hours) never chase a message the person has
 * already seen. Called on open and whenever the open chat shows a new message.
 * Guard: src/components/declutter/declutterOrderTalk.test.tsx "marks the chat read".
 * DEC-462 (audit 12-03): once the mark is in, the chat lists re-read, so Messages drops the bold row and the unread
 * dot right away (it waited up to 30 s, or a refocus, before). Guard: src/test/fixQueue1203/q4-48.test.tsx.
 */
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { markTalkRead } from "@/lib/declutter/talkRead";
import { MY_ORDER_TALKS_KEY } from "@/lib/declutter/orderTalk";
import { ORDER_TALKS_UNREAD_EVENT } from "@/lib/declutter/orderTalkUnread";

export function useMarkTalkRead(kind: "order" | "handover", ref: string, messageCount: number | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (messageCount === null) return;
    void (async () => {
      await markTalkRead(kind, ref);
      await qc.invalidateQueries({ queryKey: kind === "order" ? MY_ORDER_TALKS_KEY : ["declutter", "handover-talks"] });
      // DEC-464: the Messages badge counts order chats too, so it reads again now that this one is read.
      if (kind === "order") window.dispatchEvent(new CustomEvent(ORDER_TALKS_UNREAD_EVENT));
    })();
  }, [kind, ref, messageCount, qc]);
}
