/**
 * What the chats keep on this device, the part sign-out needs (security review of the messages batch, F2): typed words
 * (useChatDraft), messages that were never sent with their photos and voice notes (unsent.ts), and what waits in a box
 * (chatBox.ts). The next person on this device must find none of it. Small and import-free, as giftPlannerDevice.ts, so
 * src/lib/authSignOut.ts can wipe it without pulling the chats onto the critical path; each store registers its own
 * in-memory reset here.
 */
export const CHAT_DRAFT_PREFIX = "helpr.chatDraft:";
export const CHAT_UNSENT_PREFIX = "helpr.chatUnsent:";
export const CHAT_UNSENT_FILE_PREFIX = "helpr.chatUnsentFile:";

const resets = new Set<() => void>();
export const onChatDeviceCleared = (fn: () => void): void => { resets.add(fn); };

/** Sign-out, at once: the words in this browser's storage and every in-memory copy, whoever they belong to. */
export function clearChatDevice(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(CHAT_DRAFT_PREFIX) || key.startsWith(CHAT_UNSENT_PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    // Storage blocked: nothing was ever written to it, so there is nothing to remove.
  }
  resets.forEach((fn) => fn());
}

/** Sign-out, on disk: the photos, PDFs and voice notes that were waiting to be sent. */
export async function clearChatFiles(): Promise<void> {
  try {
    const { keys, delMany } = await import("idb-keyval");
    await delMany((await keys()).filter((k) => typeof k === "string" && k.startsWith(CHAT_UNSENT_FILE_PREFIX)));
  } catch {
    // No IndexedDB (private mode): no file was ever kept there.
  }
}
