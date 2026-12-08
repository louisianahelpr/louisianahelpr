/**
 * GUARD (exec review 12-07 E6): the footer's App Store link was a third identical olive chip in the "Follow" row, so a
 * sighted visitor read an Apple logo under "Follow" as an Apple social account; the download meaning lived only in the
 * aria-label and hover title. Now: "Follow" holds only Facebook and Instagram, and the App Store link sits under its own
 * "Get the app" heading as a pill whose visible text says "App Store" (in its accessible name, WCAG 2.5.3). Still
 * behind APP_STORE_LISTING_LIVE (owner: the App Store is on everything). Rendered in English and Spanish.
 *
 * @mutate src/components/Footer.tsx |                 {w("footer.getApp", "Get the app")} |                 {w("footer.follow", "Follow")}
 * @mutate src/components/Footer.tsx |                 <Apple aria-hidden className="h-[18px] w-[18px] shrink-0" fill="currentColor" />\n                App Store | <Apple aria-hidden className="h-[18px] w-[18px] shrink-0" fill="currentColor" />
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { APP_STORE_LISTING_LIVE } from "@/lib/appStore";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, ready: true, loading: false }) }));

import Footer from "@/components/Footer";

afterEach(() => {
  cleanup();
  setLang("en");
});

/** The links that sit in the same column right after a heading, up to the next heading. */
function groupUnder(heading: HTMLElement): HTMLAnchorElement[] {
  const out: HTMLAnchorElement[] = [];
  let n = heading.nextElementSibling;
  while (n && n.tagName !== "H2") {
    out.push(...(n.tagName === "A" ? [n as HTMLAnchorElement] : [...n.querySelectorAll<HTMLAnchorElement>("a")]));
    n = n.nextElementSibling;
  }
  return out;
}

describe.each([
  ["en", "Follow", "Get the app"],
  ["es", "Síganos", "Descargue la app"],
] as const)("footer (%s): the App Store link is labelled as a download, not a social account", (lang, follow, getApp) => {
  it("Follow holds only Facebook and Instagram; Get the app holds the App Store pill that says App Store", async () => {
    expect(APP_STORE_LISTING_LIVE).toBe(true);
    setLang(lang);
    await ensureLangLoaded();
    const { container } = render(<MemoryRouter><Footer /></MemoryRouter>);
    await waitFor(() => expect([...container.querySelectorAll("h2")].some((h) => h.textContent === getApp)).toBe(true));
    const heads = [...container.querySelectorAll("h2")];
    expect(heads.length).toBeGreaterThan(3);
    const followHead = heads.find((h) => h.textContent === follow)!;
    expect(followHead).toBeTruthy();
    const social = groupUnder(followHead);
    expect(social.map((a) => new URL(a.href).hostname).sort()).toEqual(["www.facebook.com", "www.instagram.com"].sort());
    expect(social.some((a) => a.href.includes("apps.apple.com"))).toBe(false);

    const appHead = heads.find((h) => h.textContent === getApp)!;
    expect(appHead, `a "${getApp}" heading`).toBeTruthy();
    const app = groupUnder(appHead);
    expect(app).toHaveLength(1);
    expect(app[0].href).toContain("apps.apple.com");
    expect(app[0].textContent?.trim()).toBe("App Store"); // visible words, not an icon alone
    expect(app[0].getAttribute("aria-label")).toContain("App Store"); // the visible words are in the name
    expect(within(container).getAllByRole("link").filter((a) => (a as HTMLAnchorElement).href.includes("apps.apple.com"))).toHaveLength(1);
  });
});
