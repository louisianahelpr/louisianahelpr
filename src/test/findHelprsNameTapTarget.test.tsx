/**
 * Polish 12-02 #188: on Find a Helpr (/helprs) the Helpr's name is the link to their profile, and its tap target was
 * only about 24px tall. It carries `tap-44` (src/index.css: a 44px ::after hit area that changes no layout), never
 * min-h-11, which would grow the card row.
 *
 * @mutate src/pages/helprs/FindHelprs.tsx | className="tap-44 inline-flex flex-wrap items-center gap-1.5 font-sans text-ds-16 font-bold text-foreground link-standard" | className="inline-flex flex-wrap items-center gap-1.5 font-sans text-ds-16 font-bold text-foreground link-standard"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const HELPRS = [
  { user_id: "11111111-2222-4333-8444-555566667777", full_name: "Rita T.", avatar_url: null, skills: "Cleaning", town: "Lafayette", parish: "Lafayette", is_id_verified: true },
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

describe("#188 the Helpr's name on /helprs is a 44px tap target", () => {
  it("each card's name link has tap-44 and no min-h-11", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/helprs"]}>
          <Routes><Route path="*" element={<FindHelprs />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const cards = await screen.findAllByTestId("find-helprs-card");
    expect(cards.length).toBe(HELPRS.length);
    for (const name of ["Rita T.", "Sam B."]) {
      const link = screen.getByText(name).closest("a");
      expect(link).not.toBeNull();
      const classes = (link?.getAttribute("class") ?? "").split(/\s+/);
      expect(classes).toContain("tap-44");
      expect(classes).not.toContain("min-h-11");
      expect(link?.getAttribute("href")).toMatch(/^\/(user|u)\//);
    }
  });
});
