import type { ReactNode } from "react";
import { INBOX_COLUMN_CLASS } from "@/components/inbox/InboxTabs";
import { PageScaffold } from "@/components/ui/PageScaffold";

/**
 * The Inbox's Messages on a computer too narrow for two panes (900 to 1139px). UI-12 (audit 12-25): the same readable column,
 * title, tabs and filters as the Notifications tab beside it (INBOX_COLUMN_CLASS).
 */
export function OneColumnInbox({ header, list }: { header: ReactNode; list: ReactNode }) {
  return (
    <PageScaffold>
      <div data-inbox-column="" className={`flex-1 min-h-0 flex flex-col ${INBOX_COLUMN_CLASS}`}>
        {header}
        {list}
      </div>
    </PageScaffold>
  );
}
