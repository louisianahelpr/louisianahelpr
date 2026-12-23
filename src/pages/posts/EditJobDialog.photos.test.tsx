/**
 * FTU-0256: Post a job took photos, but Edit job had no Photos row. It shows the job's photos with Add and Remove while
 * nobody is booked, and none once a Helpr is (the database locks them then).
 *
 * @mutate src/pages/posts/EditJobDialog.tsx | {!hasHelper && <EditJobPhotos jobId={job.id} existing={job.photos} />} | {null}
 * @mutate src/pages/posts/EditJobDialog.tsx | {!hasHelper && <EditJobPhotos | {<EditJobPhotos
 * @mutate src/pages/posts/EditJobPhotos.tsx | onClick={() => void remove(url)} | onClick={() => {}}
 * @mutate src/pages/posts/EditJobPhotos.tsx | `Remove photo ${i + 1}` | "Remove photo {n}"
 * @mutate src/pages/posts/EditJobPhotos.tsx | if (files.length) void add(files); | void files;
 */
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Job } from "@/components/job-card/activityConstants";
import { enEditJob } from "@/lib/i18n/enEditJob";
import { esEditJob } from "@/lib/i18n/esEditJob";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const h = vi.hoisted(() => ({ add: vi.fn(), remove: vi.fn() }));
vi.mock("@/pages/jobs/jobPage/useAddJobPhotos", () => ({
  MAX_JOB_PHOTOS: 5,
  useAddJobPhotos: (_id: string, existing: string[] | null) => ({ photos: existing ?? [], add: h.add, remove: h.remove, busy: false }),
}));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: () => null, SelectValue: () => null, SelectContent: () => null, SelectItem: () => null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }) },
}));

const { EditJobDialog } = await import("./EditJobDialog");

const job = (over: Partial<Job> = {}) =>
  ({ id: "j1", title: "Shelves", description: "Two shelves", category: "handyman", location: "100 Oak St, Gonzales, LA 70737",
     date_needed: jobLocalDateISO(7), start_time: "10:00", special_requirements: null, helper_id: null,
     payment_status: "escrow", stripe_session_id: null, is_flexible_schedule: false, photos: ["/photos/1.jpg", "/photos/2.jpg"], ...over }) as unknown as Job;
const row = () => document.querySelector<HTMLElement>("[data-edit-job-photos]");

Element.prototype.scrollTo = () => {};
beforeEach(() => { h.add.mockClear(); h.remove.mockClear(); });

describe("Edit job's Photos row", () => {
  it("shows the job's photos, removes one and adds one", async () => {
    render(<EditJobDialog job={job()} onClose={() => {}} onSaved={() => {}} />);
    await screen.findByText("Photos");
    expect(within(row()!).getAllByRole("img")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 2" }));
    expect(h.remove).toHaveBeenCalledWith("/photos/2.jpg");
    const file = new File(["x"], "a.png", { type: "image/png" });
    fireEvent.change(row()!.querySelector("input[type=file]")!, { target: { files: [file] } });
    expect(h.add).toHaveBeenCalledWith([file]);
  });

  it("offers no Add at five photos, and no row at all once a Helpr is booked", async () => {
    const five = ["1", "2", "3", "4", "5"].map((n) => `/photos/${n}.jpg`);
    const { unmount } = render(<EditJobDialog job={job({ photos: five })} onClose={() => {}} onSaved={() => {}} />);
    await screen.findByText("Photos");
    expect(screen.queryByRole("button", { name: "Add photo" })).toBeNull();
    unmount();
    render(<EditJobDialog job={job({ helper_id: "h1" })} onClose={() => {}} onSaved={() => {}} />);
    await screen.findByText("Edit job");
    expect(row()).toBeNull();
  });

  it("has every word in Spanish", () => {
    const keys = (Object.keys(enEditJob) as (keyof typeof enEditJob)[]).filter((k) => k.startsWith("ej.jobPhoto"));
    expect(keys.length).toBeGreaterThan(4);
    for (const k of keys) expect(esEditJob[k], k).not.toBe(enEditJob[k]);
  });
});
