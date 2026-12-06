/**
 * Fix queue 1203 Q4-17, V-213 (review 12-3): a guest on a Declutter item page reads the pickup hours and the
 * questions and answers, through the anon-only guest reads (20261204054627), never the members' reads.
 * Server half: src/test/pglite/declutterGuestItemReads.pglite.mjs (city only, no label, no address, no asker,
 * only for an item a guest may open; red without the migration and on planted defects).
 *
 * Renders the REAL DeclutterQuestions and ItemPickupBlock over a fake supabase.rpc that records which RPC was called.
 *
 * @mutate src/components/declutter/DeclutterQuestions.tsx |     queryFn: () => (guest ? fetchGuestQuestions(itemId) : fetchQuestions(itemId)), |     queryFn: () => fetchQuestions(itemId),
 * @mutate src/components/declutter/ItemPickupBlock.tsx | queryFn: () => fetchItemPickupPlaces(itemId, guest), | queryFn: () => fetchItemPickupPlaces(itemId),
 * @mutate src/components/declutter/ItemPickupBlock.tsx |     queryFn: () => fetchItemPickupWindows(itemId, guest), |     queryFn: () => fetchItemPickupWindows(itemId),
 * @mutate src/lib/declutter/porchPlaces.ts |   if (guest) { |   if (false) {
 * @mutate src/components/declutter/DeclutterItemView.tsx |             readTimes={forSale} |             readTimes={forSale && !!user}
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const st = vi.hoisted(() => ({
  calls: [] as string[],
  user: null as { id: string } | null,
  labelIds: [] as string[][],
  data: {} as Record<string, unknown>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string) => {
      st.calls.push(fn);
      return Promise.resolve({ data: st.data[fn] ?? null, error: fn in st.data ? null : { message: "permission denied", code: "42501" } });
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { handovers: ["porch"] }, error: null }) }) }),
    }),
  },
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: st.user, isReady: true }) }));
vi.mock("@/lib/declutter/managerMode", () => ({
  useManagerLabels: (_k: string, ids: string[]) => { st.labelIds.push(ids); return { data: undefined }; },
}));

import { DeclutterQuestions } from "@/components/declutter/DeclutterQuestions";
import { ItemPickupBlock } from "@/components/declutter/ItemPickupBlock";

const ID = "11136d8c-5248-49ec-b944-77728e6701ea";
const wrap = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  cleanup();
  st.calls = [];
  st.user = null;
  st.labelIds = [];
  st.data = {
    declutter_guest_item_questions: [
      { id: "q1", item_id: ID, question: "Does it fold flat?", answer: "Yes, it folds.", answered_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z" },
      { id: "q2", item_id: ID, question: "Still have it?", answer: null, answered_at: null, created_at: "2026-12-02T00:00:00Z" },
    ],
    declutter_guest_seller_first_name: "Courtney",
    declutter_guest_item_pickup_places: [{ label: null, area: "New Iberia", weekdays: [1], windows: [{ weekday: 1, starts: "09:00", ends: "17:00" }] }],
    declutter_guest_item_pickup_windows: [],
  };
});

describe("V-213: a guest reads the item's questions and pickup hours", () => {
  it("the guest Questions list shows each question and answer, read-only, from the guest read", async () => {
    wrap(<DeclutterQuestions itemId={ID} sellerId="seller" isSeller={false} canAsk={false} guest offers={false} />);
    expect(await screen.findByText("Does it fold flat?")).toBeTruthy();
    expect(screen.getByText("Still have it?")).toBeTruthy();
    expect(screen.getByText(/Yes, it folds\./)).toBeTruthy();
    // The answer is signed with the guest read's first name (the members-only seller card is never asked).
    await waitFor(() => expect(screen.getByText(/waiting for Courtney/)).toBeTruthy());
    expect(screen.getByText(/— Courtney/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Questions/ }).textContent).toMatch(/2/);
    expect(st.calls).toContain("declutter_guest_item_questions");
    expect(st.calls).not.toContain("declutter_item_questions");
    expect(st.calls).not.toContain("declutter_my_question_ids");
    expect(st.calls).not.toContain("declutter_seller_card");
    // Read-only: no ask box, no Report buttons, no Answer button, no manager-label read.
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(st.labelIds.every((ids) => ids.length === 0)).toBe(true);
  });

  it("the guest pickup block reads the guest places and shows the city's hours", async () => {
    wrap(<ItemPickupBlock itemId={ID} sellerId="seller" guest porchOk areaLabel="Mid City" free={false} isSeller={false} showAddressNote readTimes />);
    await waitFor(() => expect(document.querySelector('[data-item-pickup-hours="porch"]')).toBeTruthy());
    expect(document.querySelector('[data-item-pickup-hours="porch"]')?.textContent).toMatch(/9/);
    expect(screen.getByText(/New Iberia/)).toBeTruthy();
    expect(st.calls).toContain("declutter_guest_item_pickup_places");
    expect(st.calls).not.toContain("declutter_item_pickup_places");
    expect(st.calls).not.toContain("declutter_item_pickup_windows");
  });

  it("a member's pickup block still uses the member read", async () => {
    st.user = { id: "buyer" };
    st.data = { declutter_item_pickup_places: [{ label: null, area: "New Iberia", weekdays: [1], windows: [{ weekday: 1, starts: "09:00", ends: "17:00" }] }], declutter_item_pickup_windows: [] };
    wrap(<ItemPickupBlock itemId={ID} sellerId="seller" guest={false} porchOk areaLabel="Mid City" free={false} isSeller={false} showAddressNote readTimes />);
    await waitFor(() => expect(document.querySelector('[data-item-pickup-hours="porch"]')).toBeTruthy());
    expect(st.calls).toContain("declutter_item_pickup_places");
    expect(st.calls).not.toContain("declutter_guest_item_pickup_places");
  });
});
