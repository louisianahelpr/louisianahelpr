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
import { INBOX_TAB_LABEL, UNFILTERED_INBOX_TAB, type InboxTab, type InboxView } from "@/lib/inboxDefault";

/* The inbox's menus, out of ConversationList so it stays under its size
   baseline (src/test/componentSizeRatchet.test.ts). ConversationList owns
   every piece of state; these only render it. */

export interface InboxViewItemsProps {
  /** Select conversations shows only when there are threads to select. */
  canSelect: boolean;
  onSelect: () => void;
  onPinned: () => void;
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
/* FTU-0457 (audit 12-03): Archived was here AND the last inbox chip (owner-approved 2026-11-20), the same view twice.
   The chip stays; the menu keeps Select conversations and Pinned. */
function InboxViewItems({ canSelect, onSelect, onPinned }: InboxViewItemsProps) {
  return (
    <>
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

/* FTU-0457 (audit 12-03): the menus had an "Any status / Active" radio pair right under the All chip, two words for the
   same everything. Now it is one switch, "Hired & working": on, the list keeps the conversations whose job someone is
   hired on and still working; off, it is the chip's own list again. A checkbox, so a screen reader hears whether it is
   on (the check is visual only). */
function HiredWorkingItem({ inboxTab, onTab }: { inboxTab: InboxView; onTab: (key: InboxTab) => void }) {
  const on = inboxTab === "active";
  return (
    <DropdownMenuItem role="menuitemcheckbox" aria-checked={on} onClick={() => onTab(on ? UNFILTERED_INBOX_TAB : "active")}>
      <Check className={`w-4 h-4 mr-2 ${on ? "" : "invisible"}`} aria-hidden />
      {wordInLang("msg.tab.hiredWorking", INBOX_TAB_LABEL.active)}
    </DropdownMenuItem>
  );
}

/* Hamburger — the OVERFLOW MENU, not the disclosure. It opens Select
   conversations / Pinned. The way back to a hidden thread is the Archived chip,
   which shows even on an empty inbox (FTU-0457).

   Deliberately NOT gated on hasThreads: Pinned looks at
   DIFFERENT data than what is currently showing, so an empty "All" must not
   strand the user unable to reach either. (Concretely: archive the one thread
   you have and the inbox goes empty — hiding this would make restoring that
   thread permanently unreachable through the UI.) */
export function InboxOptionsMenu({
  triggerClassName,
  iconClassName,
  hiredWorking,
  ...items
}: InboxViewItemsProps & {
  triggerClassName: string;
  iconClassName: string;
  /** The desktop row's Hired & working switch, since its "Any status · Active" strip is gone (FTU-0457). */
  hiredWorking?: { inboxTab: InboxView; onTab: (key: InboxTab) => void };
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button aria-label={t("chat.listOptions")} className={triggerClassName}>
          {/* The same corner dot as the phone's more menu, so a switch that hides threads is never silent. */}
          <span className="relative inline-flex">
            <Menu className={iconClassName} />
            {hiredWorking?.inboxTab === "active" && <span aria-hidden data-inbox-filter-dot="" className="absolute -right-1 -top-1 h-2 w-2 rounded-full" style={{ background: "hsl(var(--bark))" }} />}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {hiredWorking && <HiredWorkingItem {...hiredWorking} />}
        {hiredWorking && <DropdownMenuSeparator />}
        <InboxViewItems {...items} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* Q2231 (owner, 2026-10-19): the phone search row's ONE "more" menu —
   the Hired & working switch, then the same views as the hamburger. Guard:
   src/test/messagesTopBarGlobalRule.test.tsx. */
export function MessagesMoreMenu({
  isDefaultFilter,
  showTabs,
  inboxTab,
  onTab,
  ...items
}: InboxViewItemsProps & {
  /** On a non-default filter the trigger turns olive with a corner dot (audit 11-30 #95: no disc behind a header icon). */
  isDefaultFilter: boolean;
  /** No Hired & working switch on a section with no threads (as before Q2231). */
  showTabs: boolean;
  inboxTab: InboxView;
  onTab: (key: InboxTab) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <RoundIconButton
          size="sm"
          // Owner 2026-10-21: a bare "…" read as nothing. A filter icon, a name that says what the menu holds
          // (Active / All, pinned, archived, recently deleted, select), and the same words as a tooltip.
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
        {showTabs && <HiredWorkingItem inboxTab={inboxTab} onTab={onTab} />}
        {showTabs && <DropdownMenuSeparator />}
        <InboxViewItems {...items} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
