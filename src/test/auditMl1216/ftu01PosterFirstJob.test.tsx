/**
 * FTU-0076 / FTU-0079 (audit 12-16 lane ftu-01): the poster's first-job card on Home.
 * FTU-0079: a job whose money never landed (unpaid, abandoned, failed) is not "posted", and is not job history or the
 * Get started tick either. FTU-0076: with nobody applied the hire step says to wait (opens the job, offers an invite);
 * once Helprs applied it counts them and opens that job's applicants (JOB-216).
 *
 * @mutate src/pages/home/homeDashboard/posterFirstJob.ts |   const paid = jobs.filter((j) => !neverPaid(j)); |   const paid = jobs;
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx | .eq("customer_id", id).or(PAID_OR_NO_CHECKOUT), | .eq("customer_id", id),
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "../helpers/blankNonCode";

let rows: Record<string, unknown>[] = [];
let pending = 0;
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) =>
      table === "applications"
        ? { select: () => ({ eq: () => ({ eq: async () => ({ count: pending, error: null, status: 200 }) }) }) }
        : { select: () => ({ eq: () => ({ limit: async () => ({ data: rows, error: null }) }) }) },
  },
}));

import { PosterFirstJobCard } from "@/pages/home/homeDashboard/PosterFirstJobCard";
import { posterFirstJobState } from "@/pages/home/homeDashboard/posterFirstJob";
import { PAID_OR_NO_CHECKOUT } from "@/lib/neverPaidStatuses";

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}
const renderCard = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/home"]}>
        <Routes><Route path="*" element={<><PosterFirstJobCard userId="u1" /><Where /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const open = { id: "j1", created_at: "2026-12-01T00:00:00Z", helper_id: null, status: "open", poster_completed_at: null, payment_status: "escrow" };

afterEach(() => { cleanup(); rows = []; pending = 0; });

describe("FTU-0079 never-paid jobs are not posted", () => {
  it("an abandoned or failed checkout is no post", () => {
    for (const ps of ["unpaid", "abandoned", "failed"]) {
      expect(posterFirstJobState([{ ...open, payment_status: ps }]).posted, ps).toBe(false);
    }
    expect(posterFirstJobState([{ ...open, payment_status: null }]).posted).toBe(true);
  });

  it("Get started and the new-member check read the same filter", () => {
    expect(PAID_OR_NO_CHECKOUT).toBe("payment_status.is.null,payment_status.not.in.(unpaid,abandoned,failed)");
    expect(blankComments(readFileSync("src/pages/home/homeDashboard/GetStartedGuide.tsx", "utf8"))).toMatch(/\.eq\("customer_id", id\)\.or\(PAID_OR_NO_CHECKOUT\)/);
    expect(blankComments(readFileSync("src/pages/home/homeDashboard/firstJobState.ts", "utf8"))).toMatch(/or\(\$\{PAID_OR_NO_CHECKOUT\}\)/);
  });
});

describe("FTU-0076 the hire step says what to do now", () => {
  it("nobody applied: wait, opens the job, and offers an invite", async () => {
    rows = [open];
    renderCard();
    const next = await screen.findByText("Wait for Helprs to apply. We'll tell you.");
    expect(screen.getByText("Or invite a Helpr").getAttribute("href")).toBe("/helprs");
    fireEvent.click(next);
    expect(screen.getByTestId("where").textContent).toBe("/jobs/j1");
  });

  it("Helprs applied: counts them and opens that job's applicants", async () => {
    rows = [open];
    pending = 3;
    renderCard();
    fireEvent.click(await screen.findByText("Pick a Helpr (3 applied)"));
    expect(screen.getByTestId("where").textContent).toBe("/jobs?tab=posted&job=j1&applicants=1");
    expect(screen.queryByText("Or invite a Helpr")).toBeNull();
  });
});
