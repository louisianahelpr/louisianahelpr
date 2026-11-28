/**
 * Phase W (owner 2026-11-27: "checkout should never leave the app/site, like Vinted/Depop"), job tip #8, the client
 * half: with the `embedded_checkout` switch on (website), the tip asks create-payment for an embedded page and opens
 * Stripe's form inside our own sheet; switch off it sends exactly today's request and opens Stripe's hosted page. The
 * server half: src/test/edge/jobTipEmbeddedCheckout.test.ts.
 *
 * @mutate src/components/TipDialog.tsx |     {checkoutPage.sheet} |     {null}
 * @mutate src/components/TipDialog.tsx |       if (data?.paid === true) { | if (data?.paid === "nope") {
 * @mutate src/components/TipDialog.tsx | const askEmbedded = asksForEmbeddedCheckout(embeddedOn) ? { embedded: true } : {}; | const askEmbedded = {};
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

const state = vi.hoisted(() => ({ embeddedOn: false, paid: false, closed: 0, opened: [] as string[], bodies: [] as Array<Record<string, unknown>> }));

vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => key === "embedded_checkout" && state.embeddedOn }));
vi.mock("@/components/payments/EmbeddedCheckoutSheet", () => ({
  default: ({ clientSecret }: { clientSecret: string }) => <div data-testid="embedded-sheet" data-secret={clientSecret} />,
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: async (url: string) => { state.opened.push(url); } }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: async (_name: string, { body }: { body: Record<string, unknown> }) => {
        state.bodies.push(body);
        if (state.paid) return { data: { paid: true }, error: null };
        return body.embedded === true
          ? { data: { client_secret: "cs_test_tip_secret_1", publishable_key: "pk_test_1" }, error: null }
          : { data: { url: "https://checkout.stripe.test/tip" }, error: null };
      },
    },
  },
}));
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: toastSuccess }) }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));

import { TipDialog } from "../TipDialog";

const render = (ui: ReactElement) =>
  rtlRender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

async function sendFive() {
  render(<TipDialog jobId="job-1" open onClose={() => { state.closed++; }} />);
  fireEvent.click(screen.getByRole("button", { name: "$5" }));
  fireEvent.click(screen.getByRole("button", { name: "Pay $5.46" }));
}

describe("TipDialog: phase W embedded page on the website", () => {
  beforeEach(() => {
    state.embeddedOn = false;
    state.paid = false;
    state.closed = 0;
    toastSuccess.mockReset();
    state.opened = [];
    state.bodies = [];
  });

  it("switch on: asks for an embedded page and opens Stripe's form in our own sheet, never Stripe's site", async () => {
    state.embeddedOn = true;
    await sendFive();
    expect((await screen.findByTestId("embedded-sheet")).getAttribute("data-secret")).toBe("cs_test_tip_secret_1");
    expect(state.bodies[0]).toMatchObject({ action: "tip", jobId: "job-1", amount: 5, embedded: true });
    expect(state.opened).toEqual([]);
  });

  it("switch off: exactly today's request (no embedded flag) and Stripe's hosted page", async () => {
    await sendFive();
    await waitFor(() => expect(state.opened).toEqual(["https://checkout.stripe.test/tip"]));
    expect(state.bodies[0]).not.toHaveProperty("embedded");
    expect(screen.queryByTestId("embedded-sheet")).toBeNull();
  });

  it("a page of this same tip that was already paid: good news, the dialog closes, no page opens", async () => {
    state.embeddedOn = true;
    state.paid = true;
    await sendFive();
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Your tip went through."));
    expect(state.closed).toBe(1);
    expect(screen.queryByTestId("embedded-sheet")).toBeNull();
    expect(state.opened).toEqual([]);
  });
});
