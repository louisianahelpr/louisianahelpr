/**
 * Fix queue 12-03, Q4-01 FTU-0600 / FTU-1412: the You page's payout row is hidden only once we KNOW setup is not
 * offered (switch off, or the hire answer is in and says not hired). While either answer loads the row is "pending".
 * A pending row draws NOTHING in the loading frame (a band there would collapse for every member not hired yet), and
 * the /profile landing's arrival gate waits until it is no longer pending, so the band never appears and then goes.
 *
 * @mutate src/hooks/usePayoutRowState.ts |   if (!hire.settled) return "pending";\n |
 * @mutate src/hooks/usePayoutRowState.ts |   if (!sw.settled) return "pending";\n |
 * @mutate src/hooks/usePayoutRowState.ts |   if (!sw.on) return "hidden";\n |
 * @mutate src/hooks/usePayoutRowState.ts | return hire.allowed ? "offered" : "hidden"; | return "offered";
 * @mutate src/components/profile/ProfilePageSkeleton.tsx | const payoutHidden = usePayoutRowState() !== "offered"; | const payoutHidden = usePayoutRowState() === "hidden";
 * @mutate src/pages/profile/Profile.tsx |  && payoutRow !== "pending"); | );
 */
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

const state = vi.hoisted(() => ({ switchOn: true, switchSettled: true, allowed: false, settled: false }));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: (k: string) => k === "payout_setup" && state.switchSettled && state.switchOn,
  useFeatureStatus: (k: string) =>
    k === "payout_setup"
      ? { on: state.switchSettled && state.switchOn, settled: state.switchSettled }
      : { on: false, settled: true },
}));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({
  usePayoutSetupHireStatus: () => ({ allowed: state.allowed, settled: state.settled }),
}));
// The skeleton's top bar reads the session and the bell; only its title matters here.
vi.mock("@/components/sections/AppTopBar", () => ({ AppTopBar: () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ isAdmin: false, user: null }) }));
vi.mock("@/components/profile/profileLanding/openActivitySections", () => ({
  useOpenActivitySections: () => ({ open: [], closed: [] }),
  TILES_PER_SECTION: 2,
}));

const { usePayoutRowState } = await import("@/hooks/usePayoutRowState");
const { ProfilePageSkeleton } = await import("@/components/profile/ProfilePageSkeleton");

type S = { switchOn: boolean; switchSettled?: boolean; allowed: boolean; settled: boolean };
const rowFor = (s: S) => {
  Object.assign(state, { switchSettled: true, ...s });
  return renderHook(() => usePayoutRowState()).result.current;
};
const reserveCountFor = (s: S) => {
  Object.assign(state, { switchSettled: true, ...s });
  const { container, unmount } = render(createElement(MemoryRouter, null, createElement(ProfilePageSkeleton)));
  // The reserve is one button holding the row's copy (the skeleton's other buttons are YouMenu's rows).
  const n = [...container.querySelectorAll("button")].filter((b) => b.querySelector("[data-payout-copy]")).length;
  unmount();
  return n;
};

describe("FTU-0600 / FTU-1412: usePayoutRowState", () => {
  it("FTU-0600 the switch off hides the row, whatever the hire answer", () => {
    expect(rowFor({ switchOn: false, allowed: true, settled: true })).toBe("hidden");
    expect(rowFor({ switchOn: false, allowed: false, settled: false })).toBe("hidden");
  });

  it("FTU-0600 the switch has not answered yet: pending, not a final 'hidden'", () => {
    expect(rowFor({ switchOn: false, switchSettled: false, allowed: false, settled: true })).toBe("pending");
  });

  it("FTU-1412 switch on, hire answer still loading: pending", () => {
    expect(rowFor({ switchOn: true, allowed: false, settled: false })).toBe("pending");
  });

  it("FTU-0600 switch on, answer in: hired is offered, not hired is hidden", () => {
    expect(rowFor({ switchOn: true, allowed: true, settled: true })).toBe("offered");
    expect(rowFor({ switchOn: true, allowed: false, settled: true })).toBe("hidden");
  });
});

describe("FTU-0600 / FTU-1412: the loading frame never draws a band that later goes away", () => {
  it("FTU-0600 switch on, hire still pending: the skeleton draws no reserve", () => {
    expect(reserveCountFor({ switchOn: true, allowed: false, settled: false })).toBe(0);
  });

  it("FTU-1412 switch not answered yet: the skeleton draws no reserve", () => {
    expect(reserveCountFor({ switchOn: true, switchSettled: false, allowed: true, settled: true })).toBe(0);
  });

  it("FTU-0600 the reserve is drawn only once setup is known to be offered", () => {
    expect(reserveCountFor({ switchOn: true, allowed: true, settled: true })).toBe(1);
    expect(reserveCountFor({ switchOn: true, allowed: false, settled: true })).toBe(0);
  });

  it("FTU-0600 / FTU-1412 the /profile landing's arrival gate waits until the payout row is no longer pending", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../pages/profile/Profile.tsx"), "utf8"));
    expect(src, "Profile.tsx does not read the payout row state").toMatch(/const payoutRow = usePayoutRowState\(\);/);
    const gate = src.match(/useArrivalGate\(([^;]*)\);/);
    expect(gate, "Profile.tsx has no useArrivalGate call: this guard has rotted").not.toBeNull();
    expect(gate![1]).toMatch(/payoutRow !== "pending"/);
  });
});
