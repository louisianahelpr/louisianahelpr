/**
 * GRO-12 (audit 12-27): "Tell us what you need" is three boxes that open the support form with those words in it. The
 * person reads them there and presses Send; nothing is sent by the boxes, and nothing typed goes in the address.
 *
 * @mutate src/components/jobs/TellUsNeed.tsx | navigate(NEED_SUPPORT_PATH, { state: { need: | navigate(`/support?message=${what}`, { state: { need:
 * @mutate src/components/support/SupportForm.tsx |     ...needDraft(arrivedWith),\n |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ sent: [] as { name: string; body: Record<string, unknown> }[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: [], error: null }),
    functions: { invoke: async (name: string, o: { body: Record<string, unknown> }) => { h.sent.push({ name, body: o.body }); return { data: { success: true }, error: null }; } },
    auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
  },
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: null, isLoading: false }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import TellUsNeed from "@/components/jobs/TellUsNeed";
import { SupportForm } from "@/components/support/SupportForm";
import { needDraft } from "@/components/support/supportDraft";

function Support() {
  const { pathname, search } = useLocation();
  return <><p data-testid="address">{pathname + search}</p><SupportForm /></>;
}
const show = (ui: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/browse"]}>
      <Routes><Route path="/browse" element={ui} /><Route path="/support" element={<Support />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
const fill = (what: string, town: string, contact: string) => {
  fireEvent.click(screen.getByRole("button", { name: "Tell us what you need" }));
  fireEvent.change(screen.getByLabelText("What do you need done?"), { target: { value: what } });
  if (town) fireEvent.change(screen.getByLabelText("Your town"), { target: { value: town } });
  fireEvent.change(screen.getByLabelText("Your phone or email"), { target: { value: contact } });
};

beforeEach(() => { h.sent.length = 0; });
afterEach(cleanup);

describe("GRO-12: three boxes that lead to the support form", () => {
  it("opens the form with the words in it, sends nothing, and keeps them out of the address", async () => {
    show(<TellUsNeed town="Lafayette" />);
    fill("Haul off a couch", "", "ann@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    const address = (await screen.findByTestId("address")).textContent ?? "";
    expect(address).toBe("/support?topic=job&subject=Help%20me%20post%20a%20job");
    expect(screen.getByDisplayValue(/^Haul off a couch\s+Town: Lafayette\s+Reach me at: ann@example\.com$/)).toBeTruthy();
    expect(screen.getByDisplayValue("ann@example.com")).toBeTruthy();
    expect(h.sent).toEqual([]);
    // The person's own tap on Send is what reaches the team, through the form's own path.
    fireEvent.change(document.getElementById("support-name")!, { target: { value: "Ann Lee" } });
    fireEvent.submit(document.querySelector("form")!);
    await waitFor(() => expect(h.sent.map((s) => s.name)).toEqual(["contact-support"]));
    expect(h.sent[0].body).toMatchObject({ topic: "job", subject: "Help me post a job", email: "ann@example.com" });
  });

  it("waits for all three boxes, and a phone number stays in the message", () => {
    show(<TellUsNeed />);
    fill("Mow", "", "");
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    expect(needDraft({ need: { what: "Mow", town: "Abbeville", contact: "a phone" } })).toEqual({ message: "Mow\n\nTown: Abbeville\nReach me at: a phone", email: "" });
    for (const other of [null, undefined, {}, { need: "x" }, { need: { town: "Abbeville" } }]) expect(needDraft(other)).toBeNull();
  });
});
