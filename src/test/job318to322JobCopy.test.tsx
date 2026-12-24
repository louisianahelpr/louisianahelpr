/**
 * Audit ml-1216 job copy:
 *  - JOB-319: the Helpr's fix card names who asked, drops "small", offers a way to disagree, and says "Saving…".
 *  - JOB-322: the Helpr's "Mark it done" busy label is words, not a bare "…".
 *  - JOB-318 / 320 / 321: the source no longer carries "Review" / "Re-Post", "continue day", "Approve and pay" or
 *    "Awaiting a human" (rendered checks live in jobStepOneRow, q4-49.origin, JobPage and adminApprovalEscalations).
 * @mutate src/pages/jobs/appliedJobCard/steps/PayoutPrimary.tsx | label={busy ? "Marking done…" : "Mark it done"} | label={busy ? "…" : "Mark it done"}
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { blankComments } from "./helpers/blankNonCode";

const h = vi.hoisted(() => ({ release: null as null | (() => void), reads: 0 }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn(), hapticLight: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyJobParty: vi.fn(async () => undefined) }));
vi.mock("@/hooks/useProofPhotoUrls", () => ({ useProofPhotoUrls: () => [] }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit", "update"]) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => {
    h.reads += 1;
    if (h.reads === 1) return Promise.resolve({ data: [{ id: "r1", description: "Missed a corner", photos: [], status: "pending" }], error: null }).then(ok);
    return new Promise((res) => { h.release = () => res({ data: [{ id: "r1" }], error: null }); }).then(ok);
  };
  return { supabase: { from: () => q } };
});

import { HelperRevisionCard } from "@/pages/jobs/HelperRevisionCard";
import { PayoutPrimary } from "@/pages/jobs/appliedJobCard/steps/PayoutPrimary";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));

describe("job copy (audit ml-1216)", () => {
  it("JOB-319: the fix card names the poster, offers a way to disagree, and the busy label is Saving…", async () => {
    render(<HelperRevisionCard jobId="j" posterId="p" legacyRevisionNote={null} onAccepted={() => {}} posterFirst="Sam" />);
    expect(await screen.findByText("Sam asked for a fix")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/small fix/i);
    expect(document.body.textContent).toMatch(/Don't agree\? Message Sam about it first\./);
    fireEvent.click(screen.getByRole("button", { name: /I'll fix it/ }));
    expect(await screen.findByText("Saving…")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Acknowledged…/);
    h.release?.();
  });

  it("JOB-319: with no name the header still reads plainly", async () => {
    h.reads = 0;
    render(<HelperRevisionCard jobId="j2" posterId="p" legacyRevisionNote={null} onAccepted={() => {}} />);
    expect(await screen.findAllByText("A fix was requested")).toBeTruthy();
  });

  it("JOB-322: the busy Mark it done says what it is doing", () => {
    render(<PayoutPrimary hasPhotos busy tooEarly={false} minutesLeft={0} onComplete={() => {}} />);
    expect(screen.getByRole("button", { name: /Marking done…/ })).toBeTruthy();
  });

  it("JOB-318/320/321: the old words are gone from source", () => {
    const done = code("src/pages/posts/postedJobCard/steps/CompletedStep.tsx");
    expect(done).toContain('label="Leave a review"');
    expect(done).toContain('label="Post again"');
    expect(done).not.toMatch(/label="Review"|Re-Post/);
    expect(code("src/components/jobs/PosterFinishSheet.tsx")).not.toMatch(/continue day/);
    const admin = code("src/components/admin/AdminApprovalEscalations.tsx");
    expect(admin).toContain('primaryLabel="Approve and release"');
    expect(admin).not.toMatch(/Approve and pay|Awaiting a human/);
  });
});
