/**
 * useAdminUserActions
 *
 * Stateless action callbacks for the admin user-management screen.
 * Extracted verbatim from AdminUsers.tsx — behaviour-preserving structural
 * refactor. Each function mutates Supabase directly, fires a toast, and
 * calls the loadProfiles / close-dialog callbacks provided by the parent.
 */
import { supabase } from "@/integrations/supabase/client";
import { isWriteRejected, mutationErrorMessage } from "@/lib/mutationResult";
import { setProfileBanStatus } from "@/lib/adminBanStatus";
import { logAdminAction } from "@/lib/adminAudit";
import { report } from "@/lib/errorLogger";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { banLiftedToast } from "../adminActionToasts";
import type { Profile } from "../adminUserHelpers";
import { userFacingError } from "@/lib/userFacingError";
import { functionInvokeError } from "@/lib/supabaseResult";
import { ACCOUNT_REOPENED_LINK, ACCOUNT_REOPENED_TITLE, accountReopenedMessage } from "../../../../supabase/functions/_shared/accountReopenedNotice";

interface ActionDeps {
  loadProfiles: () => void;
  setViewProfile: (p: Profile | null) => void;
  resending: string | null;
  setResending: (id: string | null) => void;
}

export const makeAdminUserActions = ({
  loadProfiles,
  setViewProfile,
  setResending,
}: ActionDeps) => {
  // approveUser / resendApprovalEmail / resendDenialEmail were removed with
  // the approval states (Q193, owner 2026-09-23): every signup is
  // auto-approved and bans are automated, so there is nothing to approve or
  // deny and no approval/denial email to send.
  const resendVerificationEmail = async (profile: Profile) => {
    setResending(profile.id);
    try {
      const { data, error } = await supabase.functions.invoke("admin-resend-verification", {
        body: { userId: profile.user_id },
      });
      if (error) throw await functionInvokeError(error);
      if (data?.error) throw new Error(data.error);
      toast.success(`Confirm email sent to ${profile.email ?? "this member"}.`);
      loadProfiles();
    } catch (err) {
      toast.error(userFacingError(err, "Couldn't resend the verification email — try again."));
      report(err, { tags: { source: "AdminUsers.resendVerificationEmail" } });
    } finally {
      setResending(null);
    }
  };

  const unbanUser = async (profile: Profile) => {
    // All three writes used to be fire-and-forget, followed by an
    // unconditional "User unbanned." If RLS or the network refused, the
    // moderator was told the ban was lifted while the user stayed banned —
    // and nothing anywhere recorded that it hadn't worked.
    //
    // The two state writes are ordered deliberately and each aborts: lifting
    // the `user_bans` row without clearing `profiles.ban_status` leaves the
    // account in a half-banned state, so a failure on the second must be as
    // loud as a failure on the first.
    const { data: clearedBans, error: banErr } = await supabase
      .from("user_bans").update({ is_active: false })
      .eq("user_id", profile.user_id).eq("is_active", true)
      .select("id");
    if (banErr) {
      report(banErr, { tags: { source: "AdminUsers.unbanUser.userBans" } });
      toast.error(userFacingError(banErr, "Couldn't lift the ban — try again."));
      return;
    }
    // Zero rows here is genuinely ambiguous, which is why this write could not
    // simply use `unwrapMutation`: `.eq("is_active", true)` legitimately
    // matches nothing when there is no active ban. But an RLS refusal produces
    // EXACTLY the same `{ data: [], error: null }` — verbatim the
    // AdminExceptionQueue bug, where the only non-owner policy was
    // `auth.role() = 'service_role'`, which never matches an admin JWT, so
    // writes affected zero rows while the queue reported success.
    //
    // That mattered more here than there, because the very next write IS
    // guarded and WOULD have succeeded: `profiles.ban_status` flips to
    // 'active' while the `user_bans` row stays `is_active = true`. A
    // HALF-LIFTED BAN — the app treats the account as active, the ban ledger
    // says it is banned, and the moderator was told it worked.
    //
    // So the ambiguity is resolved rather than assumed: if nothing was
    // updated, re-read for an active ban. A row still there means the update
    // was refused; nothing there means there was genuinely nothing to lift.
    if ((clearedBans ?? []).length === 0) {
      const { data: stillBanned, error: recheckErr } = await supabase
        .from("user_bans").select("id")
        .eq("user_id", profile.user_id).eq("is_active", true).limit(1);
      if (recheckErr || (stillBanned ?? []).length > 0) {
        report(recheckErr ?? new Error("user_bans update affected zero rows while an active ban remains"), {
          tags: { source: "AdminUsers.unbanUser.userBansRejected" },
          context: { targetUserId: profile.user_id },
        });
        toast.error("The ban wasn't lifted — the update was refused. Check your admin permissions and try again.");
        return;
      }
    }

    // `profiles.ban_status` is the flag the app actually reads. It is written
    // by the admin-user-actions edge function (Q304: authenticated holds no
    // UPDATE on it), which reports a zero-row write as a rejection rather than
    // letting the ban read as lifted while the user stayed locked out.
    let liftedReview: boolean;
    try {
      ({ liftedReview } = await setProfileBanStatus({
        userId: profile.user_id,
        banStatus: "active",
        rejectedMessage: "Ban row cleared, but the account status didn't update — re-check this user.",
      }));
    } catch (profileErr) {
      if (!isWriteRejected(profileErr)) {
        report(profileErr, { tags: { source: "AdminUsers.unbanUser.profile" } });
      }
      toast.error(
        mutationErrorMessage(profileErr, "Ban row cleared, but the account status didn't update — re-check this user."),
      );
      loadProfiles();
      return;
    }

    await logAdminAction("unban_user", "user", profile.user_id, {
      bans_cleared: (clearedBans ?? []).length,
    });

    // The user-facing notification is best-effort: the ban IS lifted at this
    // point, so a failed notify must not report the unban as failed. Reported,
    // not silent.
    // FTU-1648: when the unban closed a ban settlement review, the server
    // already wrote the member's notice (the match was a mistake); no second one.
    const { error: notifyErr } = liftedReview ? { error: null } : await supabase.from("notifications").insert({
      // FTU-1649: the one shared "account open again" notice.
      user_id: profile.user_id, title: ACCOUNT_REOPENED_TITLE,
      message: accountReopenedMessage("Our team lifted the ban on your account"),
      type: "success", link: ACCOUNT_REOPENED_LINK,
    });
    if (notifyErr) report(notifyErr, { tags: { source: "AdminUsers.unbanUser.notify" } });
    // FTU-1673: the detail closes, so say it worked and whether they were told.
    confirmConsequential(banLiftedToast(profile.full_name, !notifyErr));

    loadProfiles();
    setViewProfile(null);
  };

  return { resendVerificationEmail, unbanUser };
};
