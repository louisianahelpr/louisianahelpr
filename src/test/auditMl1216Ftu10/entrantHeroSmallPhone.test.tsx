/**
 * FTU-1495 (first-time user audit 12-3): on a small phone the /25days entry button sat at the fold. Under 640px the
 * hero logo shrinks to 56px with a 14px gap and the entrant eyebrow is hidden (the subhead already gives the dates).
 * jsdom lays nothing out, so this pins the rule and the class it targets; the eyebrow stays for wider screens.
 *
 * @mutate src/pages/sponsor/sponsor.css | .lh25-eyebrow-entrant { display: none; } |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { EntrantHero } from "@/components/sponsor/Sections";
import { sponsorPage as C } from "@/content/sponsorPage";

describe("FTU-1495: the entry button comes up on a small phone", () => {
  const css = readFileSync("src/pages/sponsor/sponsor.css", "utf8");
  const phone = css.slice(css.indexOf("@media (max-width: 639px) {"));
  const block = phone.slice(0, phone.indexOf("\n}\n"));

  it("under 640px the logo is 56px with a 14px gap and the entrant eyebrow is hidden", () => {
    expect(block).toMatch(/\.lh25-logo \{[^}]*width: 56px; height: 56px;[^}]*margin-bottom: 14px;/);
    expect(block).toMatch(/\.lh25-eyebrow-entrant \{ display: none; \}/);
  });

  it("the entrant eyebrow carries the class; the subhead still gives the dates", () => {
    const { container } = render(<MemoryRouter><EntrantHero enterUrl="https://www.facebook.com/louisianahelpr" /></MemoryRouter>);
    const eyebrow = container.querySelector(".lh25-eyebrow-entrant");
    expect(eyebrow?.textContent).toBe(C.entrant.eyebrow);
    expect(C.entrant.subhead).toMatch(/December 1 to 25/);
  });
});
