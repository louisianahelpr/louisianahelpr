/**
 * JOB-109, the client half of paying for a job inside the site: Post a Job (useJobSubmit) and the quote pages
 * (useEscrowPay). The sheet itself is stubbed; the server half is src/test/edge/escrowEmbeddedCheckout.test.ts.
 *
 * @mutate src/pages/post-job/useJobSubmit.ts |         embedded: !!params.openEmbeddedCheckout, |         embedded: true,
 * @mutate src/pages/post-job/useJobSubmit.ts |           closed = true;\n          onCheckoutSheetClosed(jobId); |           closed = true;
 * @mutate src/components/payments/useCheckoutPage.tsx |       if (!hostedInstead) throw err; |       throw err;
 * @mutate src/lib/escrowCheckout.ts | { ...opts, embedded: false } | { ...opts, embedded: true }
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

const state = vi.hoisted(() => ({ on: true, native: false, sheetFails: false, refuse: "", bodies: [] as Array<Record<string, unknown>> }));

vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    let op = "select";
    const run = () => {
      if (table === "profiles") return { data: { idv_status: "verified" }, error: null };
      if (table !== "jobs") return { data: [], error: null };
      if (op === "insert") return { data: { id: "job-1" }, error: null };
      return { data: op === "select" ? null : [], error: null, count: 0 };
    };
    const chain: Record<string, unknown> = {
      insert: () => { op = "insert"; return chain; },
      update: () => { op = "update"; return chain; },
      delete: () => { op = "delete"; return chain; },
      select: () => chain, eq: () => chain, not: () => chain,
      single: async () => run(), maybeSingle: async () => run(),
      then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no),
    };
    return chain;
  };
  return {
    supabase: {
      from,
      auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
      functions: {
        invoke: async (_fn: string, { body }: { body: Record<string, unknown> }) => {
          state.bodies.push(body);
          if (state.refuse) return { data: { error: state.refuse }, error: null };
          return body.embedded === true
            ? { data: { client_secret: "cs_test_job_secret_1", publishable_key: "pk_test_1" }, error: null }
            : { data: { url: "https://checkout.stripe.com/c/job-1" }, error: null };
        },
      },
    },
  };
});
vi.mock("@/hooks/useFeature", async (orig) => ({ ...(await orig<object>()), useFeature: (k: string) => k === "embedded_checkout" && state.on }));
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
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/requireOnline", () => ({ requireOnline: () => true }));
vi.mock("@/hooks/useImpersonation", () => ({ assertWritable: () => true }));
vi.mock("@/lib/geocode", () => ({ geocodeAddress: async () => null, geocodeJobAddress: async () => null, composeJobAddress: () => "" }));
vi.mock("@/pages/post-job/firstPostConfetti", () => ({ maybeFireFirstPostConfetti: async () => {} }));
vi.mock("@/hooks/useNotificationPermissionPrompt", () => ({ recordJobActionForPermissionPrompt: vi.fn() }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => {}) }));
vi.mock("@/lib/storageCleanup", () => ({ removeJobPhotos: async () => {} }));

import { toast } from "sonner";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { safeStorage } from "@/lib/safeStorage";
import { useEscrowPay } from "@/components/payments/useEscrowPay";
import { useJobSubmit, type UseJobSubmitParams } from "@/pages/post-job/useJobSubmit";
import type { CheckoutPage } from "@/lib/payments/checkoutPage";

const HOSTED = "https://checkout.stripe.com/c/job-1";

function params(overrides: Partial<UseJobSubmitParams> = {}): UseJobSubmitParams {
  return {
    saving: false, setSaving: vi.fn(), setRedirecting: vi.fn(), setStep: vi.fn(), setFormPage: vi.fn(),
    setConfirmed: vi.fn(), flushDraft: vi.fn(),
    title: "Mow the back lawn", description: "Front and back, bagging clippings.", category: "lawn_care",
    streetAddress: "1 Main St", city: "Baton Rouge", addrState: "LA", zipCode: "70801", parish: "East Baton Rouge",
    dateNeeded: "2027-10-01", startTime: "09:00", isFlexibleSchedule: false, estimatedHours: "2", budget: "80",
    specialRequirements: "", isRecurring: false, recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [],
    recurrenceWeeks: 0, isGroupJob: false, helpersNeeded: "1", isUrgent: false, urgentFee: "", salesTaxRate: 0,
    offerToHelperId: null, offerResponseHours: 24, credentialTier: 0, requirePhotoProof: true, includeMaterials: false,
    materialsNote: "", saveCardForFuture: false, giftCardId: null,
    uploadAndAttachPhotos: async () => {}, uploadAndAttachScopeVideo: async () => {},
    ...overrides,
  };
}

beforeEach(() => {
  Object.assign(state, { on: true, native: false, sheetFails: false, refuse: "", bodies: [] });
  vi.mocked(openExternalUrl).mockClear();
  vi.mocked(toast.error).mockClear();
  safeStorage.removeItem("helpr_last_job_submit");
  sessionStorage.clear();
});

describe("Post a Job: Stripe's form in our own sheet", () => {
  const submitWith = async (p: UseJobSubmitParams, times = 1) => {
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await Promise.all(Array.from({ length: times }, () => result.current.handleSubmit())); });
    return result;
  };

  it("asks for an embedded page, opens it once even on a double press, and never leaves for Stripe's site", async () => {
    const opener = vi.fn(async (_page: CheckoutPage) => {});
    const p = params({ openEmbeddedCheckout: opener });
    await submitWith(p, 2);
    expect(opener).toHaveBeenCalledTimes(1);
    expect(opener.mock.calls[0][0]).toMatchObject({ kind: "embedded", clientSecret: "cs_test_job_secret_1" });
    expect(state.bodies).toHaveLength(1);
    expect(state.bodies[0]).toMatchObject({ action: "escrow", jobId: "job-1", embedded: true });
    expect(openExternalUrl).not.toHaveBeenCalled();
    // The overlay would cover the sheet.
    expect(vi.mocked(p.setRedirecting).mock.calls.at(-1)).toEqual([false]);
  });

  it("closing the sheet lets the poster press Pay again", async () => {
    let close = () => {};
    const opener = vi.fn(async (_page: CheckoutPage, onClose?: () => void) => { close = onClose!; });
    const result = await submitWith(params({ openEmbeddedCheckout: opener }));
    await act(async () => { await result.current.handleSubmit(); });
    expect(opener).toHaveBeenCalledTimes(1);
    await act(async () => { close(); });
    await act(async () => { await result.current.handleSubmit(); });
    expect(opener).toHaveBeenCalledTimes(2);
  });

  it("the fallback asks for the same payment on Stripe's page and keeps the overlay up while the tab leaves", async () => {
    let page: CheckoutPage | undefined;
    const p = params({ openEmbeddedCheckout: async (_page, _onClose, hostedInstead) => { page = await hostedInstead!(); } });
    await submitWith(p);
    expect(page).toEqual({ kind: "hosted", url: HOSTED });
    const { embedded, ...first } = state.bodies[0];
    expect(embedded).toBe(true);
    expect(state.bodies[1]).toEqual(first);
    expect(vi.mocked(p.setRedirecting).mock.calls.at(-1)).toEqual([true]);
  });

  it("without the opener (switch off, the app): today's request and Stripe's page", async () => {
    await submitWith(params());
    expect(state.bodies[0]).not.toHaveProperty("embedded");
    expect(vi.mocked(openExternalUrl).mock.calls.map((c) => c[0])).toEqual([HOSTED]);
  });
});

describe("useEscrowPay: a booked quote", () => {
  const closed = vi.fn();
  function Payer() {
    const { pay, sheet } = useEscrowPay(closed);
    return <><button onClick={() => void pay("job-1", { returnPath: "/quotes/request/r1" }).catch(() => {})}>pay</button>{sheet}</>;
  }
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  beforeEach(() => closed.mockClear());

  it("opens the sheet; closing it refetches", async () => {
    render(<Payer />);
    press("pay");
    expect((await screen.findByTestId("sheet")).dataset.secret).toBe("cs_test_job_secret_1");
    expect(openExternalUrl).not.toHaveBeenCalled();
    press("close sheet");
    expect(closed).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("sheet")).toBeNull();
  });

  it.each([["switch off", { on: false }], ["the app", { native: true }]])("%s: today's request and Stripe's page", async (_n, over) => {
    Object.assign(state, over);
    render(<Payer />);
    press("pay");
    await waitFor(() => expect(vi.mocked(openExternalUrl).mock.calls.map((c) => c[0])).toEqual([HOSTED]));
    expect(state.bodies).toHaveLength(1);
    expect(state.bodies[0]).not.toHaveProperty("embedded");
  });

  it("the sheet's code cannot be downloaded: Stripe's page opens by itself", async () => {
    state.sheetFails = true;
    render(<Payer />);
    press("pay");
    await waitFor(() => expect(vi.mocked(openExternalUrl).mock.calls.map((c) => c[0])).toEqual([HOSTED]));
    expect(state.bodies.map((b) => b.embedded)).toEqual([true, undefined]);
    expect(screen.queryByTestId("sheet")).toBeNull();
  });

  it("Stripe's form cannot load: the sheet's button opens Stripe's page, and coming Back clears the sheet", async () => {
    render(<Payer />);
    press("pay");
    await screen.findByTestId("sheet");
    press("use hosted");
    await waitFor(() => expect(openExternalUrl).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("sheet")).toBeTruthy();
    await act(async () => { window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })); });
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("a refusal on the way to Stripe's page is told in the server's words and the sheet stays", async () => {
    render(<Payer />);
    press("pay");
    await screen.findByTestId("sheet");
    state.refuse = "This job is already paid.";
    press("use hosted");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This job is already paid."));
    expect(openExternalUrl).not.toHaveBeenCalled();
    expect(screen.getByTestId("sheet")).toBeTruthy();
  });
});
