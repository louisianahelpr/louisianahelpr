import { useLayoutEffect, useRef, useState } from "react";
import { WorkRecordReserve } from "@/components/profile/WorkRecordReserve";
import { groupsStartOpen } from "@/components/notificationPreferences/groupsStartOpen";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchTriggerSlot } from "@/components/ui/ScreenHeaderRow";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { WhoItsFor } from "@/components/profile/WhoItsFor";
import { TabIntroLine } from "@/components/profile/TabIntroLine";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { currentSearch, profileTabTitle, type Tab } from "@/pages/profile/types";
import { SCHEDULE_LAYOUT_CLASS } from "@/components/profile/scheduleLayout";
import { queryClient } from "@/lib/queryClient";
import { FEATURE_SWITCH_PREFIX } from "@/lib/featureSwitchQuery";
import { MEMBERSHIPS_HIDDEN_IN_THIS_APP } from "@/hooks/useMembershipsOn";

/**
 * A copy of the switch in src/lib/socialAuth.ts, held equal by src/test/securitySkeletonFollowsSignInSwitch.test.ts.
 * Imported, that one word brought the whole sign-in code to You's first screen (10 KB gz, 2026-12-28).
 */
const SOCIAL_SIGN_IN_ENABLED = true;

/**
 * ProfileTabFallback — what a Profile tab looks like before its chunk lands.
 *
 * OWNER, 2026-09-19: loading states "jump and are not consistent with their
 * info", and the ruling on how to fix it, decided in a pop-up: "SKELETON
 * FILLS THE SCREEN, GROWS BELOW." The placeholder reserves ONE SCREENFUL —
 * not the full height of the real content. Anything taller than the screen
 * grows downward, below the fold, where nothing is under the reader's eye or
 * thumb. Declined in the same pop-up: a true per-tab skeleton reserving (for
 * Home History) 3,477px of grey bones, and no skeleton at all.
 *
 * WHAT WAS MEASURED, at 375 on prod, with the tab's own module held back so
 * the loading frame exists:
 *
 *   - THE TITLE ARRIVED LATE. There was no `<h1>` at all in the loading frame
 *     and one at y=26 in the loaded frame, on every tab — so every pixel of
 *     every tab's content slid down by the height of a page header at the
 *     moment the chunk landed. That is the single biggest jump on the screen
 *     and it was on all twenty-four tabs.
 *   - THE PLACEHOLDER WAS THE WRONG SCREEN ENTIRELY. A cold deep link into
 *     ?tab=gift_card painted Profile's LANDING skeleton — an avatar hero and
 *     three stat tiles — because Profile.tsx's boot skeleton special-cased
 *     exactly one tab (earnings) and gave the other twenty-three the landing's
 *     shape. An avatar standing in for a gift-card form is "not consistent
 *     with their info" in its purest form, and it is also the third of the
 *     three loading screens a deep link used to paint (splash → landing bones
 *     → tab bones → tab).
 *   - THE BODY RESERVED 118px against real content of 447–3,477px.
 *
 * SO, THREE THINGS, ALL IN THIS ONE COMPONENT:
 *
 *  1. THE HEADER IS REAL, not a bone. The tab is known before its chunk is,
 *     and `TAB_TITLES` already carries every tab's on-screen title (it exists
 *     to keep `document.title` equal to the h1). Rendering the actual
 *     `<ProfileTabHeader>` means the h1 is in its final position from the
 *     first frame, the back chevron WORKS while the chunk loads — it did not
 *     before — and the lazy component's own identical header replaces it in
 *     place with nothing moving — INCLUDING the word, now.
 *
 *     `wrapped` used to be the one tab where the word DID change: the
 *     placeholder showed the static "Helpr Wrapped" and the loaded screen
 *     showed "Your 2026 so far", on the claim that the season label was
 *     "computed inside the lazy chunk" and so unreachable from here. That was
 *     false — only the `SEASON` binding is in the chunk; `wrappedSeasonLabel`
 *     is in `src/lib/format.ts`, which anything may import. `TAB_TITLES.wrapped`
 *     now calls it, and HelprWrapped reads `TAB_TITLES.wrapped` back, so the
 *     placeholder header, the loaded h1 and `document.title` are one string
 *     from one expression.
 *
 *  2. THE RESERVE IS ONE SCREENFUL, measured rather than guessed: the
 *     element's own distance from the top of the viewport, subtracted from
 *     the viewport height, on mount. A hard `100dvh` would over-reserve by
 *     the header it sits under; `min-h-full` would resolve against an
 *     auto-height ancestor and reserve nothing.
 *
 *  3. THE RESERVE IS EMPTY BELOW THE BONES — and this is how the short tabs
 *     are handled, which the ruling calls out explicitly. Account Security's
 *     real content is 44px. If the screenful were FILLED with bones, that tab
 *     would paint 700px of grey and then visibly collapse to a single row.
 *     Because the reserve below the two bone cards is blank canvas, a short
 *     tab settles with nothing visible disappearing: the only thing that
 *     shrinks is unused space that was already empty, so there is no dead gap
 *     left behind and no flash of vanishing furniture. A tall tab, meanwhile,
 *     grows into the reserve and then past it, downward, off the fold.
 *
 * The bones themselves stay deliberately few — two cards, a handful of bars.
 * A placeholder holds the shape and gets out of the way; drawing a tab's real
 * furniture would be inventing content we do not have yet.
 *
 * OWNER, 2026-10-01 (pop-up): SHORT TABS ARE "SIZE TO CONTENT". Point 3 above
 * did not hold up when measured: a screenful over a tab shorter than the
 * screen is a placeholder 236-678px TALLER than what replaces it, and the
 * check counts that collapse as a jump. So a tab shorter than one screen now
 * draws its own silhouette (TAB_SHAPES): one block per real row, each the
 * height that row measured at 375 on prod with both test accounts, with the
 * same number of avatar/icon circles. `"fill"` is the rest of the screen, for
 * a long list that grows below. Tabs not in the table keep the screenful.
 * Pets depends on the account (two pets: 216px; none: a 363px empty state)
 * and is sized to the shorter, so the other case grows below, never collapses.
 * Analytics is one height either way (481px; owner, 2026-10-01: its intro and
 * its fee comparison share one five-line box in AnalyticsUpgradePanel), and
 * Saved Helprs sits between its empty state (340px) and a two-card list (348px).
 *
 * OWNER, 2026-10-03 (Q722): DATA-AWARE SKELETONS. Where the state is known
 * before the data, the placeholder draws THAT state, not the populated
 * layout. Nothing about the account is known in this frame (the profile row
 * and every tab query are still in flight), and a warm visit never reaches it
 * (the persisted query cache paints the real tab), so this frame is a cold
 * visit, and these two tabs draw their ZERO state:
 *   - reviews: the "No reviews yet" card (307px at 375, both test accounts,
 *     2026-10-05). It drew the populated layout (an 86px rating hero over a
 *     screenful) and collapsed 221px into the empty card. Once the review
 *     COUNT is known, ReviewsTab's own placeholder draws the populated shape,
 *     and only when there are reviews.
 *     SUPERSEDED for reviews (owner, 2026-11-02, via the lead): the zero-state
 *     card shape read as "No reviews yet" while the reviews were still loading.
 *     Reviews now wait in ONE neutral review-row shape (ReviewRowReserve), which
 *     says nothing about how many there are; the real list or the empty card
 *     grows below it.
 *   - wrapped: the "No activity yet" card (333px at 375: the real card with
 *     its stats swapped for the zero-state markup, measured 2026-10-05). A
 *     year with activity is taller (419px with one stats row, 510px with two)
 *     and grows below, never collapses; it drew a screenful (744px) and
 *     collapsed 234-325px.
 */
type Block = { h: number | "fill"; media?: number; /** The real block is a centred card this wide (px). */ maxW?: number; /** Fix queue 1203 V-434: that card starts at the left edge, not centred. */ start?: boolean; /** The real block is a paragraph on the page, not a card. */ text?: boolean };
export const TAB_SHAPES: Partial<Record<Exclude<Tab, "landing">, Block[]>> = {
  // Q2773 (loading-states refresh 2026-11-07 00:57Z, run 42302309191, 375, both test accounts): Available right now
  // 86, Show me in Helprs near you 102, Your weekly hours 636 (rowRect.h 915.6; landmarks show-near-you-row 165.9,
  // weekly h2 279.7). It drew two blocks, 85 and 768: "3 placeholder rows -> 4", "row 85px -> 102px".
  // Refresh 2026-12-30 (run 52855920559, 375, both test accounts, #4253): Available right now 102 (its line about
  // your hours), Show me in Helprs near you 101.8 (y 231.5), Your weekly hours 705 (h2 345.3 to rowRect.h 1050.6).
  availability: [{ h: 102 }, { h: 102 }, { h: 705 }],
  // Email, password, two-factor, sign-in methods (Q446 added it after
  // two-factor; loading-states-refresh 37408930852 caught the missing bone:
  // 5 placeholder rows -> 6 real), active sessions. The sign-in methods card
  // renders only while SOCIAL_SIGN_IN_ENABLED (off for launch, Q1462), so its
  // bone follows the same switch (loading-states-refresh 37554743989, 2026-10-07: 6
  // placeholder rows -> 5 real once it went off).
  // Q1695 (loading-states refresh 2026-11-02 01:07Z, bot/refresh/loading-states 80cc9f9ff8, 375, both test
  // accounts): email 89, password 71, two-step 86, sign-in methods 229, active sessions 261 (two device rows, so
  // three icons). Heights from the gaps between the cards' <h2> landmarks (88.3, 189.6, 272.1, 370, 610.9) less
  // the 12px section gap; the last is the rest of rowRect.h 856.9. It read 74/74/74/224/196 (row 74 -> 86, media
  // 6 -> 7).
  // Loading-states refresh 2026-11-14 21:31Z (run 43643232719, main 391ec43df8, 375, both test accounts): the
  // cards' <h2> landmarks at 100.6, 199.5, 282.5, 398.3, 640.3 (two-step's heading now wraps to two lines, 40px),
  // so email 87, password 71, two-step 104, sign-in methods 230, active sessions 267 (helper-e2e: rowRect.h 887.2
  // less the first card's top, 80.3; poster-e2e's longer session list, 333, grows below). It read
  // 89/71/86/229/261: "row 89px -> 104px".
  // Refresh 2026-12-29 (run 52422297028, both test accounts, #4253): <h2> landmarks 99, 235, 350.7, 775.8, rowRect.h
  // 1236.8, against the cards measured on the same build at 375 (email 124 when the address wraps, password 104,
  // two-step 170, ways to log in 231, where you're logged in 397, and the Delete account row, 79).
  security: [
    { h: 124, media: 1 },
    { h: 104, media: 1 },
    { h: 170, media: 1 },
    ...(SOCIAL_SIGN_IN_ENABLED ? [{ h: 231, media: 1 }] : []),
    { h: 397, media: 3 },
    { h: 79, media: 1 },
  ],
  // Q2773: memberships are hidden in this app (MEMBERSHIPS_HIDDEN_IN_THIS_APP), so the tab arrives as the one
  // "not available" line (testid memberships-unavailable at y 68, rowRect.h 86.8: 19px; run 42302309191, both test
  // accounts). It drew the four-block plans table: "5 placeholder rows -> 2 real". A member who may still be billed
  // gets the plans and grows below the line.
  // Refresh 2026-11-14 (run 43643232719, both test accounts): the line (testid memberships-unavailable, y 68, 18.8px)
  // and, 12px under it, its "Back to You" button (testid memberships-back-to-you, y 98.8, 44px): "2 placeholder rows
  // -> 3", "row 68px -> 44px".
  // Refresh 2026-12-30 (run 52855920559, 375, both test accounts, #4253): the line and its button are ONE card
  // with an icon now (MembershipsUnavailable, V-412): 230.5 (rowRect.h 298.5), it drew 19 + 44.
  subscription: MEMBERSHIPS_HIDDEN_IN_THIS_APP ? [{ h: 231, media: 1 }] : [{ h: 66 }, { h: 51 }, { h: 1081 }, { h: 30 }],
  // + "Take the tour again" (2026-10-20, the tour replay).
  support: [{ h: 469 }, { h: 43 }, { h: 43 }],
  // Refresh 2026-12-30 (run 52855920559, 375, both test accounts, #4253): the standing card (205 for an account in
  // good standing), then two paragraphs on the page: what counts as a strike (four lines, 85) and how long one stays
  // (two lines, 42). It drew one 243px card. An account with strikes grows below.
  warnings: [{ h: 205, media: 1 }, { h: 85, text: true }, { h: 42, text: true }],
  // Refresh 2026-12-29 (run 52422297028, #4253): the cards measured at 375 on the same build add up to its rowRect.h
  // (872.1 and 269.7): the overview card, the privacy line, Professional license, Insurance; and Color mode, Bigger text.
  credentials: [{ h: 205 }, { h: 54 }, { h: 236 }, { h: 220 }],
  accessibility: [{ h: 104 }, { h: 86 }],
  pets: [{ h: 216, media: 2 }],
  // Q1695: helper-e2e's empty record measured 375px (rowRect.h 443.4) in the 2026-11-02 01:07Z refresh, against 384.
  // poster-e2e's long record grows below (its jump is the 09-19 screenful ruling, byDesign).
  // Refresh 2026-12-30 (run 52855920559, 375, both test accounts, #4253): the empty record shows an example now, 562
  // (rowRect.h 633.9 under a 72px header).
  home_history: [{ h: 562, media: 1 }],
  // Refresh 2026-12-30 (run 52855920559, 375, both test accounts, #4253): the card lists what it costs, how it
  // connects and what it never does (V-411): rowRect.h 772.7 less the 72px header, the "who it's for" line (two lines,
  // 37.7, drawn for real by TabIntroLine) and the gap. It drew 508.
  str_settings: [{ h: 651, media: 1 }],
  // Q1695: 288px in the 2026-11-02 01:07Z refresh (both test accounts; Instant Release copy changed 10-30).
  // Q2773: 241px in the 2026-11-07 00:57Z refresh (run 42302309191, both test accounts; rowRect.h 309.2).
  auto_tip: [{ h: 241 }],
  saved_helpers: [{ h: 344, media: 1 }],
  // Q2275 (board 91): intro line, the list, Pause all alerts (375, poster-e2e with one saved search, 2026-10-21).
  saved_searches: [{ h: 36 }, { h: 72 }, { h: 60 }],
  // A3-C16: the intro line, two lines at 375 (customer-e2e with no blocks, 2026-10-29; it drew the two-card
  // default and collapsed 706px). Someone with blocks gets their list below it, growing down, never collapsing.
  // Refresh 2026-12-29 (run 52422297028, both test accounts, #4253): the empty list is a card now (189, rowRect.h 257.4).
  blocked: [{ h: 189 }],
  // CMP-4: the intro, the private line, the 2-hour line, the 3-spot list card (always 3 rows: 180-182px at 0, 1 and
  // 2 floors), the add form (375, stub build, 2026-11-01). At 3 floors the form gives way to one line, below.
  // Q1695: the intro measured 122px in the 2026-11-02 01:07Z refresh (both test accounts; the only single change
  // that gives its median row 122 and its total 795px).
  instant_book: [{ h: 122 }, { h: 38 }, { h: 38 }, { h: 181 }, { h: 298 }],
  // Q1695: the no-plan card, 370px in the 2026-11-02 01:07Z refresh (both test accounts). Only while memberships are
  // on: with them off (they are, for everyone) the tab goes straight to Money, so it waits in Money's own skeleton
  // (moneyReplacesTab in EarningsPageSkeleton.tsx; run 52855920559 measured this card -> Money, "370px -> 2191px").
  analytics: [{ h: 370 }],
  // Board 177 (375, helper-e2e, 2026-10-21): Payout history's one body row (no payout account: the set-up line;
  // a list grows below), and Receipts' one column (nothing paid yet, the tax-form card).
  // Refresh 2026-11-14 (run 43643232719): poster-e2e's Payout history is still the one 68px set-up row; helper-e2e's
  // four payouts (275px) grow below it (the 09-19 screenful ruling, byDesign growsBelow).
  // Refresh 2026-12-30 (run 52855920559, 375, both test accounts, #4253): the set-up line and its "Add your bank"
  // link, 89.7 (rowRect.h 157.7).
  payout_history: [{ h: 90 }],
  // Refresh 2026-11-14 (run 43643232719): both test accounts now have receipts (helper-e2e 857px, poster-e2e
  // 27215px), so the one-column "nothing paid yet" block (137px) jumped 720px. A receipt list is as long as the
  // member's history: the block reserves one screenful and a longer list grows below it (owner 09-19 ruling).
  // Refresh 2026-12-30 (run 52855920559, 375, both test accounts, #4253): the tab's opening line stands above the
  // list (V-379), so the placeholder draws it too (TabIntroLine): "2 placeholder rows -> 3", "row 744px -> 68px".
  receipts: [{ h: "fill" }],
  // Q2013: the real card is `w-full max-w-[420px]` centred, so at 1440 the bone is too (it drew the full column).
  wrapped: [{ h: 333 }],
  // You › Settings (board 52): Look, Your sections, Updates, Your account, More, Log out. Q1695: re-sized from the
  // loading-states refresh of 2026-11-02 01:07Z (bot PR #3963, 375, both test accounts): each group's height is
  // the gap between its heading and the next one's (12px section gap), Log out kept at 58. Look gained Language,
  // Updates has two rows, Your account gained the profile link and share rows, More lost one row.
  // Refresh 2026-12-29 (run 52422297028, both test accounts, #4253): Privacy is its own group and Delete account its own
  // row now (h2 landmarks 69, 256.8, 565.8, 763.3, 1369.3, 1908.1; rowRect.h 2387.1): "7 placeholder rows -> 9 real".
  settings: [{ h: 176 }, { h: 297 }, { h: 186 }, { h: 594 }, { h: 527 }, { h: 317 }, { h: 58 }, { h: 81 }],
};

/** Avatar circles a screenful-reserve tab draws in its first card. */
const RESERVE_MEDIA: Partial<Record<Exclude<Tab, "landing">, number>> = { profile: 1 };

export interface ProfileTabFallbackProps {
  /** Which tab is loading — decides the title and the body's silhouette. */
  tab: Exclude<Tab, "landing">;
  /** Back out of the tab. Live during loading, which it was not before. */
  onBack?: () => void;
}

/**
 * The placeholder WITHOUT the header — two bone cards over a one-screenful
 * reserve.
 *
 * Exported because a tab waits twice: once for its chunk (this file's default
 * export covers that, header included) and again for its data, inside a body
 * whose header is already painted. Home History and Work Record both spent
 * that second wait on a job-card-shaped skeleton — three rows with badge
 * chips, a price tile and an apply-button footer — while what arrived was, in
 * Work Record's case, ONE letterhead document, and in Home History's a single
 * record card measured at 309px against the bone's 76px. Nothing in the
 * placeholder corresponded to anything in the content: "not consistent with
 * their info", verbatim. Both now wait in the same clothes they waited in a
 * moment earlier, so the sequence is one placeholder, not two.
 */
export const ProfileTabBodyReserve = ({ tab }: { tab?: Exclude<Tab, "landing"> } = {}) => {
  if (tab === "notifications") return <NotificationsReserve />;
  if (tab === "reviews") return <ReviewRowReserve />;
  if (tab === "work_record") return <WorkRecordReserve />;
  if (tab === "legal") return <LegalReserve />;
  if (tab === "schedule") return <ScheduleReserve />;
  const shape = tab ? TAB_SHAPES[reserveTabFor(tab)] : undefined;
  if (shape) {
    // Siblings, not a wrapper: each block lines up with the real row that
    // replaces it, so the row count matches as well as the height.
    return (
      <>
        {shape.map((b, i) => (
          <ShapeBlock key={i} block={b} first={i === 0} />
        ))}
      </>
    );
  }
  return <ScreenfulReserve media={tab ? (RESERVE_MEDIA[tab] ?? 0) : 0} />;
};

/**
 * Q1695 (loading-states refresh 2026-11-03 19:40Z, bot PR #3963, 375, both test accounts): Instant book is off for
 * everyone (switch 'instant_book', owner 11-01), so ?tab=instant_book turns into Settings as soon as the switch
 * answers (useInstantBookTabRedirect, Q2647). Its loading frame drew the instant-book form (rows 6, row 122px) and
 * Settings arrived (rows 7, row 235px): "row 122px -> 235px" twice per persona. Until a cached answer says the
 * switch is ON, the tab waits in Settings' shape, the screen that actually replaces it.
 */
function instantBookSwitchCachedOn(): boolean {
  return queryClient
    .getQueriesData<Record<string, boolean> | boolean | null>({ queryKey: [FEATURE_SWITCH_PREFIX] })
    .some(([key, data]) =>
      (key[1] === "instant_book" && data === true) ||
      (data !== null && typeof data === "object" && data.instant_book === true));
}

export function reserveTabFor(tab: Exclude<Tab, "landing">): Exclude<Tab, "landing"> {
  if (tab === "instant_book" && !instantBookSwitchCachedOn()) return "settings";
  return tab;
}

/** One screenful from where the element starts. Read once: the placeholder's
 *  whole life is a few hundred ms, and a resize observer here would fight the
 *  content that is about to replace it. */
const useScreenfulBelow = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [reserve, setReserve] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    setReserve(Math.max(0, Math.round(window.innerHeight - top)));
  }, []);
  return { ref, reserve };
};

const Circles = ({ n }: { n: number }) =>
  n > 0 ? (
    <div className="flex gap-2">
      {Array.from({ length: n }, (_, i) => (
        <Skeleton key={i} className="h-9 w-9 rounded-full" />
      ))}
    </div>
  ) : null;

const ShapeBlock = ({ block, first }: { block: Block; first: boolean }) => {
  const { ref, reserve } = useScreenfulBelow();
  const height = block.h === "fill" ? reserve : block.h;
  const testId = first ? "profile-tab-fallback" : undefined;
  if (block.text) {
    const lines = Math.max(1, Math.round(Number(block.h) / 21));
    // A paragraph: one bar per 21px line (text-ds-13 leading-relaxed), on the page, with no card around it.
    return (
      <div aria-hidden data-testid={testId} data-text-reserve="" style={{ height }} className="flex flex-col justify-around overflow-hidden">
        {Array.from({ length: lines }, (_, i) => (
          <Skeleton key={i} className={`h-3 rounded ${i === lines - 1 && i > 0 ? "w-2/3" : "w-full"}`} />
        ))}
      </div>
    );
  }
  if (typeof block.h === "number" && block.h < 60) {
    return <Skeleton aria-hidden data-testid={testId} style={{ height }} className="w-full rounded-2xl" />;
  }
  return (
    <div
      ref={ref}
      aria-hidden
      data-testid={testId}
      style={{ height, maxWidth: block.maxW }}
      className={`rounded-2xl liquid-glass p-card space-y-3 overflow-hidden${block.maxW ? (block.start ? " w-full" : " w-full mx-auto") : ""}`}
    >
      <Circles n={block.media ?? 0} />
      <Skeleton className="h-4 w-1/3 rounded" />
      <Skeleton className="h-4 w-2/3 rounded" />
    </div>
  );
};

/**
 * NOTIFICATIONS DRAWS ITS ROWS (owner, 2026-10-07, Q201 a; overrides the
 * 09-19 screenful ruling for this one screen). The real tab is ONE card: the
 * App / Email column labels, then a row per preference, each led by a round
 * icon (17 on prod at 375, both test accounts). The screenful reserve drew two
 * text cards and no icons at all, so the loaded card arrived with 17 avatars'
 * worth of shape the placeholder never promised. Rows are 74px, the measured
 * mean (the card is 1251-1323px with 17 rows plus the label strip; Quiet Hours
 * and the digest row run taller, the toggles-only rows shorter).
 */
export const NOTIFICATION_ROWS = 43;
/**
 * Q2773 (loading-states refresh 2026-11-07 00:57Z, run 42302309191, 375, both test accounts): the tab is now TWO
 * cards: Text alerts first (owner 11-01; testid sms-alerts-card at y 68, push-device-hint at 436: 355px with one
 * icon, then mb-4), and the switches card below it, 39 icons over about 3898px (rowRect.h 4336.8; the job-reminder
 * rows alone are 108px apart). The reserve drew one 17-row card: "2 placeholder rows -> 3", "17 media -> 40". It now
 * draws the Text alerts card's box and the switches card at 39 rows of 99px (the measured card less its label strip,
 * over its 39 rows), so the row count, the median row and the icons all match.
 */
export const SMS_CARD_RESERVE_PX = 643;
/**
 * Refresh 2026-12-27 (run 52174023730, 375, both test accounts, landmark boxes): the "how much is off" line 37.7px, the
 * push card 162.4, the Text alerts card 643 (its form is open now), the Send a test card 100, then the switches card
 * 795.5 with its groups folded (V-358). The reserve still drew the switches open: 5,236px of rows for a 1,927px tab,
 * and three blocks for five, so on a phone the whole page jumped when the settings arrived.
 */
const NOTIFICATION_SUMMARY_RESERVE_PX = 38;
const NOTIFICATION_TEST_CARD_RESERVE_PX = 100;
export const NOTIFICATION_SWITCHES_FOLDED_PX = 795;
/** The rows that keep their round icon while the groups are folded, and the folded group headers under them. */
const FOLDED_ICON_ROWS = 3;
const FOLDED_GROUPS = 8;
/**
 * Refresh 2026-11-14 (run 43643232719, main 391ec43df8, 375, both test accounts): 44 icons in all (the Text alerts
 * card's one, then 43 in the switches card, which now holds the Declutter and Shops groups too), the switches card
 * from y 436 to 5041.6 (rowRect.h): 4605.6px over 43 rows, 107px each. It drew 39 rows: "40 media -> 44".
 */
export const NOTIFICATION_ROW_PX = 107;
/**
 * Reviews' placeholder (owner, 2026-11-02, superseding Q722 for loading): one neutral review row, the shape of a
 * review in the list (stars, a date, two lines), not the "No reviews yet" card, so the loading frame claims
 * neither "none" nor "some".
 */
/**
 * Q1695 (loading-states refresh 2026-11-03 19:40Z, bot PR #3963, 375, both test accounts, one review each): the
 * real block under the header is 213px (the loaded frame's median row of 2; rowRect.h 281): the Newest/Highest
 * sort strip over one review card (name and role, date, the quote, the job). The bare card measured 96px, so the
 * list arrived "row 96px -> 213px". The block now holds the sort strip's bone and reserves those 213px; a longer
 * list still grows below it, so it still says nothing about how many reviews there are.
 */
export const REVIEW_BLOCK_RESERVE_PX = 213;
const ReviewRowReserve = () => (
  <div data-testid="profile-tab-fallback" aria-hidden className="space-y-3" style={{ minHeight: REVIEW_BLOCK_RESERVE_PX }}>
    <div className="flex justify-end">
      <Skeleton className="h-9 w-32 rounded-full" />
    </div>
    <div data-review-row-reserve="" className="rounded-ds-md liquid-glass p-card space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-0.5">
          {[0, 1, 2, 3, 4].map((s) => (
            <Skeleton key={s} className="h-3.5 w-3.5 rounded-sm" />
          ))}
        </div>
        <Skeleton className="h-3 w-20" />
      </div>
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-5/6" />
      <Skeleton className="h-3 w-1/2" />
    </div>
  </div>
);

/**
 * M11 (owner 11-16, ce40c5e0b2): with no phone or browser registered for push, the tab opens with the "Push
 * notifications" card (PushDeviceHint) ABOVE the Text alerts card. Its height is the measured one (run 52174023730).
 */
export const PUSH_CARD_RESERVE_PX = 162;
const NotificationsReserve = () => {
  const open = groupsStartOpen();
  return (
    <>
      <div aria-hidden data-summary-reserve="" style={{ height: NOTIFICATION_SUMMARY_RESERVE_PX }} className="mb-3 space-y-2">
        <Skeleton className="h-4 w-11/12 rounded" />
        <Skeleton className="h-3 w-1/2 rounded" />
      </div>
      <div aria-hidden data-push-card-reserve="" style={{ height: PUSH_CARD_RESERVE_PX }}
        className="mb-3 rounded-2xl liquid-glass overflow-hidden px-4 py-4 space-y-3">
        <Skeleton className="h-5 w-2/5 rounded" />
        <Skeleton className="h-4 w-11/12 rounded" />
        <Skeleton className="h-11 w-full rounded-full" />
      </div>
      <div aria-hidden data-testid="profile-tab-fallback" data-sms-card-reserve="" style={{ height: SMS_CARD_RESERVE_PX }}
        className="mb-3 rounded-2xl liquid-glass overflow-hidden p-card space-y-3">
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
          <Skeleton className="h-4 w-1/3 rounded" />
        </div>
        <Skeleton className="h-12 w-full rounded-full" />
        <Skeleton className="h-4 w-5/6 rounded" />
        <Skeleton className="h-4 w-2/3 rounded" />
      </div>
      <div aria-hidden data-test-card-reserve="" style={{ height: NOTIFICATION_TEST_CARD_RESERVE_PX }}
        className="mb-3 rounded-2xl liquid-glass overflow-hidden px-4 py-3 flex items-center gap-3">
        <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
        <Skeleton className="h-4 w-1/2 rounded" />
      </div>
      <div aria-hidden data-switches-reserve={open ? "open" : "folded"} style={open ? undefined : { height: NOTIFICATION_SWITCHES_FOLDED_PX }}
        className="rounded-2xl liquid-glass overflow-hidden">
        <div className="flex justify-end gap-4 px-card py-2">
          <Skeleton className="h-3 w-10 rounded" />
          <Skeleton className="h-3 w-12 rounded" />
        </div>
        {Array.from({ length: open ? NOTIFICATION_ROWS : FOLDED_ICON_ROWS }, (_, i) => (
          <div key={i} style={{ height: open ? NOTIFICATION_ROW_PX : 64 }} className="flex items-center gap-3 border-t border-border/40 px-card">
            <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
            <Skeleton className="h-4 w-1/3 rounded" />
            <div className="ml-auto flex gap-4">
              <Skeleton className="h-7 w-12 rounded-full" />
              <Skeleton className="h-7 w-12 rounded-full" />
            </div>
          </div>
        ))}
        {!open && Array.from({ length: FOLDED_GROUPS }, (_, i) => (
          <div key={`g${i}`} className="flex h-[49px] items-center justify-between border-t border-border/40 px-card">
            <Skeleton className="h-4 w-1/4 rounded" />
            <Skeleton className="h-3 w-12 rounded" />
          </div>
        ))}
      </div>
    </>
  );
};

/**
 * Legal (Q2013, skeleton-shape check, 2026-10-17): the real tab is the Terms / Rules / Privacy pill row, then the
 * document 12px below it. The screenful drew no pill row, so the document card sat 56px high at 375, and at 1440
 * its full-width bone stood where the selected Terms pill (one third of the row) is. Same row classes as
 * LegalTab's TabsList and triggers, so each slot is one trigger's box; only the first (Terms, the default) is a
 * filled pill, as on the page. ONE wrapper, like the loaded Tabs
 * root, so the row count the loading-state check measures stays header + one.
 */
const LEGAL_DOCS = 3;
const LegalReserve = () => {
  const { ref, reserve } = useScreenfulBelow();
  return (
    <div ref={ref} style={{ minHeight: reserve }} aria-hidden data-legal-reserve="">
      <div className="flex items-center gap-1 sm:gap-2 px-1 w-full">
        {/* The selected document is the one filled pill; the other two are a label on the page ground. */}
        {Array.from({ length: LEGAL_DOCS }, (_, i) =>
          i === 0 ? (
            <Skeleton key={i} className="h-11 flex-1 min-w-0 rounded-full" />
          ) : (
            <div key={i} className="h-11 flex-1 min-w-0 flex items-center justify-center">
              <Skeleton className="h-3 w-14 rounded" />
            </div>
          ),
        )}
      </div>
      {/* The test id sits on the document bone, not the screenful wrapper: the shape check reads a test id with
          "fallback" in it as a placeholder box, and the wrapper's box starts at the pill row, above the document. */}
      <div data-testid="profile-tab-fallback" className="mt-3 rounded-2xl liquid-glass p-card space-y-3">
        <Skeleton className="h-5 w-32 rounded" />
        <Skeleton className="h-4 w-2/3 rounded" />
        <Skeleton className="h-4 w-1/2 rounded" />
      </div>
    </div>
  );
};

/**
 * Schedule (Q2013): from 1024px the real tab is a calendar column beside an Upcoming jobs column
 * (SCHEDULE_LAYOUT_CLASS, shared with ScheduleTab), not two full-width cards. Below 1024 the same grid stacks, and
 * (V-397) the phone frame is the list first, then the calendar: the list bone carries the same order-first the real
 * list does (ScheduleTab's schedule-list), so the loaded tab never swaps the two. One wrapper, one screenful.
 */
const ScheduleReserve = () => {
  const { ref, reserve } = useScreenfulBelow();
  return (
    <div ref={ref} style={{ minHeight: reserve }} aria-hidden data-schedule-reserve="" className={SCHEDULE_LAYOUT_CLASS}>
      {/* Test id on the calendar bone, not the full-width wrapper (see LegalReserve). */}
      <div data-testid="profile-tab-fallback" className="rounded-2xl liquid-glass p-card space-y-3 min-w-0 min-[1024px]:aspect-square">
        <Skeleton className="h-5 w-32 rounded mx-auto" />
        <Skeleton className="h-4 w-2/3 rounded mx-auto" />
        <Skeleton className="h-4 w-1/2 rounded mx-auto" />
      </div>
      <div data-schedule-reserve-list="" className="min-w-0 space-y-3 order-first min-[1024px]:order-none">
        <Skeleton className="h-6 w-40 rounded" />
        <div className="rounded-2xl liquid-glass p-card space-y-3">
          <Skeleton className="h-4 w-1/3 rounded" />
          <Skeleton className="h-4 w-3/4 rounded" />
        </div>
      </div>
    </div>
  );
};

const ScreenfulReserve = ({ media }: { media: number }) => {
  const { ref, reserve } = useScreenfulBelow();
  return (
    <div
      ref={ref}
      style={{ minHeight: reserve }}
      aria-hidden
      data-testid="profile-tab-fallback"
      className="space-y-section"
    >
      <div className="rounded-2xl liquid-glass p-card space-y-3">
        <Circles n={media} />
        <Skeleton className="h-5 w-32 rounded" />
        <Skeleton className="h-4 w-2/3 rounded" />
        <Skeleton className="h-4 w-1/2 rounded" />
      </div>
      <div className="rounded-2xl liquid-glass p-card space-y-3">
        <Skeleton className="h-4 w-1/3 rounded" />
        <Skeleton className="h-4 w-3/4 rounded" />
        <Skeleton className="h-4 w-1/2 rounded" />
      </div>
    </div>
  );
};

export const ProfileTabFallback = ({ tab, onBack }: ProfileTabFallbackProps) => (
  <ProfileTabBody>
    {/* Saved Helprs holds its search button's 44px open from the first frame, so its title drops under the buttons here
        too, as on the page (header 68px -> 103px, run 52855920559). */}
    <ProfileTabHeader title={profileTabTitle(tab, currentSearch())} onBack={onBack} rightSlot={tab === "saved_helpers" ? <SearchTriggerSlot /> : undefined} />
    <WhoItsFor tab={reserveTabFor(tab)} />
    <TabIntroLine tab={tab} />
    {/* The tab's own opening line ("Everything always shows in your Inbox..."), drawn by the page beside its header. */}
    {tab === "notifications" && (
      <div aria-hidden data-intro-reserve="" className="mb-2 space-y-2" style={{ height: 57 }}>
        <Skeleton className="h-3 w-full rounded" />
        <Skeleton className="h-3 w-11/12 rounded" />
        <Skeleton className="h-3 w-2/3 rounded" />
      </div>
    )}
    <ProfileTabBodyReserve tab={tab} />
  </ProfileTabBody>
);

export default ProfileTabFallback;
