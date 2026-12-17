// @mutate src/components/HelperAvailability.tsx | ].filter((preset) => changesWeek(preset.apply)).map((preset) => ( | ].map((preset) => (
// @mutate src/components/HelperAvailability.tsx | label: wordInLang("jh.a.presetWeekendsOff", "Turn weekends off") | label: "Weekends off"
/**
 * Q34: A "QUICK SET" PRESET THAT WOULD CHANGE NOTHING IS DISABLED.
 *
 * The press sweep (run 35837735324, customer AND helper) flagged "Copy Mon to
 * all" as a press with no observable change. Measured from source: with no
 * saved rows the week defaults to every day 09:00-17:00, so copying Monday
 * is a no-op, and a live button that does nothing reads as broken. Each
 * preset is now disabled exactly when applying it leaves the week unchanged,
 * and enabled again the moment it would do something.
 *
 * V-340 (audit 12-16): such a preset is now HIDDEN, not disabled (a faded pill with no reason looked broken).
 *
 * Audit 11-10 W2 F264a: the presets read as states ("Weekdays 9–5", "Weekends off") while the rows under them
 * could say the opposite. They are now actions: "Set weekdays 9–5", "Turn weekends off", "Copy Mon to all".
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.is = () => chain;
  chain.order = () => Promise.resolve({ data: [], error: null });
  return { supabase: { from: () => chain } };
});
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { HelperAvailability } from "./HelperAvailability";

const preset = (name: string) => screen.getByRole("button", { name });
/** Shown: the preset is on screen. Hidden: it is not drawn (V-340). */
const shown = (name: string) => screen.queryByRole("button", { name }) !== null;

describe("HelperAvailability quick-set presets", () => {
  it("hides a preset exactly when it would change nothing", async () => {
    render(<HelperAvailability userId="u-1" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Copy Mon to all" })).toBeTruthy());

    // Default week (fix queue 1203 V-337): weekdays 09:00-17:00, weekends off. Weekdays 9-5 and Weekends off
    // change nothing; copying Monday turns the weekend on.
    expect(shown("Set weekdays 9–5")).toBe(false);
    expect(shown("Turn weekends off")).toBe(false);
    expect(shown("Copy Mon to all")).toBe(true);

    // Every day 09:00-17:00. Copying Monday changes nothing.
    fireEvent.click(preset("Copy Mon to all"));
    expect(shown("Copy Mon to all")).toBe(false);
    expect(shown("Set weekdays 9–5")).toBe(true);
    expect(shown("Turn weekends off")).toBe(true);

    // Weekdays 9-5 turns the weekend off: now it (and Weekends off) are
    // no-ops, and copying Monday to Sunday/Saturday would change them.
    fireEvent.click(preset("Set weekdays 9–5"));
    expect(shown("Set weekdays 9–5")).toBe(false);
    expect(shown("Turn weekends off")).toBe(false);
    expect(shown("Copy Mon to all")).toBe(true);

    fireEvent.click(preset("Copy Mon to all"));
    expect(shown("Copy Mon to all")).toBe(false);
    expect(shown("Turn weekends off")).toBe(true);
  });
});
