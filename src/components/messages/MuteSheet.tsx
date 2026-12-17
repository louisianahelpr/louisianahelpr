import { wordInLang } from "@/lib/i18n/inLang";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens";
import { Bell, BellOff, Clock } from "lucide-react";
// Dialog, not Sheet. Mute, Report and Block all launch from the same chat
// menu, but Sheet slides up from the bottom while DialogContent is pinned
// top-centre — so three sibling safety actions appeared in two different
// places with two different frames (owner, 2026-08-25: "mute notifications
// report user block user etc all of these pop up are not consistent they open
// all at different places with different backgrounds and layouts"). The list
// of presets is short and fits the dialog exactly as it fitted the sheet.
import {
  Dialog,
  DialogContent,
  DialogHero,
} from "@/components/ui/dialog";
import { ListRow } from "@/components/ui/ListRow";
import {
  SNOOZE_PRESETS,
  snoozeRemainingLabel,
  type SnoozePreset,
} from "@/lib/threadMutes";
import type { Conversation } from "./types";
import "@/lib/i18n/enMessages";

interface MuteSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  convo: Conversation | null;
  onSnoozeMute: (convo: Conversation, until: Date | null) => void;
  onUnmute: (convo: Conversation) => void;
}

/**
 * MuteSheet — picker bottom sheet that converts the binary mute toggle
 * into a snooze picker (1h / 8h / "until tomorrow 8 AM" / forever).
 *
 * Mirrors the iMessage "Hide Alerts → For 1 Hour / For 8 Hours / Until
 * Tomorrow" pattern. The sheet body lists the four presets and, when
 * the thread is already muted, surfaces an "Unmute now" option and the
 * remaining-time label so the user can see exactly how long a snooze
 * has left without leaving the sheet.
 */
export function MuteSheet({
  open,
  onOpenChange,
  convo,
  onSnoozeMute,
  onUnmute,
}: MuteSheetProps) {
  if (!convo) return null;

  const isMuted = !!convo.isMuted;
  const remaining = isMuted ? snoozeRemainingLabel(convo.muteUntil ?? null) : null;
  // A "forever" mute has isMuted=true but muteUntil=null. The remaining
  // label hides for that case (we surface "Muted until you turn it back
  // on" instead so the user knows it's not on a timer).
  const isForever = isMuted && !convo.muteUntil;

  const handlePick = (preset: SnoozePreset) => {
    const until = preset.resolveUntil();
    onSnoozeMute(convo, until);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHero title={t("chat.mute")} />
        {/* JOB-555 (audit 1216): say what muting does. It stops the bell, push, email (so the text) and unread reminders
            for this person's messages on this job (notify_message_recipient, sweep_unread_message_reminders); job
            notices are not affected. */}
        <p data-mute-explainer="" className="mt-1 font-sans text-ds-13 leading-snug" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
          {wordInLang("msg.mt.what", `No alerts for new messages from ${convo.otherUserName || "this person"} about this job. Messages still arrive here, and job alerts like starting soon or cancelled still reach you.`, { name: convo.otherUserName || t("msg.thisPerson") })}
        </p>
        {isMuted && (
          <div
            className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full"
            style={{
              background: "hsl(var(--olivewood) / 0.08)",
              border: "0.5px solid hsl(var(--olivewood) / 0.18)",
            }}
          >
            <Clock className="w-3 h-3" style={{ color: "hsl(var(--olivewood) / 0.8)" }} />
            <span
              className="font-sans text-ds-12"
              style={{ color: "hsl(var(--olivewood) / 0.85)" }}
            >
              {isForever ? wordInLang("msg.mt.foreverPill", "Muted until you turn it back on") : remaining ?? wordInLang("msg.mt.muted", "Muted")}
            </span>
          </div>
        )}

        <div className="mt-4 grid gap-1.5">
          {SNOOZE_PRESETS.map((preset) => (
            // The shared ListRow (Q2709 11-05): its tint, ring and tap floor; the preset keeps its 48px card look.
            <ListRow
              key={preset.id}
              onClick={() => handlePick(preset)}
              className="gap-3 px-4 py-3 rounded-ds-md min-h-[48px]"
              style={{
                background: "var(--surface-premium)",
                border: "0.5px solid hsl(var(--olivewood) / 0.14)",
              }}
            >
              <span
                className="font-sans font-medium text-ds-15"
                style={{ color: "hsl(var(--ink-deep))" }}
              >
                {wordInLang(`msg.mt.${preset.id}`, preset.label)}
              </span>
              {preset.id === "forever" ? (
                <BellOff
                  className="w-4 h-4 shrink-0"
                  style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                />
              ) : (
                <Clock
                  className="w-4 h-4 shrink-0"
                  style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                />
              )}
            </ListRow>
          ))}
          {isMuted && (
            <ListRow
              onClick={() => {
                onUnmute(convo);
                onOpenChange(false);
              }}
              className="gap-3 px-4 py-3 rounded-ds-md min-h-[48px] mt-1"
              style={{
                background: "hsl(var(--bark) / 0.06)",
                border: "0.5px solid hsl(var(--bark) / 0.22)",
              }}
            >
              <span
                className="font-sans font-medium text-ds-15"
                style={{ color: "hsl(var(--bark))" }}
              >
                {wordInLang("msg.mt.unmute", "Turn notifications back on")}
              </span>
              <Bell
                className="w-4 h-4 shrink-0"
                style={{ color: "hsl(var(--bark))" }}
              />
            </ListRow>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
