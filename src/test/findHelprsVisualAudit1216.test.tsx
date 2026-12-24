/**
 * Visual audit 12-3 (lane vis-02, 12-16) on Find a Helpr (/helprs):
 *   V-164: the card's Offer a job is an outline button, the photo 56px and the name larger, so the person leads;
 *   V-167: "New" says "No reviews yet", and a one-line key says what ID verified means;
 *   V-168: skill tags are 13px with a darker border, and "+N more" is a chip like them.
 *
 * @mutate src/pages/helprs/FindHelprs.tsx | w("pub.helprs.noReviews", "No reviews yet") | w("pub.helprs.noReviews", "New")
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const MANY = ["Cleaning", "Moving", "Yard work", "Painting", "Errands", "Pet care", "Delivery"];
const HELPRS = [
  { user_id: "11111111-2222-4333-8444-555566667777", full_name: "Rita T.", avatar_url: null, skills: MANY.join(", "), town: "Lafayette", parish: "Lafayette", is_id_verified: true },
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

async function cards() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/helprs"]}>
        <Routes><Route path="*" element={<FindHelprs />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.findAllByTestId("find-helprs-card");
}

describe("visual audit 12-3 on /helprs", () => {
  it("V-164: Offer Rita a job (JOB-182) is an outline button; the name is the larger type", async () => {
    const [rita] = await cards();
    const offer = within(rita).getByRole("button", { name: /^Offer (Rita )?a job$/ });
    expect(offer.className).toMatch(/\bborder\b/);
    expect(offer.getAttribute("class")).not.toMatch(/bg-primary\b/);
    const name = within(rita).getAllByRole("link").find((a) => a.textContent?.startsWith("Rita T."))!;
    expect(name.className).toMatch(/text-ds-18/);
  });

  it("V-167: no-review cards say 'No reviews yet', and the ID verified key is above the list", async () => {
    const [rita] = await cards();
    expect(rita.querySelector("[data-helpr-new]")?.textContent).toBe("No reviews yet");
    expect(document.querySelector("[data-helprs-id-key]")?.textContent).toMatch(/^ID verified: Their ID and a selfie were checked/);
  });

  it("V-168: tags are 13px with a darker border; '+N more' is a chip too", async () => {
    const [rita] = await cards();
    const tags = within(within(rita).getByRole("list", { name: "Skills" })).getAllByRole("listitem");
    expect(tags[0].className).toMatch(/text-ds-13/);
    expect(tags[0].className).toMatch(/border-foreground\/30/);
    expect(within(rita).getByRole("button", { name: "+3 more" }).className).toMatch(/rounded-full/);
  });
});
