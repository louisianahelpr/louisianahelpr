/**
 * SHO-185 (Shops deep audit 12-03): a signed-out visitor's item sheet on a shared shop page offered only "Sign up to
 * order"; a member who had just signed out had to close it and find "Sign in" in the hero. The sheet now has a Sign in
 * action that comes back to this shop, whether or not ordering is open to everyone yet.
 *
 * @mutate src/components/shops/PublicShopView.tsx |  signinTo={signedIn ? undefined : `/login?redirect=${back}`} |
 * @mutate src/components/shops/PublicShopItemSheet.tsx |                 {signinTo && (\n                  <SheetSecondaryAction | {false && (\n                  <SheetSecondaryAction
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PublicShop } from "@/lib/shops/publicShop";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import PublicShopItemSheet from "./PublicShopItemSheet";

const item = { id: "p1", title: "Fig candle", description: "", price_cents: 1200, subtype: "candles", has_options: false, photos: [],
  home_kitchen: false, stock_count: null, lead_time_days: 2 } as unknown as PublicShop["items"][number];

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

function sheet(signupTo: string | null) {
  render(
    <MemoryRouter initialEntries={["/shops/s1"]}>
      <Routes>
        <Route path="*" element={<><Where /><PublicShopItemSheet item={item} signupTo={signupTo} signinTo="/login?redirect=%2Fshops%2Fs1" onClose={() => undefined} /></>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("SHO-185: the visitor's item sheet lets a member sign in", () => {
  it("beside 'Sign up to order', Sign in goes to the login page and back to this shop", () => {
    sheet("/signup?redirect=%2Fshops%2Fs1");
    expect(screen.getByRole("button", { name: "Sign up to order" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(screen.getByTestId("where").textContent).toBe("/login?redirect=%2Fshops%2Fs1");
  });

  it("while ordering opens soon, Sign in is still offered", () => {
    sheet(null);
    expect(screen.queryByRole("button", { name: "Sign up to order" })).toBeNull();
    expect(screen.getByRole("button", { name: "Log in" })).toBeTruthy();
  });

  it("the public page passes its own back link", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "PublicShopView.tsx"), "utf8"));
    expect(src).toMatch(/<PublicShopItemSheet [^>]*signinTo=\{signedIn \? undefined : `\/login\?redirect=\$\{back\}`\}/); // FTU-1599: a member opens the sheet too, with no sign-in
  });
});
