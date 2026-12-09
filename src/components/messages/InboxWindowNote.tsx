import "@/lib/i18n/enMessages";
import { t } from "@/lib/i18n/language";
import { inboxWindowFull } from "@/pages/messages/messagesData/inboxWindow";

/**
 * FTU-0475: the inbox reads only the newest messages, so a very old thread can be missing, from the list and from
 * search. Said plainly UNDER the rows (and under the no-matches line while searching), never above them, until the
 * list pages its threads from the server. Nothing when the window came back short of full.
 */
export function InboxWindowNote() {
  if (!inboxWindowFull()) return null;
  return (
    <p data-inbox-window-note="" className="font-sans text-ds-12 leading-snug px-3 py-2" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>
      {t("msg.olderNotShown")}
    </p>
  );
}
