/**
 * JOB-119 (audit 12-03): a gift-covered ($0) post's create-payment answer is our own /payment-success page, yet the
 * app showed "Taking you to secure checkout" and opened it in the in-app browser just to bounce back. It now routes
 * there in the app; a real Stripe checkout still opens the secure page.
 *
 * @mutate src/pages/post-job/useJobSubmit.ts |       if (isOwnPaymentReturnUrl(paymentUrl)) { |       if (false) {
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({ refuseNotLouisiana: false, nextId: 1, own: true }));

vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let head = false;
    const run = (): { data: unknown; error: unknown; count?: number } => {
      if (table === "profiles") return { data: { idv_status: "verified" }, error: null };
      if (table !== "jobs") return { data: [], error: null };
      if (op === "insert") {
        if (server.refuseNotLouisiana) {
          return { data: null, error: { code: "P0001", message: "job_address_not_louisiana: Helpr is in Louisiana only for now." } };
        }
        return { data: { id: `job-${server.nextId++}` }, error: null };
      }
      if (op === "update" || op === "delete") return { data: [], error: null };
      return head ? { data: null, error: null, count: 0 } : { data: null, error: null };
    };
    const chain: Record<string, unknown> = {
      insert: (_row: Row) => { op = "insert"; return chain; },
      update: () => { op = "update"; return chain; },
      delete: () => { op = "delete"; return chain; },
      select: (_c?: string, opts?: { head?: boolean }) => { head = !!opts?.head; return chain; },
      eq: () => chain,
      not: () => chain,
      single: () => Promise.resolve(run()),
      maybeSingle: () => Promise.resolve(run()),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return chain;
  };
  return {
    supabase: {
      from,
      auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
      // The answer create-payment gives a settled gift: our own public site's payment-success page.
      functions: { invoke: async (_fn: string, { body }: { body: { jobId: string } }) => ({ data: { url: server.own ? `${new URL((await import("@/lib/authRedirects")).getPublicSiteUrl()).origin}/payment-success?job_id=${body.jobId}&native=1` : `https://checkout.stripe.com/c/${body.jobId}` }, error: null }) },
    },
  };
});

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

import { openExternalUrl } from "@/lib/openExternalUrl";
import { safeStorage } from "@/lib/safeStorage";
import { useJobSubmit, type UseJobSubmitParams } from "@/pages/post-job/useJobSubmit";

function params(overrides: Partial<UseJobSubmitParams> = {}): UseJobSubmitParams {
  return {
    saving: false, setSaving: vi.fn(), setRedirecting: vi.fn(), setStep: vi.fn(), setFormPage: vi.fn(),
    setConfirmed: vi.fn(), flushDraft: vi.fn(),
    title: "Mow the back lawn", description: "Front and back, bagging clippings.", category: "lawn_care",
    streetAddress: "1 Main St", city: "Baton Rouge", addrState: "LA", zipCode: "70801", parish: "East Baton Rouge",
    dateNeeded: "2026-10-01", startTime: "09:00", isFlexibleSchedule: false, estimatedHours: "2", budget: "80",
    specialRequirements: "", isRecurring: false, recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [],
    recurrenceWeeks: 0, isGroupJob: false, helpersNeeded: "1", isUrgent: false, urgentFee: "", salesTaxRate: 0,
    offerToHelperId: null, offerResponseHours: 24, credentialTier: 0, requirePhotoProof: true, includeMaterials: false,
    materialsNote: "", saveCardForFuture: false, giftCardId: null,
    uploadAndAttachPhotos: async () => {}, uploadAndAttachScopeVideo: async () => {},
    ...overrides,
  };
}

beforeEach(() => {
  vi.useRealTimers();
  server.refuseNotLouisiana = false;
  vi.mocked(openExternalUrl).mockClear();
  safeStorage.removeItem("helpr_last_job_submit");
  sessionStorage.clear();
});

describe("JOB-119: a gift-covered post never opens a checkout", () => {
  it("our own payment-success answer goes to the paid job in the app, no overlay, no in-app browser", async () => {
    server.own = true;
    const goToPaidJob = vi.fn();
    const p = params({ goToPaidJob } as Partial<UseJobSubmitParams>);
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await result.current.handleSubmit(); });
    expect(goToPaidJob).toHaveBeenCalledTimes(1);
    expect(openExternalUrl).not.toHaveBeenCalled();
    expect(p.setRedirecting).not.toHaveBeenCalledWith(true);
  });

  it("control: a Stripe checkout still opens the secure page", async () => {
    server.own = false;
    const goToPaidJob = vi.fn();
    const { result } = renderHook(() => useJobSubmit(params({ goToPaidJob } as Partial<UseJobSubmitParams>)));
    await act(async () => { await result.current.handleSubmit(); });
    expect(openExternalUrl).toHaveBeenCalledTimes(1);
    expect(goToPaidJob).not.toHaveBeenCalled();
  });
});
