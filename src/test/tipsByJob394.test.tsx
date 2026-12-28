/**
 * JOB-394: Earnings names the job behind each tip, and the statement has a Tip column that is never added twice.
 * @mutate src/components/profile/earningsTab/TipsByJob.tsx | rows.slice(0, FIRST) | []
 * @mutate src/components/EarningsExport.tsx | tipOf(rows, i, tips).toFixed(2),\n | "0.00",\n
 * @mutate src/components/EarningsExport.tsx |   rows.findIndex((x) => x.job_id === rows[i].job_id) === i ? tips | true ? tips
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ files: [] as { blob: Blob }[], paidAgain: false }));
vi.mock("@/lib/fileExport", () => ({ saveOrShareFile: async (f: { blob: Blob }) => { h.files.push(f); } }));
vi.mock("@/integrations/supabase/client", () => {
  const paid = { data: [{ job_id: "j1", amount: 5, created_at: "2026-03-05T10:00:00Z" }, { job_id: "j1", amount: 2.5, created_at: "2026-03-05T10:00:00Z" }, { job_id: "j1", amount: 9, created_at: "2024-03-05T10:00:00Z" }], error: null };
  const read: Record<string, unknown> = { select: () => read, eq: () => read, order: () => read, range: () => read, then: (ok: (v: unknown) => unknown) => Promise.resolve(paid).then(ok) };
  const job = (id: string, title: string) => ({ job_id: id, date_completed: "2026-03-04", job_title: title, category: "yard_work", parish: "Lafayette", tax_status: "exempt", gross_budget: 50, platform_fee: 0, parish_tax_collected: 0, net_payout: 45 });
  return { supabase: {
    from: () => read,
    rpc: async (fn: string) => ({
      error: null,
      data: fn === "get_helper_earnings_export" ? [job("j1", "Mow the yard"), job("j2", "Haul brush"), ...h.paidAgain ? [job("j1", "Mow the yard")] : []]
        : fn === "get_other_earnings_export" ? [{ kind: "tip", date_paid: "2026-03-05", title: "Mow the yard", amount: 7.5 }]
        : [{ user_id: "p1", full_name: "Dana Reed" }],
    }),
  } };
});

import { TipsByJob } from "@/components/profile/earningsTab/TipsByJob";
import { EarningsExport } from "@/components/EarningsExport";

const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

describe("JOB-394: tips by job", () => {
  beforeEach(() => { h.files.length = 0; });

  it("names the job and the tipper, and opens the tip", async () => {
    wrap(<TipsByJob jobs={[{ id: "j1", title: "Mow the yard" }]} tips={[
      { id: "t1", amount: 7.5, job_id: "j1", created_at: "2026-03-05T10:00:00Z", tipper_id: "p1" },
      { id: "t2", amount: 3, job_id: "gone", created_at: "2026-03-05T10:00:00Z", tipper_id: "p1" },
    ]} />);
    expect(await screen.findByText("Tip from Dana R. · $7.50")).toBeInTheDocument();
    const links = screen.getAllByRole("link");
    // A tip on a job that is not in the list still shows: the section must add up to the tips total above it.
    expect(links).toHaveLength(2);
    expect(links[1]).toHaveTextContent("Another job");
    expect(links[0]).toHaveAttribute("href", "/tips/t1");
    expect(links[0]).toHaveTextContent("Mow the yard");
  });

  it("draws nothing without tips, and holds a long list behind one button", () => {
    const { container, unmount } = wrap(<TipsByJob jobs={[]} tips={[]} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    wrap(<TipsByJob jobs={[{ id: "j1", title: "Mow the yard" }]} tips={Array.from({ length: 7 }, (_, i) => ({ id: `t${i}`, amount: 1, job_id: "j1", created_at: "2026-03-05T10:00:00Z" }))} />);
    expect(screen.getAllByRole("link")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Show all 7 tips" }));
    expect(screen.getAllByRole("link")).toHaveLength(7);
  });

  it("the CSV has a Tip column per job, and All paid counts the tip once", async () => {
    wrap(<EarningsExport helperId="h1" helperName="Pat Helpr" open onOpenChange={() => {}} hideTrigger />);
    fireEvent.click(screen.getByRole("button", { name: /CSV/ }));
    await waitFor(() => expect(h.files).toHaveLength(1));
    const lines = (await h.files[0].blob.text()).split("\n");
    expect(lines[0]).toMatch(/Net Payout \(USD\),Tip \(USD\)$/);
    expect(lines[1]).toMatch(/,45\.00,7\.50$/);
    expect(lines[2]).toMatch(/,45\.00,0\.00$/);
    expect(lines.find((l) => /^Total/i.test(l))).toMatch(/,90\.00,7\.50$/);
    expect(lines.some((l) => l.endsWith(",,,97.50"))).toBe(true);
  });

  it("MOQ-09: a job paid on two days has two rows, and its tip is on the first one only", async () => {
    h.paidAgain = true;
    wrap(<EarningsExport helperId="h1" helperName="Pat Helpr" open onOpenChange={() => {}} hideTrigger />);
    fireEvent.click(screen.getByRole("button", { name: /CSV/ }));
    await waitFor(() => expect(h.files).toHaveLength(1));
    h.paidAgain = false;
    const lines = (await h.files[0].blob.text()).split("\n");
    expect(lines[0]).toMatch(/^Date paid,/);
    expect(lines[1]).toMatch(/,45\.00,7\.50$/);
    expect(lines[3]).toMatch(/Mow the yard.*,45\.00,0\.00$/);
    expect(lines.find((l) => /^Total/i.test(l))).toMatch(/,135\.00,7\.50$/);
  });
});
