/**
 * Fix queue 12-03, Q4-01 FTU-0600 / FTU-1412: the You page's payout row is hidden only once we KNOW setup is not
 * offered (switch off, or the hire answer is in and says not hired). While the hire answer loads it holds its reserve.
 *
 * @mutate src/hooks/usePayoutRowState.ts |   if (!hire.settled) return "pending";\n |
 * @mutate src/hooks/usePayoutRowState.ts |   if (!switchOn) return "hidden";\n |
 * @mutate src/hooks/usePayoutRowState.ts | return hire.allowed ? "offered" : "hidden"; | return "offered";
 */
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const state = vi.hoisted(() => ({ switchOn: true, allowed: false, settled: false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => state.switchOn }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({
  usePayoutSetupHireStatus: () => ({ allowed: state.allowed, settled: state.settled }),
}));

const { usePayoutRowState } = await import("@/hooks/usePayoutRowState");

const rowFor = (s: { switchOn: boolean; allowed: boolean; settled: boolean }) => {
  Object.assign(state, s);
  return renderHook(() => usePayoutRowState()).result.current;
};

describe("FTU-0600 / FTU-1412: usePayoutRowState", () => {
  it("FTU-0600 the switch off hides the row, whatever the hire answer", () => {
    expect(rowFor({ switchOn: false, allowed: true, settled: true })).toBe("hidden");
    expect(rowFor({ switchOn: false, allowed: false, settled: false })).toBe("hidden");
  });

  it("FTU-1412 switch on, hire answer still loading: pending (the reserve stays)", () => {
    expect(rowFor({ switchOn: true, allowed: false, settled: false })).toBe("pending");
  });

  it("FTU-0600 switch on, answer in: hired is offered, not hired is hidden", () => {
    expect(rowFor({ switchOn: true, allowed: true, settled: true })).toBe("offered");
    expect(rowFor({ switchOn: true, allowed: false, settled: true })).toBe("hidden");
  });
});
