/**
 * First-time user audit 12-3, sponsor page follow-ups:
 *  - FTU-1483: the prize hint suggests no specific gifts and says the prize is free (not a discount).
 *  - FTU-1484: after a saved sign-up the thank-you thanks the brand and offers one next step (Facebook), and the page
 *    tells its parent so the closing "Donate a prize" banner goes away.
 *  - FTU-1486: "Explore the site" stays in this tab (a router link to /), not a new tab to our own site.
 *  - FTU-1496: the "How do people enter?" answer links the Facebook page.
 *
 * @mutate src/pages/sponsor/SponsorPage.tsx | {signedUp ? null : <FinalCta />} | <FinalCta />
 */
import { freezeSponsorSeason } from "@/test/helpers/sponsorSeason";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { sponsorPage as C } from "@/content/sponsorPage";
import { ClaimSection } from "@/components/sponsor/ClaimSection";
import { About, Faq } from "@/components/sponsor/Sections";
import type { SponsorPublicState } from "@/lib/sponsor/types";

const ST: SponsorPublicState = { on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false };

freezeSponsorSeason();

describe("FTU-1483: the prize hint", () => {
  it("names no specific gift and says the prize is free", () => {
    const hint = C.claim.form.prizeDescriptionHint;
    expect(hint).not.toMatch(/candle|\$50|bundle|e\.g\./i);
    expect(hint).toMatch(/free for the winner/);
    expect(hint).toMatch(/not a discount/);
  });
});

describe("FTU-1484: after the sign-up", () => {
  it("the thank-you thanks the brand, links Facebook, and tells the page it is done", async () => {
    const onDone = vi.fn();
    render(<ClaimSection state={ST} greetingBrand={null} refCode={null} onDone={onDone} onSubmit={async () => ({ ok: true, days: [], anyDay: true })} />);
    fireEvent.change(screen.getByLabelText(C.claim.form.brandName), { target: { value: "Bayou Candles" } });
    fireEvent.change(screen.getByLabelText(C.claim.form.contactName), { target: { value: "Ann Test" } });
    fireEvent.change(screen.getByLabelText(C.claim.form.email), { target: { value: "ann@example.com" } });
    fireEvent.change(screen.getByLabelText(C.claim.form.prizeDescription), { target: { value: "A gift card" } });
    fireEvent.click(screen.getByRole("checkbox", { name: C.claim.anyDay }));
    fireEvent.click(document.getElementById("lh25-agree")!);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: C.claim.form.submit })); });
    expect(screen.getByTestId("sponsor-thanks")).toBeTruthy();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sponsor-thanks-warm").textContent).toBe(C.thankYou.warmThanks);
    expect(screen.getByTestId("sponsor-thanks-facebook").getAttribute("href")).toBe(C.links.facebookPage);
  });

  it("the brand page hides the closing banner once signed up", () => {
    const src = readFileSync("src/pages/sponsor/SponsorPage.tsx", "utf8");
    expect(src).toContain("onDone={() => setSignedUp(true)}");
    expect(src).toContain("{signedUp ? null : <FinalCta />}");
  });
});

describe("FTU-1486 / FTU-1496: links", () => {
  it("'Explore the site' is a same-tab link to /", () => {
    const { container } = render(<MemoryRouter><About /></MemoryRouter>);
    const a = container.querySelector("[data-lh25-explore-site]");
    expect(a?.getAttribute("href")).toBe("/");
    expect(a?.getAttribute("target")).toBeNull();
    expect(a?.textContent).toContain(C.about.websiteButton);
  });

  it("the how-to-enter FAQ answer links the Facebook page", () => {
    const { container } = render(<MemoryRouter><Faq /></MemoryRouter>);
    // Train merge: FaqAnswer (ftu-08) links "our Facebook post" inside the answer, so there is no separate enter link.
    const links = container.querySelectorAll("a[data-faq-link='facebook']");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe(C.links.facebookPage);
  });
});
