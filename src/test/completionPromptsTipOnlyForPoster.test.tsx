/**
 * UX-7 (owner-approved 2026-10-29): the after-completion prompt (CompletionPrompts) now opens for the Helpr
 * too, right after the Mark done that finished the job. Its middle step asks "Add a tip for <name>?", which
 * is a poster's question: a Helpr never tips the poster, and a poster who already tipped is not asked twice.
 * Both skip the tip step. A poster who has not tipped still sees the tip step (control). (JOB-385, 12-03: a skipped
 * review then ends the flow, so these cases now check the tip never shows rather than reaching the share step.)
 *
 * @mutate src/components/CompletionPrompts.tsx |   const offerTip = !isHelper && !alreadyTipped && tipState?.state === "ask"; |   const offerTip = true;
 */
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const HELPR = "00000000-0000-4000-8000-0000000000aa";
const POSTER = "00000000-0000-4000-8000-0000000000bb";

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: { title: "Kitchen clean", budget: 40, is_group_job: false, helpers_needed: 1, helper_id: HELPR }, error: null });
  chain.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
  return {
    supabase: {
      from: () => chain,
      rpc: async (_name: string, args: { user_ids?: string[] }) => ({
        data: (args?.user_ids ?? []).map((id) => ({ user_id: id, is_payout_ready: true })),
        error: null,
      }),
      functions: { invoke: vi.fn() },
    },
  };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticLight: vi.fn() }));
vi.mock("@/hooks/useReferralData", () => ({ fetchReferralData: async () => ({ referralCode: "ABC123" }) }));
vi.mock("@/components/jobDone/JobDoneSummary", () => ({ JobDoneSummary: ({ children }: { children?: ReactNode }) => <>{children}</> }));
// The last step stands in as a marker, so a wait for a sheet to close also waits for the flow to reach its end.
vi.mock("@/components/feedback/NpsPrompt", () => ({ NpsPrompt: () => <div data-testid="nps-step" /> }));

import { CompletionPrompts } from "@/components/CompletionPrompts";

function wrap(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Dismiss the review step the way a person does (Escape closes the dialog → the next step). */
async function skipReview() {
  await screen.findByRole("dialog");
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
}

describe("the completion prompt's tip step is the poster's only (UX-7)", () => {
  it("the Helpr reviewing the poster goes review → share, never the tip", async () => {
    wrap(<CompletionPrompts jobId="job-1" jobTitle="Kitchen clean" revieweeId={POSTER} revieweeName="Pat Poster" userId={HELPR} onDone={vi.fn()} isHelper />);
    expect(await screen.findByText(/How was working for Pat\?/)).toBeTruthy();
    await skipReview();
    // A skipped review ends the flow (JOB-385: no share step after a skipped review), and never via the tip.
    await waitFor(() => {
      expect(screen.getByTestId("nps-step")).toBeTruthy();
      expect(screen.queryByText(/How was working for Pat\?/)).toBeNull();
    });
    expect(screen.queryByText(/Add a tip for/)).toBeNull();
  });

  it("a poster who already tipped goes review → share", async () => {
    wrap(<CompletionPrompts jobId="job-1" jobTitle="Kitchen clean" revieweeId={HELPR} revieweeName="Hallie Helpr" userId={POSTER} onDone={vi.fn()} alreadyTipped />);
    expect(await screen.findByText(/How did Hallie do\?/)).toBeTruthy();
    await skipReview();
    await waitFor(() => {
      expect(screen.getByTestId("nps-step")).toBeTruthy();
      expect(screen.queryByText(/How did Hallie do\?/)).toBeNull();
    });
    expect(screen.queryByText(/Add a tip for/)).toBeNull();
  });

  it("control: a poster who has not tipped is offered the tip after the review", async () => {
    wrap(<CompletionPrompts jobId="job-1" jobTitle="Kitchen clean" revieweeId={HELPR} revieweeName="Hallie Helpr" userId={POSTER} onDone={vi.fn()} />);
    expect(await screen.findByText(/How did Hallie do\?/)).toBeTruthy();
    await skipReview();
    expect(await screen.findByText("Add a tip for Hallie?")).toBeTruthy();
  });
});
