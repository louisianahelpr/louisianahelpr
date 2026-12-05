/**
 * FTU-0208 (fix queue 12-03 Q4-30): /u for a member YOU blocked shows what /user shows (owner's Q367 rule): "You
 * blocked this person", none of their details, and Unblock. public_profile_by_handle says blocked_by_me only to the
 * blocker (never "they blocked you") and gives the blocker the member's id for Unblock (blocked_user_id).
 */
import { Ban } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { useUnblock } from "@/pages/user/useUnblock";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enPublic";

export function PublicProfileBlocked({ handle, blockedUserId, currentUserId }: { handle: string; blockedUserId: string | null; currentUserId: string | null }) {
  // Unblocking re-reads the page, which then comes back whole.
  const { unblocking, handleUnblock } = useUnblock(currentUserId, blockedUserId, ["public-profile", handle]);
  return (
    <div data-testid="pp-blocked">
      <EmptyState
        variant="inline"
        icon={Ban}
        title={wordInLang("pub.pp.blockedTitle", "You blocked this person")}
        body={wordInLang("pub.pp.blockedBody", "Their profile is hidden, and they can’t message you or apply to your jobs. Unblock them to see it again.")}
        action={blockedUserId && currentUserId ? (
          <BarkPillButton onClick={() => void handleUnblock()} disabled={unblocking}>
            {unblocking ? wordInLang("pub.pp.unblocking", "Unblocking…") : wordInLang("pub.pp.unblock", "Unblock")}
          </BarkPillButton>
        ) : undefined}
      />
    </div>
  );
}
