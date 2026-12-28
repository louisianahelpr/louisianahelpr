/**
 * MNO-01 (messages audit 12-27): what waits in a chat's message box belongs to that chat and nobody else.
 *
 * On a computer the inbox stays beside the open chat, so clicking another person used to keep the picked photo and the
 * quoted reply in the box, and Send gave them to the wrong person. Messages.tsx now gives each chat its own box (the
 * ChatView `key` is chatDraftKey: member + job + other person), and the picked photo and the reply are remembered here
 * under that same key: they wait in their own chat, as the typed text does (useChatDraft), and never follow the member
 * into the next one. Kept in memory only: a refresh clears a picked photo, and nothing was sent.
 */
import { useCallback, useEffect, useState } from "react";
import { onChatDeviceCleared } from "@/lib/chatDevice";
import type { Message } from "../types";

type ChatBoxItems = { photo: File; reply: Message };

/** Per member, then per chat. */
const boxes = new Map<string, Map<string, Partial<ChatBoxItems>>>();
// Sign-out (chatDevice.ts): nothing waits for the next person.
onChatDeviceCleared(() => boxes.clear());
const SENT = "helpr:chat-photo-sent";
/** The member a chat key (chatDraftKey) belongs to. */
const boxesFor = (key: string) => {
  const uid = key.split(":")[1] ?? "";
  const mine = boxes.get(uid) ?? new Map<string, Partial<ChatBoxItems>>();
  boxes.set(uid, mine);
  return mine;
};

/** F7: this photo was sent. It leaves the chat's box wherever it is open now; one picked since stays. */
export function clearSentPhoto(key: string, photo: File): void {
  const box = boxesFor(key).get(key);
  if (box?.photo === photo) delete box.photo;
  window.dispatchEvent(new CustomEvent(SENT, { detail: { key, photo } }));
}

/** `useState(null)` for one thing waiting in the box, remembered under the chat's key. No key: plain state. */
export function useChatBoxItem<K extends keyof ChatBoxItems>(
  key: string | undefined,
  kind: K,
): [ChatBoxItems[K] | null, (item: ChatBoxItems[K] | null) => void] {
  const [held, setHeld] = useState<ChatBoxItems[K] | null>(() => (key ? (boxesFor(key).get(key)?.[kind] as ChatBoxItems[K] | undefined) : null) ?? null);
  useEffect(() => {
    const onSent = (e: Event) => {
      const sent = (e as CustomEvent<{ key: string; photo: File }>).detail;
      if (sent.key === key) setHeld((now) => ((now as unknown) === sent.photo ? null : now));
    };
    window.addEventListener(SENT, onSent);
    return () => window.removeEventListener(SENT, onSent);
  }, [key]);
  const set = useCallback((item: ChatBoxItems[K] | null) => {
    setHeld(item);
    if (!key) return;
    const mine = boxesFor(key);
    const box: Partial<ChatBoxItems> = { ...mine.get(key) };
    if (item) box[kind] = item;
    else delete box[kind];
    if (Object.keys(box).length > 0) mine.set(key, box);
    else mine.delete(key);
  }, [key, kind]);
  return [held, set];
}
