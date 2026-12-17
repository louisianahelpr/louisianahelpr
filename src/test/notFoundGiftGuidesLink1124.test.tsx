/**
 * Whole-app audit 1123 LA-7 (fixed 2026-11-24): the 404 page's search description offers the gift guides, but the page itself had no
 * link to them (only Go home, Browse Declutter, Browse jobs). It now has "Gift guides" beside the two browse links.
 *
 * @mutate src/pages/info/NotFound.tsx | <Link to="/gift-guides" className= | <Link to="/browse" className=
 *
 * V-660 (first-time audit 12-03): the quick links read as small olive words between dots on a phone. Each is an
 * outlined pill with the 44px tap height, and no dot separators.
 * @mutate src/pages/info/NotFound.tsx | <Link to="/declutter" className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4" | <Link to="/declutter" className="inline-flex min-h-11 items-center px-2"
 */
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
// The 404 loads the app top bar lazily; on a slow CI runner it resolves mid-test and asks for a QueryClient. These checks
// read the page's own quick links, so the bar is a stub.
vi.mock("@/components/sections/AppTopBar", () => ({ AppTopBar: () => null }));

import NotFound from "@/pages/info/NotFound";
import { enPublic as EN_PUBLIC } from "@/lib/i18n/enPublic";
import { esPublic as ES_PUBLIC } from "@/lib/i18n/esPublic";

afterEach(() => cleanup());

describe("404 page: the gift guides are one tap away", () => {
  it("links /gift-guides among the quick links", () => {
    const { container } = render(<MemoryRouter initialEntries={["/gift-guides-nope/x"]}><NotFound /></MemoryRouter>);
    const quick = container.querySelector("[data-not-found-quick-links]")!;
    const links = [...quick.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links.length).toBeGreaterThan(2);
    expect(links).toContainEqual(["Gift guides", "/gift-guides"]);
    expect(EN_PUBLIC["pub.giftGuides"]).toBe("Gift guides");
    expect(ES_PUBLIC["pub.giftGuides"]).toBe("Guías de regalos");
  });
});

describe("V-660: the 404 quick links look like buttons", () => {
  it("each link is a 44px outlined pill, with no dots between them", () => {
    const { container } = render(<MemoryRouter initialEntries={["/nope"]}><NotFound /></MemoryRouter>);
    const quick = container.querySelector("[data-not-found-quick-links]")!;
    const links = [...quick.querySelectorAll("a")];
    expect(links.length).toBe(4);
    for (const a of links) {
      const cls = a.className.split(/\s+/);
      for (const c of ["min-h-11", "rounded-full", "border"]) expect({ href: a.getAttribute("href"), c, has: cls.includes(c) }).toEqual({ href: a.getAttribute("href"), c, has: true });
    }
    expect(quick.textContent).not.toContain("·");
    expect(quick.className.split(/\s+/)).toContain("gap-2");
  });
});
