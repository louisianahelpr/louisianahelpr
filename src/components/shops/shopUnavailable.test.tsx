/**
 * Shops audit 11-10 F3 (lead): a shop link that leads nowhere (no live item, paused, closed) said "This shop isn't
 * available" as the title AND as the body (the server's shop_not_found copy), with "Go to Dashboard" for a buyer or a
 * signed-out visitor who has no dashboard. Now: "This shop isn't taking orders right now." once, and "Browse shops".
 * Audit 12-1 #49: the title is "This shop link isn't working." (a link that never existed is not a paused shop), the
 * card follows the language, and a member whose Shops is still closed gets Browse Declutter + Go home (Browse shops
 * went to "Coming soon", a loop).
 *
 * @mutate src/components/shops/shopsUi.tsx |   const member = !!user && shopsOpen; |   const member = !!user;
 * @mutate src/components/shops/shopsUi.tsx |         title={title ?? tr("shb.un.title")} |         title={title ?? "This shop isn't taking orders right now."}
 *
 * @mutate src/components/shops/shopsUi.tsx | <Link to="/shops">{tr("shb.un.browseShops")}</Link> | <Link to="/home">{tr("shb.un.browseShops")}</Link>
 * @mutate src/components/shops/shopsUi.tsx | body={sameAsTitle ? tr(member ? "shb.un.body" : "shb.un.bodyGuest") : body} | body={body ?? ""}
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const who = vi.hoisted(() => ({ user: { id: "member" } as null | { id: string }, shops: true }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: who.user, isReady: true }) }));
vi.mock("@/hooks/useFeature", async (orig) => ({ ...(await orig<object>()), useFeature: (k: string) => (k === "shops" ? who.shops : true) }));

import { ShopUnavailable } from "./shopsUi";
import { shopsErrorMessage } from "@/lib/shops/errors";
import "@/lib/i18n/enShopsBrowse";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const SHOP_UNAVAILABLE_TITLE = "This shop link isn't working.";

const show = (body?: string) => render(<MemoryRouter><ShopUnavailable body={body} /></MemoryRouter>);

describe("a shop link that leads nowhere (F3)", () => {
  it("says it once, with Browse shops, when the server's words repeat the title", () => {
    const serverWords = shopsErrorMessage(Object.assign(new Error("shop_not_found"), { code: "P0002" }));
    show(serverWords);
    expect(screen.getByText(SHOP_UNAVAILABLE_TITLE)).toBeTruthy();
    expect(screen.queryByText(/isn't available/i)).toBeNull();
    expect(screen.getByRole("link", { name: "Browse shops" }).getAttribute("href")).toBe("/shops");
    expect(screen.queryByText(/Dashboard/)).toBeNull();
  });

  it("keeps a different reason (a failed read) as the body", () => {
    show("We couldn't reach Louisiana Helpr. Try again.");
    expect(screen.getByText("We couldn't reach Louisiana Helpr. Try again.")).toBeTruthy();
  });

  it("with no reason, a plain next step; never says a missing shop is only paused (12-1 #49)", () => {
    show();
    expect(screen.getByText(SHOP_UNAVAILABLE_TITLE)).toBeTruthy();
    expect(screen.getByText("The shop may have closed, or the link may be wrong. Find another local shop.")).toBeTruthy();
    expect(screen.queryByText(/taking orders/)).toBeNull();
  });

  it("12-1 #49: a member whose Shops is still closed gets Browse Declutter and Go home, never the Coming soon loop", () => {
    who.shops = false;
    try {
      show();
      expect(screen.getByRole("link", { name: "Browse Declutter" }).getAttribute("href")).toBe("/declutter");
      expect(screen.getByRole("link", { name: "Go home" }).getAttribute("href")).toBe("/");
      expect(screen.queryByRole("link", { name: "Browse shops" })).toBeNull();
    } finally {
      who.shops = true;
    }
  });

  it("12-1 #49: in Spanish the whole card is Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    try {
      show();
      expect(screen.getByText("Este enlace de tienda no funciona.")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Ver tiendas" })).toBeTruthy();
      expect(screen.queryByText(/shop|Browse|Go home|link/)).toBeNull();
    } finally {
      __resetLangForTests();
    }
  });

  // Design audit areas 11-18 #11: /shops is behind sign-in, so a signed-out visitor gets Browse Declutter and Go home.
  // @mutate src/components/shops/shopsUi.tsx |   const member = !!user && shopsOpen; |   const member = true;
  it("a signed-out visitor gets Browse Declutter and Go home, never the login-walled Browse shops", () => {
    who.user = null;
    try {
      show();
      expect(screen.getByRole("link", { name: "Browse Declutter" }).getAttribute("href")).toBe("/declutter");
      expect(screen.getByRole("link", { name: "Go home" }).getAttribute("href")).toBe("/");
      expect(screen.queryByRole("link", { name: "Browse shops" })).toBeNull();
    } finally {
      who.user = { id: "member" };
    }
  });
});
