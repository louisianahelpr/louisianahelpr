import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { Archive, MoreHorizontal, Pin, PinOff, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Conversation } from "./types";

/**
 * The desktop row's ⋯ menu (owner-approved polish 2026-11-20): Archive or
 * Delete for me, the same two actions a phone reaches by swiping the row
 * left. Rides ConversationRow's `trailing` slot, in flow (Q1465), so the text
 * column shrinks around it instead of being covered. Both entries only open
 * the page's confirm dialogs; nothing is written from here.
 *
 * FTU-0464 (audit 12-03): Pin / Unpin is the first entry. Before, a desktop member could pin only by dragging the
 * row with the mouse, a gesture nobody would guess. It calls the same toggle as the phone's swipe right.
 */
export function ConversationRowMenu({
  convo,
  onArchive,
  onDeleteForMe,
  isPinned = false,
  onTogglePin,
}: {
  convo: Conversation;
  onArchive: (convo: Conversation) => void;
  onDeleteForMe?: (convo: Conversation) => void;
  isPinned?: boolean;
  /** Left out when the thread cannot be pinned (a deleted account, Q335). */
  onTogglePin?: (convo: Conversation) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="iconCompact"
          data-testid="conversation-row-menu"
          aria-label={t("msg.rowOptions", { name: convo.otherUserName })}
          // The row's open-thread button sits under it: a press here must not also open the thread.
          onClick={(e) => e.stopPropagation()}
          className="text-muted-foreground hover:text-foreground data-[state=open]:text-foreground"
        >
          <MoreHorizontal className="w-4 h-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        {onTogglePin && (
          <DropdownMenuItem onClick={() => onTogglePin(convo)}>
            {isPinned ? <PinOff className="w-4 h-4 mr-2" aria-hidden /> : <Pin className="w-4 h-4 mr-2" aria-hidden />}
            {isPinned ? t("msg.unpin") : t("msg.pin")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => onArchive(convo)}>
          <Archive className="w-4 h-4 mr-2" aria-hidden />
          {t("msg.archive")}
        </DropdownMenuItem>
        {onDeleteForMe && (
          <DropdownMenuItem onClick={() => onDeleteForMe(convo)} className="text-destructive-ink focus:text-destructive-ink">
            <Trash2 className="w-4 h-4 mr-2" aria-hidden />
            {t("msg.deleteForMe")}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
