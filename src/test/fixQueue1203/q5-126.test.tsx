/**
 * Fix queue 2026-12-03, Q5-126 (the /sponsor page words, part 2 of sponsorPage.ts). One test per finding, named with
 * its id; the copy-only findings share one test.
 *
 * @mutate src/content/sponsorPage.ts |       { icon: "bag", title: "Declutter", | { icon: "home", title: "Homes", body: "x", href: null, soonLabel: "Coming soon" }, { icon: "bag", title: "Declutter",
 * @mutate src/components/sponsor/ClaimSection.tsx | placeholder={F.facebookPlaceholder} /> | placeholder="your Facebook page" />
 * @mutate src/components/sponsor/Sections.tsx |         <Link className="lh25-btn lh25-btn-outline" to="/" data-testid="about-explore"> |         <Link className="lh25-btn lh25-btn-outline" to="/" target="_blank" data-testid="about-explore">
 */
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { sponsorPage } from "@/content/sponsorPage";
import { About } from "@/components/sponsor/Sections";
import { blankComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

afterEach(cleanup);

describe("Q5-126: sponsorPage words", () => {
  it("FTU-1112 FTU-1487: a Declutter card, no Homes card, and Explore the site stays in the app", () => {
    expect(sponsorPage.about.features.map((f) => f.title)).toEqual(["Jobs", "Declutter"]);
    render(<MemoryRouter><About /></MemoryRouter>);
    const explore = screen.getByTestId("about-explore");
    expect(explore.getAttribute("href")).toBe("/");
    expect(explore.getAttribute("target")).toBeNull();
  });

  it("FTU-1118: the Facebook and Instagram fields say why we ask", () => {
    const F = sponsorPage.claim.form;
    expect(F.facebook).toBe("Facebook page link (optional, so we can tag you)");
    expect(F.instagram).toBe("Instagram (optional, so we can tag you)");
    expect(F.facebookPlaceholder).toBe("facebook.com/yourbrand");
    expect(code("src/components/sponsor/ClaimSection.tsx")).toContain("placeholder={F.facebookPlaceholder}");
  });

  it("FTU-1483: the prize hint names no gifts and says the prize is free for the winner", () => {
    const hint = sponsorPage.claim.form.prizeDescriptionHint;
    expect(hint).toBe("Anything you'd like to give: a product, a gift card, a service or an experience. It should be free for the winner (not a discount).");
    expect(hint).not.toMatch(/candle|\$50|e\.g\./);
  });
});
