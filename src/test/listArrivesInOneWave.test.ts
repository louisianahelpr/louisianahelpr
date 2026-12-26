/*
 * GUARD (Q169, owner 2026-09-23): pages must not "jump" while they load —
 * "the public browse-jobs page loads, jumps, more cards appear, it loads
 * again, and more jobs load; they don't all load together."
 *
 * Measured on a production build against prod (scripts/audit/measure-page-
 * settle.mjs, 375, Fast 3G + 4x CPU): three separate causes, each fixed at a
 * shared layer and each pinned here.
 *
 *   1. JobCard (the one card every job feed renders) faded in on its own
 *      index x 70ms delay, so a list that arrived in ONE commit still reached
 *      the eye card by card. The class of defect is any list item animating
 *      in on an index-derived delay, so that is what is scanned for, app-wide.
 *   2. /browse painted its list, then re-sorted it ~400ms later when poster
 *      tiers arrived. useArrivalGate holds a page's skeleton until the primary
 *      query is in AND the secondary ones have settled (bounded by a cap).
 *   3. DashboardGuest must render its skeleton off that gate, not off the
 *      list query's own isLoading.
 *
 * The runtime half of this guard is e2e/happy-path/page-settle.spec.ts (CLS
 * and content waves per route, on the preview build).
 */
// @mutate src/components/dashboard/JobCard.tsx | : "group relative h-full cursor-pointer | : "motion-safe:animate-fade-in group relative h-full cursor-pointer
// @mutate src/hooks/useArrivalGate.ts | const ready = latched \|\| (primaryReady && (secondaryReady \|\| capped)); | const ready = latched \|\| primaryReady;
// @mutate src/pages/home/DashboardGuest.tsx | ) : !feedReady ? ( | ) : false ? (
// The guest feed waits for its enrichment only up to the default cap (moved here 2026-11-04 from the retired mocked
// e2e/happy-path/guest-feed-progressive.spec.ts, Q1035): a longer cap on DashboardGuest goes red here.
// @mutate src/pages/home/DashboardGuest.tsx | useArrivalGate(phase === "ready" \|\| phase === "error", enrichmentSettled) | useArrivalGate(phase === "ready" \|\| phase === "error", enrichmentSettled, 60_000)
// @mutate src/pages/post-job/EntryChoice.tsx | recentPosted !== null && form.openJobCount !== null | true
// @mutate src/pages/post-job/EntryChoice.tsx | form.openJobCount !== null && savedHelpersSettled && giftCardsSettled, | form.openJobCount !== null && giftCardsSettled,
// @mutate src/pages/post-job/EntryChoice.tsx | savedHelpersSettled && giftCardsSettled, | savedHelpersSettled,
// @mutate src/pages/post-job/EntryChoice.tsx | form.draftLoaded && draftCheckoutSettled && recentPosted | recentPosted
// @mutate src/pages/post-job/EntryChoice.tsx | savedHelpersSettled && giftCardsSettled,\n    true,\n | true,\n    savedHelpersSettled && giftCardsSettled,\n
// @mutate src/pages/post-job/useDraftCheckoutState.ts | return { state, settled: !hasDraft \|\| answered, job }; | return { state, settled: true, job };
// @mutate src/hooks/useDraftJob.ts |       setDraftLoaded(true);\n    });\n |     });\n
// @mutate src/components/NotificationPreferences.tsx |   if (!loaded) return <ProfileTabBodyReserve tab="notifications" />;\n |
// @mutate src/components/profile/EarningsTab.tsx | {view === "earned" && !pageReady && <EarningsPageSkeleton | {view === "earned" && loading && <EarningsPageSkeleton
// @mutate src/components/profile/EarningsTab.tsx | useArrivalGate(!loading, streakState.settled && !ledgerPending && salesSettled) | useArrivalGate(!loading, true)
// @mutate src/components/profile/EarningsTab.tsx | streakState.settled && !ledgerPending && salesSettled) | streakState.settled && salesSettled)
// @mutate src/components/profile/ReviewsTab.tsx | {!loading && reviewCount > 0 && avgRating != null && ( | {reviewCount > 0 && avgRating != null && (
// @mutate src/pages/home/Dashboard.tsx |         titleCard={embeddedTitle}\n        // Phone: the loaded page's title card |         titleCard={undefined}\n        // Phone: the loaded page's title card
// @mutate src/components/ui/skeletons/JobCardSkeleton.tsx | invisible font-sans leading-none tabular-nums text-ds-16 | invisible h-9 w-16
// @mutate src/pages/home/DashboardGuest.tsx | const FEED_GRID_CLASS = GUEST_FEED_GRID_CLASS; | const FEED_GRID_CLASS = "grid grid-cols-1 gap-3";
// @mutate src/pages/home/DashboardGuest.tsx |   const footerNow = feedSettled && (!endExpected \|\| endDrawn); |   const footerNow = true;
// @mutate src/components/marketing/PublicLayout.tsx | {footer && <Footer landing={landing} />} | <Footer landing={landing} />
// @mutate src/components/profile/SecurityTab.tsx | useArrivalGate(!sessionsLoading, !factorLoading) | useArrivalGate(true, true)
// @mutate src/components/SaveHelperButton.tsx | variant === "icon" ? "h-10 w-10 shrink-0 " : "" | ""
// @mutate src/components/GuestBrowseSkeleton.tsx | 0.25rem) + var(--public-nav-h))" }} /> | 1.5rem) + 3rem)" }} />
// @mutate src/components/dashboard/VirtualizedJobList.tsx | initialRect: { width: 0, height: typeof window === "undefined" ? 800 : window.innerHeight }, |
// @mutate src/lib/simpleMode.ts | let profileSeniorMode = cachedProfileFlag(); | let profileSeniorMode = false;
// @mutate src/pages/profile/Profile.tsx | useArrivalGate(!loading, declutterSwitch.settled && shopsSwitch.settled && rentalsSwitch.settled && lateReadsSettled && payoutRow !== "pending") | useArrivalGate(!loading, true)
// @mutate src/pages/profile/Profile.tsx | const showSkeleton = tab === "landing" ? !landingReady : loading; | const showSkeleton = loading;
// @mutate src/pages/profile/Profile.tsx |   if (showSkeleton) { |   if (loading) {
// @mutate src/pages/profile/ProfileLoadingShell.tsx | <div aria-busy="true" className="container mx-auto | <div className="container mx-auto
// @mutate src/components/declutter/DeclutterHomeView.tsx | useArrivalGate(true, wanted.settled && haulAway.settled && movingOut.settled && todoSettled && questions.settled) | useArrivalGate(true, true)
// @mutate src/components/declutter/DeclutterHomeView.tsx |   if (!tabsReady) return <DeclutterHomeSkeleton tab={view} />; |   ;
// @mutate src/components/declutter/DeclutterBrowseView.tsx |   } else if (listLoading) { |   } else if (false) {
// @mutate src/components/declutter/DeclutterBrowseView.tsx |  \|\| origin.status === "pending" \|\| (needWays | \|\| (needWays
// @mutate src/components/declutter/DeclutterBrowseView.tsx |  \|\| (needWays && itemWays.isLoading); // DEC-016 | ; // DEC-016
// @mutate src/components/declutter/DeclutterBrowseView.tsx | drops.isLoading \|\| watching.isLoading \|\| origin | drops.isLoading \|\| origin
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { useArrivalGate, ARRIVAL_CAP_MS } from "@/hooks/useArrivalGate";
import { readdirSync } from "./helpers/trackedFiles";

const SRC = resolve(__dirname, "..");
const read = (rel: string) => blankComments(readFileSync(join(SRC, rel), "utf8"));

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "test" || name === "__tests__") continue;
      walk(p, out);
    } else if (/\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name)) {
      out.push(p);
    }
  }
  return out;
}

/**
 * An animation or transition delay computed from a list index: the staggered
 * entry that makes a list arrive one item at a time.
 */
const INDEX_DELAY = [
  /(animationDelay|transitionDelay)\s*:[^,}\n]*\b(i|idx|index)\b\s*\*/,
  /\bdelay\s*:\s*\(?\s*(i|idx|index)\b[^,}\n]*\*/,
  /\$\{[^}\n]*\b(i|idx|index)\s*\*[^}\n]*\}m?s\b/,
];

/**
 * Staggers that are NOT data arriving: exact, and two-way (each entry must
 * still match, or it is stale and must be removed).
 *   - HowItWorksSection: the landing page's three marketing steps, revealed on
 *     scroll. Static copy, never loaded data.
 *   - PayoutCelebration: confetti particles after a payout.
 */
// @two-way src/test/listArrivesInOneWave.test.ts:ALLOWED must equal the files that still stagger
const ALLOWED = ["components/landing/HowItWorksSection.tsx", "components/wallet/PayoutCelebration.tsx"];

describe("lists arrive in one wave (Q169)", () => {
  it("no component staggers items in on an index-derived delay", () => {
    const files = walk(SRC);
    expect(files.length).toBeGreaterThan(400);
    const hits = files
      .filter((f) => INDEX_DELAY.some((re) => re.test(blankComments(readFileSync(f, "utf8")))))
      .map((f) => relative(SRC, f))
      .sort();
    expect(hits, "a new stagger, or a stale entry: ALLOWED must equal the files that still stagger").toEqual([...ALLOWED].sort());
  });

  it("JobCard has no entry animation of its own", () => {
    const card = read("components/dashboard/JobCard.tsx");
    expect(card).toMatch(/group relative h-full cursor-pointer/);
    expect(card).not.toMatch(/animate-fade-in|animate-in\b|animationDelay/);
  });

  it("the guest browse feed renders its skeleton off the arrival gate", () => {
    const page = read("pages/home/DashboardGuest.tsx");
    // Q332: the primary signal is feedPhase (a paused query is not "loaded").
    expect(page).toMatch(/const arrived = useArrivalGate\(phase === "ready" \|\| phase === "error", enrichmentSettled\)/);
    // JOB-013: and not while a filter is still reading pages.
    expect(page).toMatch(/const feedReady = arrived && !stillLooking;/);
    expect(page).toMatch(/\) : !feedReady \? \(/);
    expect(page).not.toMatch(/\{isLoading \? \(/);
  });
});

describe("each measured page waits in ONE placeholder and lands once (Q169)", () => {
  it("post-job's entry column holds until its two data rows settle", () => {
    const src = read("pages/post-job/EntryChoice.tsx");
    expect(src).toMatch(/recentPosted !== null && form\.openJobCount !== null/);
    // The question paints with the screen (owner 2026-10-21 step 0); only the cards wait.
    expect(src).toMatch(/if \(!entryReady\) \{[\s\S]{0,500}\{startHeader\}\s*<EntryChoiceSkeleton draftCard=\{draftCard\} links=\{count - \(draftCard \? 1 : 0\)\} grid=\{groupGrid\} \/>/);
    // Owner, 2026-10-01: the saved-helprs card renders for everyone, so it is
    // one of the four always-drawn cards and never hides itself. Owner,
    // 2026-10-03 (Q722, data-aware): the draft and repost cards are drawn only
    // once their read says they will show.
    // JA-41 (owner pick, 2026-11-01): the static group grid draws for real; the always-drawn rows are three links.
    expect(src).toMatch(/export const ENTRY_BASE_CARD_COUNT = 3;/);
    expect(src).toMatch(/const draftCard = form\.draftLoaded && draftCheckoutSettled && form\.hasDraft && draftCheckout !== "paid";/);
    expect(src).toMatch(/repostCard: postedBefore === true,/);
    expect(read("pages/post-job/OfferToSavedHelpr.tsx")).not.toMatch(/length === 0\) return null/);
  });

  it("post-job's entry column also waits for the saved-helprs row (Q1654 P1)", () => {
    const src = read("pages/post-job/EntryChoice.tsx");
    // The card reads the same hook, so the gate and the card see one query.
    expect(src).toMatch(/const savedHelpers = useSavedHelpersLite\(\);/);
    expect(src).toMatch(/form\.openJobCount !== null && savedHelpersSettled && giftCardsSettled,/);
    expect(read("pages/post-job/OfferToSavedHelpr.tsx")).toMatch(/= useSavedHelpersLite\(\);/);
  });

  it("post-job's entry HOLDS UNTIL DATA: drafts, recent jobs, count and saved helprs are all primary (owner, 2026-09-30)", () => {
    const src = read("pages/post-job/EntryChoice.tsx");
    // All five reads in the PRIMARY slot, secondary `true`: the cap bounds only
    // secondary data, so nothing paints before every card's data is in.
    expect(src).toContain(
      "useArrivalGate(\n    form.draftLoaded && draftCheckoutSettled && recentPosted !== null && form.openJobCount !== null && savedHelpersSettled && giftCardsSettled,\n    true,\n  )",
    );
    // The gift card banner (top of the column, owner 2026-10-01) is data too.
    expect(src).toContain("const giftCardsSettled = giftCards.settled;");
    expect(src).toContain("useDraftCheckout(form.hasDraft)");
    // The draft is read in an effect; the flag says it has been.
    expect(read("hooks/useDraftJob.ts")).toMatch(/if \(found\) \{\s*setDraftLoaded\(true\);[\s\S]*readDraftFromAccount[\s\S]*setDraftLoaded\(true\);\n {4}\}\);/);
    const hook = read("pages/post-job/useDraftCheckoutState.ts");
    expect(hook).toContain("return { state, settled: !hasDraft || answered, job };");
    expect(hook).toMatch(/useState\(\(\) => !safeStorage\.getItem\(DRAFT_CHECKOUT_JOB_KEY\)\)/);
    expect(hook.match(/setAnswered\(true\);/g)?.length).toBe(3);
  });

  it("profile tabs wait in the tab's own chunk placeholder, not a second skeleton", () => {
    for (const f of [
      "components/NotificationPreferences.tsx",
      "components/ReferralSection.tsx",
      "components/profile/SavedHelpersTab.tsx",
      "components/profile/ScheduleTab.tsx",
    ]) {
      expect(read(f), f).toMatch(/<ProfileTabBodyReserve (tab="[a-z_]+" )?\/>/);
    }
    expect(read("components/NotificationPreferences.tsx")).toMatch(/if \(!loaded\) return <ProfileTabBodyReserve tab="notifications" \/>;/);
  });

  it("the profile landing waits for EVERY hidden switch its rows read (Q?profile-declutter-shift)", () => {
    // The landing's rows, found by following ProfileLanding.tsx's own relative
    // imports (never a hand list): a row that shows only while a switch is on
    // and paints after the answer pushes everything under it down. Measured on
    // prod at 375: the Declutter row moved Settings 90px, CLS 0.0599.
    const landingFiles = new Set<string>();
    const visit = (rel: string) => {
      if (landingFiles.has(rel)) return;
      landingFiles.add(rel);
      const src = read(rel);
      const dir = rel.replace(/\/[^/]+$/, "");
      // Relative imports, plus the absolute ones a landing row reads its switches through
      // (board 18's YourActivity reads useSectionTabs from @/components/mobileNav).
      for (const m of src.matchAll(/from\s+"(\.{1,2}\/[^"]+|@\/components\/(?:profile|mobileNav\/useSectionTabs)[^"]*)"/g)) {
        const base = m[1].startsWith("@/") ? m[1].slice(2) : join(dir, m[1]);
        const hit = [`${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`].find((p) => {
          try { return statSync(join(SRC, p)).isFile(); } catch { return false; }
        });
        if (hit) visit(hit);
      }
    };
    visit("components/profile/ProfileLanding.tsx");
    expect(landingFiles.size).toBeGreaterThan(4);
    const keys = new Set<string>();
    for (const f of landingFiles) {
      for (const m of read(f).matchAll(/\buseFeature(?:Status)?\s*\(\s*"([a-z0-9_]+)"\s*\)/g)) keys.add(m[1]);
    }
    // declutter, shops, rentals (YourActivity via useSectionTabs; board 18, 2026-10-20).
    expect(keys.size).toBeGreaterThan(0);

    const profile = read("pages/profile/Profile.tsx");
    const gate = /const landingReady = useArrivalGate\(!loading, ([^;]+)\);/.exec(profile);
    expect(gate, "Profile.tsx gates its landing with useArrivalGate(!loading, <switch answers>)").not.toBeNull();
    for (const k of keys) {
      const v = new RegExp(`const (\\w+) = useFeatureStatus\\("${k}"\\);`).exec(profile);
      expect(v, `Profile.tsx reads useFeatureStatus("${k}"), the switch a landing row shows on`).not.toBeNull();
      expect(gate![1], `the landing gate waits for the "${k}" answer`).toContain(`${v![1]}.settled`);
    }
    expect(profile).toContain(`const showSkeleton = tab === "landing" ? !landingReady : loading;`);
    expect(profile).toMatch(/\n {2}if \(showSkeleton\) \{\s*return <ProfileLoadingShell /);
    // That longer loading frame is the same busy skeleton ProfileRouteSkeleton
    // draws, not a first wave of the page.
    expect(read("pages/profile/ProfileLoadingShell.tsx")).toContain(`<div aria-busy="true" className="container mx-auto px-5 lg:px-6 xl:px-6 pb-4 flex-1 min-h-0 overflow-y-auto">`);
  });

  it("/declutter's tab row waits for its switch, and Browse paints its filters and cards together (Q?declutter-settle)", () => {
    const src = read("components/declutter/DeclutterHomeView.tsx");
    // Every switch the page reads shapes its tab row: each is read WITH its
    // answer state and held behind the arrival gate.
    const keys = [...src.matchAll(/\buseFeature(?:Status)?\s*\(\s*"([a-z0-9_]+)"\s*\)/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(0);
    expect(src).not.toMatch(/\buseFeature\s*\(/);
    const gate = /const tabsReady = useArrivalGate\(true, ([^;]+)\);/.exec(src);
    expect(gate, "DeclutterHome gates its tab row with useArrivalGate").not.toBeNull();
    for (const k of keys) {
      const v = new RegExp(`const (\\w+) = useFeatureStatus\\("${k}"\\);`).exec(src);
      expect(v, `DeclutterHome reads useFeatureStatus("${k}")`).not.toBeNull();
      expect(gate![1]).toContain(`${v![1]}.settled`);
    }
    // DEC-039: the skeleton is the bones of the tab the link opens (tab={view}).
    expect(src).toMatch(/\n {2}if \(!tabsReady\) return <DeclutterHomeSkeleton tab=\{view\} \/>;/);
    // Browse (its own file since it lays out like Jobs' Browse, owner 2026-10-28): one gate for where-you-are AND
    // the items; no half-painted list. The cards' hearts (the watchlist read, 2026-10-19) join the same gate.
    const browse = read("components/declutter/DeclutterBrowseView.tsx");
    expect(browse).toMatch(/const listLoading = \(\(items\.isLoading \|\| fullListWaiting\) && \(!preview \|\| others\.length === 0\)\) \|\| photos\.isLoading \|\| drops\.isLoading \|\| watching\.isLoading \|\| origin\.status === "pending" \|\| \(needWays && itemWays\.isLoading\);/);
    expect(browse).toMatch(/\n {2}\} else if \(listLoading\) \{\n[^\n]*\n {4}body = <DeclutterBrowseBones map=\{desktop && mapVisible\} full=\{desktop && !mapVisible\} \/>;/);
    expect(browse).not.toContain("Loading items…");
  });

  it("the security tab waits for its sessions AND two-step reads, then lands once", () => {
    const src = read("components/profile/SecurityTab.tsx");
    expect(src).toMatch(/const securityReady = useArrivalGate\(!sessionsLoading, !factorLoading\);/);
    expect(src).toMatch(/\{!securityReady \? \(\s*<ProfileTabBodyReserve tab="security" \/>/);
  });

  it("the virtualized feed renders rows on its FIRST pass (no empty panel between skeleton and cards)", () => {
    expect(read("components/dashboard/VirtualizedJobList.tsx")).toMatch(/initialRect: \{ width: 0, height: typeof window === "undefined" \? 800 : window\.innerHeight \}/);
  });

  it("the save-Helpr icon button is the same box while its status loads", () => {
    expect(read("components/SaveHelperButton.tsx")).toMatch(/variant === "icon" \? "h-10 w-10 shrink-0 " : ""/);
  });

  it("the earnings page and the reviews hero wait for everything above the fold", () => {
    expect(read("components/profile/EarningsTab.tsx")).toMatch(/\{view === "earned" && !pageReady && <EarningsPageSkeleton withHeader=\{false\} \/>\}/);
    // The page's OWN data only (owner, 2026-10-04: "Don't wait for Stripe"):
    // the earnings rows, then (capped) the streak badge and the transfer
    // ledger, whose rows sit inside the payouts list's job cards (Q1177).
    // Stripe-backed parts hold their own slots with their own bones
    // (EarningsTab.figures.test.tsx pins those).
    expect(read("components/profile/EarningsTab.tsx")).toContain("useArrivalGate(!loading, streakState.settled && !ledgerPending && salesSettled)");
    expect(read("components/profile/ReviewsTab.tsx")).toMatch(/\{!loading && reviewCount > 0 && avgRating != null && \(/);
  });

  it("the Browse feed loads in the loaded page's frame (one title card, both frames)", () => {
    const src = read("pages/home/Dashboard.tsx");
    // 2026-10-19: Jobs > Browse embeds this page under the section's own header (embeddedTitle), the SAME title
    // card in the loading and the loaded frame; the standalone (non-embedded) frames left with Q2205.
    expect(src.match(/titleCard=\{embeddedTitle\}/g)?.length).toBe(2);
    // The loading frame's body lives in DashboardLoadingBody.tsx since 11-15 (componentSizeRatchet).
    expect(src).toContain("<DashboardLoadingBody isWebDesktop={isWebDesktop} mapVisible={mapVisible} />");
    expect(read("pages/home/DashboardLoadingBody.tsx")).toMatch(/data-testid="dashboard-desktop-loading"/);
  });

  it("the job card skeleton reserves the price chip's own box, not a fixed 36px bone", () => {
    const src = read("components/ui/skeletons/JobCardSkeleton.tsx");
    expect(src).toMatch(/invisible font-sans leading-none tabular-nums text-ds-16/);
    expect(src).not.toMatch(/h-9 w-16 shrink-0/);
  });

  it("/browse's chunk skeleton lays its bones on the page's own grid, under the page's own header", () => {
    const skel = read("components/GuestBrowseSkeleton.tsx");
    // Owner 12-21 (quiet list): "Jobs" with no back arrow on either, so no box is held for one.
    expect(skel).toMatch(/<PageHeader title=\{t\("nav\.jobs"\)\} hideBack width="public"/);
    expect(read("pages/home/DashboardGuest.tsx")).toContain('title={countLabel ? `${tr("nav.jobs")} (${countLabel})` : tr("nav.jobs")}');
    expect(read("pages/home/DashboardGuest.tsx")).toMatch(/<PublicHeaderPage\s[\s\S]{0,200}?\bhideBack\b/);
    expect(skel).toMatch(/\$\{GUEST_FEED_GRID_CLASS\} \$\{GUEST_FEED_RESERVE_CLASS\}/);
    expect(read("pages/home/DashboardGuest.tsx")).toMatch(/const FEED_GRID_CLASS = GUEST_FEED_GRID_CLASS;/);
  });

  it("/browse holds its footer until the feed settles, so a short list or the empty state never pulls it up", () => {
    // 2026-10-01: one live job at 375 drew 439px of feed; the Footer jumped
    // from below the fold to y=499 (CLS 0.2399, page-settle /browse). That was
    // first fixed with a screen-tall reserve on every grid, which left the
    // blank band the owner reported (Q1312, 2026-10-05). Now the Footer is not
    // rendered until the feed has settled (a new node is not a layout shift),
    // so only the LOADING grid keeps the reserve and the settled ones do not.
    const dg = read("pages/home/DashboardGuest.tsx");
    // First launch 12-03: and, once the list is in, until its lazy end (end card + "How it works") is drawn.
    // Review 12-03: latched once shown (footerShown), so a later filter change does not take it away.
    expect(dg).toMatch(/<PublicHeaderPage\s(?:(?!<\/PublicHeaderPage>)[\s\S])*?footer=\{footerNow \|\| footerShown\}/);
    expect(dg).toContain("const footerNow = feedSettled && (!endExpected || endDrawn);");
    expect(dg).toMatch(/const feedSettled = feedReady \|\| phase === "offline-empty";/);
    const grids = dg.match(/className=\{(?:`\$\{FEED_GRID_CLASS\}[^`]*`|FEED_GRID_CLASS)\}/g) ?? [];
    expect(grids.length).toBeGreaterThanOrEqual(2);
    expect(grids.filter((g) => g.includes("${GUEST_FEED_RESERVE_CLASS}"))).toHaveLength(1);
    expect(read("components/marketing/PublicLayout.tsx")).toMatch(/\{footer && <Footer landing=\{landing\} \/>\}/);
    expect(read("components/marketing/PublicHeaderPage.tsx")).toMatch(/<PublicLayout footer=\{footer\}[ >]/);
  });

  it("/browse's chunk skeleton restates the public shell's geometry VERBATIM (nav spacer, nav box, body gutter)", () => {
    // Q176 changed the spacer the same day this skeleton was written, and the
    // title moved 12px under the bones. These strings are compared, not
    // remembered, so the next change to the shell fails here.
    const skel = read("components/GuestBrowseSkeleton.tsx");
    const spacer = /style=\{\{ height: "(calc\([^"]+\))" \}\}/.exec(read("components/marketing/PublicLayout.tsx"))?.[1];
    expect(spacer).toBeTruthy();
    expect(skel).toContain(`height: "${spacer}"`);
    const navBox = /h-\[var\(--[a-z-]+\)\]/.exec(read("components/Navbar.tsx"))?.[0];
    expect(navBox).toBeTruthy();
    expect(skel).toContain(navBox!);
    const gutter = /className=\{`(px-5 [^$`]+) \$\{bottomPaddingClassName\}`\}/.exec(read("components/marketing/PublicHeaderPage.tsx"))?.[1];
    expect(gutter).toBeTruthy();
    expect(skel).toContain(`className="${gutter} pb-16"`);
  });
});

describe("Senior mode from the ACCOUNT is on at first paint (Q169)", () => {
  afterEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("senior-mode");
    vi.resetModules();
  });

  it("a signed-in device that last saw the flag paints large from the start", async () => {
    localStorage.setItem("sb-test-auth-token", '{"refresh_token":"r"}');
    localStorage.setItem("helpr_profile_senior_mode", "1");
    vi.resetModules();
    const m = await import("@/lib/simpleMode");
    m.initSimpleMode();
    expect(document.documentElement.classList.contains("senior-mode")).toBe(true);
    // Profile not loaded yet: the cached flag must survive the sync.
    m.syncSeniorMode({ profileSenior: null, osLargeText: false });
    expect(document.documentElement.classList.contains("senior-mode")).toBe(true);
    // The live profile corrects it.
    m.syncSeniorMode({ profileSenior: false, osLargeText: false });
    expect(document.documentElement.classList.contains("senior-mode")).toBe(false);
  });

  it("a signed-out visitor never inherits the cached flag", async () => {
    localStorage.setItem("helpr_profile_senior_mode", "1");
    vi.resetModules();
    const m = await import("@/lib/simpleMode");
    m.initSimpleMode();
    expect(document.documentElement.classList.contains("senior-mode")).toBe(false);
  });
});

describe("useArrivalGate", () => {
  afterEach(() => vi.useRealTimers());

  it("waits for the primary data", () => {
    const { result } = renderHook(() => useArrivalGate(false, true));
    expect(result.current).toBe(false);
  });

  it("holds while the secondary data is pending, then opens at the cap", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useArrivalGate(true, false));
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(ARRIVAL_CAP_MS - 1); });
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current).toBe(true);
  });

  it("opens at once when both are in", () => {
    const { result } = renderHook(() => useArrivalGate(true, true));
    expect(result.current).toBe(true);
  });

  it("latches: a later refetch never brings the skeleton back", () => {
    const { result, rerender } = renderHook(({ p, s }) => useArrivalGate(p, s), { initialProps: { p: true, s: true } });
    expect(result.current).toBe(true);
    rerender({ p: false, s: false });
    expect(result.current).toBe(true);
  });

  it("the cap is short enough that a hung call cannot strand the page", () => {
    expect(ARRIVAL_CAP_MS).toBeGreaterThan(0);
    expect(ARRIVAL_CAP_MS).toBeLessThanOrEqual(2000);
  });
});
