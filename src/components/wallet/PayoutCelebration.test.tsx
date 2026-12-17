import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { PayoutCelebration, type CelebratablePayout } from "./PayoutCelebration";

// safeStorage reads/writes go through localStorage synchronously.
// Capacitor Preferences mirroring is fire-and-forget so we can let
// it run; nothing else here observes it.

vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    set: vi.fn().mockResolvedValue(undefined),
    get: vi.fn().mockResolvedValue({ value: null }),
    remove: vi.fn().mockResolvedValue(undefined),
    keys: vi.fn().mockResolvedValue({ keys: [] }),
  },
}));

// framer-motion fires real animations that can interfere with jsdom
// timers. Strip motion.* down to plain elements for these tests so the
// component renders synchronously and `AnimatePresence` doesn't gate
// mount.
vi.mock("framer-motion", async () => {
  const React = await import("react");
  type Props = React.HTMLAttributes<HTMLElement> & { children?: React.ReactNode };
  const factory = (tag: keyof React.JSX.IntrinsicElements) =>
    React.forwardRef<HTMLElement, Props>(({ children, ...rest }, ref) =>
      React.createElement(tag, { ...rest, ref }, children),
    );
  const motion = new Proxy(
    {},
    { get: (_t, tag: string) => factory(tag as keyof React.JSX.IntrinsicElements) },
  );
  return {
    motion,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  };
});

const STORAGE_KEY = "helpr_last_seen_payout_at:u1";
/** Inside the no-marker lookback (FTU-0548): an hour ago. */
const ago = (hours: number) => new Date(Date.now() - hours * 3600e3).toISOString();
const RECENT = ago(1);

function makePayout(overrides: Partial<CelebratablePayout> = {}): CelebratablePayout {
  return {
    id: "p1",
    amount_cents: 5000,
    status: "paid",
    paid_at: RECENT,
    created_at: RECENT,
    jobs: { title: "Mow the lawn" },
    ...overrides,
  };
}

describe("PayoutCelebration", () => {
  it("JOB-354: another account's marker on this device does not hide this account's payout", () => {
    localStorage.setItem("helpr_last_seen_payout_at:someone-else", String(Date.parse("2026-05-20T00:00:00.000Z")));
    localStorage.setItem("helpr_last_seen_payout_at", String(Date.parse("2026-05-20T00:00:00.000Z")));
    render(<PayoutCelebration userId="u1" payouts={[makePayout()]} />);
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(String(Date.parse("2026-05-19T12:00:00.000Z")));
  });

  it("JOB-354: a fresh device does not replay payouts older than 7 days", () => {
    render(<PayoutCelebration userId="u1" payouts={[makePayout({ paid_at: "2026-04-01T00:00:00.000Z", created_at: "2026-04-01T00:00:00.000Z" })]} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  afterEach(() => vi.useRealTimers());
  beforeEach(() => {
    localStorage.clear();
    // Payouts are dated 2026-05-19; with no marker only the last 7 days count (JOB-354).
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-05-21T00:00:00.000Z") });
    // Default: reduced motion off. Reset matchMedia between tests so
    // the reduced-motion test can override it.
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  });

  it("renders nothing when there are no paid payouts", () => {
    render(<PayoutCelebration userId="u1" payouts={[]} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("ignores non-paid payouts (pending/failed/reversed)", () => {
    render(
      <PayoutCelebration
        userId="u1"
        payouts={[
          makePayout({ id: "a", status: "pending" }),
          makePayout({ id: "b", status: "failed" }),
        ]}
      />,
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("celebrates a new paid payout and advances the last-seen marker", () => {
    render(<PayoutCelebration userId="u1" payouts={[makePayout({ amount_cents: 7500 })]} />);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByText(/You earned \$75/)).toBeInTheDocument();
    expect(screen.getByText(/From Mow the lawn/)).toBeInTheDocument();

    // Marker advanced to the paid_at timestamp.
    const stored = parseInt(localStorage.getItem(STORAGE_KEY) ?? "0", 10);
    expect(stored).toBe(new Date(RECENT).getTime());
  });

  it("does NOT re-celebrate a payout already seen (suppression)", () => {
    // Mark as seen at-or-after the payout's paid_at.
    localStorage.setItem(
      STORAGE_KEY,
      String(new Date("2026-05-20T00:00:00.000Z").getTime()),
    );
    render(
      <PayoutCelebration
        userId="u1"
        payouts={[makePayout({ paid_at: "2026-05-19T12:00:00.000Z" })]}
      />,
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("sums multiple new payouts into a single celebration with the total", () => {
    const s14 = ago(1);
    render(
      <PayoutCelebration
        userId="u1"
        payouts={[
          makePayout({ id: "a", amount_cents: 4000, paid_at: ago(5), jobs: { title: "Trim hedges" } }),
          makePayout({ id: "b", amount_cents: 6000, paid_at: s14, jobs: { title: "Fix fence" } }),
          makePayout({ id: "c", amount_cents: 2500, paid_at: ago(7), jobs: { title: "Weed bed" } }),
        ]}
      />,
    );

    // 40 + 60 + 25 = $125, single card (one status node).
    const cards = screen.getAllByRole("status");
    expect(cards).toHaveLength(1);
    expect(screen.getByText(/You earned \$125/)).toBeInTheDocument();
    // Headline mentions the most recent job (Fix fence) and the count.
    expect(screen.getByText(/Across 3 jobs · latest: Fix fence/)).toBeInTheDocument();

    // Marker advanced to the LATEST paid_at across the batch.
    const stored = parseInt(localStorage.getItem(STORAGE_KEY) ?? "0", 10);
    expect(stored).toBe(new Date(s14).getTime());
  });

  it("renders without particles when reduced motion is preferred", () => {
    // Force matchMedia to report reduce.
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: query.includes("prefers-reduced-motion: reduce"),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    render(<PayoutCelebration userId="u1" payouts={[makePayout()]} />);

    // The status card still renders — confetti is the only thing
    // suppressed in reduced-motion mode.
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByTestId("payout-celebration-particles")).not.toBeInTheDocument();
  });

  it("auto-dismisses after 8s, not 4s (FTU-0548)", () => {
    vi.useFakeTimers({ now: new Date("2026-05-21T00:00:00.000Z") });
    try {
      render(<PayoutCelebration userId="u1" payouts={[makePayout()]} />);
      expect(screen.getByRole("status")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(4100);
      });
      expect(screen.getByRole("status")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
// SHOWN ABLE TO FAIL — the `status === "paid"` term, the only thing standing
// between a helper and a confetti card for money that never moved. Drop it and
// a `pending` transfer (or a `failed` / reversed one) celebrates "You earned
// $50" AND advances helpr_last_seen_payout_at past it, so the real payout —
// when and if it lands — is then suppressed as already-seen. Two wrongs from
// one line, which is why this is the registered one.
// @mutate src/components/wallet/payoutCelebrationGate.ts | .filter((p) => p.status === "paid" && payoutTimestampMs(p) > lastSeen) | .filter((p) => payoutTimestampMs(p) > lastSeen)

describe("FTU-0548: no marker on this device", () => {
  beforeEach(() => localStorage.clear());
  it("old payouts are not lumped in as new; recent ones still celebrate", () => {
    const old = makePayout({ id: "old", amount_cents: 30000, paid_at: "2026-01-02T12:00:00.000Z", created_at: "2026-01-02T12:00:00.000Z" });
    const { unmount } = render(<PayoutCelebration payouts={[old]} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    unmount();
    localStorage.clear();
    render(<PayoutCelebration payouts={[old, makePayout({ id: "new", amount_cents: 4000 })]} />);
    expect(screen.getByRole("status").textContent).toContain("$40");
    expect(screen.getByRole("status").textContent).not.toContain("$340");
  });
});
