/**
 * V-161 (first-time audit 12-03, visual High): /helprs said "at your price" but never what using it costs, so a careful
 * first-timer would not press "Offer a job". The page now says looking is free, the full total shows before paying and
 * the payment is held until the work is done, with a "See fees" link to /fees. No job fee rate (membersSeeNoFeeWords).
 *
 * @mutate src/pages/helprs/FindHelprs.tsx | <Link to="/fees" className="link-standard font-semibold" data-helprs-fees-link=""> | <Link to="/help" className="link-standard font-semibold" data-helprs-fees-link="">
 * @mutate src/pages/helprs/FindHelprs.tsx |         <p className="text-ds-13 text-muted-foreground" data-helprs-cost=""> |         <p hidden className="text-ds-13 text-muted-foreground" data-helprs-cost="">
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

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

afterEach(cleanup);

describe("V-161: Find a Helpr says what it costs", () => {
  it("shows the cost line under the intro with a See fees link to /fees", () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/helprs"]}><FindHelprs /></MemoryRouter>
      </QueryClientProvider>,
    );
    const line = container.querySelector<HTMLElement>("[data-helprs-cost]");
    expect(line).toBeTruthy();
    expect(line!.hidden).toBe(false);
    expect(line!.textContent).toMatch(/^Looking is free\./);
    expect(line!.textContent).toMatch(/full total before you pay/);
    // Members see no job fee rate or number (membersSeeNoFeeWords).
    expect(line!.textContent).not.toMatch(/\d\s*%|\$\s*\d/);
    const link = line!.querySelector("a[data-helprs-fees-link]");
    expect(link?.getAttribute("href")).toBe("/fees");
    expect(link?.textContent).toBe("See fees");
  });
});
