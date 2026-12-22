/**
 * JOB-392 (owner 12-22: "On a crew job the tip goes to each person, and the customer sees the full total before
 * agreeing"). The switch card says each Helpr gets their own tip, with the total the customer pays, before the switch
 * is on; the app's per-member amount matches auto_tip_candidates (proof: pglite/autoTipEachCrewMember.pglite.mjs).
 *
 * @mutate src/pages/profile/AutoTip.tsx | centsLabel(3 * tipQuoteForDollars(crewEach ?? 0).chargeCents) | centsLabel(tipQuoteForDollars(crewEach ?? 0).chargeCents)
 * @mutate src/pages/profile/AutoTip.tsx | const crewMode = on ? mode : lastOnMode.current; | const crewMode = mode;
 * @mutate src/lib/autoTipForJob.ts | return Math.min(each, cap); | return each;
 * @mutate src/lib/autoTipForJob.ts | if (crew <= 1) return autoTipDollars(p, budget); | if (crew <= 99) return autoTipDollars(p, budget);
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { autoTipDollarsEach, posterTipState } from "@/lib/autoTipForJob";
import { centsLabel, tipQuoteForDollars } from "@/components/TipCostBreakdown";

let profileRow: Record<string, unknown> = {};
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: profileRow, refresh: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(async () => {}), hapticSuccess: vi.fn(), hapticError: vi.fn() }));

const { default: AutoTip } = await import("@/pages/profile/AutoTip");

async function crewLine(row: Record<string, unknown>) {
  profileRow = { user_id: "u1", auto_tip_cap: null, auto_release_on_complete: false, ...row };
  render(<MemoryRouter><AutoTip onBack={() => {}} /></MemoryRouter>);
  await screen.findByRole("switch", { name: /Tip automatically/ });
  return document.querySelector("[data-auto-tip-crew]")?.textContent ?? "";
}
const total = (each: number) => centsLabel(3 * tipQuoteForDollars(each).chargeCents);

describe("JOB-392: the crew line shows the full total before agreeing", () => {
  it("fixed: each Helpr gets the amount, and the total is three charges", async () => {
    const line = await crewLine({ auto_tip_mode: "fixed", auto_tip_value: 5 });
    expect(line).toContain("$5 each");
    expect(line).toContain(`you pay ${total(5)} in total`);
  });
  it("off: the line is already there for what turning it on would tip (15% of $50)", async () => {
    const line = await crewLine({ auto_tip_mode: "off", auto_tip_value: null });
    expect(line).toContain(`you pay ${total(8)} in total`);
  });
  it("a maximum covers the crew, and under $3 each says it asks instead", async () => {
    const line = await crewLine({ auto_tip_mode: "percent", auto_tip_value: 20, auto_tip_cap: 6 });
    expect(line).toContain("less than $3 each");
    expect(line).toContain("Your maximum covers the whole crew.");
  });
});

describe("JOB-392: the per-member amount matches the server", () => {
  const on = { auto_tip_enabled_at: "2026-01-01T00:00:00Z" };
  it("fixed, percent and a shared maximum", () => {
    expect(autoTipDollarsEach({ ...on, auto_tip_mode: "fixed", auto_tip_value: 5 }, 100, 2)).toBe(5);
    expect(autoTipDollarsEach({ ...on, auto_tip_mode: "percent", auto_tip_value: 10 }, 300, 3)).toBe(10);
    expect(autoTipDollarsEach({ ...on, auto_tip_mode: "percent", auto_tip_value: 20, auto_tip_cap: 20 }, 600, 3)).toBe(6.66);
    expect(autoTipDollarsEach({ ...on, auto_tip_mode: "percent", auto_tip_value: 10 }, 300, 1)).toBe(30);
  });
  it("the poster's tip prompt reads a crew the same way", () => {
    const job = { budget: 100, completed_at: null };
    expect(posterTipState([], { ...on, auto_tip_mode: "percent", auto_tip_value: 1 }, job, Date.now(), 4)).toBe("ask");
    expect(posterTipState([], { ...on, auto_tip_mode: "percent", auto_tip_value: 1 }, job, Date.now(), 1)).toBe("auto");
  });
});
