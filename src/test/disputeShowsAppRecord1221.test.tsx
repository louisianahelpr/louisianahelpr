/**
 * JOB-580: the admin splitting a dispute sees what the app recorded on the day, whose answer it still waits on, and a
 * way to the job, on the card itself.
 *
 * @mutate src/components/admin/adminDisputes/DisputeAppRecord.tsx | job.helper_on_the_way_at ? | false ?
 * @mutate src/components/admin/adminDisputes/DisputeAppRecord.tsx | const open = job.status === "disputed" && !record?.decided_at; | const open = job.status === "none";
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DisputeAppRecord, DisputeSides } from "@/components/admin/adminDisputes/DisputeAppRecord";
import type { DisputedJob, DisputeRecord } from "@/components/admin/adminDisputes/types";
import disputesSrc from "@/components/admin/AdminDisputes.tsx?raw";
import cardSrc from "@/components/admin/adminDisputes/DisputeCard.tsx?raw";

vi.mock("@/hooks/useProofPhotoUrls", () => ({
  PENDING_PHOTO_SRC: "data:,", useProofPhotoUrls: (p: string[]) => p.map((_, i) => `https://img.test/${i}`),
}));
vi.mock("@/lib/evidenceUrl", () => ({ partitionEvidenceUrls: (u: string[]) => ({ trusted: u, withheld: 0 }) }));

const job = {
  id: "job-1", title: "T", budget: 100, status: "disputed", customer_id: "poster-1", helper_id: "helper-1",
  disputed_by: "poster-1", disputed_at: "2026-12-02T22:00:00Z",
  helper_on_the_way_at: "2026-12-02T19:52:00Z", helper_arrived_at: "2026-12-02T20:04:00Z",
  helper_arrival_verified_at: "2026-12-02T20:04:00Z", helper_completed_at: "2026-12-02T22:10:00Z",
  proof_after_urls: ["a", "b", "c"],
} as unknown as DisputedJob;
const record = { opener_id: "poster-1", created_at: "2026-12-02T22:00:00Z", decided_at: null } as unknown as DisputeRecord;
const words = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

describe("what the app recorded, on the dispute card", () => {
  it("lists the times in Louisiana time and the after photos, and opens the job", () => {
    render(<DisputeAppRecord job={job} />);
    expect(words()).toContain("On the way Dec 2, 1:52 PM · Arrived Dec 2, 2:04 PM (location checked) · Marked done Dec 2, 4:10 PM · 3 after photos");
    expect(screen.getAllByRole("button", { name: /Open after photo/ })).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Open in Jobs" })).toHaveAttribute("href", "/admin?view=jobs&job=job-1");
  });

  it("says what is missing rather than leaving it out", () => {
    render(<DisputeAppRecord job={{ ...job, helper_on_the_way_at: null, helper_arrived_at: null, helper_completed_at: null, proof_after_urls: null }} />);
    expect(words()).toContain("No on the way tap · No arrival · Not marked done · No after photos");
  });

  it("names the side it waits on, and stops once that side answered or the dispute is decided", () => {
    const sides = (j: Partial<DisputedJob>, r: Partial<DisputeRecord> = {}) =>
      <DisputeSides job={{ ...job, ...j }} record={{ ...record, ...r }} posterName="Perry" helperName="Hallie" />;
    const { rerender } = render(sides({}));
    expect(words()).toContain("Waiting on Hallie's side. Asked Dec 2, 4:00 PM.");
    rerender(sides({ dispute_helper_response: "I was there" }));
    expect(words()).not.toContain("Waiting on");
    expect(words()).toContain("I was there");
    rerender(sides({}, { decided_at: "2026-12-03T00:00:00Z" }));
    expect(words()).not.toContain("Waiting on");
    rerender(sides({}, { opener_id: "helper-1" }));
    expect(words()).toContain("Waiting on Perry's side.");
  });

  it("is on the card, and every read of a disputed job asks for the columns", () => {
    expect(cardSrc).toContain("<DisputeAppRecord job={job} />");
    expect(disputesSrc.match(/helper_arrival_verified_at, poster_confirmed_arrival_at, helper_completed_at, proof_after_urls/g)).toHaveLength(3);
  });
});
