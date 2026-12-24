/**
 * Fix queue 1203, Q1-10 third pass (12-08). FTU-0048 (listed in this packet as a repeat of FTU-1530, but its own
 * problem): /about and /about-us sent a visitor to the landing, which says nothing about who runs Helpr. They now go
 * to /#about, a short "Who we are" block above the join block, in English and Spanish.
 *
 * @mutate vercel.json |       "source": "/about",\n      "destination": "/#about", |       "source": "/about",\n      "destination": "/",
 * @mutate src/components/landing/SectionsShowcase.tsx |         <AboutSection w={w} /> |         {null}
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/components/landing/useSectionsOpen", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/landing/useSectionsOpen")>();
  return { ...real, useSectionsOpen: () => ({ open: new Set(["declutter"]), settled: true, failed: false }) };
});
vi.mock("@/lib/routePrefetch", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/routePrefetch")>();
  return { ...real, whenPageSettled: () => () => {} };
});
vi.mock("@/lib/socialAuth", () => ({ SOCIAL_SIGN_IN_ENABLED: false, signInWithProvider: vi.fn() }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));

import { TrustAndJoin } from "@/components/landing/SectionsShowcase";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";

const ABOUT_KEYS = ["landing.about.title", "landing.about.body", "landing.about.questions", "landing.about.contact"] as const;

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("Q1-10 (12-08)", () => {
  it("FTU-0048: /about and /about-us go to the landing's Who we are block, not the top of the page", () => {
    const v = JSON.parse(readFileSync("vercel.json", "utf8")) as { redirects: { source: string; destination: string; has?: unknown }[] };
    for (const src of ["/about", "/about-us"]) {
      const r = v.redirects.find((x) => x.source === src && !x.has);
      expect(r, src).toBeTruthy();
      expect(r!.destination, src).toBe("/#about");
    }
  });

  it("FTU-0048: the landing has a Who we are block with id=about above the join block, linking to support", async () => {
    window.localStorage.setItem("helpr_lang", "en");
    render(<MemoryRouter><TrustAndJoin /></MemoryRouter>);
    const about = await screen.findByTestId("landing-about");
    expect(about.id).toBe("about");
    expect(about.textContent).toContain(enLanding["landing.about.title"]);
    expect(about.textContent).toContain("Helpr LLC");
    expect(screen.getByTestId("landing-about-support").getAttribute("href")).toBe("/support");
    const join = document.getElementById("join-heading")!;
    // The block sits before the join block in the page order.
    expect(about.compareDocumentPosition(join) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("FTU-0048: its words are enLanding's, have Spanish, and read like a person (no em dash)", async () => {
    const src = blankComments(readFileSync("src/components/landing/AboutSection.tsx", "utf8"));
    const pairs = [...src.matchAll(/\bw\("([\w.]+)", "([^"]+)"\)/g)].map((m) => [m[1], m[2]] as const);
    expect(pairs.length).toBeGreaterThan(3);
    expect(pairs.map(([k]) => k)).toEqual([...ABOUT_KEYS]);
    for (const [k, english] of pairs) expect(enLanding[k as keyof typeof enLanding], k).toBe(english);
    for (const k of ABOUT_KEYS) {
      expect(esLanding[k], k).toBeTruthy();
      expect(esLanding[k], k).not.toBe(enLanding[k]);
      expect(`${enLanding[k]} ${esLanding[k]}`, k).not.toMatch(/—/);
    }
    // No street address on a public page (owner rule): the town only, as the footer says.
    expect(enLanding["landing.about.body"]).not.toMatch(/\d/);

    window.localStorage.setItem("helpr_lang", "es");
    render(<MemoryRouter><TrustAndJoin /></MemoryRouter>);
    expect(await screen.findByText(esLanding["landing.about.title"])).toBeTruthy();
  });
});
