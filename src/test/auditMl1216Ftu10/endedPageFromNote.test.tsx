/**
 * FTU-1512 (first-time user audit 12-3): an old Black Friday / Small Business Saturday link lands on another page
 * (vercel.json, ENDED_PAGES_1129). The redirect now carries ?from=, and the page it opens says why in one dismissible
 * line under the banner. Without ?from, nothing is drawn.
 * @mutate src/pages/info/GiftGuides.tsx | {endedFromText && !endedFromShut && ( | {endedFromText && (
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";

vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/lib/sbsFeaturedApi", () => ({
  listFeaturedLocal: vi.fn(async () => []),
  sbsLogoUrl: (id: string) => `https://x.invalid/logo?${id}`,
  sbsDeviceId: () => "test-device-0001",
  submitFeaturedLocal: vi.fn(async () => ({ ok: true })),
}));

import GiftGuides from "@/pages/info/GiftGuides";

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/gift-guides/:slug" element={<GiftGuides />} />
      </Routes>
    </MemoryRouter>,
  );

afterEach(() => cleanup());

describe("FTU-1512: an ended page's old link says why it landed here", () => {
  it("Holiday Deals from Black Friday: the line, then gone once dismissed", () => {
    const { container } = renderAt("/gift-guides/cyber-monday?from=black-friday");
    const line = container.querySelector("[data-gift-ended-from]");
    expect(line?.textContent).toContain(G.endedFrom["black-friday"]);
    fireEvent.click(screen.getByRole("button", { name: G.endedFromDismiss }));
    expect(container.querySelector("[data-gift-ended-from]")).toBeNull();
  });

  it("the sponsors page from Small Business Saturday", () => {
    const { container } = renderAt("/gift-guides/25-days-sponsors?from=sbs");
    expect(container.querySelector("[data-gift-ended-from]")?.textContent).toContain(G.endedFrom.sbs);
  });

  it("nothing without ?from (or with an unknown one), and Spanish twins exist", () => {
    expect(renderAt("/gift-guides/cyber-monday").container.querySelector("[data-gift-ended-from]")).toBeNull();
    cleanup();
    expect(renderAt("/gift-guides/cyber-monday?from=nope").container.querySelector("[data-gift-ended-from]")).toBeNull();
    expect(giftGuidesEs.endedFrom?.["black-friday"]).toMatch(/terminó/);
    expect(giftGuidesEs.endedFrom?.sbs).toMatch(/terminó/);
    for (const s of [G.endedFrom["black-friday"], G.endedFrom.sbs]) expect(s).not.toMatch(/[—–]/);
  });
});
