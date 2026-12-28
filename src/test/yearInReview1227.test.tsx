// @mutate src/lib/format.ts |   const lastYear = now.getMonth() < 2; |   const lastYear = false;
// @mutate src/pages/profile/HelprWrapped.tsx | if (shareEarned && earned > 0) parts.push | if (earned > 0) parts.push
// @mutate src/pages/profile/HelprWrapped.tsx | onClick={() => setPickedYear(y)} | onClick={() => undefined}
// @mutate src/pages/profile/wrapped/fetchWrappedStats.ts | ...(crewRes.data ?? [])] | ]
// @mutate src/pages/profile/wrapped/fetchWrappedStats.ts | posterKeptPaidDollars(j, refunded.get(j.id)) | posterKeptPaidDollars(j)
// @mutate src/pages/profile/workRecord/fetchWorkRecord.ts | [...ownJobs, ...crewJobs] | [...ownJobs]
/*
 * The profile audit of 12-27, the year and the work record:
 *   PRO-02 on January 1 the finished year vanished behind an empty new one. It now stays through February, and every
 *          year since the member joined can be opened.
 *   PRO-04 a finished crew job (jobs.helper_id is null) counts for each person on the crew, at their own share.
 *   PRO-06 a part refund comes off what the poster paid.
 *   PRO-22 sharing the year leaves the earnings out unless the member puts them in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { wrappedSeasonLabel } from "@/lib/format";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));
const share = vi.hoisted(() => vi.fn());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/nativeShare", () => ({ shareNative: (...a: unknown[]) => share(...a) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0 }));
vi.mock("@/hooks/useProfileTabData", () => ({ publicReviewIds: async () => new Set<string>() }));
vi.mock("@/lib/reviewStats", () => ({ fetchRatingStats: async () => new Map() }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "me", created_at: "2026-05-01T12:00:00Z" }, isReady: true, session: null }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      let rows = [...(db.tables[table] ?? [])];
      const q: Record<string, unknown> = {
        eq: (c: string, v: unknown) => { rows = rows.filter((r) => !(c in r) || r[c] === v); return q; },
        in: (c: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[c])); return q; },
        // Only the "touched in this window" list is used here: any of the three dates inside gte..lte.
        or: (list: string) => {
          const [, from, to] = /\.gte\.([^,]+),\w+\.lte\.([^)]+)\)/.exec(list) ?? [];
          rows = rows.filter((r) => ["created_at", "poster_completed_at", "helper_completed_at"].some((c) => typeof r[c] === "string" && Date.parse(r[c]) >= Date.parse(from) && Date.parse(r[c]) <= Date.parse(to)));
          return q;
        },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        single: async () => ({ data: rows[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res),
      };
      for (const m of ["select", "gte", "lte", "neq", "order"]) q[m] = () => q;
      return q;
    },
  },
}));
const { default: HelprWrapped } = await import("@/pages/profile/HelprWrapped");
const { fetchWorkRecord } = await import("@/pages/profile/workRecord/fetchWorkRecord");

const worked = (id: string, over: Row = {}): Row => ({
  id, title: "Job", budget: 100, category: "yard_work", customer_id: "c1", helper_id: "me", helper_fee_percent: 10, helper_fee_flat_cents: null, platform_fee_amount: null, urgent_fee: 0,
  helpers_needed: 1, is_group_job: false, payment_status: "released", status: "completed", date_needed: "2026-09-10", created_at: "2026-09-01T12:00:00Z", poster_completed_at: "2026-09-10T12:00:00Z", ...over,
});
const posted = (id: string, over: Row = {}): Row => worked(id, { customer_id: "me", helper_id: "h9", stripe_payment_intent_id: `pi_${id}`, ...over });
const crewJob = worked("crew", { helper_id: null, is_group_job: true, helpers_needed: 2, budget: 200, category: "moving", customer_id: "c2" });
const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><HelprWrapped /></MemoryRouter>
  </QueryClientProvider>,
);
/** The number on the tile with this label. */
const tile = async (label: string) => (await screen.findByText(label)).parentElement!.textContent!.replace(label, "");

beforeEach(() => {
  share.mockReset().mockResolvedValue("shared");
  db.tables = { profiles: [{ user_id: "me", full_name: "Hal Helpr", idv_status: null, created_at: "2026-05-01T12:00:00Z", subscription_tier: null, subscription_expires_at: null }], jobs: [worked("solo")], group_job_helpers: [], payment_refunds: [], payout_transfers: [], reviews: [] };
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-02T18:00:00Z") });
});
afterEach(() => vi.useRealTimers());

describe("PRO-02: last year's review survives January 1", () => {
  it("the season's name is last year's review through February, then the new year so far", () => {
    expect(wrappedSeasonLabel(new Date(2026, 11, 31)).title).toBe("2026 year in review");
    expect(wrappedSeasonLabel(new Date(2027, 0, 1)).title).toBe("2026 year in review");
    expect(wrappedSeasonLabel(new Date(2027, 1, 28)).title).toBe("2026 year in review");
    expect(wrappedSeasonLabel(new Date(2027, 2, 1)).title).toBe("2027 so far");
  });

  it("on January 2 the page opens on 2026 with its numbers, and 2027 is one tap away", async () => {
    open();
    expect(await screen.findByRole("heading", { name: "Your 2026 year in review" })).toBeInTheDocument();
    expect(await tile("job done")).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "2027" }));
    expect(await screen.findByRole("heading", { name: "Your 2027 so far" })).toBeInTheDocument();
    expect(await screen.findByText("No activity yet in 2027")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "2026" }));
    expect(await tile("job done")).toBe("1");
  });

  it("in summer the new year leads and last year can still be opened", async () => {
    vi.setSystemTime(new Date("2027-06-02T18:00:00Z"));
    open();
    expect(await screen.findByRole("heading", { name: "Your 2027 so far" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "2026" }));
    expect(await screen.findByRole("heading", { name: "Your 2026 year in review" })).toBeInTheDocument();
    expect(await tile("job done")).toBe("1");
  });
});

describe("PRO-04: a crew job counts for everyone on the crew", () => {
  beforeEach(() => {
    db.tables.jobs = [worked("solo"), crewJob];
    db.tables.group_job_helpers = [{ job_id: "crew", helper_id: "me" }, { job_id: "crew", helper_id: "h9" }];
  });
  it("in the year in review, at the member's own share", async () => {
    open();
    expect(await tile("jobs done")).toBe("2");
    // $100 solo and half of $200, each less 10%.
    expect(await tile("earned")).toBe("$180");
  });
  it("and in the Work record they hand a landlord", async () => {
    const r = await fetchWorkRecord("me", 0);
    expect(r.completedJobs.map((j) => j.id).sort()).toEqual(["crew", "solo"]);
    expect(r.totalEarnings).toBe(180);
    expect([...r.topCategories].sort()).toEqual(["moving", "yard_work"]);
  });
});

describe("PRO-06: a part refund comes off what was paid", () => {
  it("in the year in review", async () => {
    db.tables.jobs = [posted("p1")];
    db.tables.payment_refunds = [{ customer_id: "me", job_id: "p1", amount_cents: 5000, stripe_payment_intent_id: "pi_p1" }, { customer_id: "me", job_id: "p1", amount_cents: 300, stripe_payment_intent_id: "pi_tip" }];
    open();
    expect(await tile("paid for help")).toBe("$50");
  });
});

describe("PRO-22: the money stays out of the share unless you put it in", () => {
  const text = () => (share.mock.calls[share.mock.calls.length - 1][0] as { text: string }).text;
  it("says nothing about earnings by default, and includes them on request", async () => {
    open();
    const btn = await screen.findByRole("button", { name: "Share your year in review" });
    fireEvent.click(btn);
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(text()).toBe("I finished 1 job on Louisiana Helpr in 2026! 🎉 louisianahelpr.com");
    fireEvent.click(screen.getByRole("switch", { name: "Include what I earned" }));
    fireEvent.click(await screen.findByRole("button", { name: "Share your year in review" }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    expect(text()).toContain("earned $90");
  });
});
