/**
 * Whose words a message alert carries (MNO-14). notify_message_recipient titles a person's own message with their name;
 * the app's own lines of the same type are titled "Job update" (a status row) and "Unread message" (the reminder).
 * A person's words are never translated; the app's are. Guard: src/test/everyNoticeHasSpanish.test.ts.
 */
const APPS_OWN = new Set(["Job update", "Unread message"]);

export function sendersOwnWords(isMessage: boolean, title: string | null | undefined): boolean {
  return isMessage && !APPS_OWN.has(title ?? "");
}
