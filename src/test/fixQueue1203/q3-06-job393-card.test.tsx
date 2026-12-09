/**
 * Fix queue 12-03, packet Q3-06, JOB-393 (the After a job page half; V-334 merged into it): auto-tip-charge charges
 * ONLY the wallet's default card and gives up with no_saved_card / no_wallet_customer without one, yet the page let a
 * poster with no card turn auto-tip on and never said which card a tip goes to. Now the read-only wallet-card edge
 * function returns the default card's brand and last 4 (the same test auto-tip-charge uses), and the page shows
 * "Charged to Visa •• 4242", or "Save a card at your next checkout to turn this on" with the switch disabled while it
 * is off (a poster who has it on can still turn it off).
 *
 * @mutate src/pages/profile/AutoTip.tsx |               <AutoTipCardNote card={walletCard} /> |
 * @mutate src/pages/profile/AutoTip.tsx |               disabled={tipBusy \|\| (!on && walletCard.status === "none")} |               disabled={tipBusy}
 * @mutate src/pages/profile/AutoTip.tsx |               disabled={tipBusy \|\| (!on && walletCard.status === "none")} |               disabled={tipBusy \|\| walletCard.status === "none"}
 * @mutate supabase/functions/wallet-card/index.ts |   if (owner !== customerId) return null; |
 * @mutate supabase/functions/wallet-card/index.ts |       if ((err as { code?: string } \| null)?.code === "resource_missing") return json({ card: null }); |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { loadEdgeFunction, type EdgeHarness } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { stripeMock, resetStripeMock } from "../edge/mocks/stripe";

let profileRow: Record<string, unknown> | null = null;
let walletAnswer: { data: unknown; error: unknown } = { data: { card: null }, error: null };
const invoke = vi.fn(async () => walletAnswer);
const update = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      update: (patch: unknown) => {
        update(patch);
        return { eq: () => ({ select: async () => ({ data: [{ user_id: "u1" }], error: null }) }) };
      },
    }),
    functions: { invoke: (...a: unknown[]) => (invoke as (...x: unknown[]) => Promise<unknown>)(...a) },
  },
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: profileRow, refresh: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(async () => {}), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

const { default: AutoTip } = await import("@/pages/profile/AutoTip");
const { enMoneyPages } = await import("@/lib/i18n/enMoneyPages");
const { esMoneyPages } = await import("@/lib/i18n/esMoneyPages");

const tipSwitch = () => screen.getByRole("switch", { name: "Tip automatically after each job" });

describe("Q3-06 JOB-393: the After a job page says which card a tip is charged to", () => {
  beforeEach(() => {
    invoke.mockClear();
    update.mockClear();
  });
  afterEach(() => cleanup());

  it("JOB-393: with a wallet default card it shows 'Charged to Visa •• 4242' and the switch turns on", async () => {
    profileRow = { auto_tip_mode: "off", auto_tip_value: null, auto_tip_cap: null, auto_release_on_complete: false };
    walletAnswer = { data: { card: { brand: "visa", last4: "4242" } }, error: null };
    render(<MemoryRouter><AutoTip /></MemoryRouter>);
    expect(await screen.findByText("Charged to Visa •• 4242")).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("wallet-card", expect.anything());
    expect(tipSwitch().hasAttribute("disabled")).toBe(false);
    await act(async () => { fireEvent.click(tipSwitch()); });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ auto_tip_mode: "percent" }));
  });

  it("JOB-393 / V-334: with no card it asks for one and the switch cannot be turned on", async () => {
    profileRow = { auto_tip_mode: "off", auto_tip_value: null, auto_tip_cap: null, auto_release_on_complete: false };
    walletAnswer = { data: { card: null }, error: null };
    render(<MemoryRouter><AutoTip /></MemoryRouter>);
    expect(await screen.findByText("Save a card at your next checkout to turn this on")).toBeTruthy();
    expect(tipSwitch().hasAttribute("disabled")).toBe(true);
    await act(async () => { fireEvent.click(tipSwitch()); });
    expect(update).not.toHaveBeenCalled();
  });

  it("JOB-393: with no card, a poster who already has auto-tip on can still turn it off", async () => {
    profileRow = { auto_tip_mode: "percent", auto_tip_value: 15, auto_tip_cap: null, auto_release_on_complete: false };
    walletAnswer = { data: { card: null }, error: null };
    render(<MemoryRouter><AutoTip /></MemoryRouter>);
    await screen.findByText("Save a card at your next checkout to turn this on");
    expect(tipSwitch().hasAttribute("disabled")).toBe(false);
    await act(async () => { fireEvent.click(tipSwitch()); });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ auto_tip_mode: "off" }));
  });

  it("JOB-393: when the card cannot be read the page says nothing about it and leaves the switch alone", async () => {
    profileRow = { auto_tip_mode: "off", auto_tip_value: null, auto_tip_cap: null, auto_release_on_complete: false };
    walletAnswer = { data: null, error: new Error("boom") };
    render(<MemoryRouter><AutoTip /></MemoryRouter>);
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId("auto-tip-card")).toBeNull();
    expect(tipSwitch().hasAttribute("disabled")).toBe(false);
  });

  it("JOB-393: both card lines have Spanish", () => {
    for (const k of ["mny.at.cardOn", "mny.at.cardNone"] as const) {
      expect(esMoneyPages[k], k).toBeTruthy();
      expect(esMoneyPages[k]).not.toBe(enMoneyPages[k]);
    }
    expect(esMoneyPages["mny.at.cardOn"]).toContain("{brand}");
    expect(esMoneyPages["mny.at.cardOn"]).toContain("{last4}");
  });
});

const MEMBER = "11111111-2222-4333-8444-555555555555";
async function loadWalletCard(): Promise<EdgeHarness> {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", STRIPE_SECRET_KEY: "sk_test_wallet" });
  return loadEdgeFunction("wallet-card");
}
const ask = async () => {
  const fn = await loadWalletCard();
  return fn.fetch(fn.request({ headers: { Authorization: "Bearer user-jwt" }, body: {} }));
};

describe("Q3-06 JOB-393: wallet-card reads the card auto-tip-charge would charge, and nothing else", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    resetEnv();
    scenario.authUser = { id: MEMBER, email: "member@test.dev", email_confirmed_at: "2026-01-01T00:00:00Z" };
  });

  it("JOB-393: the default card on the member's stored wallet customer comes back as brand and last 4 only", async () => {
    scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_1" }] };
    stripeMock.customers.retrieve.mockResolvedValue({ id: "cus_1", invoice_settings: { default_payment_method: { id: "pm_1", type: "card", customer: "cus_1", card: { brand: "visa", last4: "4242" } } } });
    const res = await ask();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ card: { brand: "visa", last4: "4242" } });
    expect(stripeMock.customers.retrieve).toHaveBeenCalledWith("cus_1", { expand: ["invoice_settings.default_payment_method"] });
    expect(stripeMock.customers.create).not.toHaveBeenCalled();
  });

  it("JOB-393: no stored wallet customer is no card, and no customer is made", async () => {
    scenario.reads.stripe_customers = { rows: [] };
    const res = await ask();
    expect(await res.json()).toEqual({ card: null });
    expect(stripeMock.customers.create).not.toHaveBeenCalled();
    expect(stripeMock.customers.retrieve).not.toHaveBeenCalled();
  });

  it("JOB-393: a default card that belongs to another customer is not the card (auto-tip-charge would not charge it)", async () => {
    scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_1" }] };
    stripeMock.customers.retrieve.mockResolvedValue({ id: "cus_1", invoice_settings: { default_payment_method: { id: "pm_1", type: "card", customer: "cus_other", card: { brand: "visa", last4: "4242" } } } });
    expect(await (await ask()).json()).toEqual({ card: null });
  });

  it("JOB-393: a wallet customer deleted in Stripe is no card; another Stripe error is a 500, never 'no card'", async () => {
    scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_1" }] };
    stripeMock.customers.retrieve.mockRejectedValue(Object.assign(new Error("No such customer"), { code: "resource_missing" }));
    expect(await (await ask()).json()).toEqual({ card: null });
    stripeMock.customers.retrieve.mockRejectedValue(Object.assign(new Error("rate limited"), { code: "rate_limit" }));
    expect((await ask()).status).toBe(500);
  });

  it("JOB-393: signed out is a 401", async () => {
    const fn = await loadWalletCard();
    const res = await fn.fetch(fn.request({ headers: {}, body: {} }));
    expect(res.status).toBe(401);
  });
});
