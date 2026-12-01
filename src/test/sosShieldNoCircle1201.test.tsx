/**
 * Audit 12-1 #33 (jobs-poster, Medium): the chat header's SOS shield wore a 1.5px red ring on a card disc, a circle on a
 * header icon (owner rule: no circles on header icons; headerIconsNoCircle.test.ts only reads the Browse toolbar). The
 * mounted shield has no border, no resting background and no ring class at rest; a hover tint and the focus ring only.
 *
 * @mutate src/components/SosShareButton.tsx | ring-offset-background"\n        style={{ color: SOS_TINT.color }} | ring-offset-background"\n        style={{ border: "1.5px solid hsl(var(--destructive))", background: "hsl(var(--card))", color: SOS_TINT.color }}
 */
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SafetyShieldButton } from "@/components/SosShareButton";

const live = { id: "j1", helper_arrived_at: "2026-10-20T15:00:00Z", helper_completed_at: null, poster_completed_at: null };

describe("audit 12-1 #33: the chat header's SOS shield is a plain icon", () => {
  it("no border, no resting fill, no ring at rest", () => {
    render(<MemoryRouter><SafetyShieldButton job={live} /></MemoryRouter>);
    const shield = document.querySelector<HTMLElement>("[data-sos-shield]");
    expect(shield).not.toBeNull();
    expect(shield!.style.border).toBe("");
    expect(shield!.style.borderWidth).toBe("");
    expect(shield!.style.background).toBe("");
    expect(shield!.style.backgroundColor).toBe("");
    const resting = shield!.className.split(/\s+/).filter((c) => !/^(hover|focus-visible|active):/.test(c));
    expect(resting.filter((c) => /^(bg-|ring-(?!offset)|border)/.test(c))).toEqual([]);
    expect(shield!.style.color).not.toBe("");
  });
});
