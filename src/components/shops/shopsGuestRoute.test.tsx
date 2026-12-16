/**
 * SHO-001 (Shops deep audit 12-03; owner 12-03 #2 C): /shops sat inside ProtectedRoute, so a signed-out visitor on a
 * shared Shops link got "Log in to see Shops." with nothing else. Now a guest gets a friendly page (sign up / sign in,
 * and "opens soon" while Shops isn't open to everyone); a member and a guest on an order link still go through
 * ProtectedRoute. The App.tsx walk proves /shops is mounted through the wrapper and never ProtectedRoute alone.
 *
 * @mutate src/components/shops/ShopsGuestRoute.tsx |   if (!isReady \|\| user \|\| ORDER_TABS.includes(params.get("tab") ?? "")) { |   if (true) {
 * @mutate src/components/shops/ShopsGuestRoute.tsx |   if (!isReady \|\| user \|\| ORDER_TABS.includes(params.get("tab") ?? "")) { |   if (!isReady \|\| user) {
 * @mutate src/components/shops/ShopsGuestRoute.tsx |         {open ? ( |         {false ? (
 * @mutate src/App.tsx | routeEl(<ShopsGuestOrMember><ShopsPage /></ShopsGuestOrMember>) | routeEl(<ProtectedRoute><ShopsPage /></ProtectedRoute>)
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const auth = vi.hoisted(() => ({ value: { user: null as { id: string } | null, isReady: true } }));
const open = vi.hoisted(() => ({ keys: null as string[] | null }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => auth.value }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useOpenToEveryoneAnswer: () => (open.keys ? new Set(open.keys) : null) }));
vi.mock("@/components/ProtectedRoute", () => ({
  default: ({ children }: { children: ReactNode }) => <div data-testid="protected">{children}</div>,
}));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));

import ShopsGuestOrMember from "./ShopsGuestRoute";

const show = (path = "/shops") =>
  render(<MemoryRouter initialEntries={[path]}><ShopsGuestOrMember><p>Shops member page</p></ShopsGuestOrMember></MemoryRouter>);

beforeEach(() => {
  auth.value = { user: null, isReady: true };
  open.keys = null;
});

describe("SHO-001: /shops for a signed-out visitor", () => {
  it("a member goes through ProtectedRoute with the Shops page inside", () => {
    auth.value = { user: { id: "u1" }, isReady: true };
    show();
    expect(screen.getByTestId("protected").textContent).toBe("Shops member page");
  });

  it("while the session is loading, ProtectedRoute decides", () => {
    auth.value = { user: null, isReady: false };
    show();
    expect(screen.getByTestId("protected")).toBeTruthy();
  });

  it("a guest gets the friendly page, never the login wall, and is told ordering opens soon while Shops is not open", () => {
    show();
    expect(screen.queryByTestId("protected")).toBeNull();
    expect(screen.queryByText("Shops member page")).toBeNull();
    expect(screen.getByText("Local shops near you")).toBeTruthy();
    expect(screen.getByText("Ordering from shops opens to everyone soon.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Join Louisiana Helpr free" }).getAttribute("href")).toBe("/signup");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?redirect=%2Fshops");
  });

  it("once Shops is open to everyone, a guest is asked to sign up and comes back to /shops", () => {
    open.keys = ["declutter", "shops"];
    show();
    expect(screen.queryByText("Ordering from shops opens to everyone soon.")).toBeNull();
    expect(screen.getByRole("link", { name: "Sign up to see shops" }).getAttribute("href")).toBe("/signup?redirect=%2Fshops");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?redirect=%2Fshops");
  });

  it("a guest on an order link (?tab=orders, ?tab=shop) still signs in first", () => {
    for (const tab of ["orders", "shop"]) {
      const { unmount } = show(`/shops?tab=${tab}`);
      expect(screen.getByTestId("protected"), tab).toBeTruthy();
      unmount();
    }
  });

  it("App.tsx mounts /shops through the guest wrapper, and only /shops (the owner pages stay member-only)", () => {
    const app = blankComments(readFileSync(resolve(__dirname, "../../App.tsx"), "utf8"));
    const routes = [...app.matchAll(/<Route path="(\/shops[^"]*)" element=\{(.*?)\} \/>/g)].map((m) => ({ path: m[1], el: m[2] }));
    expect(routes.length).toBeGreaterThan(3);
    const shops = routes.find((r) => r.path === "/shops");
    expect(shops?.el).toContain("<ShopsGuestOrMember>");
    expect(shops?.el).not.toContain("<ProtectedRoute>");
    for (const p of ["/shops/mine", "/shops/orders", "/shops/dashboard"]) {
      expect(routes.find((r) => r.path === p)?.el, p).toContain("<ProtectedRoute>");
    }
  });
});
