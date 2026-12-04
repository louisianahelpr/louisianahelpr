/**
 * Fix queue 12-3, Q5-147 review round 3, FTU-0094: a parent that re-renders with a new inline onClose while the NPS
 * sheet is open must not re-run checkNpsEligibility or re-log nps_prompt_shown.
 *
 * @mutate src/components/feedback/NpsPrompt.tsx |   }, [userId]); |   }, [userId, onClose]);
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { useState } from "react";

const checkNpsEligibility = vi.fn();
const track = vi.fn();
vi.mock("@/lib/nps", () => ({
  checkNpsEligibility: (...a: unknown[]) => checkNpsEligibility(...a),
  submitNps: vi.fn(),
  setNpsLocalCooldown: vi.fn(),
}));
vi.mock("@/lib/analytics", () => ({ track: (...a: unknown[]) => track(...a) }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));

import { NpsPrompt } from "@/components/feedback/NpsPrompt";

afterEach(() => {
  cleanup();
  checkNpsEligibility.mockReset();
  track.mockReset();
});

let bump: () => void = () => {};
function Parent({ onDone }: { onDone: () => void }) {
  const [n, setN] = useState(0);
  bump = () => setN((x) => x + 1);
  // A new arrow every render, as ActivityDialogs passes to CompletionPrompts.
  return <div data-n={n}><NpsPrompt userId="u1" onClose={() => onDone()} /></div>;
}

describe("Q5-147 review round 3", () => {
  it("FTU-0094: parent re-renders with a new inline onClose do not re-check eligibility or re-log nps_prompt_shown", async () => {
    checkNpsEligibility.mockResolvedValue({ eligible: true, role: "customer", jobsCompleted: 3 });
    render(<Parent onDone={() => {}} />);
    await waitFor(() => expect(track).toHaveBeenCalledWith("nps_prompt_shown", { role: "customer", jobs_completed: 3 }));
    for (let i = 0; i < 3; i++) {
      await act(async () => { bump(); });
    }
    await act(async () => { await Promise.resolve(); });
    expect(checkNpsEligibility).toHaveBeenCalledTimes(1);
    expect(track.mock.calls.filter((c) => c[0] === "nps_prompt_shown")).toHaveLength(1);
  });

  it("FTU-0094: an ineligible user still sends the parent on, through the latest onClose, exactly once", async () => {
    checkNpsEligibility.mockResolvedValue({ eligible: false, reason: "cooldown" });
    const onDone = vi.fn();
    render(<Parent onDone={onDone} />);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    await act(async () => { bump(); });
    await act(async () => { await Promise.resolve(); });
    expect(checkNpsEligibility).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
