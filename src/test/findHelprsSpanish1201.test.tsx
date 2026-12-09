/**
 * Whole-app walk 12-1 #163: /helprs (footer "Buscar un Helpr") in Spanish kept its intro, every skill chip
 * ("Cleaning", "Yard work") and its search names English. The chip's URL value stays the saved English label.
 *
 * @mutate src/pages/helprs/FindHelprs.tsx |   return v ? w(`jc.${v}`, label) : label; |   return label;
 * Q4-77 (FTU-0206): the intro no longer says "near you" (no town means all of Louisiana); it reads pub.helprs.intro2.
 * @mutate src/pages/helprs/FindHelprs.tsx |           {w("pub.helprs.intro2", "Pick a skill, add your town, then offer someone your job at your price. If they pass, it opens to everyone.")} |           Pick a skill, add your town, then offer someone your job at your price. If they pass, it opens to everyone.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { es } from "@/lib/i18n/es";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: [], error: null }),
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }), getSession: async () => ({ data: { session: null }, error: null }) },
  },
}));

import FindHelprs from "@/pages/helprs/FindHelprs";

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

let search = "";
function Where() {
  search = useLocation().search;
  return null;
}

describe("walk 12-1 #163 /helprs in Spanish", () => {
  it("the intro, the skill chips and the search name are Spanish; a chip still filters by its saved English label", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/helprs"]}>
          <Routes><Route path="*" element={<><FindHelprs /><Where /></>} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("radio", { name: "Cleaning" })).toBeTruthy();
    await act(async () => {
      setLang("es");
      await ensureLangLoaded();
    });
    expect(screen.getByText(es["pub.helprs.intro2"])).toBeTruthy();
    expect(screen.queryByText(/Pick a skill, add your town/)).toBeNull();
    expect(screen.queryByRole("radio", { name: "Cleaning" })).toBeNull();
    const limpieza = screen.getByRole("radio", { name: es["jc.cleaning"] });
    expect(screen.getByRole("radio", { name: es["jc.yard_work"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: es["pub.helprs.byTown"] })).toBeTruthy();
    fireEvent.click(limpieza);
    expect(new URLSearchParams(search).get("skill")).toBe("Cleaning");
  });
});
