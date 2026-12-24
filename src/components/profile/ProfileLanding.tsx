import { AppTopBar } from "@/components/sections/AppTopBar";
import { SectionBoundary } from "@/components/SectionBoundary";
import { wordInLang } from "@/lib/i18n/inLang";
import type { ProfileLandingProps } from "./profileLanding/types";
import { YouCard } from "./profileLanding/YouCard";
import { YouMenu } from "./profileLanding/YouMenu";
import { profilePageTitle } from "./profileLanding/profilePageTitle";
import { useLanguage } from "@/lib/i18n/language";
import { PayoutSlot } from "./profileLanding/PayoutSlot";
import { YourActivity } from "./profileLanding/YourActivity";
import { YourPageLink } from "./YourPageLink";
import { useMyPageHidden } from "./useMyPageHidden";
import { ProfileSectionError } from "./ProfileSectionError";

export function ProfileLanding({
  profile,
  userId,
  displayName,
  avgRating,
  reviewCount,
  onSelectTab,
  onRequestDelete,
  onRequestLogout,
  statsError = false,
  onRetryStats,
}: ProfileLandingProps) {
  useLanguage();
  const pageHidden = useMyPageHidden(profile?.handle);
  return (
    <>
      {/* ── THE TOP BAR (board 18) ─────────────────────────────────
          The same AppTopBar as Home, Explore and Messages: the title "You"
          on the left, the bell on the right. No profile photo in the bar, since
          this IS your profile (spec v2 §3 top bar; board 18). */}
      <div className="-mb-3 lg:-mb-4">
        <AppTopBar title={profilePageTitle()} showProfile={false} />
      </div>

      <YouCard
        profile={profile}
        userId={userId}
        displayName={displayName}
        avgRating={avgRating}
        reviewCount={reviewCount}
        pageHidden={pageHidden}
      />
      {/* A failed ratings read left the card with no stars and no word about it, as if the member had no reviews. */}
      {statsError && <ProfileSectionError section="your rating and reviews" onRetry={() => onRetryStats?.()} />}

      {/* ── Getting-started slot ─────────────────────────────────────
          The one thing that stands between a member and being hired: can we
          pay you. The row disappears completely once it has nothing to say.

          There used to be a second row here, "Verify your ID". Identity
          verification gates nothing any more (owner, 2026-10-01: "we don't do
          that anymore"), so the prompt went with the server requirement
          (migration 20261001222911). Guarded by
          src/test/identityNeverGatesPostOrAward.test.ts. */}
      {/* Contained (#185): a payout-status failure, even a crash, stays in
          this slot; the rest of the page is still usable. */}
      <SectionBoundary label={wordInLang("sys.sect.payoutStatus", "your payout status")}>
        <PayoutSlot onSetUp={() => onSelectTab("payment")} />
      </SectionBoundary>

      {/* ── Settings & navigation ────────────────────────────────────
          One unified pattern: every sub-section is a list row grouped
          under a quiet section label. (Replaces the old mix of square
          category tiles + a separate row list — list-of-rows scales
          cleaner and is easier to scan.) */}
      {/* No section rows here (owner: sections don't live in Profile).
          Declutter, Shops and Homes are tabs in the dock and the rail
          (useSectionTabs, 2026-10-18); Quotes moved into Post a Job
          (2026-10-19), so its row left too. */}

      {/* Owner 2026-11-04: every member's page link, made at sign-up, easy to find. */}
      {/* F260a: the handle from the profile row the page already has, so the card draws with the page instead of
          after a handle read (Profile's arrival gate waits for its "does my page open?" answer). */}
      <YourPageLink name={displayName?.trim().split(/\s+/)[0] ?? null} knownHandle={profile?.handle} />

      {/* Board 18: both sides of every section, right under who you are. */}
      <YourActivity />

      {/* Board 18: Money · Alerts · Settings · Help, then Log out
          (clear) and Delete account (quiet). Every other row lives one level down
          in You › Money, You › Settings or Help (board 52, spec v2 §9.8). */}
      <YouMenu onSelectTab={onSelectTab} onRequestLogout={onRequestLogout} onRequestDelete={onRequestDelete} />
    </>
  );
}
