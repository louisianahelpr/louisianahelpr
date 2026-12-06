/**
 * Fix queue 1203, packet Q1-01: FTU-1700 (with its repeats FTU-0288, FTU-1707). Retrying checkout from "Pick up your
 * draft" after Back on Stripe's page (not its cancel link, so JOB-049's expire never ran) posted a SECOND job and left
 * the first one unpaid with its Checkout Session still open: two live payment pages for one job.
 *
 * Harness: a fake jobs table with the poster's DELETE policy (20260903055308: open, and unpaid with no checkout
 * session, or abandoned), and create-payment's two answers this path uses: escrow (stamps a session) and
 * expire_checkout (closes an open session and clears its id; answers paid for a session that completed).
 *
 * Red before (origin/train/ftux-1203 283f98a9ae, measured by running this file against that tree): the live-checkout
 * draft job stayed beside job-1 with its session open (two rows), and expire_checkout was never asked.
 *
 * @mutate src/pages/post-job/useJobSubmit.ts |         const closed = await expireCancelledCheckout(priorDraftJob); |         const closed = "unknown" as string;
 * @mutate src/pages/post-job/useJobSubmit.ts |         if (closed === "paid" && (await priorDraftMoneyIsLive(priorDraftJob))) { |         if (false) {
 * @mutate src/pages/post-job/useJobSubmit.ts |         if (closed === "paid" && (await priorDraftMoneyIsLive(priorDraftJob))) { |         if (closed === "paid") {
 * @mutate src/pages/post-job/useJobSubmit.ts |           safeStorage.removeItem(DRAFT_CHECKOUT_JOB_KEY);\n        }\n        if (closed === "paid" && | }\n        if (closed === "paid" &&
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

type Row = Record<string, unknown>;
const POSTER = "poster-1";
const server = vi.hoisted(() => ({
  jobs: [] as Row[],
  nextId: 1,
  jobInserts: 0,
  escrowCalls: [] as string[],
  expireCalls: [] as string[],
  /** What Stripe says about the draft job's open session when expire_checkout asks: "open", "complete" or "fault". */
  draftSession: "open" as "open" | "complete" | "fault",
}));

vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row | null = null;
    let head = false;
    const filters: Array<[string, unknown]> = [];
    const match = () => server.jobs.filter((r) => filters.every(([k, v]) => r[k] === v));
    const run = (): { data: unknown; error: unknown; count?: number } => {
      if (table === "profiles") return { data: { idv_status: "verified" }, error: null };
      if (table !== "jobs") return { data: [], error: null };
      if (op === "insert") {
        server.jobInserts += 1;
        const stored = { id: `job-${server.nextId++}`, customer_id: POSTER, status: "open", payment_status: "unpaid", stripe_session_id: null, ...payload! };
        server.jobs.push(stored);
        return { data: { id: stored.id }, error: null };
      }
      if (op === "delete") {
        const hit = match().filter((r) =>
          r.customer_id === POSTER && r.status === "open" &&
          ((r.payment_status === "unpaid" && r.stripe_session_id == null) || r.payment_status === "abandoned"));
        server.jobs = server.jobs.filter((r) => !hit.includes(r));
        return { data: hit.map((r) => ({ id: r.id })), error: null };
      }
      if (op === "update") return { data: match().map((r) => ({ id: r.id })), error: null };
      const hit = match();
      return head ? { data: null, error: null, count: hit.length } : { data: hit[0] ? { ...hit[0] } : null, error: null };
    };
    const chain: Record<string, unknown> = {
      insert: (row: Row) => { op = "insert"; payload = row; return chain; },
      update: () => { op = "update"; return chain; },
      delete: () => { op = "delete"; return chain; },
      select: (_c?: string, opts?: { head?: boolean }) => { head = !!opts?.head; return chain; },
      eq: (k: string, v: unknown) => { filters.push([k, v]); return chain; },
      not: () => chain, in: () => chain, or: () => chain, order: () => chain, limit: () => chain,
      single: () => Promise.resolve(run()),
      maybeSingle: () => Promise.resolve(run()),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return chain;
  };
  return {
    supabase: {
      from,
      auth: { getUser: async () => ({ data: { user: { id: POSTER } } }) },
      functions: {
        invoke: async (_fn: string, { body }: { body: { action: string; jobId: string } }) => {
          const job = server.jobs.find((r) => r.id === body.jobId);
          if (body.action === "expire_checkout") {
            server.expireCalls.push(body.jobId);
            if (server.draftSession === "fault") return { data: null, error: new Error("Edge Function returned a non-2xx status code") };
            if (!job || job.payment_status !== "unpaid") return { data: { paid: true }, error: null };
            if (server.draftSession === "complete") return { data: { paid: true }, error: null };
            job.stripe_session_id = null;
            return { data: { expired: true }, error: null };
          }
          server.escrowCalls.push(body.jobId);
          if (job) job.stripe_session_id = `cs_test_${server.escrowCalls.length}`;
          return { data: { url: `https://checkout.stripe.com/c/${body.jobId}` }, error: null };
        },
      },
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
vi.mock("@/lib/storageCleanup", () => ({ removeJobPhotos: async () => 0 }));

import { safeStorage } from "@/lib/safeStorage";
import { DRAFT_CHECKOUT_JOB_KEY } from "@/hooks/useDraftJob";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { useJobSubmit, type UseJobSubmitParams } from "@/pages/post-job/useJobSubmit";

function params(overrides: Partial<UseJobSubmitParams> = {}): UseJobSubmitParams {
  return {
    saving: false, setSaving: vi.fn(), setRedirecting: vi.fn(), setStep: vi.fn(), setConfirmed: vi.fn(), flushDraft: vi.fn(),
    title: "Rake and bag leaves", description: "Front and back yard, about 20 bags.", category: "yard_work",
    streetAddress: "1 Main St", city: "Baton Rouge", addrState: "LA", zipCode: "70801", parish: "East Baton Rouge",
    dateNeeded: "2026-12-20", startTime: "09:00", isFlexibleSchedule: false, estimatedHours: "2", budget: "60",
    specialRequirements: "", isRecurring: false, recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [], recurrenceWeeks: 0,
    isGroupJob: false, helpersNeeded: "1", isUrgent: false, urgentFee: "", salesTaxRate: 0,
    offerToHelperId: null, offerResponseHours: 24, credentialTier: 0, requirePhotoProof: true,
    includeMaterials: false, materialsNote: "", saveCardForFuture: false, giftCardId: null,
    uploadAndAttachPhotos: async () => {}, uploadAndAttachScopeVideo: async () => {},
    ...overrides,
  };
}

/** The job "Pick up your draft" was last sent to checkout for; the poster used Back on Stripe's page, so it is still open. */
const draftWithOpenCheckout = () => {
  server.jobs.push({ id: "draft-job", customer_id: POSTER, status: "open", payment_status: "unpaid", stripe_session_id: "cs_live" });
  safeStorage.setItem(DRAFT_CHECKOUT_JOB_KEY, "draft-job");
};
const post = async (over: Partial<UseJobSubmitParams> = {}) => {
  const p = params(over);
  const { result } = renderHook(() => useJobSubmit(p));
  await act(async () => { await result.current.handleSubmit(); });
  return p;
};

beforeEach(() => {
  server.jobs = []; server.nextId = 1; server.jobInserts = 0; server.escrowCalls = []; server.expireCalls = [];
  server.draftSession = "open";
  vi.mocked(openExternalUrl).mockClear();
  safeStorage.removeItem("helpr_last_job_submit");
  safeStorage.removeItem(DRAFT_CHECKOUT_JOB_KEY);
});

describe("Q1-01: retrying checkout from 'Pick up your draft'", () => {
  it("FTU-1700: the earlier job's open checkout is closed and the unpaid row removed, so only ONE job and ONE live checkout remain", async () => {
    draftWithOpenCheckout();
    await post();
    // Inventory floor: the post really ran.
    expect(server.jobInserts).toBeGreaterThan(0);
    expect(server.expireCalls, "the earlier job's open Checkout Session was never closed").toEqual(["draft-job"]);
    expect(server.jobs.map((r) => r.id), "the earlier unpaid job was left beside the new one").toEqual(["job-1"]);
    const live = server.jobs.filter((r) => r.payment_status === "unpaid" && r.stripe_session_id != null);
    expect(live.map((r) => r.id), "more than one payment page is live for this post").toEqual(["job-1"]);
    expect(server.escrowCalls).toEqual(["job-1"]);
    expect(safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY)).toBe("job-1");
  });

  it("FTU-1700: the earlier checkout went through after all: the poster goes to that paid job, with no second job and no second checkout", async () => {
    draftWithOpenCheckout();
    server.draftSession = "complete";
    const goToPaidJob = vi.fn();
    const p = await post({ goToPaidJob });
    expect(server.expireCalls).toEqual(["draft-job"]);
    expect(goToPaidJob).toHaveBeenCalledWith("draft-job");
    expect(server.jobInserts, "a second job was posted for a draft that was already paid").toBe(0);
    expect(server.escrowCalls).toEqual([]);
    expect(openExternalUrl).not.toHaveBeenCalled();
    expect(server.jobs.map((r) => r.id)).toEqual(["draft-job"]);
    expect(vi.mocked(p.setSaving).mock.calls.slice(-1)[0]).toEqual([false]);
  });

  it("FTU-1700: a fault closing the earlier page keeps that job whole (it may be paid any moment) and still posts, as JOB-049's return does", async () => {
    draftWithOpenCheckout();
    server.draftSession = "fault";
    await post();
    expect(server.expireCalls).toEqual(["draft-job"]);
    expect(server.jobs.map((r) => r.id)).toEqual(["draft-job", "job-1"]);
    expect(server.escrowCalls).toEqual(["job-1"]);
  });

  it("FTU-1700: a draft job with no open checkout is removed without asking Stripe", async () => {
    server.jobs.push({ id: "draft-job", customer_id: POSTER, status: "open", payment_status: "unpaid", stripe_session_id: null });
    safeStorage.setItem(DRAFT_CHECKOUT_JOB_KEY, "draft-job");
    await post();
    expect(server.expireCalls).toEqual([]);
    expect(server.jobs.map((r) => r.id)).toEqual(["job-1"]);
  });

  // FTU-1700 review: expire_checkout answers "paid" for ANY state outside unpaid/abandoned/failed, and the key can
  // outlive its draft (PaymentSuccess clears it only for held money). A key naming a job that was paid and then
  // refunded or cancelled sent every later post on the device to that old job, and nothing was ever posted.
  it.each([
    ["refunded", "cancelled"],
    ["cancelled", "cancelled"],
    ["released", "completed"],
    ["escrow", "cancelled"],
  ])("FTU-1700 review: a key naming a job whose money is over (%s, job %s) is cleared and the new job is posted", async (payment, status) => {
    server.jobs.push({ id: "old-job", customer_id: POSTER, status, payment_status: payment, stripe_session_id: "cs_old" });
    safeStorage.setItem(DRAFT_CHECKOUT_JOB_KEY, "old-job");
    const goToPaidJob = vi.fn();
    await post({ goToPaidJob });
    expect(server.expireCalls).toEqual(["old-job"]);
    expect(goToPaidJob, "the poster was sent to an old job whose money is over").not.toHaveBeenCalled();
    expect(server.jobInserts, "the new job was never posted").toBe(1);
    expect(server.escrowCalls).toEqual(["job-1"]);
    expect(safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY), "the key still names the old job").not.toBe("old-job");
  });

  it("FTU-1700 review: a draft job whose money is still held for it (escrow, open) still sends the poster there", async () => {
    server.jobs.push({ id: "draft-job", customer_id: POSTER, status: "open", payment_status: "escrow", stripe_session_id: "cs_live" });
    safeStorage.setItem(DRAFT_CHECKOUT_JOB_KEY, "draft-job");
    const goToPaidJob = vi.fn();
    await post({ goToPaidJob });
    expect(goToPaidJob).toHaveBeenCalledWith("draft-job");
    expect(server.jobInserts).toBe(0);
    expect(safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY)).toBeNull();
  });

  it("FTU-1700 review: a second press after a paid redirect never redirects again, and posts the new job", async () => {
    draftWithOpenCheckout();
    server.draftSession = "complete";
    const goToPaidJob = vi.fn();
    const p = params({ goToPaidJob });
    const { result } = renderHook(() => useJobSubmit(p));
    await act(async () => { await result.current.handleSubmit(); });
    expect(goToPaidJob).toHaveBeenCalledTimes(1);
    expect(server.jobInserts).toBe(0);
    expect(safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY), "the spent key was left behind").toBeNull();
    await act(async () => { await result.current.handleSubmit(); });
    expect(goToPaidJob, "the second press was sent to the old job again").toHaveBeenCalledTimes(1);
    expect(server.expireCalls).toEqual(["draft-job"]);
    expect(server.jobInserts).toBe(1);
  });
});
