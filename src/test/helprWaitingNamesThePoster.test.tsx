/**
 * JOB-306: the Helpr's waiting copy names who approves, is readable size, and says the payout's bank leg
 * (payoutTiming STANDARD_PAYOUT_WINDOW) so nobody expects cash on the send day.
 *
 * @mutate src/components/whatNext/HelperDoneWhatNext.tsx | who ? `${who} can now check the work and approve it.` : "The person who posted it can now check the work and approve it." | "The person who posted it can now check the work and approve it."
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/lib/payoutAfterHireSwitch", () => ({ usePayoutAfterHireOn: () => false }));

const { announceTransition, HelperDoneWhatNextHost } = await import("@/components/whatNext/HelperDoneWhatNext");

describe("JOB-306: What next after Mark it done", () => {
  it("names the poster and says when the pay reaches the bank", () => {
    render(<MemoryRouter><HelperDoneWhatNextHost /></MemoryRouter>);
    act(() => announceTransition("done", "x", { jobId: "j1", at: "2026-10-20T21:12:00Z", posterFirst: "Sam" }));
    const sheet = document.body.textContent ?? "";
    expect(sheet).toContain("Sam can now check the work and approve it.");
    expect(sheet).toContain("Sam approves");
    expect(sheet).toContain("Your pay stays held safely.");
    expect(sheet).toContain("Sent 3 days after Sam approves, then in your bank within 2 business days");
    expect(screen.queryByText(/The person who posted it/)).toBeNull();
  });
  it("the Mark it done handler passes the poster's first name", () => {
    const src = blankComments(readFileSync("src/components/job-card/activityActions/useLifecycleHandlers.ts", "utf8"));
    expect(src).toContain("posterFirst: posterFirst || null");
  });
});

describe("JOB-306: the submitted card", () => {
  const src = blankComments(readFileSync("src/pages/jobs/appliedJobCard/steps/SubmittedStep.tsx", "utf8"));
  it("is titled with the poster's name and drops the 11 px bullets", () => {
    expect(src).toContain("`Waiting on ${posterFirst}`");
    expect(src).not.toContain("Waiting for the person who posted this job to:");
    expect(src).not.toMatch(/text-ds-1[01]\b/);
  });
  it("says the bank leg instead of 'your usual payout schedule'", () => {
    expect(src).not.toContain("usual payout schedule");
    expect(src.match(/reaches your bank \{STANDARD_PAYOUT_WINDOW\}/g)?.length).toBe(3);
  });
});
