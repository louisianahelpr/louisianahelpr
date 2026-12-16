/**
 * V-153 (first-time audit 12-03, visual High): someone from Google asking what house cleaning costs in New Iberia got no
 * fee information. The free-posting line (FTU-0050) now ends with a "See fees" link to /fees, in the app's page and in
 * the pre-JS page (seoBodies.hireBody) alike. No price range: no measured source yet (owner's real-price rule).
 *
 * @mutate src/pages/info/HireTownPage.tsx |             <Link to="/fees" className="font-semibold underline underline-offset-2" style={ink} data-town-fees-link=""> |             <Link to="/help" className="font-semibold underline underline-offset-2" style={ink} data-town-fees-link="">
 * @mutate src/lib/seoBodies.mjs | `<p>${escapeHtml(TOWN_FREE_LINE)} <a href="/fees">${escapeHtml(TOWN_FEES_LINK)}</a></p>` + | `<p>${escapeHtml(TOWN_FREE_LINE)}</p>` +
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gate: () => () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null, isLoading: false }) }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ title, children }: { title: string; children: React.ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/pages/info/NotFound", () => ({ default: () => <p>NOT FOUND</p> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: () => Promise.resolve({ data: [], error: null }) } }));

import HireTownPage from "@/pages/info/HireTownPage";
import { hireBody } from "@/lib/seoBodies.mjs";
import { TOWN_PAGE_SERVICES, TOWN_PAGE_TOWNS } from "@/lib/townPages.mjs";

afterEach(cleanup);

describe("V-153: the hire town pages link the Fees page beside the free-posting line", () => {
  it("the app's page: the free line ends with See fees -> /fees", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/hire/cleaning/new-iberia"]}><Routes><Route path="/hire/:service/:town" element={<HireTownPage />} /></Routes></MemoryRouter>,
    );
    const free = container.querySelector("[data-town-free]");
    expect(free?.textContent).toMatch(/^Posting is free/);
    const link = free?.querySelector("a[data-town-fees-link]");
    expect(link?.getAttribute("href")).toBe("/fees");
    expect(link?.textContent).toBe("See fees");
  });

  it("the pre-JS page says the same for every town page", () => {
    expect(TOWN_PAGE_SERVICES.length * TOWN_PAGE_TOWNS.length).toBeGreaterThan(20);
    for (const s of TOWN_PAGE_SERVICES) {
      for (const t of TOWN_PAGE_TOWNS) {
        expect(hireBody(s, t), `${s.slug}/${t.slug}`).toMatch(/Posting is free[^<]*<a href="\/fees">See fees<\/a><\/p>/);
      }
    }
  });
});
