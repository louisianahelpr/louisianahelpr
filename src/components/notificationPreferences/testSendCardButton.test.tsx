/**
 * JOB-556 (audit 1216): "Send a test" was a hand-made 22px button with 10px text, under the 44px tap floor and outside
 * the shared Button (Q2709). It is the shared outline Button at 44px now, with a spinner and "Sending…" while it sends.
 * @mutate src/components/notificationPreferences/TestSendCard.tsx | disabled={!loaded \|\| sendingTest} | disabled={!loaded}
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TestSendCard } from "./TestSendCard";

describe("Send a test uses the shared Button (JOB-556)", () => {
  it("44px outline Button that sends; spinner and Sending… while busy", () => {
    const send = vi.fn();
    const { rerender } = render(<TestSendCard loaded sendingTest={false} sendTestPush={send} pushTokenCount={1} />);
    const btn = screen.getByRole("button", { name: "Send test notification" });
    expect(btn.className).toMatch(/(^| )h-11( |$)/);
    expect(btn.className).not.toMatch(/text-ds-10|px-2 py-1/);
    fireEvent.click(btn);
    expect(send).toHaveBeenCalledTimes(1);
    rerender(<TestSendCard loaded sendingTest sendTestPush={send} pushTokenCount={1} />);
    const busy = screen.getByRole("button", { name: "Send test notification" });
    expect(busy.textContent).toContain("Sending…");
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    expect(busy.querySelector(".animate-spin")).not.toBeNull();
  });
});
