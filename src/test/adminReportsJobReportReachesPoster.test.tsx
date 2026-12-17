/**
 * Jobs audit 12-03, admin on report:
 *   JOB-567: a job report's name opened /user/<job id> (no such profile) and Message Reported said "This account no
 *   longer exists". The report now carries the job's poster as its person (name opens the poster, Message reaches the
 *   poster) and the job id, so "Open in Jobs" lands on Remove / Refund / Override.
 *   JOB-574: the rail badge and Priority Alert count every OPEN report; Investigating no longer drops it.
 *
 * @mutate src/components/admin/adminReports/fetchReports.ts |       : r.reported_type === "job" ? jobPoster.get(r.reported_id) ?? null\n |
 * @mutate src/components/admin/adminReports/fetchReports.ts |   if (filter === "open") query = query.in("status", ["pending", "new", "investigating"]); |
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const db = vi.hoisted(() => ({
  reports: [
    { id: "rp1", reported_type: "job", reported_id: "job-1", reporter_id: "u-reporter", assigned_to: null, status: "new", reason: "scam", description: null, created_at: "2026-11-20T00:00:00Z" },
    { id: "rp2", reported_type: "user", reported_id: "u-poster", reporter_id: "u-reporter", assigned_to: "u-admin", status: "investigating", reason: "rude", description: null, created_at: "2026-11-21T00:00:00Z" },
    { id: "rp3", reported_type: "job", reported_id: "job-1", reporter_id: "u-reporter", assigned_to: null, status: "resolved", reason: "scam", description: null, created_at: "2026-11-22T00:00:00Z" },
  ] as Record<string, unknown>[],
  tables: {
    jobs: [{ id: "job-1", title: "Fence repair", is_seed: false, customer_id: "u-poster" }],
    profiles: [
      { user_id: "u-reporter", full_name: "Rita Reporter", is_seed: false },
      { user_id: "u-poster", full_name: "Paul Poster", is_seed: false },
      { user_id: "u-admin", full_name: "Ada Admin", is_seed: false },
    ],
  } as Record<string, Record<string, unknown>[]>,
}));

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    let rows: Record<string, unknown>[] = table === "reports" ? db.reports : db.tables[table] ?? [];
    const q = {
      select: () => q,
      neq: () => q,
      eq: (col: string, val: unknown) => { rows = rows.filter((r) => r[col] === val); return q; },
      order: () => q,
      in: (col: string, vals: unknown[]) => { rows = rows.filter((r) => vals.includes(r[col])); return q; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
    };
    return q;
  };
  return { supabase: { from, rpc: async () => ({ data: [], error: null }) } };
});

import { fetchReports } from "@/components/admin/adminReports/fetchReports";
import { ReportSubjectButton } from "@/components/admin/adminReports/ReportSubjectButton";

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search}</p>;
}

describe("JOB-567: a job report reaches the job's poster and the admin's job tools", () => {
  it("names the job, but its person is the poster (never /user/<job id>)", async () => {
    const job = (await fetchReports("all")).find((r) => r.id === "rp1")!;
    expect(job.reported_name).toBe("Fence repair");
    expect(job.subject_user_id).toBe("u-poster");
    expect(job.subject_user_id).not.toBe(job.reported_id);
    expect(job.reported_exists).toBe(true);
    expect(job.subject_person_name).toBe("Paul P.");
    expect(job.related_job_id).toBe("job-1");
  });

  it("'Open in Jobs' opens Admin > Jobs on that job", async () => {
    const job = (await fetchReports("all")).find((r) => r.id === "rp1")!;
    render(
      <MemoryRouter initialEntries={["/admin?view=reports"]}>
        <Routes><Route path="*" element={<><ReportSubjectButton report={job} /><Where /></>} /></Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Open in Jobs/ }));
    expect(screen.getByTestId("where").textContent).toBe("/admin?view=jobs&job=job-1");
  });
});

describe("JOB-574: the rail's count is every open report", () => {
  it("'open' counts new AND investigating, never resolved", async () => {
    const ids = (await fetchReports("open")).map((r) => r.id).sort();
    expect(ids).toEqual(["rp1", "rp2"]);
  });
});
