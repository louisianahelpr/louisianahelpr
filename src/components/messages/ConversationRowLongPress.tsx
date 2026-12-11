import { t } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enMessages";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Archive, Bell, BellOff, Pin, PinOff, Trash2 } from "lucide-react";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { ListRow } from "@/components/ui/ListRow";
import { useLongPress } from "@/hooks/useLongPress";
import { hapticMedium } from "@/lib/haptics";
import type { Conversation } from "./types";
import { MuteSheet } from "./MuteSheet";

/** The chat header's mute handlers (useThreadMuteActions), so the row sheet mutes the same way the thread does. */
export type RowMuteActions = {
  snooze: (convo: Conversation, until: Date | null) => void;
  unmute: (convo: Conversation) => void;
};

/**
 * FTU-0464 (audit 12-03): on a phone, pin, archive and delete-for-me were reachable only by an unmarked swipe. A long
 * press on the row now opens a sheet with the same actions the desktop ⋯ menu (ConversationRowMenu) has, wired to the
 * same handlers. The swipe still works. The tap that ends a long press never also opens the thread. Mute opens the same
 * snooze picker as the chat header's menu (Unmute when it is muted); a deleted-account thread gets none (owner
 * 2026-09-26: no pin or mute), so the list leaves `mute` out for it.
 */
export function ConversationRowLongPress({
  convo,
  isPinned,
  onTogglePin,
  onArchive,
  onDeleteForMe,
  mute,
  children,
}: {
  convo: Conversation;
  isPinned: boolean;
  /** Left out when the thread cannot be pinned (a deleted account, Q335). */
  onTogglePin?: (convo: Conversation) => void;
  onArchive: (convo: Conversation) => void;
  onDeleteForMe?: (convo: Conversation) => void;
  /** Left out for a deleted-account thread, as the chat header's menu is (Q262). */
  mute?: RowMuteActions;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [muteOpen, setMuteOpen] = useState(false);
  const fired = useRef(false);
  const press = useLongPress({
    onLongPress: () => {
      fired.current = true;
      void hapticMedium();
      setOpen(true);
    },
  });
  const run = (fn: (c: Conversation) => void) => () => {
    setOpen(false);
    fn(convo);
  };
  // The sheet sits beside the wrapper, not in it: a portal's clicks still bubble through React parents, and the
  // wrapper's click guard must never swallow a tap on Pin.
  return (
    <>
    <div
      {...press}
      onTouchStart={(e) => { fired.current = false; press.onTouchStart(e); }}
      onClickCapture={(e) => {
        if (!fired.current) return;
        fired.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </div>
      {open && (
        <Sheet open onOpenChange={(next) => { if (!next) setOpen(false); }}>
          <SheetContent side="bottom" data-testid="conversation-row-sheet">
            <SheetHero title={convo.otherUserName} />
            <div className="flex flex-col gap-1 pb-2">
              {onTogglePin && (
                <ListRow onClick={run(onTogglePin)} className="justify-start gap-3 px-3 py-3 rounded-ds-md min-h-12 active:bg-muted/50">
                  {isPinned ? <PinOff className="w-5 h-5" aria-hidden /> : <Pin className="w-5 h-5" aria-hidden />}
                  {isPinned ? t("msg.unpin") : t("msg.pin")}
                </ListRow>
              )}
              {mute && (
                <ListRow
                  onClick={() => { setOpen(false); if (convo.isMuted) mute.unmute(convo); else setMuteOpen(true); }}
                  className="justify-start gap-3 px-3 py-3 rounded-ds-md min-h-12 active:bg-muted/50"
                >
                  {convo.isMuted ? <Bell className="w-5 h-5" aria-hidden /> : <BellOff className="w-5 h-5" aria-hidden />}
                  {convo.isMuted ? wordInLang("msg.mt.unmuteItem", "Unmute notifications") : wordInLang("msg.mt.muteItem", "Mute notifications…")}
                </ListRow>
              )}
              <ListRow onClick={run(onArchive)} className="justify-start gap-3 px-3 py-3 rounded-ds-md min-h-12 active:bg-muted/50">
                <Archive className="w-5 h-5" aria-hidden />
                {t("msg.archive")}
              </ListRow>
              {onDeleteForMe && (
                <ListRow onClick={run(onDeleteForMe)} className="justify-start gap-3 px-3 py-3 rounded-ds-md min-h-12 text-destructive-ink active:bg-muted/50">
                  <Trash2 className="w-5 h-5" aria-hidden />
                  {t("msg.deleteForMe")}
                </ListRow>
              )}
            </div>
          </SheetContent>
        </Sheet>
      )}
      {mute && muteOpen && (
        <MuteSheet open onOpenChange={setMuteOpen} convo={convo} onSnoozeMute={mute.snooze} onUnmute={mute.unmute} />
      )}
    </>
  );
}
