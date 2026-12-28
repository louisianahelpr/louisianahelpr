import { beforeEach, describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MinSupportedBuildCard } from "./MinSupportedBuildCard";

/**
 * Audit NL-05 (2026-11-23): the App Store's 1.0.4 (build 8502) was built while
 * the listing 404'd, so its "Update Helpr to continue" screen tells App Store
 * users to open TestFlight and has no store button. Raising the minimum build
 * above 8502 would strand them. The card says so next to the control (it used
 * to warn about a 404 that stopped being true on 2026-11-19).
 */
// @mutate src/components/admin/settings/MinSupportedBuildCard.tsx |             Do not set this above 8502 while people still use 1.0.4 (build 8502). |             Before setting this above 0, confirm the App Store listing loads.

describe("MinSupportedBuildCard warns about the TestFlight copy in build 8502", () => {
  it("names the build and says App Store users would be stuck", () => {
    render(<MinSupportedBuildCard minBuild="7117" setMinBuild={() => {}} saveMinBuild={() => {}} savingMinBuild={false} storeBuild={9301} savedMinBuild={7117} />);
    const warning = screen.getByText(/Do not set this above 8502 while people still use 1\.0\.4/);
    expect(warning.textContent).toMatch(/open TestFlight/);
    expect(warning.textContent).toMatch(/no App Store button/);
    // The stale "the listing returns a 404" caution is gone: the listing is live.
    expect(screen.queryByText(/returns a 404/)).toBeNull();
    expect(screen.getAllByRole("button").length).toBeGreaterThan(0);
  });
});

// ADM-10: 71170, a typo of 7117, was saved on one tap and would have locked every iPhone out.
// @mutate src/components/admin/settings/minBuildProblem.ts |   if (n > storeBuild) return | if (false) return
// @mutate src/components/admin/settings/MinSupportedBuildCard.tsx | (turnsOff ? saveMinBuild() : setAsking(true)) | saveMinBuild()
describe("the minimum build is asked about and never above the App Store's", () => {
  const save = vi.fn();
  const card = (minBuild: string, storeBuild: number | null = 9301) =>
    render(<MinSupportedBuildCard minBuild={minBuild} setMinBuild={() => {}} saveMinBuild={save} savingMinBuild={false} storeBuild={storeBuild} savedMinBuild={7117} />);
  const button = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
  beforeEach(() => save.mockReset());

  it.each(["71170", "9302", "", "-1", "7117.5", "1e4", "abc"])("refuses %s and says why", (typed) => {
    card(typed);
    expect(button().disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/newest build in the App Store is 9301|Enter a whole number/);
  });

  it("asks before it blocks anyone, naming the build, and saves only after a yes", () => {
    card("8000");
    fireEvent.click(button());
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Block iPhones older than build 8000?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Block Older Apps" }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("0 lets everyone back in without a question, even when the App Store's build is not known", () => {
    card("0", null);
    fireEvent.click(button());
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("can't go up while the App Store's build is not known", () => {
    card("7200", null);
    expect(button().disabled).toBe(true);
  });
});
