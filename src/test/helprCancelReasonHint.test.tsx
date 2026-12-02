/**
 * Jobs polish #117 (12-02): in the Helpr's "Cancel this job?" dialog the "Cancel job" button stayed grey until 5
 * characters were typed in "What happened?", and nothing said why, so it looked broken. A short hint now sits under
 * the box while the reason is too short (tied to it by aria-describedby) and goes away once the button turns on.
 *
 * @mutate src/pages/jobs/appliedJobCard/ActiveJobSection.tsx |           {abortReasonShort && ( |           {false && (
 * @mutate src/pages/jobs/appliedJobCard/ActiveJobSection.tsx |             aria-describedby={abortReasonShort ? `abort-reason-hint-${app.job_id}` : undefined} |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { HelperStepProps } from "@/pages/jobs/appliedJobCard/steps/stepContract";

vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/pages/jobs/appliedJobCard/HelperTrackerPanel", () => ({ HelperTrackerPanel: () => null }));
// Each step renders only the shared Cancel job chip: the dialog under test lives in ActiveJobSection itself.
const chipOnly = (p: HelperStepProps) => <div>{p.exitChip}</div>;
vi.mock("@/pages/jobs/appliedJobCard/steps/EnRouteStep", () => ({ EnRouteStep: chipOnly }));
vi.mock("@/pages/jobs/appliedJobCard/steps/OnSiteStep", () => ({ OnSiteStep: chipOnly }));
vi.mock("@/pages/jobs/appliedJobCard/steps/WorkingStep", () => ({ WorkingStep: chipOnly }));
vi.mock("@/pages/jobs/appliedJobCard/steps/SubmittedStep", () => ({ SubmittedStep: chipOnly }));
vi.mock("@/pages/jobs/appliedJobCard/steps/RevisionStep", () => ({ RevisionStep: chipOnly }));

const { ActiveJobSection } = await import("@/pages/jobs/appliedJobCard/ActiveJobSection");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
type Props = Parameters<typeof ActiveJobSection>[0];

afterEach(() => { cleanup(); __resetLangForTests(); });

// Confirmed, not yet on the way: the one window where Cancel job is offered.
const job = {
  id: "job-1",
  status: "assigned",
  customer_id: "poster-1",
  helper_confirmed_at: "2026-12-01T12:00:00Z",
  poster_confirmed_at: "2026-12-01T12:00:00Z",
  date_needed: "2099-01-01",
} as unknown as Props["job"];
const app = { id: "app-1", job_id: "job-1", status: "accepted" } as unknown as Props["app"];

const openDialog = () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ActiveJobSection app={app} job={job} status="assigned" userId="helpr-1" completingJobId={null} onComplete={vi.fn()} onResolveRevision={vi.fn()} navigate={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getAllByRole("button", { name: /Cancel this job\?|¿Cancelar este trabajo\?/ })[0]);
  return screen.getByRole("textbox");
};
const hint = () => document.querySelector("[data-abort-reason-hint]");

describe("#117: the Cancel job dialog says why the button is off", () => {
  it("shows the hint while the reason is short, and drops it once Cancel job turns on", () => {
    const box = openDialog();
    const confirm = screen.getByRole("button", { name: "Cancel job" });
    expect(confirm).toHaveProperty("disabled", true);
    expect(hint()?.textContent).toBe("Write a short reason to cancel.");
    expect(box.getAttribute("aria-describedby")).toBe(hint()?.id);

    fireEvent.change(box, { target: { value: "abc" } });
    expect(hint()).not.toBeNull();
    expect(confirm).toHaveProperty("disabled", true);

    fireEvent.change(box, { target: { value: "My van broke down" } });
    expect(hint()).toBeNull();
    expect(box.getAttribute("aria-describedby")).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel job" })).toHaveProperty("disabled", false);
  });

  it("Spanish reads the es twin", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    openDialog();
    expect(hint()?.textContent).toBe("Escriba un motivo breve para cancelar.");
  });
});
