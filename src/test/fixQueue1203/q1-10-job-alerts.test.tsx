/**
 * Fix queue 1203, Q1-10, FTU-0101: Home's "Get told about new jobs nearby" card. "Turn on" turns job alerts on in one
 * tap (both channels, in place), says "Job alerts are on.", refreshes Home's read so the card goes, and keeps a small
 * "More settings" link to the alert row. A write that saved nothing is an error toast, never the success line.
 * (Its own file: the Supabase client is mocked here, which the rest of q1-10.test.tsx does not want.)
 *
 * @mutate src/pages/home/homeDashboard/JobAlertsCard.tsx | export const JOB_ALERTS_ON = { job_matches: true, email_job_matches: true } as const; | export const JOB_ALERTS_ON = { job_matches: true } as const;
 * @mutate src/pages/home/homeDashboard/JobAlertsCard.tsx |       await queryClient.invalidateQueries({ queryKey: ["home", "first-job-state"] }); |
 * @mutate src/pages/home/homeDashboard/JobAlertsCard.tsx |       toast(tr("home.fj.alertsOn")); |       navigate(JOB_ALERTS_PATH);
 * @mutate src/pages/home/homeDashboard/JobAlertsCard.tsx |       unwrapMutation( |       ((r: unknown) => r)(
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { toast } from "sonner";

const h = vi.hoisted(() => ({
  writes: [] as Array<{ table: string; row: Record<string, unknown>; opts: unknown }>,
  rows: [{ user_id: "u1" }] as Array<{ user_id: string }> | [],
}));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      upsert: (row: Record<string, unknown>, opts: unknown) => {
        h.writes.push({ table, row, opts });
        return { select: async () => ({ data: h.rows, error: null }) };
      },
    }),
  },
}));

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

async function renderCard() {
  const { JobAlertsCard } = await import("@/pages/home/homeDashboard/JobAlertsCard");
  const { queryClient } = await import("@/lib/queryClient");
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  invalidate.mockClear();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/"]}>
        <Routes><Route path="*" element={<><JobAlertsCard userId="u1" /><Where /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { invalidate };
}

beforeEach(() => {
  h.writes = []; h.rows = [{ user_id: "u1" }];
  vi.mocked(toast).mockClear(); vi.mocked(toast.error).mockClear();
});

describe("Q1-10 FTU-0101", () => {
  it("FTU-0101: Turn on turns job alerts on in one tap, says so, refreshes Home, and stays on Home", async () => {
    const { invalidate } = await renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Job alerts are on."));
    expect(h.writes).toEqual([{
      table: "notification_preferences",
      row: { user_id: "u1", job_matches: true, email_job_matches: true },
      opts: { onConflict: "user_id" },
    }]);
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["home", "first-job-state"] }));
    // No trip to the settings page: the tap did the job.
    expect(screen.getByTestId("where").textContent).toBe("/");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("FTU-0101: a write that saved nothing is an error, never the success line", async () => {
    h.rows = [];
    const { invalidate } = await renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("We couldn't turn on job alerts. Try again."));
    expect(toast).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("FTU-0101: More settings still opens the New job alerts row; the words are in Spanish too", async () => {
    await renderCard();
    fireEvent.click(screen.getByRole("button", { name: "More settings" }));
    expect(screen.getByTestId("where").textContent).toBe("/profile?tab=notifications&show=job-alerts");
    const { esHome } = await import("@/lib/i18n/esHome");
    const es = esHome as Record<string, string>;
    for (const k of ["home.fj.alertsOn", "home.fj.alertsFailed", "home.fj.moreSettings"]) expect(es[k]).toBeTruthy();
  });
});
