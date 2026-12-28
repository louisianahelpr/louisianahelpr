import {
  CheckCircle2, Clock, ShieldAlert, ShieldCheck, KeyRound,
  MessageSquareWarning, History, Trash2, UserMinus, MessageSquare,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { TabsContent } from "@/components/ui/tabs";
import AdminUserNotes from "../AdminUserNotes";
import UserVerificationHistory from "../UserVerificationHistory";
import { UserAuditLog } from "./UserAuditLog";
import { DeclutterAmountsOwed } from "./DeclutterAmountsOwed";
import { DeclutterManagers } from "./DeclutterManagers";
import { DeclutterMemberStrikes } from "./DeclutterMemberStrikes";
import type { Profile } from "../adminUserHelpers";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { toneTextClasses } from "@/components/admin/tones";
import { RestrictApplicationsDialog } from "../RestrictApplicationsDialog";
import { ActiveRestriction } from "./ActiveRestriction";
import { AdminMessageUserDialog } from "../AdminMessageUserDialog";
import { hasIdBadge } from "@/lib/awardGate";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";


interface ActionsTabProps {
  viewProfile: Profile;
  viewBanStatus: string;
  /** null = not known (loading or the read failed). */
  lastLoginSummary: Record<string, string> | null;
  unbanUser: (profile: Profile) => Promise<void> | void;
  viewHistoryFor: (profile: Profile) => void;
  setBanProfile: (profile: Profile | null) => void;
  setDeleteProfile: (profile: Profile | null) => void;
  setManualVerifyProfile: (profile: Profile | null) => void;
  setWarningProfile: (profile: Profile | null) => void;
  setResetPwProfile: (profile: Profile | null) => void;
}

export function ActionsTab({
  viewProfile,
  viewBanStatus,
  lastLoginSummary,
  unbanUser,
  viewHistoryFor,
  setBanProfile,
  setDeleteProfile,
  setManualVerifyProfile,
  setWarningProfile,
  setResetPwProfile,
}: ActionsTabProps) {
  // An admin banning their OWN account locks itself out of this console, and
  // there is no self-serve undo — the only way back is another admin, or SQL.
  // The server refuses it outright (trg_reject_self_issued_ban on user_bans),
  // so this is the second half of that guard: don't offer an action the
  // database will reject, and say why instead of surfacing a raw 22023.
  // Read straight from the auth client rather than useCurrentUser(): that hook
  // needs a QueryClientProvider, which this dialog's tests do not mount, and
  // the answer here is one id. Same pattern as AdminUserNotes below.
  const [currentAdminId, setCurrentAdminId] = useState<string | null>(null);
  // JOB-579: remounts ActiveRestriction (a fresh read) after the Restrict dialog closes.
  const [restrictRead, setRestrictRead] = useState(0);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setCurrentAdminId(data.user?.id ?? null));
  }, []);
  // ADM-16: Lift Ban ran on one tap, told the member at once, and a second tap ran it all again.
  const [askLift, setAskLift] = useState(false);
  const [lifting, setLifting] = useState(false);
  const liftBan = async () => {
    setAskLift(false);
    setLifting(true);
    try { await unbanUser(viewProfile); } finally { setLifting(false); }
  };
  const isSelf = !!currentAdminId && currentAdminId === viewProfile.user_id;
  const [restrictProfile, setRestrictProfile] = useState<Profile | null>(null);
  const [messageProfile, setMessageProfile] = useState<Profile | null>(null);
  const isBannedStanding = ["temp_banned", "permanently_banned", "banned"].includes(viewBanStatus);
  const showActivityChip = !["permanently_banned", "temp_banned"].includes(viewBanStatus);

  // Stripe Identity (or an approved ID) only: payout setup is not an ID check,
  // so a payouts-only member can still be manually verified (owner 2026-10-21).
  const alreadyVerified = hasIdBadge(viewProfile.idv_status);

  const activityChip = showActivityChip ? (() => {
    const hasLoggedIn = !!lastLoginSummary?.[viewProfile.user_id];
    // "ID verified" is Stripe Identity or an approved ID only; a
    // payouts-only account reads "Stripe payout connected" below.
    const idvVerified = alreadyVerified;
    const hasStripe = !!viewProfile.stripe_account_id;
    const isActive = hasLoggedIn || idvVerified || hasStripe;
    const activeLabel = idvVerified
      ? "ID verified"
      : hasLoggedIn
      ? "Active — has logged in"
      : "Stripe payout connected";
    return isActive ? (
      <div className="flex-1 min-w-[160px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-primary/5 border border-primary/20 text-ds-11 text-primary font-medium">
        <CheckCircle2 className="w-3.5 h-3.5" />
        {activeLabel}
      </div>
    ) : lastLoginSummary === null ? null : (
      // "Awaiting first login" is a claim about login_history; with the
      // map unknown (loading, or its read failed) there is no claim.
      <div className="flex-1 min-w-[160px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-muted/50 border border-border text-ds-11 text-muted-foreground font-medium">
        <Clock className="w-3.5 h-3.5" />
        Awaiting first login
      </div>
    );
  })() : null;

  return (
    <TabsContent value="actions" className="space-y-6 mt-4 flex-1 min-h-0 overflow-y-auto pr-1">
      {/* Primary lifecycle actions. Design audit area 10 #13 (11-18): the heading showed over an empty row when no
          activity chip applied (a banned account, or the login map still unknown); the section now renders only
          with its chip. */}
      {activityChip && (
      <div className="space-y-2">
        <h4 className="text-ds-11 sm:text-ds-13 font-semibold text-foreground uppercase tracking-wide">Account status</h4>
        <div className="flex gap-2 flex-wrap">
          {/* No Approve / Deny (Q193): every signup is auto-approved and
              bans are automated. */}
          {activityChip}
        </div>
      </div>
      )}

      {/* Trust & Verification + Support actions. Rendered directly below
          Account Actions (and above the note composer / verification
          history) so the primary admin controls are visible on first
          paint instead of requiring a scroll past notes and history. */}
      <div className="space-y-2">
        <h4 className="text-ds-11 sm:text-ds-13 font-semibold text-foreground uppercase tracking-wide">Admin tools</h4>
        {/* TWO columns, not three. `Button` is `whitespace-nowrap`, so a label
            that does not fit its cell cannot wrap — it is clipped, silently and
            at every breakpoint. At three columns inside this ~680px dialog that
            was already happening to "Formal Warning", "Reset Password" and
            "Impersonate (RO)", which rendered as "Formal Warnin", "Reset
            Passwor" and "Impersonate (R". Screenshots, not measurements, are
            what surfaced it — every one of those buttons reports its full text
            in the DOM, so a textContent assertion passes on a clipped control.
            Two columns fit the longest label ("Restrict Applications") with
            room to spare. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {/* Message (owner, 2026-10-09): a direct, two-way "Louisiana Helpr
              Team" thread in the user's Messages. Spans both columns so the
              eight tools below keep their even pairs. Not offered for your own
              account (the server refuses it too: cannot_message_self). */}
          <Button
            variant="outline"
            size="sm"
            className="h-11 justify-start sm:col-span-2"
            disabled={isSelf}
            title={isSelf ? "You can't message your own account." : undefined}
            onClick={() => setMessageProfile(viewProfile)}
          >
            <MessageSquare className="w-4 h-4 mr-1.5 text-primary" /> Message
          </Button>
          {/* Q234: nothing to verify on an account whose identity already is. */}
          <Button
            variant="outline"
            size="sm"
            className="h-11 justify-start"
            disabled={alreadyVerified}
            title={alreadyVerified ? "Identity already verified" : undefined}
            onClick={() => setManualVerifyProfile(viewProfile)}
          >
            <ShieldCheck className="w-4 h-4 mr-1.5 text-primary" /> Manually verify
          </Button>
          {/* FTU-1636: a warning would lower a ban's standing, so it waits until the ban is lifted. The reason is
              also written under the button: a title tooltip never shows on a phone. */}
          <div className="flex flex-col gap-1">
            <Button
              variant="outline"
              size="sm"
              className="h-11 justify-start"
              disabled={isBannedStanding}
              title={isBannedStanding ? "Lift the ban first" : undefined}
              aria-describedby={isBannedStanding ? "formal-warning-off-why" : undefined}
              onClick={() => setWarningProfile(viewProfile)}
            >
              <MessageSquareWarning className="w-4 h-4 mr-1.5 text-accent" /> Formal warning
            </Button>
            {isBannedStanding && (
              <p id="formal-warning-off-why" className="text-ds-11 text-muted-foreground" data-formal-warning-hint="">
                Lift the ban first
              </p>
            )}
          </div>
          <Button variant="outline" size="sm" className="h-11 justify-start" onClick={() => setResetPwProfile(viewProfile)}>
            <KeyRound className="w-4 h-4 mr-1.5 text-primary" /> Reset password
          </Button>
          <Button variant="outline" size="sm" className="h-11 justify-start" onClick={() => viewHistoryFor(viewProfile)}>
            <History className="w-4 h-4 mr-1.5" /> View history
          </Button>
          {/* FTU-1629 (fix queue 1203): "View as this member" is gone. It only set a flag on this device and opened the
              admin's own Home (nothing of the member showed), had no banner or way out, and while the flag was set the
              admin's own messages, applying and posting silently did nothing. useImpersonation.ts clears a stuck flag. */}
          {/* Applications restriction — the operating half of
              `helper_shadowbans`, whose table, RLS, is_helper_shadowbanned()
              and block_shadowbanned_applications() trigger have all been live
              with zero rows because nothing could ever create one. State is
              local rather than threaded up through AdminUsers.tsx: this writes
              no column the user list renders, so it needs no refetch, and
              keeping it here avoids a third file in the prop chain. */}
          <Button
            variant="outline"
            size="sm"
            className="h-11 justify-start"
            onClick={() => setRestrictProfile(viewProfile)}
          >
            <UserMinus className={cn("w-4 h-4 mr-1.5", toneTextClasses.warning)} /> Restrict applications
          </Button>
          {!["permanently_banned", "temp_banned"].includes(viewBanStatus) ? (
            <Button
              variant="outline"
              size="sm"
              className="h-11 justify-center text-destructive-ink border-destructive/30 hover:bg-destructive/10 col-span-1"
              disabled={isSelf}
              title={isSelf ? "You can't suspend or ban your own account — ask another admin." : undefined}
              onClick={() => setBanProfile(viewProfile)}
            >
              <ShieldAlert className="w-4 h-4 mr-1.5" /> Suspend / Ban
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="h-11 justify-start" disabled={lifting} onClick={() => setAskLift(true)}>
              <CheckCircle2 className="w-4 h-4 mr-1.5 text-primary" /> {lifting ? "Lifting…" : "Lift Ban"}
            </Button>
          )}
          <Button variant="outline" size="sm" className="h-11 justify-center text-destructive-ink border-destructive/30 hover:bg-destructive/10 col-span-1"
            disabled={isSelf}
            title={isSelf ? "You can't delete your own account from here — ask another admin." : undefined}
            onClick={() => setDeleteProfile(viewProfile)}
          >
            <Trash2 className="w-4 h-4 mr-1.5" /> Delete Account
          </Button>
        </div>
      </div>

      <BrandConfirmDialog
        open={askLift}
        onOpenChange={setAskLift}
        title="Let this member back in?"
        description={`${viewProfile.full_name?.trim() || "This member"} can use their account again right away, and we tell them it is open.`}
        primaryLabel="Lift Ban"
        onPrimary={() => void liftBan()}
        secondaryLabel="Cancel"
      />

      {/* JOB-579: an active application restriction, with Lift. */}
      <ActiveRestriction key={restrictRead} userId={viewProfile.user_id} name={viewProfile.full_name?.trim() || "This member"} />

      {/* Internal Admin Notes */}
      <AdminUserNotes userId={viewProfile.user_id} />

      {/* Q1928 gap 1: what this member owes from Declutter refunds; cleared here when a ban or flag is overturned. */}
      <DeclutterAmountsOwed userId={viewProfile.user_id} />

      {/* DEC-492: this member's Declutter strikes; a wrong one is removed here with a reason the member reads. */}
      <DeclutterMemberStrikes userId={viewProfile.user_id} />

      {/* FTUD-63: who manages this member's Declutter items, or whose they manage; End with a reason. */}
      <DeclutterManagers userId={viewProfile.user_id} />

      {/* Verification audit trail (helper_verifications table) —
          shows every change to idv_status, legacy_manual_review,
          etc., with actor + timestamp. */}
      <UserVerificationHistory userId={viewProfile.user_id} />

      {/* Audit log — who-did-what-when for this user. Merges
          admin_audit_log, user_violations, and admin-toned
          notifications into a single chronological feed. */}
      <UserAuditLog userId={viewProfile.user_id} />

      <RestrictApplicationsDialog
        profile={restrictProfile}
        onClose={() => { setRestrictProfile(null); setRestrictRead((n) => n + 1); }}
      />
      <AdminMessageUserDialog
        profile={messageProfile}
        onClose={() => setMessageProfile(null)}
      />
    </TabsContent>
  );
}
