/**
 * Audit 12-21, JOB-069 + JOB-059. Edit job asks "Save these changes?" only when someone is waiting on an answer, and
 * says how many hear about it; an open job's address is Post a job's own fields, so a changed one can't lose its ZIP;
 * and the sheet reads in Spanish.
 *
 * @mutate src/pages/posts/EditJobDialog.tsx | if (waitingApplicants > 0 && jobChanged) { | if (true) {
 * @mutate src/pages/posts/EditJobDialog.tsx |       if (!address.zipCode.trim()) return | if (false) return
 * @mutate src/pages/posts/EditJobDialog.tsx | {applicantsToldLine(waitingApplicants, !addressChanged && | {applicantsToldLine(0, !addressChanged &&
 */
import type { ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { Job } from "@/components/job-card/activityConstants";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const h = vi.hoisted(() => ({ apps: [] as { status: string }[], update: vi.fn(), toastError: vi.fn() }));
// Its Photos row reads the query client; EditJobDialog.photos.test.tsx covers it.
vi.mock("@/pages/posts/EditJobPhotos", () => ({ EditJobPhotos: () => null }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (...a: unknown[]) => h.toastError(...a), success: vi.fn() }) }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: () => null, SelectValue: () => null, SelectContent: () => null, SelectItem: () => null,
}));
vi.mock("@/lib/parishLookup", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  resolveParishByZip: async () => ({ status: "ok", parish: "Ascension" }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => table === "applications"
      ? { select: () => ({ eq: async () => ({ data: h.apps, error: null }) }) }
      : { update: (row: unknown) => { h.update(row); return { eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "j1" }, error: null }), then: (r: (v: unknown) => void) => r({ data: [{ id: "j1" }], error: null }) }) }) }; } },
  },
}));

const { EditJobDialog } = await import("./EditJobDialog");
const { applicantsToldLine } = await import("./editJobParts");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");

const job = (over: Partial<Job> = {}) =>
  ({ id: "j1", title: "Shelves", description: "Two shelves", category: "handyman", location: "100 Oak St, Gonzales, LA 70737",
     date_needed: jobLocalDateISO(7), start_time: "10:00", special_requirements: null, helper_id: null,
     payment_status: "escrow", stripe_session_id: null, is_flexible_schedule: false, ...over }) as unknown as Job;

Element.prototype.scrollTo = () => {};
beforeEach(() => { h.apps = []; h.update.mockClear(); h.toastError.mockClear(); });
afterEach(() => { __resetLangForTests(); });

const flushReads = () => new Promise((r) => setTimeout(r, 0));
const retitle = () => fireEvent.change(screen.getByLabelText("Job title"), { target: { value: "Shelves, three" } });

describe("Edit job (JOB-069)", () => {
  it("nobody applied: one tap saves", async () => {
    render(<EditJobDialog job={job()} onClose={() => {}} onSaved={() => {}} />);
    await waitFor(flushReads);
    retitle();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    expect(h.update.mock.calls[0][0]).toMatchObject({ title: "Shelves, three", location: "100 Oak St, Gonzales, LA 70737" });
    expect(screen.queryByText("Save these changes?")).toBeNull();
  });

  it("two waiting (a declined one doesn't count): the confirm says who hears about it", async () => {
    h.apps = [{ status: "pending" }, { status: "pending" }, { status: "rejected" }];
    render(<EditJobDialog job={job()} onClose={() => {}} onSaved={() => {}} />);
    await screen.findByText(/People have applied to this kind of work/);
    retitle();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    // JPO-18 (audit 12-27): only the title changed, and those go out at most once an hour.
    expect(await screen.findByText("2 people applied. We tell them about small fixes at most once an hour.")).toBeTruthy();
    expect(h.update).not.toHaveBeenCalled();
    const both = screen.getAllByRole("button", { name: "Save changes" });
    fireEvent.click(both[both.length - 1]);
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    expect(applicantsToldLine(1)).toBe("1 person applied. We'll tell them what changed.");
  });

  it("a changed address with no ZIP is refused in words", async () => {
    render(<EditJobDialog job={job()} onClose={() => {}} onSaved={() => {}} />);
    const zip = document.getElementById("zipCode") as HTMLInputElement;
    expect(zip.value).toBe("70737");
    fireEvent.change(zip, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(h.toastError).toHaveBeenCalledWith("Add a zip code.");
    expect(h.update).not.toHaveBeenCalled();
  });
});

describe("Edit job in Spanish (JOB-059)", () => {
  it("draws its title, sections, labels and button in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<EditJobDialog job={job()} onClose={() => {}} onSaved={() => {}} />);
    expect(await screen.findByText("Editar trabajo")).toBeTruthy();
    for (const w of ["El trabajo", "Cuándo y dónde", "Fecha del trabajo", "Hora de inicio", "Horario flexible", "Pedir fotos de antes y después"]) {
      expect(screen.getAllByText(w).length, w).toBeGreaterThan(0);
    }
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Save changes|Date needed|Start time|Flexible schedule/);
    expect(applicantsToldLine(3)).toBe("3 personas se postularon. Les avisaremos qué cambió.");
  });
});
