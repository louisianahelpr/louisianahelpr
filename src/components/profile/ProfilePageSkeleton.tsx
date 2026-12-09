import { AppTopBar } from "@/components/sections/AppTopBar";
import { usePayoutRowState } from "@/hooks/usePayoutRowState";
import { Skeleton } from "@/components/ui/skeleton";
import { PayoutStatusRow } from "@/components/profile/profileLanding/PayoutStatusRow";
import { useLanguage } from "@/lib/i18n/language";
import { YouMenuList, youStaticCaptions } from "@/components/profile/profileLanding/YouMenu";
import { profilePageTitle } from "@/components/profile/profileLanding/profilePageTitle";
import { TILES_PER_SECTION, useOpenActivitySections } from "@/components/profile/profileLanding/openActivitySections";
import { Gift } from "lucide-react";
import "@/lib/i18n/enYourPage";

const RESERVE = { kind: "reserve" } as const;

/** FTU-0601: YouMenu's last row (the gift guides link) drawn inert, the same 56px row, so Log out does not jump. */
const GIFT_GUIDES_ROW = (
  <div data-skeleton-gift-guides="" className="relative flex min-h-[56px] items-center gap-3.5 px-4 py-3">
    <span aria-hidden className="hairline pointer-events-none absolute top-0 left-4 right-4" />
    <Gift className="w-5 h-5 shrink-0" style={{ color: "hsl(var(--bark))" }} aria-hidden />
    <Skeleton className="h-4 w-32 rounded-md" />
  </div>
);
const noop = () => {};

/** YouCard's box (board 18): 64px photo, name, facts line, "View my public profile". */
const YouCardSkeleton = () => (
  <div className="liquid-glass shrink-0 w-full flex items-center gap-4 px-4 py-4">
    <Skeleton className="w-16 h-16 rounded-full shrink-0" />
    <div className="flex-1 min-w-0 space-y-2">
      <Skeleton className="h-4 w-1/2 rounded-md" />
      <Skeleton className="h-3 w-2/3 rounded-md" />
      <Skeleton className="h-3 w-1/3 rounded-md" />
    </div>
  </div>
);

/**
 * /profile's FIRST FRAME HAS WORDS IN IT (Q1173, Q722): the landing's real top
 * bar ("You" + the bell), then bones for the profile card and the activity
 * tiles (both data), the payout row's own reserve, and board 18's four rows
 * with every caption known before data. The rows are YouMenuList itself,
 * drawn inert, so the loading frame cannot drift from the page.
 */
export const ProfilePageSkeleton = () => {
  const { t: tr } = useLanguage();
  // The reserve only once we know payout setup is offered (FTU-0600 / FTU-1412). While the switch or the
  // hire answer is still loading we draw nothing: the landing's arrival gate waits for that answer, so a
  // band drawn here would collapse for every member who is not hired yet.
  const payoutHidden = usePayoutRowState() !== "offered";
  // FTU-0601: as many tiles as Your activity will draw (it drew 8, two rows more than a member's Jobs + Declutter).
  const tileCount = useOpenActivitySections().open.length * TILES_PER_SECTION;
  return (
    <div className="flex flex-col gap-3 lg:gap-4" data-testid="profile-landing-skeleton">
      {/* ProfileLanding's top bar, with the same `-mb-3 lg:-mb-4` that cancels the column gap under it. */}
      <div className="-mb-3 lg:-mb-4">
        <AppTopBar title={profilePageTitle()} showProfile={false} />
      </div>
      <YouCardSkeleton />
      {/* The payout row's own RESERVE: every state of that row is one height (StackedCopy). */}
      {!payoutHidden && (
        <div className="space-y-2">
          <PayoutStatusRow prompt={RESERVE} onSetUp={noop} onRetry={noop} setupPaused={payoutHidden} />
        </div>
      )}
      {/* FTU-0601: YourPageLink's card (every member has a page link from sign-up) sits between the payout row and Your activity. */}
      <Skeleton data-skeleton-your-page="" className="h-[90px] rounded-2xl" />
      <div className="flex flex-col gap-2" aria-hidden>
        <p className="px-1 text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">{tr("yp.you.activity")}</p>
        {/* FTU-1413 / FTU-0601: as many tiles as Your activity draws. */}
        <div className="grid grid-cols-2 gap-2.5">
          {Array.from({ length: tileCount }, (_, i) => (
            <Skeleton key={i} className="h-[62px] rounded-ds-lg" />
          ))}
        </div>
      </div>
      <div className="shrink-0" aria-hidden>
        <YouMenuList captions={youStaticCaptions()} last={GIFT_GUIDES_ROW} />
      </div>
    </div>
  );
};
