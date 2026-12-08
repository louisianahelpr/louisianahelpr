/**
 * FTU-0475 (first-time user audit 12-03): the inbox reads the newest INBOX_MESSAGE_WINDOW messages (plus older unread
 * ones), so a thread whose last message is older than that window drops out of the list and its search with no note.
 * Until a server read pages the threads themselves, fetchConversations records whether the window came back full, and
 * the list says so under its rows ("Older conversations aren't shown here yet."). A leaf module, so the list body
 * reads it without pulling the loader in.
 */
export const INBOX_MESSAGE_WINDOW = 200;

let windowFull = false;

/** Set by fetchConversations after each read: true when the newest-messages window came back full. */
export function markInboxWindow(full: boolean): void {
  windowFull = full;
}

/** True when the last inbox read filled its window, so older threads may be missing from the list. */
export function inboxWindowFull(): boolean {
  return windowFull;
}
