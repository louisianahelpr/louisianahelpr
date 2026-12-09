/**
 * Fix queue 12-03, Q3-04 (second pass): V-007 (your hidden public profile was still called "Public profile" and
 * offered "Share my profile", under a crossed-out-eye icon) and V-052 (the signed-out landing never named the 25 Days
 * giveaway). One test per finding, named with its id.
 *
 * @mutate src/components/profile/profileLanding/YouCard.tsx |           {pageHidden ? t("yp.you.yourProfile") : t("yp.you.publicProfile")} |           {t("yp.you.publicProfile")}
 * @mutate src/pages/user/BookMeShareButton.tsx |       {userId && !pageHidden && <BookMeShareButton displayName={displayName} />} |       {userId && <BookMeShareButton displayName={displayName} />}
 * @mutate src/components/profile/useMyPageHidden.ts |   return !!handle && data === null; |   return false;
 * @mutate src/components/profile/YourPageLink.tsx |         icon={Info} |         icon={EyeOff}
 * @mutate src/components/giftGuidesPromoGate.ts |   return today >= GIVEAWAY_FIRST_DAY && !giftPromoOver(now) && !giveawayPromoClosedBefore(); |   return false;
 * @mutate src/pages/info/Index.tsx |       {giveawayShows && ( |       {false && (
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments } from "../helpers/blankNonCode";

const page = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock("@/lib/profileLink/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/profileLink/api")>();
  return { ...real, fetchPublicProfile: vi.fn(async () => page.answer) };
});

const { YouCard } = await import("@/components/profile/profileLanding/YouCard");
const { OwnProfileActions } = await import("@/pages/user/BookMeShareButton");
const { useMyPageHidden } = await import("@/components/profile/useMyPageHidden");
const { giveawayLandingShows, GIVEAWAY_PROMO_KEY } = await import("@/components/giftGuidesPromoGate");
const { default: GiftGuidesPromo } = await import("@/components/GiftGuidesPromo");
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
    expect(own).toContain('const headerTitle = isOwnProfile ? (pageHidden ? "Your profile" : OWN_PROFILE_TITLE) : "Profile";');
    expect(own).toContain("<OwnProfileActions userId={userId} displayName={displayName} pageHidden={pageHidden} />");
    const notice = code("src/components/profile/YourPageLink.tsx");
    expect(notice).toContain("icon={Info}");
    expect(notice).not.toMatch(/EyeOff/);
  });
});

describe("Q3-04 landing giveaway (V-052)", () => {
  it("V-052: the signed-out landing shows the 25 Days strip near the top from Dec 1 to Dec 25, linking /25days", () => {
    expect(giveawayLandingShows(new Date(2026, 10, 30))).toBe(false);
    expect(giveawayLandingShows(new Date(2026, 11, 1))).toBe(true);
    expect(giveawayLandingShows(new Date(2026, 11, 8))).toBe(true);
    expect(giveawayLandingShows(new Date(2026, 11, 25))).toBe(true);
    expect(giveawayLandingShows(new Date(2026, 11, 26))).toBe(false);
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
});
