import type { CSSProperties } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { TAB_TITLES } from "@/pages/profile/types";
import { wordInLang } from "@/lib/i18n/inLang";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { MEMBERSHIPS_HIDDEN_IN_THIS_APP } from "@/hooks/useMembershipsOn";
import { useScreenfulBelow } from "@/hooks/useScreenfulBelow";
import { JOBS_ONLY_PAYOUT_LINE } from "@/components/payouts/payoutSourcesLine";
import { PAYOUT_SETUP_NEEDS_HIRE_COPY } from "@/lib/payoutSetupPaused";
import { MoneyTilesLoading } from "@/pages/home/homeDashboard/MoneyTilesLoading";
import { STANDARD_PAYOUT_WINDOW } from "@/lib/payoutTiming";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../../supabase/functions/_shared/escrowTiming";

/**
 * ONE skeleton for the Money tab (VN-3, owner 2026-09-15: "One skeleton.
 * Better organization").
 *
 * The page used to paint three different shapes on a cold load: the Profile
 * LANDING skeleton (avatar + three tiles) from the route and Profile's own
 * loading branch, then the real header, then each card popping in as its own
 * query landed. Measured on prod with helper-e2e: 6 layout shifts, CLS 0.243 at
 * 1440 and 0.480 at 375.
 *
 * This is the Earned half's silhouette (Q1177) — title row, the connect card,
 * the wallet, the Earned | Spent switcher, the Earned summary card — so every
 * loading frame has the layout the loaded page will have. `withHeader` is false where the real ProfileTabHeader and switcher are
 * already on screen.
 */
export function EarningsPageSkeleton({ withHeader = true }: { withHeader?: boolean }) {
  // DATA-AWARE (owner, 2026-10-03). The full-page skeleton is the route's,
  // Profile's and the tab chunk's placeholder, often drawn before the profile
  // has loaded. A profile with a Stripe account gets no connect card, so none
  // is drawn and the wallet card (the one page's first card) holds the slot
  // instead; with none, or not loaded yet (the typical case before launch),
  // the connect card IS coming and holds its slot at the top. The in-tab data
  // wait (`withHeader={false}`) draws the connect block in its own slot.
  const { profile } = useCurrentUser();
  const payoutSetup = withHeader && !profile?.stripe_account_id;
  const wallet = !!profile?.stripe_account_id;
  const { ref, reserve } = useScreenfulBelow();
  if (!withHeader) {
    return (
      <ProfileTabBody aria-hidden data-testid="earnings-page-skeleton">
        <EarningsSummaryBones />
      </ProfileTabBody>
    );
  }
  // The whole page is two blocks once loaded (ProfileTabPanels): EarningsTab's body, then the "How it works" row under
  // it. The bones were five loose blocks 711px tall, so "5 placeholder rows -> 2" on every Money link (loading-states
  // run 52855920559). The body now holds one screenful (owner 2026-09-19: "skeleton fills the screen, grows below"),
  // empty under its bones, and the row waits below the fold.
  return (
    <ProfileTabBody aria-hidden data-testid="earnings-page-skeleton">
      <div ref={ref} data-money-body-reserve="" style={{ minHeight: reserve }}>
        <ProfileTabBody>
          {/* The REAL header (68px), not a 44px bone row: the bone read 44
              against 68 loaded, a +20px jump on prod at 375 (2026-10-01). */}
          <ProfileTabHeader title={wordInLang("mny.title", TAB_TITLES.earnings)} />
          {/* The money tile's loading frame (HomeMoneyTiles), the first thing EarningsTab draws under the header. */}
          <MoneyTilesLoading />
          {payoutSetup && <EarningsPayoutSetupSkeleton />}
          {/* The Earned | Spent switcher's slot (its measured 50px). The in-tab
              wait draws the REAL switcher, which needs no data. */}
          {/* The wallet sits ABOVE the switcher (owner, 2026-10-08). The in-tab
              wait leaves its slot to EarningsTab, which draws it there. */}
          {wallet && <EarningsWalletBones testId="earnings-wallet-skeleton" />}
          <Skeleton className="h-[50px] w-full rounded-full" />
          <EarningsSummaryBones />
        </ProfileTabBody>
      </div>
      {/* MoneyHelp's closed row (79px at 375, its second line wraps; one line from sm). */}
      <Skeleton data-money-help-reserve="" className="h-[79px] w-full rounded-2xl sm:h-16" />
    </ProfileTabBody>
  );
}

/** The Earned summary card's bones (the Earned half's first card), shared by the page skeleton and the no-account hold. */
export function EarningsSummaryBones() {
  return (
    <section className="space-y-3">
      <div className="rounded-2xl liquid-glass p-card space-y-4">
        <div className="flex items-center gap-2.5">
          <Skeleton className="h-9 w-9 rounded-full" />
          <Skeleton className="h-5 w-24 rounded" />
        </div>
        <Skeleton className="h-11 w-full rounded-full" />
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Skeleton className="h-8 w-32 rounded" />
            <Skeleton className="h-3 w-28 rounded" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-8 w-24 rounded" />
            <Skeleton className="h-3 w-20 rounded" />
          </div>
        </div>
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
      </div>
    </section>
  );
}

/**
 * Q1816 / Q169: the ONE skeleton EarningsTab draws below the money tiles for a member with no payout account, until
 * the Stripe status, the hire answer and PaymentTab's reads are all in. Fixed shape on purpose: it reads none of those
 * answers, so nothing inside it moves while they land, and the loaded body replaces it in one commit. The same
 * silhouette as the route's skeleton (the note's bones, the switcher's 50px, the Earned card), so the hand-off from
 * the route skeleton to the tab draws nothing new.
 */
export function EarningsNoAccountHold() {
  return (
    <div aria-hidden data-testid="earnings-no-account-hold" className="space-y-section">
      <EarningsPayoutSetupSkeleton hireAllowed={false} />
      <Skeleton className="h-[50px] w-full rounded-full" />
      <EarningsSummaryBones />
    </div>
  );
}

/**
 * Copy the page already KNOWS, laid out exactly where the real line will be and
 * painted as a bone: transparent text over the skeleton colour, one bar per
 * wrapped line. Each bar therefore takes the real line's width and height at
 * every viewport, which no fixed-height bone can. Only for fixed strings the
 * real component prints; never for data. The strings are pinned to their real
 * components by src/test/earningsPayoutSetupSkeleton.test.ts.
 */
function GhostLine({ className, style, children }: { className?: string; style?: CSSProperties; children: string }) {
  return (
    <p className={className} style={style}>
      <span
        className="text-transparent select-none rounded [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
        style={{ background: "hsl(var(--olivewood) / 0.10)" }}
      >
        {children}
      </span>
    </p>
  );
}

/**
 * DATA-AWARE (owner, 2026-10-03: "data-aware skeletons", the state known
 * before the data). For a Helpr with no payout account, PaymentTab draws
 * PayoutSetupForm's "Connect to start earning" card at the TOP of the page once
 * Stripe answers. A skeleton that never drew it made the page jump down by it
 * (+403px at 375 with the old activity card, loading-states run 2026-10-02 on
 * both test accounts). The profile row already says whether a Stripe account
 * exists, so EarningsTab draws this block, in the connect card's own slot,
 * exactly when the real one is coming. Same structure and classes as the real
 * card (PayoutSetupForm.tsx), so the heights agree at every width.
 *
 * NOT DRAWN: PaymentTab's Spent card, which follows the connect card only when
 * the reader has spent or earned something (Q1177; the old "No activity yet"
 * card is gone). Whether it comes is known only from the data, so its bone
 * would be wrong for every account that has no activity.
 */
/** WalletCard's shape, in WalletCard's own markup: the title row (its 44px refresh button), Available + Pending side
 *  by side, each with its amount and its line. A connected Helpr's Earned half opens on it; it also holds the
 *  wallet's own slot while Stripe answers (the page itself never waits for Stripe).
 *  Q2708 (11-06): the old bones (two bars and an action row WalletCard has not drawn since instant payouts went
 *  behind memberships) were 130px against the card's 170px at 375, so the page under it jumped 40px when Stripe
 *  answered (live CLS step 0.0579). The ghost lines carry WalletCard's own classes; the Available line is the
 *  "on its way" sentence's shape (two lines at 375), which the measured live account shows. Guard:
 *  src/test/walletBonesMatchWalletCard.test.ts. */
/** GhostLine's paint for the wallet bones' lines. Not GhostLine: those are fixed copy the real card prints verbatim
 *  (earningsPayoutSetupSkeleton.test.tsx); these hold data's shape ("$000.00", the "on its way" sentence), pinned to
 *  WalletCard by src/test/walletBonesMatchWalletCard.test.ts. */
function WalletGhost({ className, style, children }: { className?: string; style?: CSSProperties; children: string }) {
  return (
    <p className={className} style={style}>
      <span
        className="text-transparent select-none rounded [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
        style={{ background: "hsl(var(--olivewood) / 0.10)" }}
      >
        {children}
      </span>
    </p>
  );
}

export function EarningsWalletBones({ testId = "earnings-wallet-loading" }: { testId?: string }) {
  const amount = "font-sans font-bold tabular-nums leading-none text-ds-28";
  return (
    <div data-testid={testId} aria-hidden className="rounded-2xl liquid-glass p-card">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5">
          <Skeleton className="w-9 h-9 rounded-full shrink-0" />
          <WalletGhost className="font-display font-bold leading-tight text-ds-17">Your payout balance</WalletGhost>
        </div>
        <div className="h-11 w-11" />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <div className="flex items-center gap-1.5 mb-1"><Skeleton className="w-3 h-3 rounded-sm" /></div>
          <WalletGhost className={amount} style={{ letterSpacing: "-0.02em" }}>$000.00</WalletGhost>
          <WalletGhost className="font-sans mt-1 text-ds-12">sent to your bank · arrives Mon, Nov 9</WalletGhost>
        </div>
        <div className="border-l border-border/40 pl-4">
          <div className="flex items-center gap-1.5 mb-1"><Skeleton className="w-3 h-3 rounded-sm" /></div>
          <WalletGhost className={amount} style={{ letterSpacing: "-0.02em" }}>$00.00</WalletGhost>
          <WalletGhost className="font-sans mt-1 text-ds-12">clearing · then ready for your bank</WalletGhost>
        </div>
      </div>
      {/* FTU-0669 / FTU-1359: WalletCard's how-you-get-paid line, so the card does not grow when it arrives. */}
      <WalletGhost className="mt-2 text-ds-11">{`How you get paid: approved job pay first shows under "Heading to your bank" at the top. ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after approval it moves here, then goes to your bank on its own, usually ${STANDARD_PAYOUT_WINDOW}.`}</WalletGhost>
    </div>
  );
}

export function EarningsPayoutSetupSkeleton({ hireAllowed = false }: { hireAllowed?: boolean } = {}) {
  // Q2708 (11-05): the connect card is drawn only for a member the server lets set up payouts
  // (payout_setup_hire_allowed_for_me); everyone else gets PayoutSetupPausedNotice's one-line note in the same glass
  // card. Measured on prod 11-05: of the 323 profiles with no payout account, 0 may set up yet, so the full-card
  // bone was wrong for every one of them and the page jumped up 166 px when the note replaced it (lab CLS 0.126 at
  // 375, Fast 4G). A skeleton fetches nothing: EarningsTab passes the answer when it has it; unknown = the note.
  if (!hireAllowed) {
    return (
      <div aria-hidden data-testid="earnings-payout-setup-skeleton" data-shape="needs-hire" className="space-y-section">
        <section className="space-y-2">
          <div className="rounded-2xl liquid-glass p-card">
            <div className="space-y-4">
              <div className="rounded-2xl px-4 py-3 text-ds-13 leading-snug" style={{ background: "hsl(var(--olivewood) / 0.05)" }}>
                <div className="flex items-start gap-2.5">
                  <Skeleton className="w-4 h-4 shrink-0 mt-0.5 rounded" />
                  <GhostLine className="min-w-0">
                    {wordInLang("mny.payNeedsHire", PAYOUT_SETUP_NEEDS_HIRE_COPY)}
                  </GhostLine>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }
  // A skeleton fetches nothing, so it reads no switch: it draws the Jobs-only
  // line, the one true for every member (audit 2026-10-28 P4-1).
  return (
    <div aria-hidden data-testid="earnings-payout-setup-skeleton" data-shape="connect" className="space-y-section">
      <section className="space-y-2">
        <div className="rounded-2xl liquid-glass p-card">
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <Skeleton className="w-5 h-5 shrink-0 mt-0.5 rounded-full" />
              <div>
                <GhostLine className="font-display font-bold leading-tight text-ds-16" style={{ letterSpacing: "-0.015em" }}>
                  Where should we send your money?
                </GhostLine>
                <GhostLine className="font-sans mt-1 text-ds-13">
                  {JOBS_ONLY_PAYOUT_LINE}
                </GhostLine>
                {/* The three PAYOUT_START_POINTS lines (board 87), so the card holds its height. */}
                <div className="mt-2 space-y-1">
                  {[0, 1, 2].map((i) => <Skeleton key={i} className="h-4 w-11/12 rounded" />)}
                </div>
              </div>
            </div>
            <Skeleton className="h-14 w-full rounded-ds-md" />
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * The payout card's bones for a member who HAS a Stripe account whose payouts are not on yet (fix queue 12-3 Q1-21,
 * JOB-327 review). That card sits at the top of Money now, so until PaymentTab settles this holds its slot in the
 * connected card's shape (the state note, the Stripe button, the reset link, the bank row) instead of an empty slot
 * the card then pushes everything down from. A skeleton fetches nothing and prints no words: the state is not known yet.
 */
export function EarningsPayoutAccountBones() {
  return (
    <div aria-hidden data-testid="earnings-payout-account-bones" className="space-y-section">
      <section className="space-y-2">
        <div className="rounded-2xl liquid-glass p-card">
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <Skeleton className="w-5 h-5 shrink-0 mt-0.5 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-2/3 rounded" />
                <Skeleton className="h-4 w-full rounded" />
                <Skeleton className="h-4 w-4/5 rounded" />
              </div>
            </div>
            <Skeleton className="h-14 w-full rounded-ds-md" />
            <Skeleton className="h-9 w-full rounded-ds-md" />
            <Skeleton className="h-16 w-full rounded-ds-sm" />
          </div>
        </div>
      </section>
    </div>
  );
}

/** True when the current URL opens the Earnings tab, so the route-level and
 *  Profile loading skeletons can paint the Earnings silhouette instead of the
 *  Profile landing's. */
export function isEarningsTabUrl(): boolean {
  if (typeof window === "undefined") return false;
  const tab = new URLSearchParams(window.location.search).get("tab");
  return tab === "earnings" || tab === "payment" || moneyReplacesTab(tab);
}

/**
 * Advanced analytics is off for everyone while memberships are (HelperAnalytics sends the link straight to Money, V-331),
 * so ?tab=analytics waits in Money's shape, under Money's title. It drew the old no-plan card: "row 370px -> 2191px",
 * the biggest jump of loading-states run 52855920559 (2026-12-30).
 */
export function moneyReplacesTab(tab: string | null): boolean {
  return tab === "analytics" && MEMBERSHIPS_HIDDEN_IN_THIS_APP;
}
