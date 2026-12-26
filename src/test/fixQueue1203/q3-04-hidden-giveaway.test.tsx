/**
 * Fix queue 12-03, Q3-04 (second pass): V-007 (your hidden public profile was still called "Public profile" and
 * offered "Share my profile", under a crossed-out-eye icon) and V-052 (the signed-out landing never named the 25 Days
 * giveaway). One test per finding, named with its id.
 *
 * @mutate src/components/profile/profileLanding/YouCard.tsx |           {pageHidden ? t("yp.you.yourProfile") : t("yp.you.publicProfile")} |           {t("yp.you.publicProfile")}
 * @mutate src/pages/user/BookMeShareButton.tsx |       {userId && !pageHidden && <BookMeShareButton displayName={displayName} />} |       {userId && <BookMeShareButton displayName={displayName} />}
 * @mutate src/components/profile/useMyPageHidden.ts |   return !!handle && data === null; |   return false;
 * @mutate src/components/profile/YourPageLink.tsx |         icon={Info} |         icon={EyeOff}
 * @mutate src/components/giftGuidesPromoGate.ts |   return today >= GIVEAWAY_FIRST_DAY && !giveawayOver(now.getTime()) && !giveawayPromoClosedBefore(); |   return false;
 * @mutate src/pages/info/Index.tsx |       {giveawayShows && ( |       {false && (
 * @mutate src/components/profile/profileLanding/useProfileLandingDerived.tsx |         ...(profile?.user_id && !pageHidden |         ...(profile?.user_id
 * @mutate src/pages/profile/ProfileTabPanels.tsx |             pageHidden={pageHidden}\n |             \n
 * @mutate src/pages/user/UserProfile.tsx |   const ownTitle = pageHidden ? t("yp.you.yourProfile") : wordInLang("up.own", OWN_PROFILE_TITLE); |   const ownTitle = pageHidden ? "Your profile" : wordInLang("up.own", OWN_PROFILE_TITLE);
 * @mutate src/pages/user/UserProfile.tsx |       ? `${ownTitle} — Helpr` |       ? `${OWN_PROFILE_TITLE} — Helpr`
 * @mutate src/pages/home/useHiddenPageUpTop.ts |   if (settled && upTop === null) setUpTop(hidden); |   if (settled && upTop === null) setUpTop(false);
 * @mutate src/pages/home/HomeDashboard.tsx | name={first ?? null} className="xl:hidden" line /> | name={first ?? null} className="hidden" line />
 * @mutate src/components/giftGuidesPromoGate.ts |   return !native && todayIso(now) >= GIVEAWAY_FIRST_DAY && !giveawayOver(now.getTime()); |   return false;
 * @mutate src/components/Navbar.tsx |             {giveawayLinkShows(isNativePlatform) && ( |             {false && (
 * @mutate src/components/GiftGuidesPromo.tsx |         {giveawayLink && !giveaway && ( |         {false && (
 * @mutate src/pages/home/HomeDashboard.tsx | <GiftGuidesPromo where="home" giveawayLink={!giveawayShows && giveawayLinkShows(isNativePlatform)} /> | <GiftGuidesPromo where="home" />
 * @mutate src/components/profile/ProfileLinkRow.tsx |               {!pageHidden && ( |               {true && (
 * @mutate src/components/profile/SettingsTab.tsx | changedOnce={!!profile.handle_changed_at} pageHidden={pageHidden} /> | changedOnce={!!profile.handle_changed_at} />
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments } from "../helpers/blankNonCode";

const page = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null, isAdmin: false }) }));
vi.mock("@/lib/profileLink/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/profileLink/api")>();
  return { ...real, fetchPublicProfile: vi.fn(async () => page.answer), ensureMyHandle: vi.fn(async () => ({ handle: "eli-b" })) };
});

const { YouCard } = await import("@/components/profile/profileLanding/YouCard");
const { OwnProfileActions } = await import("@/pages/user/BookMeShareButton");
const { useMyPageHidden } = await import("@/components/profile/useMyPageHidden");
const { giveawayLandingShows, GIVEAWAY_PROMO_KEY } = await import("@/components/giftGuidesPromoGate");
const { default: GiftGuidesPromo } = await import("@/components/GiftGuidesPromo");
const { useProfileLandingDerived } = await import("@/components/profile/profileLanding/useProfileLandingDerived");
const { useHiddenPageUpTop } = await import("@/pages/home/useHiddenPageUpTop");
const { giveawayLinkShows } = await import("@/components/giftGuidesPromoGate");
const { ProfileLinkRow } = await import("@/components/profile/ProfileLinkRow");
type Profile = import("@/components/profile/profileLanding/types").Profile;

const code = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));

afterEach(() => {
  cleanup();
  localStorage.clear();
  page.answer = null;
});

describe("Q3-04 hidden profile (V-007)", () => {
  it("V-007: a hidden page is never called 'Public profile' or offered to share, and the notice has no crossed-out eye", async () => {
    const profile = { handle: "eli-b", avatar_url: "x", bio: "Hi" } as unknown as Profile;
    const card = (pageHidden: boolean) =>
      render(<MemoryRouter><YouCard profile={profile} userId="u1" displayName="Eli B." avgRating={null} reviewCount={0} pageHidden={pageHidden} /></MemoryRouter>);
    expect(card(false).getByTestId("you-card").textContent).toContain("Public profile");
    cleanup();
    const hiddenCard = card(true).getByTestId("you-card");
    expect(hiddenCard.textContent).not.toContain("Public profile");
    expect(hiddenCard.textContent).toContain("Your profile");
    cleanup();

    render(<MemoryRouter><OwnProfileActions userId="u1" displayName="Eli B." /></MemoryRouter>);
    expect(screen.queryByTestId("own-profile-book-me")).not.toBeNull();
    cleanup();
    render(<MemoryRouter><OwnProfileActions userId="u1" displayName="Eli B." pageHidden /></MemoryRouter>);
    expect(screen.queryByTestId("own-profile-book-me")).toBeNull();

    // The hook reads the same "does my page open?" answer as the notice: null = hidden; a page = shown; no handle = not hidden.
    const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
    page.answer = null;
    const hidden = renderHook(() => useMyPageHidden("eli-b"), { wrapper: wrap });
    await waitFor(() => expect(hidden.result.current).toBe(true));
    page.answer = { handle: "eli-b", name: "Eli B." };
    const shown = renderHook(() => useMyPageHidden("eli-b"), { wrapper: wrap });
    await new Promise((r) => setTimeout(r, 20));
    expect(shown.result.current).toBe(false);
    expect(renderHook(() => useMyPageHidden(null), { wrapper: wrap }).result.current).toBe(false);

    // Wired on the You page and on your own /user page (title, aria-label, Share).
    expect(code("src/components/profile/ProfileLanding.tsx")).toMatch(/const pageHidden = useMyPageHidden\(profile\?\.handle\);[\s\S]*<YouCard[\s\S]*pageHidden=\{pageHidden\}/);
    const own = code("src/pages/user/UserProfile.tsx");
    expect(own).toContain("const pageHidden = useMyPageHidden(isOwnProfile ? myProfile?.handle : null);");
    // The title in the member's language ("Su perfil"), and the browser tab says the same thing, not "Public profile".
    expect(own).toContain('const ownTitle = pageHidden ? t("yp.you.yourProfile") : wordInLang("up.own", OWN_PROFILE_TITLE);');
    expect(own).toContain('const headerTitle = isOwnProfile ? ownTitle : wordInLang("up.title", "Profile");');
    expect(own).toContain("? `${ownTitle} — Helpr`");
    expect(own).not.toContain("${OWN_PROFILE_TITLE} — Helpr");
    expect(own).toContain("<OwnProfileActions userId={userId} displayName={displayName} pageHidden={pageHidden} />");
    const notice = code("src/components/profile/YourPageLink.tsx");
    expect(notice).toContain("icon={Info}");
    expect(notice).not.toMatch(/EyeOff/);
  });

  it("V-007: Settings leaves out 'Book me on Helpr' while the page is hidden", () => {
    const profile = { user_id: "u1", handle: "eli-b" } as unknown as Profile;
    const keys = (pageHidden: boolean) =>
      renderHook(() => useProfileLandingDerived({ profile, pageHidden })).result.current.menuGroups.flatMap((g) => g.items.map((i) => i.key));
    expect(keys(false)).toContain("book-me");
    expect(keys(false).length).toBeGreaterThan(8);
    expect(keys(true)).not.toContain("book-me");
    expect(keys(true)).toContain("referral");
    // Wired: the Settings tab gets the same "does my page open?" answer (only asked while Settings is open).
    const panels = code("src/pages/profile/ProfileTabPanels.tsx");
    expect(panels).toContain('const pageHidden = useMyPageHidden(tab === "settings" ? profile?.handle : null);');
    const settings = panels.indexOf("<SettingsTab");
    expect(settings).toBeGreaterThan(0);
    expect(panels.slice(settings, panels.indexOf("/>", settings))).toContain("pageHidden={pageHidden}");
    expect(code("src/components/profile/SettingsTab.tsx")).toContain("useProfileLandingDerived({ profile, pageHidden })");
  });

  it("V-007: Settings' profile link row leaves out 'Share my profile' while the page is hidden (Change link stays)", async () => {
    const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
    const open = async (pageHidden?: boolean) => {
      const r = render(<ProfileLinkRow name="Eli" pageHidden={pageHidden} />, { wrapper: wrap });
      await act(async () => { r.container.querySelector<HTMLButtonElement>("[data-settings-row='profile-link'] button")?.click(); });
      await waitFor(() => expect(r.container.querySelector("[data-change-link]")).not.toBeNull());
      return r.container;
    };
    expect((await open()).querySelector("[data-share-my-profile]")).not.toBeNull();
    cleanup();
    const hidden = await open(true);
    expect(hidden.querySelector("[data-share-my-profile]")).toBeNull();
    expect(hidden.querySelector("[data-change-link]")).not.toBeNull();
    // Wired: SettingsTab hands the row the same "does my page open?" answer.
    expect(code("src/components/profile/SettingsTab.tsx")).toMatch(/<ProfileLinkRow [^>]*pageHidden=\{pageHidden\} \/>/);
  });

  it("V-007: on a phone Home draws the hidden notice under Needs you, not at the bottom; the wide side column keeps it", async () => {
    const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
    page.answer = null;
    // Answered before the columns draw: up top.
    const early = renderHook(({ settled }) => useHiddenPageUpTop("eli-b", settled), { wrapper: wrap, initialProps: { settled: false } });
    await new Promise((r) => setTimeout(r, 20));
    expect(early.result.current).toBe(false);
    early.rerender({ settled: true });
    expect(early.result.current).toBe(true);
    // A page that opens: never.
    page.answer = { handle: "eli-b", name: "Eli B." };
    const shown = renderHook(({ settled }) => useHiddenPageUpTop("eli-b", settled), { wrapper: wrap, initialProps: { settled: false } });
    await new Promise((r) => setTimeout(r, 20));
    shown.rerender({ settled: true });
    expect(shown.result.current).toBe(false);
    // Answered "hidden" only after the columns drew: it stays in the side card (nothing is pushed down after paint).
    page.answer = null;
    const late = renderHook(({ settled }) => useHiddenPageUpTop("eli-b", settled), { wrapper: wrap, initialProps: { settled: true } });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    late.rerender({ settled: true });
    expect(late.result.current).toBe(false);

    const home = code("src/pages/home/HomeDashboard.tsx");
    expect(home).toContain("const pageHiddenUpTop = useHiddenPageUpTop(myHandle, topSettled);");
    const top = home.indexOf('{pageHiddenUpTop && profile?.handle && <YourPageLink knownHandle={profile.handle} name={first ?? null} className="xl:hidden" line />}');
    const nextUp = home.indexOf('data-testid="next-up"');
    const side = home.indexOf("<section data-home-side");
    expect(nextUp).toBeGreaterThan(0);
    expect(top).toBeGreaterThan(nextUp);
    expect(side).toBeGreaterThan(top);
    // Not behind the first-visit hold either (Home LCP: src/test/homeYourPageNotHeld.test.ts).
    expect(home.slice(nextUp, top)).not.toContain("holdBelowNextUp");
    expect(home).toContain('className={pageHiddenUpTop ? "mb-2 max-xl:hidden" : "mb-2"} line />');
  });
});

describe("Q3-04 landing giveaway (V-052)", () => {
  it("V-052: the signed-out landing shows the 25 Days strip near the top from Dec 1 to Dec 25, linking /25days", () => {
    expect(giveawayLandingShows(new Date(2026, 10, 30))).toBe(false);
    expect(giveawayLandingShows(new Date(2026, 11, 1))).toBe(true);
    expect(giveawayLandingShows(new Date(2026, 11, 8))).toBe(true);
    expect(giveawayLandingShows(new Date(2026, 11, 25))).toBe(true);
    // It went at the close, 7 PM on December 25 in Louisiana, wherever the reader's (or GitHub's) clock is.
    expect(giveawayLandingShows(new Date("2026-12-26T00:59:00Z"))).toBe(true);
    expect(giveawayLandingShows(new Date("2026-12-26T01:00:00Z"))).toBe(false);
    localStorage.setItem(GIVEAWAY_PROMO_KEY, "1");
    expect(giveawayLandingShows(new Date(2026, 11, 8))).toBe(false);
    localStorage.clear();

    const { container } = render(<MemoryRouter><GiftGuidesPromo where="landing" kind="giveaway" now={new Date(2026, 11, 8)} /></MemoryRouter>);
    expect(container.querySelector("[data-gift-promo='landing']")?.textContent).toContain("25 Days of Louisiana Giveaways");
    expect(container.querySelector("[data-gift-promo-link]")?.getAttribute("href")).toBe("/25days");

    // Lazy and optional, its slot held while it loads; never above the hero (the first screen stays headline, subhead, search).
    const index = code("src/pages/info/Index.tsx");
    expect(index).toContain('const GiftGuidesPromo = optionalLazy(() => import("@/components/GiftGuidesPromo"), "GiftGuidesPromo");');
    expect(index).not.toMatch(/^import .*from "@\/components\/GiftGuidesPromo"/m);
    expect(index).toContain("const [giveawayShows] = useState(() => !isNative && giveawayLandingShows());");
    // Right after the newest jobs and items (nothing goes between the hero and that switch, owner 11-04), before the sections.
    const browse = index.indexOf("<LandingBrowseSwitch />");
    const strip = index.indexOf('<GiftGuidesPromo where="landing" kind="giveaway" />');
    const sections = index.indexOf("<SectionsShowcase />");
    expect(browse).toBeGreaterThan(0);
    expect(strip).toBeGreaterThan(browse);
    expect(sections).toBeGreaterThan(strip);
    expect(index.slice(browse, strip)).toMatch(/\{giveawayShows && \([\s\S]*fallback=\{<div aria-hidden data-giveaway-promo-hold="" className="h-14 sm:h-12" \/>\}/);
  });

  it("V-052: a '25 Days' link in the public top bar and in Home's gift strip, Dec 1 to 25, website only, en and es", () => {
    expect(giveawayLinkShows(false, new Date(2026, 10, 30))).toBe(false);
    expect(giveawayLinkShows(false, new Date(2026, 11, 1))).toBe(true);
    expect(giveawayLinkShows(false, new Date(2026, 11, 25))).toBe(true);
    expect(giveawayLinkShows(false, new Date("2026-12-26T00:59:00Z"))).toBe(true);
    expect(giveawayLinkShows(false, new Date("2026-12-26T01:00:00Z"))).toBe(false);
    expect(giveawayLinkShows(true, new Date(2026, 11, 8))).toBe(false);
    // A closed strip does not take the bar's link away.
    localStorage.setItem(GIVEAWAY_PROMO_KEY, "1");
    expect(giveawayLinkShows(false, new Date(2026, 11, 8))).toBe(true);
    localStorage.clear();

    const nav = code("src/components/Navbar.tsx");
    const guides = nav.indexOf('data-testid="nav-gift-guides"');
    const link = nav.indexOf('<Link to="/25days" data-testid="nav-25days">{wordInLang("g.giveawayShort", "25 Days")}</Link>');
    expect(guides).toBeGreaterThan(0);
    expect(link).toBeGreaterThan(guides);
    expect(nav.slice(guides, link)).toContain("{giveawayLinkShows(isNativePlatform) && (");
    expect(nav.slice(guides, link)).toContain("className={`${giveawayFrom} ");
    expect(nav).toContain('const giveawayFrom = lang === "es" ? "hidden xl:inline-flex" : "hidden min-[1180px]:inline-flex";');
    // NEW-11 (audit 12-25): from lg (1024) it pushed Join free 47px off the screen; it needs 1119.
    expect(Number(/hidden min-\[(\d+)px\]:inline-flex/.exec(nav)?.[1])).toBeGreaterThanOrEqual(1119);

    // Home's gift strip: the link opens /25days for a member who is not shown the 25 Days strip.
    const { container } = render(<MemoryRouter><GiftGuidesPromo where="home" giveawayLink now={new Date(2026, 11, 8)} /></MemoryRouter>);
    const a = container.querySelector("[data-gift-promo-giveaway-link]");
    expect(a?.getAttribute("href")).toBe("/25days");
    expect(a?.textContent).toBe("25 Days");
    expect(container.querySelector("[data-gift-promo-link]")?.getAttribute("href")).toBe("/gift-guides");
    cleanup();
    const off = render(<MemoryRouter><GiftGuidesPromo where="home" now={new Date(2026, 11, 8)} /></MemoryRouter>);
    expect(off.container.querySelector("[data-gift-promo-giveaway-link]")).toBeNull();
    const home = code("src/pages/home/HomeDashboard.tsx");
    expect(home).toContain('<GiftGuidesPromo where="home" giveawayLink={!giveawayShows && giveawayLinkShows(isNativePlatform)} />');

    expect(readFileSync(join(process.cwd(), "src/lib/i18n/enGuest.ts"), "utf8")).toContain('"g.giveawayShort": "25 Days"');
    expect(readFileSync(join(process.cwd(), "src/lib/i18n/esGuest.ts"), "utf8")).toContain('"g.giveawayShort": "25 días"');
  });
});
