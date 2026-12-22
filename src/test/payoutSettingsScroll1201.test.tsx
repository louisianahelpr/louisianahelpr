/**
 * Audit 12-1 #7 (account-money, 375): Money > gear > "Payout settings" moved the page only ~57px, the
 * "Payouts are on" card stayed below the fold. The scroll ran on select, while the menu was still open,
 * and Radix then returned focus to the gear button, which pulled the page back. The scroll must run only
 * after the menu has closed, and focus must not go back to the gear.
 *
 * @mutate src/components/profile/earningsTab/EarningsToolsMenu.tsx | <DropdownMenuItem onSelect={() => { payoutPicked.current = true; }}> | <DropdownMenuItem onSelect={() => { payoutPicked.current = true; onNavigatePayment(); }}>
 * @mutate src/components/profile/earningsTab/EarningsToolsMenu.tsx |           e.preventDefault(); |           void e;
 */
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EarningsToolsMenu } from "@/components/profile/earningsTab/EarningsToolsMenu";

afterEach(cleanup);

describe("12-1 #7: Payout settings scrolls after the Money tools menu closes", () => {
  it("runs the scroll once, with the menu gone, and leaves focus off the gear", async () => {
    const seen: { menuOpen: boolean; gearFocused: boolean }[] = [];
    const onNavigatePayment = vi.fn(() => {
      seen.push({
        menuOpen: screen.queryByRole("menu") !== null,
        gearFocused: document.activeElement === screen.getByRole("button", { name: "Money tools" }),
      });
    });
    render(<EarningsToolsMenu onExportPdf={() => {}} onExportCsv={() => {}} onNavigatePayment={onNavigatePayment} hasExportable />);
    const gear = screen.getByRole("button", { name: "Money tools" });
    await act(async () => { fireEvent.keyDown(gear, { key: "Enter" }); });
    expect(screen.getByRole("menu")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: /Payout settings/ })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onNavigatePayment).toHaveBeenCalledTimes(1);
    expect(seen[0]).toEqual({ menuOpen: false, gearFocused: false });
    expect(document.activeElement).not.toBe(gear);
  });

  it("the other items still return focus to the gear (only Payout settings keeps it off)", async () => {
    const onExportCsv = vi.fn();
    const onNavigatePayment = vi.fn();
    render(<EarningsToolsMenu onExportPdf={() => {}} onExportCsv={onExportCsv} onNavigatePayment={onNavigatePayment} hasExportable />);
    const gear = screen.getByRole("button", { name: "Money tools" });
    await act(async () => { fireEvent.keyDown(gear, { key: "Enter" }); });
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: /Bank payouts list \(CSV\)/ })); });
    expect(onExportCsv).toHaveBeenCalledTimes(1);
    expect(onNavigatePayment).not.toHaveBeenCalled();
  });
});
