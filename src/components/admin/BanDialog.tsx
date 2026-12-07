// BanDialog — third extraction in the AdminUsers cleanup. The 3-tier
// "take action" dialog (warning / temporary / permanent) is one of the
// largest self-contained chunks in AdminUsers. Owns its own type +
// reason + duration + saving state. Parent passes the target profile
// and an onSuccess callback (refetch + close any parent profile detail).

import { useState } from "react";
import { confirmConsequential } from "@/lib/toastPolicy";
import { supabase } from "@/integrations/supabase/client";
import { mutationErrorMessage } from "@/lib/mutationResult";
import { applyAdminAccountAction } from "@/lib/adminBanStatus";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
  DialogDestructiveAction,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertTriangle, Clock, Ban } from "lucide-react";
import { toast } from "sonner";
import { createNotification } from "@/lib/notifications";
import { logAdminAction } from "@/lib/adminAudit";
import type { Database } from "@/integrations/supabase/types";
import { requireBiometric } from "@/lib/biometricGate";
import { userFacingError } from "@/lib/userFacingError";
import { MEMBER_REASON_MAX, formatCtDateTime } from "@/components/admin/banNoticeCopy";
import { ALREADY_BANNED_MESSAGE, isBannedStanding } from "@/lib/banStatus";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];
type BanType = "warning" | "temporary" | "permanent";

interface BanDialogProps {
  /** Target profile. When null, the dialog is closed. */
  profile: Profile | null;
  /** Called whenever the dialog should close. */
  onClose: () => void;
  /** Called after successful ban — typically refetch profile list. */
  onSuccess?: () => void;
}

// Structured reason picker — drives the "category" of the action and is
// stored on user_violations.violation_type / user_bans.reason so the
// audit trail is consistent. Anything that doesn't fit ⇒ "other" + a
// freeform note.
const REASON_OPTIONS: { id: string; label: string }[] = [
  { id: "spam", label: "Spam" },
  { id: "fraud", label: "Fraud" },
  { id: "harassment", label: "Harassment" },
  { id: "tos", label: "Terms of Service violation" },
  { id: "other", label: "Other" },
];

// Duration matches the spec: 7d / 30d / 90d / permanent. Permanent is
// modelled as banType=permanent below, the three day-based options use
// banType=temporary.
const DURATION_OPTIONS: { id: string; label: string; days: number | "permanent" }[] = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "permanent", label: "Permanent", days: "permanent" },
];

export function BanDialog({ profile, onClose, onSuccess }: BanDialogProps) {
  // Design audit area 10 #14 (11-18): the dialog opens from "Suspend / Ban", so it starts on Temp Ban (7 days), not
  // Warning; a warning is one tap away.
  const [banType, setBanType] = useState<BanType>("temporary");
  const [reasonCategory, setReasonCategory] = useState<string>("tos");
  // FTU-1627/1640: two fields. reasonNote is what the member reads (notice,
  // user_bans.reason, user_violations.description); privateNote goes only to
  // admin_audit_log through logAdminAction.
  const [reasonNote, setReasonNote] = useState("");
  const [privateNote, setPrivateNote] = useState("");
  const [duration, setDuration] = useState("7");
  const [banning, setBanning] = useState(false);

  // Composite reason text we persist — keeps the picker visible in audit /
  // user-violation rows so it isn't lost in a freeform string.
  const composeReason = () => {
    const cat = REASON_OPTIONS.find((r) => r.id === reasonCategory)?.label ?? "Other";
    const note = reasonNote.trim();
    return note ? `${cat} — ${note}` : cat;
  };

  const handleClose = () => {
    if (banning) return;
    setReasonNote("");
    setPrivateNote("");
    setReasonCategory("tos");
    setBanType("temporary");
    setDuration("7");
    onClose();
  };

  // Duration radio drives both banType and `duration` state at once so
  // the existing submit() branches keep working.
  const setDurationOption = (id: string) => {
    if (id === "permanent") {
      setBanType("permanent");
      return;
    }
    setBanType("temporary");
    setDuration(id.replace("d", ""));
  };
  const activeDurationId = banType === "permanent"
    ? "permanent"
    : `${duration}d`;

  // FTU-1636: a warning never lowers a ban (any banned standing, the legacy
  // 'banned' included), and a temporary ban never shortens a permanent one.
  // The server refuses both too (admin_apply_account_action: already_banned).
  const warningBlocked = isBannedStanding(profile?.ban_status);
  const temporaryBlocked = profile?.ban_status === "permanently_banned";

  const submit = async () => {
    if (!profile) return;
    if ((banType === "warning" && warningBlocked) || (banType === "temporary" && temporaryBlocked)) {
      toast.error(ALREADY_BANNED_MESSAGE);
      return;
    }
    const reason = composeReason();
    // Reason is composed (always has at least the category label), but
    // we still require an explicit category pick — if the admin chose
    // "other" we require the freeform note so audit isn't ambiguous.
    if (reasonCategory === "other" && !reasonNote.trim()) {
      toast.error("Add a freeform note for 'Other' reason.");
      return;
    }
    // Face ID / Touch ID gate: a permanent ban ends someone's ability to earn on
    // this platform and there is no self-serve undo. An admin's merely unlocked
    // phone shouldn't be enough. Runs AFTER validation so a rejected form never
    // raises an OS prompt for nothing. No-op on web. On device it prompts whenever
    // the device can authenticate its owner at all — falling back to the passcode
    // when biometry is unavailable or locked out (see requireBiometric).
    const ok = await requireBiometric(
      banType === "permanent" ? "Confirm this permanent ban" : "Confirm this account action",
    );
    if (!ok) return;
    setBanning(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setBanning(false);
      return;
    }
    // Self-action guard. `trg_reject_self_issued_ban` already refuses a
    // user_bans row whose banned_by equals its user_id, which covers the
    // temporary and permanent tiers — but the WARNING tier writes no ban row
    // at all, only `profiles.ban_status = 'final_warning'`, so nothing on the
    // server stops an admin from putting their own account one strike from a
    // ban. Refuse all three here, and say why, rather than letting the DB's
    // raw 22023 reach a toast (or, for a warning, nothing stop it at all).
    if (profile.user_id === user.id) {
      setBanning(false);
      toast.error("You can't take an account action against your own account. Ask another admin.");
      return;
    }

    // Q1414: while a ban settlement review is OPEN the server refuses any other
    // change of standing (ban_review_open), but only at the LAST write: the
    // user_bans and user_violations rows above it had already landed, so each
    // refusal left an active ban row and an extra strike. Ask first, write
    // nothing on an open review, and fail closed if the answer is unknown.
    const { data: openReviews, error: reviewErr } = await supabase
      .from("ban_settlement_queue")
      .select("id")
      .eq("user_id", profile.user_id)
      .eq("review_state", "open")
      .limit(1);
    if (reviewErr) {
      setBanning(false);
      toast.error("Couldn't check whether this account is under a ban review. Nothing was changed — try again.");
      return;
    }
    if ((openReviews ?? []).length > 0) {
      setBanning(false);
      toast.error("This account is under a ban settlement review. Confirm or lift it in the Fraud console first. Nothing was changed.");
      return;
    }

    try {
      // Q1494: the standing, the ban row and the strike are ONE server
      // transaction (admin_apply_account_action via admin-user-actions). It
      // refuses an open ban settlement review before writing anything, so a
      // review opened after the check above can no longer leave a ban row and
      // a strike behind a refused status write. The standing goes through the
      // service role (Q304: authenticated holds no UPDATE on those columns);
      // a zero-row write comes back as a rejection, so the dialog never
      // closes on a ban that didn't land.
      if (banType === "warning") {
        await applyAdminAccountAction({
          userId: profile.user_id,
          action: "warning",
          reason,
          rejectedMessage: "The warning wasn't applied to this account — nothing was changed. Check your admin permissions and try again.",
        });
        await createNotification({
          user_id: profile.user_id,
          title: "Final warning on your account",
          message:
            reason ||
            "You have received a warning for violating platform rules. Another violation may result in a ban.",
          type: "warning",
          // The strike this notification is about is listed on Warnings &
          // Strikes; bare "/profile" opens the landing tab, which never
          // mentions it.
          link: "/profile?tab=warnings",
        });
        await logAdminAction("ban_user", "user", profile.user_id, {
          type: "warning",
          reason_category: reasonCategory,
          reason_note: reasonNote.trim(),
          private_note: privateNote.trim(),
        });
      } else if (banType === "temporary") {
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + parseInt(duration));
        // The same instant goes to user_bans.expires_at AND
        // profiles.auto_suspended_until. The latter is NOT optional
        // bookkeeping — it is the only column anything reads to END this
        // suspension, and the only one that tells the user when it ends:
        //   • sweep_expired_auto_bans (the cron that lifts a temp ban) selects
        //     `ban_status='temp_banned' AND auto_suspended_until < NOW()`. It
        //     never looks at user_bans.expires_at, and nothing else does either.
        //   • StrikeBanner.tsx renders the "suspended until …" countdown from
        //     this column and shows nothing without it.
        await applyAdminAccountAction({
          userId: profile.user_id,
          action: "temporary",
          reason,
          suspendedUntil: expiresAt.toISOString(),
          rejectedMessage: "The temporary ban wasn't applied — this account is unchanged. Check your admin permissions and try again.",
        });
        await createNotification({
          user_id: profile.user_id,
          title: `Account suspended until ${formatCtDateTime(expiresAt)}`,
          message: `Your account is suspended until ${formatCtDateTime(expiresAt)}. Reason: ${reason}`,
          type: "warning",
          // The strike this notification is about is listed on Warnings &
          // Strikes; bare "/profile" opens the landing tab, which never
          // mentions it.
          link: "/profile?tab=warnings",
        });
        await logAdminAction("ban_user", "user", profile.user_id, {
          type: "temporary",
          duration_days: parseInt(duration),
          reason_category: reasonCategory,
          reason_note: reasonNote.trim(),
          private_note: privateNote.trim(),
        });
      } else {
        await applyAdminAccountAction({
          userId: profile.user_id,
          action: "permanent",
          reason,
          rejectedMessage: "The permanent ban wasn't applied — this account is unchanged. Check your admin permissions and try again.",
        });
        await createNotification({
          user_id: profile.user_id,
          title: "Account permanently banned",
          message: `Your account has been permanently banned. Reason: ${reason}`,
          type: "warning",
          // A permanent ban has its own screen, and it is the only one the
          // banned user can still reach — matching the '/account-banned' the
          // server-side ban path (auto_restrict_repeat_violators) writes.
          link: "/account-banned",
        });
        await logAdminAction("ban_user", "user", profile.user_id, {
          type: "permanent",
          reason_category: reasonCategory,
          reason_note: reasonNote.trim(),
          private_note: privateNote.trim(),
        });
      }

      const actionLabel =
        banType === "warning"
          ? `Warning recorded for ${profile.full_name || "user"}.`
          : banType === "temporary"
            ? `Temp ban applied — ${profile.full_name || "user"} suspended for ${duration} day${duration === "1" ? "" : "s"}.`
            : `${profile.full_name || "User"}'s account permanently banned.`;
      confirmConsequential(actionLabel);
      onSuccess?.();
      handleClose();
    } catch (err) {
      toast.error(mutationErrorMessage(err, userFacingError(err, "Couldn't apply that action — try again.")));
    } finally {
      setBanning(false);
    }
  };

  return (
    <Dialog open={!!profile} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent>
        <DialogHero
          title={`Take action: ${profile?.full_name || "User"}`}
        />
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-ds-11 font-medium text-muted-foreground uppercase tracking-wide">Action type</p>
            <div role="radiogroup" aria-label="Action type" className="grid grid-cols-3 gap-2">
              {(
                [
                  { key: "warning", label: "Warning", icon: <AlertTriangle className="w-4 h-4" />, color: "border-accent/40 bg-accent/10" },
                  { key: "temporary", label: "Temp Ban", icon: <Clock className="w-4 h-4" />, color: "border-destructive/40 bg-destructive/10" },
                  { key: "permanent", label: "Perm Ban", icon: <Ban className="w-4 h-4" />, color: "border-destructive/60 bg-destructive/20" },
                ] as const
              ).filter((opt) => !(opt.key === "warning" && warningBlocked) && !(opt.key === "temporary" && temporaryBlocked)).map((opt) => (
                <button
                  key={opt.key}
                  role="radio"
                  aria-checked={banType === opt.key}
                  onClick={() => {
                    setBanType(opt.key);
                    // Reset duration when switching away from a ban to
                    // a non-ban — keeps activeDurationId in sync.
                    if (opt.key === "warning") setDuration("7");
                  }}
                  className={`p-2.5 rounded-ds-md border text-center space-y-1 transition-colors ${
                    banType === opt.key ? opt.color : "border-border bg-card hover:bg-secondary/30"
                  }`}
                >
                  <div className="flex justify-center">{opt.icon}</div>
                  <p className="text-ds-11 font-medium">{opt.label}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Reason picker — drops the freeform-only flow in favour of a
              structured category + optional note. Logged to
              admin_audit_log as reason_category + reason_note so future
              reports can filter by category. */}
          <div className="space-y-2">
            <p className="text-ds-11 font-medium text-muted-foreground uppercase tracking-wide">Reason</p>
            <Select value={reasonCategory} onValueChange={setReasonCategory}>
              <SelectTrigger aria-label="Reason">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REASON_OPTIONS.map((opt) => (
                  <SelectItem key={opt.id} value={opt.id}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label htmlFor="ban-member-reason" className="block text-ds-13 font-medium text-foreground">Reason they&rsquo;ll read</label>
            <DialogBody><p>They&rsquo;ll see this on their account screen.</p></DialogBody>
            <Textarea
              id="ban-member-reason"
              value={reasonNote}
              onChange={(e) => setReasonNote(e.target.value.slice(0, MEMBER_REASON_MAX))}
              maxLength={MEMBER_REASON_MAX}
              placeholder={reasonCategory === "other"
                ? "Required. e.g. You asked a buyer to pay you on Cash App."
                : "e.g. You asked a buyer to pay you on Cash App."}
              rows={3}
            />
            <label htmlFor="ban-private-note" className="block text-ds-13 font-medium text-foreground">Private note (admins only)</label>
            <Textarea
              id="ban-private-note"
              value={privateNote}
              onChange={(e) => setPrivateNote(e.target.value)}
              placeholder="Only admins see this."
              rows={2}
            />
          </div>

          {/* Duration radio — appears only when the action is a ban. The
              "Permanent" option flips banType internally so the existing
              permanent-ban branch in submit() handles it. */}
          {banType !== "warning" && (
            <div className="space-y-2">
              <p className="text-ds-11 font-medium text-muted-foreground uppercase tracking-wide">Duration</p>
              <div role="radiogroup" aria-label="Ban duration" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {DURATION_OPTIONS.map((opt) => {
                  const active = activeDurationId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setDurationOption(opt.id)}
                      className={`p-2 rounded-ds-md border text-center text-ds-11 font-medium transition-colors ${
                        active
                          ? opt.id === "permanent"
                            ? "border-destructive/60 bg-destructive/20 text-destructive-ink"
                            : "border-primary/50 bg-primary/10 text-primary"
                          : "border-border bg-card hover:bg-secondary/30"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {banType === "permanent" && (
            <div className="rounded-ds-sm bg-destructive/5 border border-destructive/20 p-3">
              <p className="text-ds-11 text-[hsl(var(--destructive-ink))] flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>This action is severe. The user will lose access permanently.</span>
              </p>
            </div>
          )}
        </div>
        {/* Plain DialogFooter. This carried a full-bleed rule that no other
              popup in the app has, and the bleed arithmetic was wrong: the
              negative margins were written for a `p-5 sm:p-6` container, but
              DialogContent is `p-4 sm:p-5`, so the divider overshot the card
              edge by 4px at every breakpoint and drew across the rounded
              corner radius. */}
          <DialogFooter>
          <DialogSecondaryAction onClick={handleClose}>
            Cancel
          </DialogSecondaryAction>
          {/* The tone is a CHOICE OF COMPONENT, not a `variant` expression.
              A warning is reversible — it is the bottom rung of the ladder —
              so it commits with the glossy primary; a temporary or permanent
              ban takes something away, so it takes the one destructive red.
              Written as two elements rather than `variant={cond ? … : …}`
              because a runtime variant is exactly the seam a `className`
              override slips back in through. */}
          {banType === "warning" ? (
            <DialogPrimaryAction
              onClick={submit}
              disabled={banning || (reasonCategory === "other" && !reasonNote.trim())}
            >
              {banning ? "Processing…" : "Issue Warning"}
            </DialogPrimaryAction>
          ) : (
            <DialogDestructiveAction
              onClick={submit}
              disabled={banning || (reasonCategory === "other" && !reasonNote.trim())}
            >
              {banning
                ? "Processing…"
                : banType === "temporary"
                ? `Ban for ${duration} days`
                : "Permanently Ban"}
            </DialogDestructiveAction>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
