/**
 * F265a, tip half (audit 11-10): Jobs settings > After a job. The "Tip automatically after each job" switch did not
 * say how much it tips (the worked example sat lower down, under the chips). While the tip is on, the switch's own
 * description now leads with the amount: "Tips 15%, rounded to the dollar ($23 on a $150 job)." / "Tips $5 per job.". Off says nothing.
 *
 * @mutate src/pages/profile/AutoTip.tsx | {on ? (savedLine ?? "") : offPreview} | {false ? (savedLine ?? "") : offPreview}
 * @mutate src/pages/profile/AutoTip.tsx | held: savedCapped ? wordInLang("aut.held", ", held to your max") : "" | held: ""
 * @mutate src/pages/profile/AutoTip.tsx | const savedValue = saved.value ?? NaN; | const savedValue = numericValue;
 *
 * FTU-0419 (audit 12-03): the line is built from what is SAVED. A typed Other amount that waits for Save leaves it
 * alone and says "Not saved yet" under the field.
 *
 * Lead, train D review: with a max set below the percent, the figure is the capped one, so the line says so
 * ("Tips 20% ($25 on a $150 job, held to your max).") instead of reading like broken arithmetic.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

let profileRow: Record<string, unknown> = {};
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: profileRow, refresh: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(async () => {}), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

const { default: AutoTip } = await import("@/pages/profile/AutoTip");

async function description(row: Record<string, unknown>) {
  profileRow = { user_id: "u1", auto_tip_cap: null, auto_release_on_complete: false, ...row };
  render(<MemoryRouter><AutoTip onBack={() => {}} /></MemoryRouter>);
  const sw = await screen.findByRole("switch", { name: /Tip automatically/ });
  return document.getElementById(sw.getAttribute("aria-describedby") ?? "")?.textContent?.trim();
}

describe("F265a: the auto-tip switch says how much it tips", () => {
  it("percent: names the percent and what it is on a $150 job", async () => {
    expect(await description({ auto_tip_mode: "percent", auto_tip_value: 15 })).toBe(
      "Tips 15%, rounded to the dollar ($23 on a $150 job). Charged after the job is finished, never before.",
    );
  });

  it("percent held by a max: says the max produced the figure", async () => {
    expect(await description({ auto_tip_mode: "percent", auto_tip_value: 20, auto_tip_cap: 25 })).toBe(
      "Tips 20%, rounded to the dollar ($25 on a $150 job, held to your max). Charged after the job is finished, never before.",
    );
  });

  it("fixed: names the dollar amount per job", async () => {
    expect(await description({ auto_tip_mode: "fixed", auto_tip_value: 5 })).toBe(
      "Tips $5 per job. Charged after the job is finished, never before.",
    );
  });

  // V-334 (audit 12-3): off, it says what turning it on would tip (the default 15%), not nothing.
  it("off: says what turning it on would tip", async () => {
    expect(await description({ auto_tip_mode: "off", auto_tip_value: null })).toBe(
      "Turned on, it tips 15% of the job price ($23 on a $150 job). You can pick another amount. Charged after the job is finished, never before.",
    );
  });

  // JOB-402: resolve_auto_tip rounds a percent tip to whole dollars; the worked example says so.
  it("percent: the worked example says the tip is rounded", async () => {
    await description({ auto_tip_mode: "percent", auto_tip_value: 15 });
    expect(document.body.textContent).toContain("you'd tip $23 (rounded to the nearest dollar)");
  });

  it("FTU-0419: a typed Other amount does not change the line until it is saved, and says Not saved yet", async () => {
    const before = await description({ auto_tip_mode: "percent", auto_tip_value: 15 });
    expect(before).toBe("Tips 15%, rounded to the dollar ($23 on a $150 job). Charged after the job is finished, never before.");
    fireEvent.click(screen.getByRole("radio", { name: "Other" }));
    fireEvent.change(document.getElementById("auto-tip-custom") as HTMLInputElement, { target: { value: "30" } });
    const sw = screen.getByRole("switch", { name: /Tip automatically/ });
    expect(document.getElementById(sw.getAttribute("aria-describedby") ?? "")?.textContent?.trim()).toBe(before);
    expect(document.querySelector("[data-tip-not-saved]")?.textContent).toContain("Not saved yet");
  });
});
