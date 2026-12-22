/**
 * SHO-250: /shops/dashboard was the Shop tab a second time, without the section's tabs and with a back arrow to Browse.
 * It forwards to the tab now, and an old notice link keeps the chat, order or place it names.
 *
 * @mutate src/pages/shops/ShopDashboardPage.tsx | <Navigate to={shopTabUrl(search, hash)} replace /> | <Navigate to="/shops?tab=shop" replace />
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";

const gate = vi.hoisted(() => ({ on: true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/shops/shopsUi", () => ({ ShopsGate: ({ children }: { children: ReactNode }) => (gate.on ? <>{children}</> : <p>Coming soon</p>) }));
vi.mock("@/components/FullProfileGate", () => ({ FullProfileGate: ({ children }: { children: ReactNode }) => <>{children}</> }));

import ShopDashboardPage from "@/pages/shops/ShopDashboardPage";

const Where = () => {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search + l.hash}</p>;
};
const go = (at: string) =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/shops/dashboard" element={<ShopDashboardPage />} />
        <Route path="/shops" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

afterEach(() => {
  cleanup();
  gate.on = true;
});

describe("SHO-250: one Shop screen, inside the Shops section", () => {
  it.each([
    ["/shops/dashboard", "/shops?tab=shop"],
    ["/shops/dashboard?talk=r1&status=answer", "/shops?tab=shop&talk=r1&status=answer"],
    ["/shops/dashboard?tab=orders&about=p1#shop-chats", "/shops?tab=shop&about=p1#shop-chats"],
  ])("%s lands on %s", (from, to) => {
    go(from);
    expect(screen.getByTestId("where").textContent).toBe(to);
  });
  it("a closed Shops still says Coming soon", () => {
    gate.on = false;
    go("/shops/dashboard");
    expect(screen.getByText("Coming soon")).toBeTruthy();
    expect(screen.queryByTestId("where")).toBeNull();
  });
});
