import { wordInLang } from "@/lib/i18n/inLang";
import { RoundIconButton } from "@/components/ui/RoundIconButton";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens";
import { Check, CheckSquare, ListFilter, Menu, Pin } from "lucide-react";
import "@/lib/i18n/enMessages";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { INBOX_TAB_LABEL } from "@/lib/inboxDefault";

/* The inbox's menus, out of ConversationList so it stays under its size
   baseline (src/test/componentSizeRatchet.test.ts). ConversationList owns
   every piece of state; these only render it. */

export interface InboxViewItemsProps {
  /** Select messages shows only when there are threads to select. */
  canSelect: boolean;
  onSelect: () => void;
  onPinned: () => void;
  /** FTU-0457: the one filter the menu keeps, "Hired & working" (the live-job slice, once called Active). Null on a
      section with no threads. On is checked; pressing it again goes back to every conversation. */
  hiredWorking: { on: boolean; onToggle: () => void } | null;
}

/* Both views are wired to real data: Pinned reads the existing swipe-to-pin
   state (getPinnedSet/pinnedKey); Recently deleted reads the existing archive
   state (archivedConversations.ts, already backing the swipe-to-archive
   action) via allConversations, the pre-archive-filter list useMessagesData
   already keeps around for deep links. The status-filter stubs (Needs You /
   Scheduled / Waiting / Done) were removed — they had no data behind them and
   no owner-approved design for what "status" means for a two-party thread
   (unlike Activity's single-sided job status), so a toast-only entry was pure
   dead-end UI. Re-add if/when that's designed. */
/* FTU-0457 (first-time user audit 12-03): the menu offered "Archived" too, beside the Archived chip (owner-approved
   2026-11-20) that is always on the row. One way in now: the chip. And "Select messages" selected conversations, so it
   says so. */
/* FTU-0457, the rest: the menu said "Any status" / "Active" right under the "All" chip, two words for one thing. The
   radio pair is gone. What stays is one check item with a plain name for what it keeps, "Hired & working", and
   unchecking it is the way back to everything. No second "All" anywhere. */
function InboxViewItems({ canSelect, onSelect, onPinned, hiredWorking }: InboxViewItemsProps) {
  return (
    <>
      {hiredWorking && (
        <>
          <DropdownMenuItem role="menuitemcheckbox" aria-checked={hiredWorking.on} onClick={hiredWorking.onToggle}>
            <Check className={`w-4 h-4 mr-2 ${hiredWorking.on ? "" : "invisible"}`} aria-hidden />
            {wordInLang("msg.tab.hiredWorking", INBOX_TAB_LABEL.active)}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      {canSelect && (
        <DropdownMenuItem onClick={onSelect}>
          <CheckSquare className="w-4 h-4 mr-2" />
          {wordInLang("msg.selectConversations", "Select conversations")}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={onPinned}>
        <Pin className="w-4 h-4 mr-2" />
        {wordInLang("msg.pinned", "Pinned")}
      </DropdownMenuItem>
    </>
  );
}

/* Hamburger: the OVERFLOW MENU, not the disclosure. It holds Hired & working,
   Select conversations and Pinned: one filter, one bulk action and one view
   onto data the chips do not cover. The way back to a thread you archived is the Archived chip on
   the section row (FTU-0457), which opens the archive and reads the inbox
   again (useArchivedRefetch).

   Deliberately NOT gated on hasThreads: Pinned looks at DIFFERENT data than
   what is currently showing, so an empty "All" must not strand the user
   unable to reach it. */
export function InboxOptionsMenu({
  triggerClassName,
  iconClassName,
  ...items
}: InboxViewItemsProps & { triggerClassName: string; iconClassName: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button aria-label={t("chat.listOptions")} className={triggerClassName}>
          <Menu className={iconClassName} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <InboxViewItems {...items} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* Q2231 (owner, 2026-10-19): the phone search row's ONE "more" menu, the same items as the hamburger (Hired &
   working, Select conversations, Pinned). Guard: src/test/messagesTopBarGlobalRule.test.tsx. */
export function MessagesMoreMenu({
  isDefaultFilter,
  ...items
}: InboxViewItemsProps & {
  /** On a non-default filter the trigger turns olive with a corner dot (audit 11-30 #95: no disc behind a header icon). */
  isDefaultFilter: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <RoundIconButton
          size="sm"
          // Owner 2026-10-21: a bare "…" read as nothing. A filter icon, a name that says what the menu holds
          // (Hired & working, pinned, select), and the same words as a tooltip.
          aria-label={t("chat.inboxOptions")}
          title={t("chat.inboxOptions")}
          data-testid="messages-more"
          className={`btn-press relative ${isDefaultFilter ? "text-muted-foreground" : "text-[hsl(var(--bark))]"}`}
        >
          <ListFilter className="h-[18px] w-[18px]" aria-hidden />
          {!isDefaultFilter && <span aria-hidden data-inbox-filter-dot="" className="absolute right-1 top-1 h-2 w-2 rounded-full" style={{ background: "hsl(var(--bark))" }} />}
        </RoundIconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <InboxViewItems {...items} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
