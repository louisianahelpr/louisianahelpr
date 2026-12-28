/**
 * Audit 11-10 F472: a typed but unsent chat message was lost on a reload (the draft lived only in ChatView's
 * `useState`). Someone who loses signal and refreshes now finds what they wrote: the draft is kept per chat in
 * this browser (localStorage, keyed by member + job + other person) and restored when that chat opens again.
 * An empty draft removes its entry, so sending or clearing leaves nothing behind.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { CHAT_DRAFT_PREFIX } from "@/lib/chatDevice";

const SENT = "helpr:chat-draft-sent";

export function chatDraftKey(userId: string | null, jobId: string, otherUserId: string | null): string {
  return `${CHAT_DRAFT_PREFIX}${userId ?? "anon"}:${jobId}:${otherUserId ?? "team"}`;
}

/**
 * F7: these words were sent. They leave this chat's box wherever it is open now (the chat may have been closed and opened
 * again while a slow send was under way), and words typed since stay.
 */
export function clearSentDraft(key: string, sent: string): void {
  if (readChatDraft(key).trim() === sent) writeChatDraft(key, "");
  window.dispatchEvent(new CustomEvent(SENT, { detail: { key, sent } }));
}

function readChatDraft(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    // Private mode or blocked storage: no draft to restore, the composer starts empty as before.
    return "";
  }
}

function writeChatDraft(key: string, draft: string): void {
  try {
    if (draft.length === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, draft);
  } catch {
    // Private mode or blocked storage: the draft still lives in state for this visit.
  }
}

/** `useState("")` for the composer, mirrored to this browser under `key`; a new key loads that chat's own draft. */
export function useChatDraft(key: string): [string, Dispatch<SetStateAction<string>>] {
  const [draft, setDraft] = useState(() => readChatDraft(key));
  const forKey = useRef(key);
  useEffect(() => {
    if (forKey.current !== key) {
      // Another chat opened in the same view: show its draft, never carry (or save) the old one under the new key.
      forKey.current = key;
      setDraft(readChatDraft(key));
      return;
    }
    writeChatDraft(key, draft);
  }, [key, draft]);
  useEffect(() => {
    const onSent = (e: Event) => {
      const { key: which, sent } = (e as CustomEvent<{ key: string; sent: string }>).detail;
      if (which === key) setDraft((now) => (now.trim() === sent ? "" : now));
    };
    window.addEventListener(SENT, onSent);
    return () => window.removeEventListener(SENT, onSent);
  }, [key]);
  // MNO-17: also written at once. A send that ends after its chat was closed still clears (or gives back) that chat's words.
  const set = useCallback<Dispatch<SetStateAction<string>>>((next) => {
    if (typeof next === "string") writeChatDraft(key, next);
    setDraft(next);
  }, [key]);
  return [draft, set];
}
