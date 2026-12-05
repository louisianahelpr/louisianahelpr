/**
 * Fix queue 2026-12-03, Q5-123 (/25days and the sponsor page sections). One test per finding, named with its id;
 * copy-only and style-only findings share one test. Moved out of fqq/Q5-127-1203 (review 12-5: one packet per branch).
 *
 * @mutate src/components/sponsor/Sections.tsx |       const prize = withAlcoholNote(GENERIC_PRIZE.test(short) ? clean : short); |       const prize = withAlcoholNote(short);
 * @mutate src/components/sponsor/Sections.tsx | prizes: withoutShorterCopies([...prizes]) | prizes: [...prizes]
 * @mutate src/components/sponsor/Sections.tsx |   if (countdown(Date.now()).phase === "over") { |   if (false) {
 * @mutate src/components/sponsor/Sections.tsx |   if (done) return null; |   void done;
 * @mutate src/components/sponsor/Sections.tsx |   if (parts.length === 1) return <Txt text={text} />; |   return <Txt text={text} />;
 */
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sponsorPage } from "@/content/sponsorPage";
import { About, EntrantHero, Faq, FinalCta, Footer, publicPartners } from "@/components/sponsor/Sections";
import { giveawayLinkShows } from "@/lib/giveawayFooterLink.mjs";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { blankComments, blankCssComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const code = (p: string) => blankComments(read(p));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const inRouter = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("Q5-123: /25days and the sponsor page sections", () => {
  it("V-574 V-578: sentence-case one-line hero buttons and 'businesses and brands'", () => {
    expect(sponsorPage.entrant.enterCta).toBe("Entry details on Facebook");
    expect(sponsorPage.entrant.subhead).toContain("Louisiana businesses and brands are giving away gifts");
    const css = blankCssComments(read("src/pages/sponsor/sponsor.css"));
    expect(css).toContain(".lh25 .lh25-hero-ctas .lh25-btn { text-transform: none;");
  });

  it("V-575 V-577 FTU-1101: the lineup drops the tracker's notes and a brand's shorter duplicate prize, and keeps the brand on a generic gift", () => {
    const partners = publicPartners();
    expect(partners.length).toBeGreaterThan(20);
    const prizes = partners.flatMap((p) => p.prizes);
    for (const t of prizes) expect(t).not.toMatch(/\((one (set )?(each|per) day|one per winner[^)]*|ships to winner|digital, emailed by the sponsor)\)|\sper winner$/i);
    expect(partners.find((p) => p.brand === "Mind the Skin Labs")?.prizes).toEqual(["1 pack Signal (pre-flare patch) + 1 pack Surge (active-flare patch)"]);
    expect(partners.find((p) => p.brand === "Mary Kay")?.prizes).toEqual(["Mary Kay gift set"]);
    expect(partners.find((p) => p.brand === "Active Beauty")?.prizes).toEqual(["Active Beauty gift"]);
    expect(partners.find((p) => p.brand === "Oyu Botanica")?.prizes).toEqual(["Winter Radiance Duo stocking stuffer"]);
  });

  it("V-580 FTU-1486: the footer's website is an in-app link and the pipes hide on a phone", () => {
    const { container } = inRouter(<Footer />);
    const site = screen.getByTestId("footer-website");
    expect(site.getAttribute("href")).toBe("/");
    expect(site.getAttribute("target")).toBeNull();
    expect(container.querySelectorAll(".lh25-footer-brand .lh25-footer-sep").length).toBe(2);
    expect(blankCssComments(read("src/pages/sponsor/sponsor.css"))).toMatch(/@media \(max-width: 639px\) \{\s*\.lh25-footer-brand \{ display: flex; flex-direction: column;[^}]*\}\s*\.lh25-footer-sep \{ display: none; \}/);
  });

  it("FTU-0064: Explore the site opens our home in the same tab, and the site footer links back to /25days while it runs", () => {
    inRouter(<About />);
    const explore = screen.getByTestId("about-explore");
    expect(explore.getAttribute("href")).toBe("/");
    expect(explore.getAttribute("target")).toBeNull();
    expect(code("src/components/Footer.tsx")).toContain("{giveawayLinkShows() && (");
    expect(giveawayLinkShows(Date.parse("2026-12-25T23:00:00-06:00"))).toBe(true);
    expect(giveawayLinkShows(Date.parse("2026-12-26T00:00:00-06:00"))).toBe(false);
    expect(enPublic["footer.25days"]).toBe("25 Days of Giveaways");
    expect((esPublic as Record<string, string>)["footer.25days"]).toBe("25 Días de sorteos");
  });

  it("FTU-1108 FTU-1496: the FAQ links 'our Facebook post' and the email, same words", () => {
    inRouter(<Faq />);
    const fb = screen.getByTestId("faq-facebook-link");
    expect(fb.getAttribute("href")).toBe(sponsorPage.links.facebookPage);
    expect(fb.closest("p")?.textContent).toBe("How to enter is on our Facebook post.");
    expect(screen.getByTestId("faq-email-link").getAttribute("href")).toBe(`mailto:${sponsorPage.links.email}`);
  });

  it("FTU-1484: a brand that signed up gets no 'Join the Giveaways' banner, and the thank-you has a next step", () => {
    const { container, rerender } = inRouter(<FinalCta />);
    expect(container.textContent).toContain(sponsorPage.finalCta.button);
    rerender(<MemoryRouter><FinalCta done /></MemoryRouter>);
    expect(container.textContent).not.toContain(sponsorPage.finalCta.button);
    const claim = code("src/components/sponsor/ClaimSection.tsx");
    expect(claim).toContain("onDone?.();");
    expect(claim).toContain('data-testid="sponsor-thanks-follow">{C.thankYouNext.follow}</a>');
    expect(code("src/pages/sponsor/SponsorPage.tsx")).toContain("<FinalCta done={signedUp} />");
  });

  it("FTU-1485: after Dec 25 the /25days hero thanks everyone and points to the winners, with no entry button", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-27T18:00:00Z"));
    const { container } = inRouter(<EntrantHero enterUrl="https://www.facebook.com/share/p/entry-post" />);
    expect(container.textContent).toContain("Thank you, Louisiana!");
    expect(container.textContent).not.toContain(sponsorPage.entrant.headlineLead);
    expect(screen.queryByTestId("giveaway-enter")).toBeNull();
    expect(screen.getByTestId("giveaway-winners").textContent).toBe("See the winners on Facebook");
    vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
    cleanup();
    inRouter(<EntrantHero enterUrl="https://www.facebook.com/share/p/entry-post" />);
    expect(screen.getByTestId("giveaway-enter")).toBeTruthy();
  });
});

