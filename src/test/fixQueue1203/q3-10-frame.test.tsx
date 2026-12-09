/**
 * Fix queue 1203, packet Q3-10, V-005 (desktop, signed-in half): a member on the 404 at 1440 had no rail, top bar or
 * logo, and a member on the "This Helpr isn't available" booking page (/book/<id>) the same, so the page felt like
 * leaving the site. The phone already keeps the dock on the 404 (L8, notFoundKeepsTheDock.test.tsx); the phone guest
 * pages wear the in-app look by owner decision Q2869 (2026-12-01), so they are not changed here.
 *
 * railShowsOn(pathname, notFound) is the one gate: the rail, the top bar, AppShell's room for the bar and the
 * `desktop-rail` inset on <html> all ask it, with the pathname the catch-all reports.
 *
 * @mutate src/lib/desktopNavRoutes.ts |   return notFound === pathname \|\| isDesktopRailRoute(pathname); |   return isDesktopRailRoute(pathname);
 * @mutate src/lib/desktopNavRoutes.ts |   "/book/",\n | \n
 * @mutate src/components/mobileNav/mobileNavHelpers.ts |   "/book/",\n | \n
 * @mutate src/components/DesktopTopNav.tsx |   if (!railShowsOn(location.pathname, notFoundPath)) return null; |   if (!railShowsOn(location.pathname, null)) return null;
 * @mutate src/components/DesktopSidebarNav.tsx |   if (!railShowsOn(location.pathname, notFoundPath)) return null; |   if (!railShowsOn(location.pathname, null)) return null;
 * @mutate src/components/AppShell.tsx | (maybeSignedIn && railShowsOn(pathname, notFoundPath)) | (maybeSignedIn && railShowsOn(pathname, null))
 * @mutate src/hooks/useAppShellViewport.ts | railShowsOn(pathname, getNotFoundPathname()) | railShowsOn(pathname, null)
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u-404" }, profile: { avatar_url: null, full_name: "Test Person" }, isLoading: false, isAdmin: false }),
}));
vi.mock("@/components/inbox/InboxButton", () => ({ default: () => <button type="button">Inbox</button> }));
vi.mock("@/components/declutter/DeliveryOnlinePill", () => ({ DeliveryOnlinePill: () => null }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/components/ui/dropdown-menu", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return { DropdownMenu: Pass, DropdownMenuContent: () => null, DropdownMenuItem: Pass, DropdownMenuSeparator: () => null, DropdownMenuTrigger: Pass };
});
vi.mock("@/components/auth/SignOutConfirmDialog", () => ({ LogOutConfirmDialog: () => null }));

const { railShowsOn, isDesktopRailRoute } = await import("@/lib/desktopNavRoutes");
const { routeHasDock } = await import("@/components/mobileNav/mobileNavHelpers");
const { setNotFoundPathname } = await import("@/hooks/useAppShellViewport");
const { default: DesktopTopNav } = await import("@/components/DesktopTopNav");

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));
const bar = () => document.querySelector("header[data-rail-inset]");

afterEach(() => {
  cleanup();
  setNotFoundPathname(null);
});

describe("V-005: a signed-in member on the desktop 404 and the unavailable booking page keeps the app frame", () => {
  it("V-005: the gate allows the 404's own path and /book/<id>, and no other unknown path", () => {
    expect(railShowsOn("/no-such-page", "/no-such-page")).toBe(true);
    expect(railShowsOn("/no-such-page", null)).toBe(false);
    expect(railShowsOn("/no-such-page", "/some-old-404")).toBe(false);
    expect(isDesktopRailRoute("/book/7b1e2c3d-4a5f-4b6c-8d7e-9f0a1b2c3d4e")).toBe(true);
    expect(railShowsOn("/home", null)).toBe(true);
    expect(railShowsOn("/login", null)).toBe(false);
    // Phone web == the app: the page with the rail at 1440 has the dock at 375.
    expect(routeHasDock("/book/7b1e2c3d-4a5f-4b6c-8d7e-9f0a1b2c3d4e", null)).toBe(true);
  });

  it("V-005: the desktop top bar draws on the 404 once the catch-all reports itself", () => {
    render(
      <MemoryRouter initialEntries={["/no-such-page"]}>
        <DesktopTopNav />
      </MemoryRouter>,
    );
    expect(bar()).toBeNull();
    act(() => setNotFoundPathname("/no-such-page"));
    expect(bar()).not.toBeNull();
  });

  it("V-005: the desktop top bar draws on the unavailable booking page", () => {
    render(
      <MemoryRouter initialEntries={["/book/7b1e2c3d-4a5f-4b6c-8d7e-9f0a1b2c3d4e"]}>
        <DesktopTopNav />
      </MemoryRouter>,
    );
    expect(bar()).not.toBeNull();
  });

  it("V-005: the rail, the shell's bar room and the html inset all pass the 404's path to the gate", () => {
    const rail = code("src/components/DesktopSidebarNav.tsx");
    expect(rail).toMatch(/const notFoundPath = useNotFoundPathname\(\);/);
    expect(rail).toMatch(/if \(!railShowsOn\(location\.pathname, notFoundPath\)\) return null;/);
    const shell = code("src/components/AppShell.tsx");
    expect(shell).toMatch(/const notFoundPath = useNotFoundPathname\(\);/);
    expect(shell).toMatch(/maybeSignedIn && railShowsOn\(pathname, notFoundPath\)/);
    expect(code("src/hooks/useAppShellViewport.ts")).toMatch(/railShowsOn\(pathname, getNotFoundPathname\(\)\)/);
  });
});
