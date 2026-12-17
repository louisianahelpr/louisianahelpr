/**
 * Fix queue 1203, packet Q4-67, review follow-up: the real useJobSubmit against a fake jobs table.
 *
 * JOB-050: the server's Louisiana-only refusal (job_address_not_louisiana) sends the poster back to the form, on the
 * Where step (form page 3), at the ZIP field, instead of leaving them on Review with only a toast.
 * JOB-063: a post that goes through clears every prefilled-link mark, so a later Repost of the same job fills the form.
 *
 * @mutate src/pages/post-job/useJobSubmit.ts | if (notLouisiana) {\n        setStep("form");\n        params.setFormPage?.(3); | if (notLouisiana) {\n        setStep("form");\n        params.setFormPage?.(4);
 * @mutate src/pages/post-job/useJobSubmit.ts |       if (notLouisiana) {\n        setStep("form"); |       if (false) {\n        setStep("form");
 * @mutate src/pages/post-job/useJobSubmit.ts |     clearPrefillMarks();\n | \n
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({ refuseNotLouisiana: false, nextId: 1 }));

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
      functions: { invoke: async (_fn: string, { body }: { body: { jobId: string } }) => ({ data: { url: `https://checkout.stripe.com/c/${body.jobId}` }, error: null }) },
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

import { toast } from "sonner";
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
  vi.mocked(toast.error).mockClear();
  safeStorage.removeItem("helpr_last_job_submit");
  sessionStorage.clear();
});

describe("Q4-67 JOB-050 review: a non-Louisiana refusal opens the Where step at the ZIP", () => {
  it("JOB-050: back to the form, page 3 (When and where), the ZIP field scrolled to", async () => {
    server.refuseNotLouisiana = true;
    const zip = document.createElement("input");
    zip.id = "zipCode";
    const scrolled = vi.fn();
    zip.scrollIntoView = scrolled;
    document.body.appendChild(zip);
    const p = params();
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await result.current.handleSubmit(); });
    expect(vi.mocked(toast.error).mock.calls.length).toBeGreaterThan(0);
    expect(p.setStep).toHaveBeenLastCalledWith("form");
    expect(p.setFormPage).toHaveBeenCalledWith(3);
    await act(async () => { await new Promise((r) => setTimeout(r, 120)); });
    expect(scrolled).toHaveBeenCalled();
    zip.remove();
  });

  it("JOB-050 control: another refusal stays put (no jump to the Where step)", async () => {
    const p = params({ title: "" });
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await result.current.handleSubmit(); });
    expect(p.setFormPage).not.toHaveBeenCalled();
  });
});

describe("Q4-67 JOB-063 review: a post that goes through clears the prefilled-link marks", () => {
  it("JOB-063: after a successful post the Repost link's mark is gone", async () => {
    sessionStorage.setItem("pj-prefilled:rebook:rebook=job-9", "1");
    const { result } = renderHook(() => useJobSubmit(params()));
    await act(async () => { await result.current.handleSubmit(); });
    expect(sessionStorage.getItem("pj-prefilled:rebook:rebook=job-9")).toBeNull();
  });

  it("JOB-063 control: a refused post keeps the mark", async () => {
    server.refuseNotLouisiana = true;
    sessionStorage.setItem("pj-prefilled:rebook:rebook=job-9", "1");
    const { result } = renderHook(() => useJobSubmit(params()));
    await act(async () => { await result.current.handleSubmit(); });
    expect(sessionStorage.getItem("pj-prefilled:rebook:rebook=job-9")).toBe("1");
  });
});
