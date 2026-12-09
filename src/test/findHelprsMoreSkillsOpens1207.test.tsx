/**
 * Exec review 12-07 E8: on Find a Helpr (/helprs) a card with more than four skills read "+8 more" as plain text, so a
 * visitor could never see the rest. It is a button (tap-44, aria-expanded) that shows every skill, then "Fewer".
 *
 * @mutate src/pages/helprs/FindHelprs.tsx | {(skillsOpen ? f.allSkills : f.skills).map((s) => ( | {f.skills.map((s) => (
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const MANY = ["Cleaning", "Moving", "Yard work", "Painting", "Errands", "Pet care", "Delivery"];
const HELPRS = [
  { user_id: "11111111-2222-4333-8444-555566667777", full_name: "Rita T.", avatar_url: null, skills: MANY.join(", "), town: "Lafayette", parish: "Lafayette", is_id_verified: false },
  { user_id: "21111111-2222-4333-8444-555566667777", full_name: "Sam B.", avatar_url: null, skills: "Moving", town: "Abbeville", parish: "Vermilion", is_id_verified: false },
];

vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string) => ({ data: name === "find_helprs" ? HELPRS : [], error: null }),
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }), getSession: async () => ({ data: { session: null }, error: null }) },
  },
}));

import FindHelprs from "@/pages/helprs/FindHelprs";

afterEach(cleanup);

describe("E8 a Helpr card's '+N more' opens every skill", () => {
  it("tapping '+3 more' shows all the skills, and 'Fewer' folds them back", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/helprs"]}>
          <Routes><Route path="*" element={<FindHelprs />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const cards = await screen.findAllByTestId("find-helprs-card");
    expect(cards.length).toBe(HELPRS.length);
    const rita = cards[0];
    const skillList = () => within(rita).getByRole("list", { name: "Skills" });
    const chipTexts = () => within(skillList()).queryAllByRole("listitem").map((li) => li.textContent ?? "").filter((t) => MANY.includes(t));
    expect(chipTexts().length).toBe(4);
    expect(chipTexts().length).toBeGreaterThan(0);

    const more = within(rita).getByRole("button", { name: "+3 more" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect((more.getAttribute("class") ?? "").split(/\s+/)).toContain("tap-44");
    fireEvent.click(more);

    expect(chipTexts()).toEqual(MANY);
    const fewer = within(rita).getByRole("button", { name: "Fewer" });
    expect(fewer.getAttribute("aria-expanded")).toBe("true");
    // Only the tapped card opens.
    expect(within(cards[1]).queryByRole("button", { name: /more|Fewer/ })).toBeNull();

    fireEvent.click(fewer);
    expect(chipTexts().length).toBe(4);
  });
});
