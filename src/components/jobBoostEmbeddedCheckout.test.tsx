/**
 * JOB-109, the client half of boosting inside the site (JobBoostDialog). The sheet itself is stubbed; the server half
 * is src/test/edge/boostEmbeddedCheckout.test.ts.
 *
 * @mutate src/components/JobBoostDialog.tsx | ...(embedded ? { embedded: true } : {}) | embedded: true
 * @mutate src/components/JobBoostDialog.tsx | embedded ? hostedBoostPage : undefined | undefined
 * @mutate src/components/JobBoostDialog.tsx |     {checkoutPage.sheet} |
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({ on: true, native: false, sheetFails: false, refuse: "", bodies: [] as Array<Record<string, unknown>> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: async (_fn: string, { body }: { body: Record<string, unknown> }) => {
    state.bodies.push(body);
    if (state.refuse) return { data: { error: state.refuse }, error: null };
    return body.embedded === true
      ? { data: { client_secret: "cs_test_boost_secret_1", publishable_key: "pk_test_1" }, error: null }
      : { data: { url: "https://checkout.stripe.com/c/boost" }, error: null };
  } } },
}));
vi.mock("@/hooks/useFeature", async (orig) => ({ ...(await orig<object>()), useFeature: (k: string) => k === "embedded_checkout" && state.on }));
vi.mock("@/hooks/useMembershipsOn", () => ({ useMembershipsOn: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: { subscription_tier: "free" }, refresh: vi.fn() }) }));
vi.mock("@/lib/nativeInit", () => ({ get isNativePlatform() { return state.native; } }));
vi.mock("@/lib/loadModule", async (orig) => ({
  ...(await orig<object>()),
  loadModule: async (load: () => Promise<unknown>) => { if (state.sheetFails) throw new Error("chunk gone"); return load(); },
}));
vi.mock("@/components/payments/EmbeddedCheckoutSheet", () => ({
  default: (p: { clientSecret: string; onClose: () => void; onUseHosted?: () => Promise<boolean> }) => (
    <div data-testid="sheet" data-secret={p.clientSecret}>
      <button onClick={p.onClose}>close sheet</button>
      {p.onUseHosted ? <button onClick={() => void p.onUseHosted?.()}>use hosted</button> : null}
    </div>
  ),
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => {}) }));

import { toast } from "sonner";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { JobBoostDialog } from "@/components/JobBoostDialog";

const HOSTED = "https://checkout.stripe.com/c/boost";
const onClose = vi.fn();
const onBoosted = vi.fn();
const press = () => fireEvent.click(screen.getByRole("button", { name: /^Boost for/, hidden: true }));
const show = () => render(<MemoryRouter><JobBoostDialog jobId="job-1" open onClose={onClose} onBoosted={onBoosted} /></MemoryRouter>);

describe("JobBoostDialog: paying inside the site", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(state, { on: true, native: false, sheetFails: false, refuse: "", bodies: [] });
  });

  it("opens Stripe's form in our sheet; a double press asks once; closing refetches", async () => {
    show();
    const button = screen.getByRole("button", { name: /^Boost for/, hidden: true });
    fireEvent.click(button); fireEvent.click(button);
    expect((await screen.findByTestId("sheet")).dataset.secret).toBe("cs_test_boost_secret_1");
    expect(state.bodies).toHaveLength(1);
    expect(openExternalUrl).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("close sheet"));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onBoosted).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("sheet")).toBeNull();
  });

  it.each([{ on: false, native: false }, { on: true, native: true }])("switch $on, native $native: today's request and page", async (s) => {
    Object.assign(state, s);
    show(); press();
    await waitFor(() => expect(openExternalUrl).toHaveBeenCalledWith(HOSTED, expect.any(Function)));
    expect(state.bodies).toHaveLength(1);
    expect(state.bodies[0]).not.toHaveProperty("embedded");
  });

  it("falls back to Stripe's page when our sheet cannot be downloaded", async () => {
    state.sheetFails = true;
    show(); press();
    await waitFor(() => expect(openExternalUrl).toHaveBeenCalledWith(HOSTED, expect.any(Function)));
    const { embedded, ...rest } = state.bodies[0];
    expect(embedded).toBe(true);
    expect(state.bodies[1]).toEqual(rest);
  });

  it("the sheet's own button opens Stripe's page", async () => {
    show(); press();
    fireEvent.click(await screen.findByText("use hosted"));
    await waitFor(() => expect(openExternalUrl).toHaveBeenCalledWith(HOSTED, expect.any(Function)));
  });

  it("a refusal is told and Boost can be pressed again", async () => {
    state.refuse = "This job is already boosted.";
    show(); press();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.queryByTestId("sheet")).toBeNull();
    state.refuse = "";
    press();
    expect(await screen.findByTestId("sheet")).toBeTruthy();
  });
});
