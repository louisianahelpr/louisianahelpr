/**
 * /wrapped is the app's most SHARED screen, so a wrong number here travels.
 * These lock the six defects found on 2026-09-01, each of which rendered
 * perfectly and said something untrue.
 *
 * @mutate src/pages/profile/wrapped/fetchWrappedStats.ts | .filter((r) => shown.ids.has(r.id)) | .filter(() => true)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import HelprWrapped from "./HelprWrapped";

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

/** A member who BOTH posts and helps — the case every defect below hid from. */
function bothSides() {
  rows = {
    // $650 of completed posted work (+ one open job that must not count).
    posted: [
      { id: "p1", budget: 400, category: "moving", helper_id: "x1", status: "completed" },
      { id: "p2", budget: 250, category: "cleaning", helper_id: "x2", status: "completed" },
      { id: "p3", budget: 180, category: "cleaning", helper_id: null, status: "open" },
    ],
    // $450 gross at 15% → $382.50 take-home.
    helped: [
      { id: "h1", budget: 300, category: "yard_work", customer_id: "y1", helper_fee_percent: 15, platform_fee_amount: null, urgent_fee: 0, helpers_needed: 1, is_group_job: false, payment_status: "released", status: "completed" },
      { id: "h2", budget: 150, category: "yard_work", customer_id: "y2", helper_fee_percent: 15, platform_fee_amount: null, urgent_fee: 0, helpers_needed: 1, is_group_job: false, payment_status: "released", status: "completed" },
    ],
    reviewsGiven: [{ id: "rg1", rating: 5 }, { id: "rg2", rating: 4 }, { id: "rg3", rating: 5 }],
    // 5, 3, 4 → mean 4.0. A max would read 5.0.
    reviewsReceived: [{ id: "rr1", rating: 5 }, { id: "rr2", rating: 3 }, { id: "rr3", rating: 4 }],
  };
}

describe("/wrapped tells the truth about a year", () => {
  beforeEach(() => {
    // January and February open on LAST year's review (wrappedSeasonLabel), and these rows are dated "now", so the clock
    // is fixed inside the year they count in. The January screen itself: yearInReview1227.test.tsx.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T18:00:00Z"));
    shareNativeMock.mockReset().mockResolvedValue("shared");
    bothSides();
  });
  afterEach(() => vi.useRealTimers());

  it("shows what a member SPENT even when they also earned", async () => {
    // The tile was gated on `totalEarned === 0`, so anyone who both posts and
    // helps never saw their own spend.
    renderWrapped();
    expect(await screen.findByText("paid for help")).toBeTruthy();
    expect(screen.getByText("$650")).toBeTruthy();
    // …alongside, not instead of, the earnings tile.
    expect(screen.getByText("earned")).toBeTruthy();
    expect(screen.getByText("$382.50")).toBeTruthy();
  });

  // An admin's full refund of a finished job leaves it completed / refunded (2026-12-27).
  // @mutate src/pages/profile/wrapped/fetchWrappedStats.ts | earnedDollarsWithLedger(completed.filter(isEarnedJob), | earnedDollarsWithLedger(completed,
  // @mutate src/pages/profile/wrapped/fetchWrappedStats.ts | acc + posterKeptPaidDollars(j, refunded.get(j.id)) | acc + Number(j.budget ?? 0)
  it("a finished job that was refunded is neither earned nor paid for", async () => {
    rows.posted = [...rows.posted, { ...(rows.posted[0] as Record<string, unknown>), id: "p9", budget: 900, payment_status: "refunded" }];
    rows.helped = [...rows.helped, { ...(rows.helped[0] as Record<string, unknown>), id: "h9", budget: 700, payment_status: "refunded" }];
    renderWrapped();
    expect(await screen.findByText("$650")).toBeTruthy();
    expect(screen.getByText("$382.50")).toBeTruthy();
  });

  it("reports the AVERAGE rating received, not the single kindest review", async () => {
    renderWrapped();
    expect(await screen.findByText("average rating")).toBeTruthy();
    expect(screen.getByText("4.0")).toBeTruthy();
    expect(screen.queryByText("best rating")).toBeNull();
    expect(screen.queryByText("5.0")).toBeNull();
  });

  // F093 (owner UI audit 2026-11-09): Wrapped said "1 review received" while Reviews and Work record said none,
  // because the one review was between two accounts of one person (hidden by the RPC, counted by the direct read).
  it("counts only the received reviews the Reviews tab shows (F093)", async () => {
    rows.shownIds = ["rr2", "rr3"];
    renderWrapped();
    expect(await screen.findByText("average rating")).toBeTruthy();
    expect(screen.getByText("3.5")).toBeTruthy();
    expect(screen.queryByText("4.0")).toBeNull();
  });

  it("makes no claim about hours worked — nothing in this app records them", async () => {
    renderWrapped();
    await screen.findByText("earned");
    // "~26 hrs" was `totalEarned / 15`: an undisclosed $15/hr rate presented in
    // the same grid as measured figures, on a card built to be screenshotted.
    expect(screen.queryByText(/hrs?$/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/~\d+\s*hrs/);
  });

  it("renders the reviews the member WROTE instead of fetching and dropping them", async () => {
    renderWrapped();
    expect(await screen.findByText("reviews written")).toBeTruthy();
    expect(screen.getByText("reviews received")).toBeTruthy();
  });

  it("shares the SAME money string the tile shows", async () => {
    renderWrapped();
    // PRO-22: the money goes out only when the member puts it in.
    fireEvent.click(await screen.findByRole("switch", { name: "Include what I earned" }));
    fireEvent.click(await screen.findByRole("button", { name: /Share Your/i }));
    await waitFor(() => expect(shareNativeMock).toHaveBeenCalled());
    const text = (shareNativeMock.mock.calls[0][0] as { text: string }).text;
    // The tile shows $382.50; `toLocaleString()` used to send "$382.5".
    expect(text).toContain("earned $382.50");
    expect(text).not.toMatch(/382\.5(?!0)/);
  });

  it("cannot open two share sheets from a double tap", async () => {
    let release: (v: string) => void = () => {};
    shareNativeMock.mockImplementation(() => new Promise<string>((r) => { release = r; }));
    renderWrapped();
    const btn = await screen.findByRole("button", { name: /Share Your/i });
    fireEvent.click(btn);
    await waitFor(() => expect(screen.getByRole("button", { name: /Opening/i })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Opening/i }));
    expect(shareNativeMock).toHaveBeenCalledTimes(1);
    release("shared");
    await waitFor(() => expect(screen.getByRole("button", { name: /Share Your/i })).toBeTruthy());
  });

  it("still hides the spend tile when there is genuinely no spend", async () => {
    rows.posted = [{ id: "p3", budget: 180, category: "cleaning", helper_id: null, status: "open" }];
    renderWrapped();
    await screen.findByText("earned");
    expect(screen.queryByText("paid for help")).toBeNull();
  });
});

// PROVEN RED: putting `Math.max` back where the mean is computed — the
// original defect, a number a stranger reads as the member's standing —
// fails "reports the AVERAGE rating received".
// BLIND TO: the SQL behind the rows. The PostgREST stub answers from
// in-memory fixtures, so a wrong `eq`/date window on the real query is
// outside this file's reach.
// @mutate src/pages/profile/wrapped/fetchWrappedStats.ts | ? receivedRatings.reduce((acc, r) => acc + r, 0) / receivedRatings.length | ? Math.max(...receivedRatings)
