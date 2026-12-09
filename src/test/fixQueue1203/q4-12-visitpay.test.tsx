/**
 * Fix queue 12-03, unit Q4-12, FTU-0398 (merged with JOB-506): the $300+ series visit card. Its title said "Confirm your
 * next visit" (clashing with the job's other Confirm steps) and never said by when to pay. charge-recurring-visits'
 * sweep expires a pending visit once its date arrives (visit_date <= today), so the last day to pay is the day before.
 * A separate file from q4-12.test.tsx because it mocks the Supabase client and the Louisiana date.
 *
 * @mutate src/pages/posts/postedJobs/RecurringVisitPayments.tsx |   d.setUTCDate(d.getUTCDate() - 1); |   d.setUTCDate(d.getUTCDate());
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

const rows = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "eq", "gt", "is", "neq"]) chain[op] = () => chain;
  chain.order = () => Promise.resolve({ data: rows.list, error: null });
  return { supabase: { from: () => chain, functions: { invoke: vi.fn() } } };
});
vi.mock("@/lib/jobDate", () => ({ todayYmd: () => "2026-12-03" }));

import { RecurringVisitPayments } from "@/pages/posts/postedJobs/RecurringVisitPayments";

describe("FTU-0398: the $300+ visit card names the visit and the last day to pay", () => {
  it("FTU-0398 / JOB-506: 'Pay for your Tue, Dec 8 visit', pay by Mon, Dec 7 or it isn't booked and isn't charged", async () => {
    rows.list = [{ id: "vp-1", visit_date: "2026-12-08", amount_cents: 40000, parent_job_id: "p-1", jobs: { title: "Deep clean" } }];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RecurringVisitPayments userId="payer-1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Pay for your Tue, Dec 8 visit")).toBeTruthy();
    expect(document.body.textContent).toContain(
      // JOB-525 (Q4-74): the $300 rule is named.
      "Payments of $300 or more need your OK, so your bank can check it's you. Pay by Mon, Dec 7 or this visit isn't booked, and you won't be charged for it.",
    );
    expect(document.body.textContent).not.toContain("Confirm your next visit");
    expect(Object.keys(enJobWorking).filter((k) => k.startsWith("jw.visitPay")).length).toBeGreaterThan(1);
    expect(esJobWorking["jw.visitPayTitle"]).toContain("{date}");
    expect(esJobWorking["jw.visitPayBody"]).toContain("{deadline}");
  });
});
