/**
 * Fix queue 1203, Q4-24 FTU-0645: Wrapped's money tile is what the card was charged for the year's completed jobs
 * (posterPaidDollars: budget + service fee + urgent tip + sales tax + setup fee), the figure Home history shows per
 * job, labelled "paid for help". It summed bare budgets as "spent on help".
 *
 * FTU-0647: finished work counts in the year it was finished, not the year it was posted.
 *
 * @mutate src/pages/profile/wrapped/fetchWrappedStats.ts | j.status === "completed" && inYear(serviceDate(j)) | j.status === "completed" && inYear(j.created_at)
 * @mutate src/pages/profile/wrapped/fetchWrappedStats.ts |     .reduce((acc, j) => acc + posterKeptPaidDollars(j, refunded.get(j.id)), 0); |     .reduce((acc, j) => acc + (j.budget ?? 0), 0);
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import HelprWrapped from "@/pages/profile/HelprWrapped";

const USER = { id: "u-1", email: "both@helpr.test" };

/** Rows keyed by the shape of the query the page issues. */
interface Rows {
  posted: unknown[];
  helped: unknown[];
  reviewsGiven: unknown[];
  reviewsReceived: unknown[];
  /** Ids of the crew jobs the member is on, and what came back to their card (PRO-04, PRO-06). */
  crew?: string[];
  refunds?: unknown[];
  /** The review ids get_public_profile_reviews shows (F093); undefined = every received review. */
  shownIds?: string[];
}
let rows: Rows;

vi.mock("@/hooks/useAuthReady", () => ({
  useAuthReady: () => ({ user: USER, isReady: true, session: null }),
}));

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const shareNativeMock = vi.fn();
vi.mock("@/lib/nativeShare", () => ({
  shareNative: (...args: unknown[]) => shareNativeMock(...args),
}));

vi.mock("@/integrations/supabase/client", () => {
  /** A chainable PostgREST stub that resolves to whatever `pick` selects. */
  function builder(pick: () => unknown) {
    const self: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "lte", "neq", "order", "in", "or"]) {
      self[m] = () => self;
    }
    self.maybeSingle = () => Promise.resolve({ data: null, error: null });
    self.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: pick(), error: null }).then(res);
    return self;
  }
  return {
    supabase: {
      from: (table: string) => {
        const calls = { table, filters: {} as Record<string, string> };
        const b = builder(() => {
          if (calls.table === "profiles") return null;
          if (calls.table === "group_job_helpers") return (rows.crew ?? []).map((id) => ({ job_id: id }));
          if (calls.table === "payment_refunds") return rows.refunds ?? [];
          if (calls.table === "reviews") {
            return calls.filters.reviewer_id ? rows.reviewsGiven : rows.reviewsReceived;
          }
          // Posted today unless the row says otherwise.
          const jobs = (calls.filters.helper_id ? rows.helped : rows.posted) as Record<string, unknown>[];
          return jobs.map((j) => ({ created_at: new Date().toISOString(), ...j }));
        }) as Record<string, unknown>;
        b.eq = (col: string, val: string) => {
          calls.filters[col] = val;
          return b;
        };
        return b;
      },
      // F093: Wrapped keeps only the received reviews the public-reviews RPC shows (Q2759 same-person rule).
      rpc: (fn: string) => {
        if (fn !== "get_public_profile_reviews") return Promise.resolve({ data: [], error: null });
        const ids = rows.shownIds ?? (rows.reviewsReceived as { id: string }[]).map((r) => r.id);
        return Promise.resolve({ data: ids.map((id) => ({ id, total_count: ids.length })), error: null });
      },
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    },
  };
});

function renderWrapped() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/profile?tab=wrapped"]}>
        <HelprWrapped />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Q4-24 Wrapped", () => {
  afterEach(() => vi.useRealTimers());
  beforeEach(() => {
    // January and February open on LAST year's review (wrappedSeasonLabel), and these rows are dated "now", so the clock
    // is fixed inside the year they count in. The January screen itself: yearInReview1227.test.tsx.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T18:00:00Z"));
    rows = {
      posted: [
        // $100 work + $11 service fee + $5 urgent + $2.50 tax + $2 setup = $120.50 charged.
        { id: "p1", budget: 100, category: "moving", helper_id: "x1", status: "completed", payment_status: "released", customer_fee_amount: 11, urgent_fee: 5, sales_tax_amount: 2.5, onboarding_fee_amount: 2 },
        { id: "p2", budget: 300, category: "cleaning", helper_id: null, status: "open", payment_status: "escrow", customer_fee_amount: 33 },
      ],
      helped: [],
      reviewsGiven: [],
      reviewsReceived: [],
    };
  });

  it("FTU-0645: the money tile is what the card was charged, labelled paid for help", async () => {
    renderWrapped();
    expect(await screen.findByText("paid for help")).toBeTruthy();
    expect(screen.getByText("$121")).toBeTruthy(); // formatPrice rounds $120.50
    expect(screen.queryByText("$100")).toBeNull();
    expect(screen.queryByText("spent on help")).toBeNull();
  });

  it("FTU-0647: a job posted last year and finished this year counts here; one finished last year does not", async () => {
    const now = new Date();
    const lastYear = new Date(Date.UTC(now.getUTCFullYear() - 1, 5, 15)).toISOString();
    const done = { budget: 40, status: "completed", payment_status: "released" };
    rows.posted = [
      { ...done, id: "a", category: "moving", helper_id: "x1", created_at: lastYear, poster_completed_at: now.toISOString() },
      { ...done, id: "b", category: "moving", helper_id: "x2", created_at: lastYear, poster_completed_at: lastYear },
    ];
    renderWrapped();
    expect(await screen.findByText("paid for help")).toBeTruthy();
    expect(screen.getByText("$40")).toBeTruthy();
    expect(screen.getByText("person worked with")).toBeTruthy();
    expect(screen.queryByText(/^jobs? posted$/)?.previousSibling?.textContent ?? "0").toBe("0");
  });
});
