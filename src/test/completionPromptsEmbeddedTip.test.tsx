/**
 * Phase W (owner 2026-11-27), job tip #8 from the Job done prompt (CompletionPrompts): with the `embedded_checkout`
 * switch on (website) the tip asks create-payment for an embedded page and opens Stripe's form in our own sheet;
 * switch off it sends today's request and opens Stripe's hosted page.
 *
 * @mutate src/components/CompletionPrompts.tsx |       {checkoutPage.sheet} |       {null}
 * @mutate src/components/CompletionPrompts.tsx | toast(wordInLang("jdn.tipWent", "Your tip went through.")); setStep(afterTipStep); return; | toast(wordInLang("jdn.tipWent", "Your tip went through.")); return;
 * @mutate src/components/CompletionPrompts.tsx | const askEmbedded = asksForEmbeddedCheckout(embeddedOn) ? { embedded: true } : {}; | const askEmbedded = {};
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";

const HELPR = "00000000-0000-4000-8000-0000000000aa";
const POSTER = "00000000-0000-4000-8000-0000000000bb";

const state = vi.hoisted(() => ({ embeddedOn: false, paid: false, closeHosted: false, opened: [] as string[], bodies: [] as Array<Record<string, unknown>> }));

vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => key === "embedded_checkout" && state.embeddedOn }));
vi.mock("@/components/payments/EmbeddedCheckoutSheet", () => ({
  default: ({ clientSecret }: { clientSecret: string }) => <div data-testid="embedded-sheet" data-secret={clientSecret} />,
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: async (url: string, onClose?: () => void) => { state.opened.push(url); if (state.closeHosted) onClose?.(); } }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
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
      functions: {
        invoke: async (_name: string, { body }: { body: Record<string, unknown> }) => {
          state.bodies.push(body);
          if (state.paid) return { data: { paid: true }, error: null };
          return body.embedded === true
            ? { data: { client_secret: "cs_test_tip_secret_2", publishable_key: "pk_test_1" }, error: null }
            : { data: { url: "https://checkout.stripe.test/tip2" }, error: null };
        },
      },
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
  return render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

async function tipFromJobDone() {
  wrap(<CompletionPrompts jobId="job-1" jobTitle="Kitchen clean" revieweeId={HELPR} revieweeName="Hallie Helpr" userId={POSTER} onDone={vi.fn()} />);
  await screen.findByRole("dialog");
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  expect(await screen.findByText("Add a tip for Hallie?")).toBeTruthy();
  const pick = screen.getAllByRole("button").find((b) => /^\$\d+$/.test(b.textContent ?? "") || /^\d+%/.test(b.textContent ?? ""));
  expect(pick, "a tip preset").toBeTruthy();
  fireEvent.click(pick!);
  fireEvent.click(await screen.findByRole("button", { name: /^Pay \$/ }));
}

describe("CompletionPrompts tip: phase W embedded page on the website", () => {
  beforeEach(() => {
    state.embeddedOn = false;
    state.paid = false;
    state.closeHosted = false;
    state.opened = [];
    state.bodies = [];
  });

  it("switch on: asks for an embedded page and opens Stripe's form in our own sheet", async () => {
    state.embeddedOn = true;
    await tipFromJobDone();
    expect((await screen.findByTestId("embedded-sheet")).getAttribute("data-secret")).toBe("cs_test_tip_secret_2");
    expect(state.bodies[0]).toMatchObject({ action: "tip", jobId: "job-1", embedded: true });
    expect(state.opened).toEqual([]);
  });

  it("switch off: today's request and Stripe's hosted page", async () => {
    await tipFromJobDone();
    await waitFor(() => expect(state.opened).toEqual(["https://checkout.stripe.test/tip2"]));
    expect(state.bodies[0]).not.toHaveProperty("embedded");
  });

  // JOB-385 / FTU-0422 (audit 12-03): the review here was skipped, so the step after the tip is the last one (no
  // "tell a friend" after a skipped or low review); the tip sheet must still close and move on.
  it("a page of this same tip that was already paid: good news, and the prompt moves on past the tip", async () => {
    state.embeddedOn = true;
    state.paid = true;
    await tipFromJobDone();
    await waitFor(() => {
      expect(screen.getByTestId("nps-step")).toBeTruthy();
      expect(screen.queryByText("Add a tip for Hallie?")).toBeNull();
    });
    expect(screen.queryByTestId("embedded-sheet")).toBeNull();
  });

  // JOB-390: the in-app browser closing after payment used to leave "Add a tip" and its Pay button on screen.
  it("when Stripe's hosted page closes, the prompt moves on past the tip", async () => {
    state.closeHosted = true;
    await tipFromJobDone();
    await waitFor(() => {
      expect(screen.getByTestId("nps-step")).toBeTruthy();
      expect(screen.queryByText("Add a tip for Hallie?")).toBeNull();
    });
  });
});
