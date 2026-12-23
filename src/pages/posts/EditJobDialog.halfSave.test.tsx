/**
 * JOB-228 (Jobs deep audit 12-03): the access note saves first (the contact scan is the likeliest refusal), then the
 * jobs UPDATE. When that update is refused after the note saved, the toast said only "We couldn't save your changes"
 * and the card kept the old note, though the note was saved and the booked Helpr told. Now it says the note saved and
 * the rest didn't, and refreshes the card.
 *
 * @mutate src/pages/posts/EditJobDialog.tsx |         noteSaved = true; |         noteSaved = false;
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import type { Job } from "../../components/job-card/activityConstants";

const saveNote = vi.fn(async () => {});
const refuse = { value: true };
// Its Photos row reads the query client; EditJobDialog.photos.test.tsx covers it.
vi.mock("@/pages/posts/EditJobPhotos", () => ({ EditJobPhotos: () => null }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => "Gate code 12", fetchJobAccessNote: async () => null }));
vi.mock("@/lib/jobAccessNotes", async (orig) => ({ ...(await orig<object>()), saveJobAccessNote: (...a: unknown[]) => saveNote(...(a as [])) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <ul>{children}</ul>,
  SelectItem: ({ children }: { children: ReactNode }) => <li>{children}</li>,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      update: () => ({
        eq: () => ({
          select: async () => (refuse.value ? { data: null, error: { message: "refused", code: "P0001" } } : { data: [{ id: "j1" }], error: null }),
        }),
      }),
    }),
  },
}));

const { EditJobDialog, NOTE_SAVED_REST_NOT } = await import("./EditJobDialog");

const job = { id: "j1", title: "Shelves", description: "Hang two", category: "cleaning", location: "Baton Rouge", date_needed: jobLocalDateISO(7),
  start_time: "09:00", materials_note: "", helper_id: "h1", status: "accepted", payment_status: "escrow", is_flexible_schedule: false,
  require_photo_proof: true } as unknown as Job;

const saveAndConfirm = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
};

Element.prototype.scrollTo = () => {};
beforeEach(() => { saveNote.mockClear(); vi.mocked(toast.error).mockClear(); refuse.value = true; });

describe("JOB-228: a refused job save after the note saved says so", () => {
  it("note saved, jobs write refused: says the note saved, refreshes the card", async () => {
    const onSaved = vi.fn();
    render(<EditJobDialog job={job} onClose={() => {}} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Access and parking notes"), { target: { value: "Gate code 34" } });
    await saveAndConfirm();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(saveNote).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(toast.error).mock.calls[0][0])).toMatch(new RegExp(`^${NOTE_SAVED_REST_NOT.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}`));
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
});
