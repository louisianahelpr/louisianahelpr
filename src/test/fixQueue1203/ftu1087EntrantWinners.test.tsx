/**
 * FTU-1087 (first-time-user audit 12-03, High): /25days never said how winners are announced, or warned that we never
 * ask a winner for money, while a giveaway tagging 100+ businesses draws fake "you won, pay shipping" accounts. The
 * entrant hero now says where winners are announced, who contacts them, and that a prize never costs anything.
 *
 * @mutate src/components/sponsor/EntrantWinnersNote.tsx |       <p>{E.winners.contact}</p> |
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));

import { EntrantHero } from "@/components/sponsor/Sections";
import { sponsorPage } from "@/content/sponsorPage";

describe("FTU-1087: /25days tells entrants how winners are told, and warns about fake winner messages", () => {
  it("the hero shows the winners block with the Facebook link and the never-pay line", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/25days"]}>
        <EntrantHero enterUrl="https://www.facebook.com/share/p/entry-post" />
      </MemoryRouter>,
    );
    const box = container.querySelector("[data-testid='entrant-winners']") as HTMLElement;
    expect(box).not.toBeNull();
    const text = box.textContent ?? "";
    expect(text.length).toBeGreaterThan(100);
    expect(text).toContain("How you'll know you won");
    expect(text).toContain("announce them on our Facebook page");
    expect(text).toContain("We'll never ask you to pay, or for a card or bank number, to get your prize.");
    expect(box.querySelector("[data-testid='entrant-winners-link']")?.getAttribute("href")).toBe(sponsorPage.links.facebookPage);
    expect(text).not.toMatch(/\brules\b|at random|\bdrawing\b/i);
  });
});
