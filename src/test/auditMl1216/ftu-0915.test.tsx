/**
 * FTU-0915: /holidays/hire-a-helpr wears the guides' one top (GuidesTop's banner and menu), like the Holiday Hub, and
 * the site bar treats it as a guides page. It is linked from the guides already (GiftGuideHelpr, the guides' menu).
 *
 * @mutate src/components/Navbar.tsx | path === "/holidays" \|\| path === "/holidays/hire-a-helpr") | path === "/holidays")
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

import HolidayHire from "@/pages/info/holidays/HolidayHire";
import { navSection } from "@/components/Navbar";
import { giftGuides as G } from "@/content/giftGuides";

describe("FTU-0915: Hire a Helpr looks like the rest of the Holiday Hub", () => {
  it("draws inside the guides' frame with its green banner", () => {
    const { container } = render(<MemoryRouter initialEntries={["/holidays/hire-a-helpr"]}><HolidayHire /></MemoryRouter>);
    expect(container.querySelector("[data-gift-fun-frame]")).not.toBeNull();
    expect(container.querySelector("[data-holiday-page='hire']")).not.toBeNull();
    expect(G.pageBanners["/holidays/hire-a-helpr"]).toMatchObject({ title: "Hire a Helpr", tint: "green" });
    expect(container.textContent).toContain("Hire a Helpr");
  });

  it("the site bar counts it as a guides page", () => {
    expect(navSection("/holidays/hire-a-helpr")).toBe("guides");
  });
});
