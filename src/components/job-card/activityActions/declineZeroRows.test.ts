/**
 * JOB-132 (audit 12-03): declining an applicant ran `.update().eq("id").eq("status","pending")` with no read-back,
 * so an application hired in another tab (or withdrawn) changed nothing, error stayed null, and the poster got
 * "Applicant declined" with the card flipped to Declined. A null error is not a write (CLAUDE.md).
 *
 * @mutate src/components/job-card/activityActions/useOfferHandlers.ts |     if (!changed \|\| changed.length === 0) { |     if (false) {
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

let updateAnswer: { data: unknown; error: unknown } = { data: [{ id: "a1" }], error: null };
const select = vi.fn(async () => updateAnswer);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      update: () => {
        const chain = { eq: () => chain, select };
        return chain;
      },
    }),
  },
}));
const toastFn = vi.fn();
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign((...a: unknown[]) => toastFn(...a), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyJobParty: vi.fn() }));

import { createOfferHandlers, type OfferHandlersDeps } from "./useOfferHandlers";
import type { EnrichedApplication } from "@/components/job-card/activityConstants";

const app = { id: "a1", job_id: "j1", helper_id: "h1", status: "pending" } as unknown as EnrichedApplication;

function handlers() {
  const deps = {
    refresh: vi.fn(async () => {}),
    setApplications: vi.fn(),
    setInlineApplicants: vi.fn(),
  } as unknown as OfferHandlersDeps;
  return { deps, h: createOfferHandlers(deps) };
}

describe("JOB-132: declining an applicant checks the write landed", () => {
  beforeEach(() => {
    toastFn.mockReset();
    toastError.mockReset();
    select.mockClear();
  });

  it("one row changed: says declined, flips the card, resolves true", async () => {
    updateAnswer = { data: [{ id: "a1" }], error: null };
    const { deps, h } = handlers();
    await expect(h.declineApplication(app, "", "Yard")).resolves.toBe(true);
    expect(select).toHaveBeenCalledWith("id");
    expect(toastFn).toHaveBeenCalledWith("Applicant declined");
    expect(deps.setApplications).toHaveBeenCalled();
  });

  it("zero rows (already hired or withdrawn): says so, re-reads, never flips the card, resolves false", async () => {
    updateAnswer = { data: [], error: null };
    const { deps, h } = handlers();
    await expect(h.declineApplication(app, "Too far", "Yard")).resolves.toBe(false);
    expect(toastFn).toHaveBeenCalledWith("This applicant was already hired or withdrew.");
    expect(toastFn).not.toHaveBeenCalledWith("Applicant declined");
    expect(deps.setApplications).not.toHaveBeenCalled();
    expect(deps.refresh).toHaveBeenCalled();
  });

  it("an error resolves false (the sheet keeps the poster's note)", async () => {
    updateAnswer = { data: null, error: { code: "XX000", message: "boom" } };
    const { h } = handlers();
    await expect(h.declineApplication(app, "", "Yard")).resolves.toBe(false);
    expect(toastError).toHaveBeenCalled();
  });
});
