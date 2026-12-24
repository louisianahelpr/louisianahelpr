/**
 * JOB-283: the continue-day sheet's Send was grey with no reason; "Later today" kept the 9:00 AM default the server
 * refuses after 9 AM; and the day strip and the 10 PM cutoff used the phone's zone, not Louisiana's.
 *
 * @mutate src/components/jobs/ContinueDaySheet.tsx | new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }) | new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hour: "numeric", hourCycle: "h23" })
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/components/TimePickerWheel", () => ({
  TimePickerWheel: ({ value }: { value: string }) => <output data-testid="wheel">{value}</output>,
}));
vi.mock("@/lib/continueDay", async (orig) => ({ ...(await orig<typeof import("@/lib/continueDay")>()), proposeContinueDay: vi.fn() }));

const { ContinueDaySheet } = await import("@/components/jobs/ContinueDaySheet");

const draw = (today: Date) =>
  render(<ContinueDaySheet open onOpenChange={() => {}} jobId="j" side="poster" otherFirst="Lexi" onSaved={() => {}} today={today} />);

describe("JOB-283", () => {
  it("says 'Pick a day first.' until a day is picked", () => {
    draw(new Date("2026-12-16T16:20:00Z")); // 10:20 AM in Louisiana
    expect(screen.getByText("Pick a day first.")).toBeTruthy();
    expect(screen.getByTestId("wheel").textContent).toBe("09:00");
    fireEvent.click(screen.getByText("Later today"));
    expect(screen.queryByText("Pick a day first.")).toBeNull();
  });

  it("'Later today' moves the start to the next full hour plus one, in Louisiana time", () => {
    draw(new Date("2026-12-16T16:20:00Z")); // 10:20 AM CST -> 12:00 PM
    fireEvent.click(screen.getByText("Later today"));
    expect(screen.getByTestId("wheel").textContent).toBe("12:00");
  });

  it("the strip's first day is Louisiana's today, whatever the phone's zone", () => {
    // 11:30 PM UTC on the 16th is 5:30 PM on the 16th in Louisiana: today is still offered as "Later today".
    const first = draw(new Date("2026-12-16T23:30:00Z"));
    expect(screen.getByText("Later today")).toBeTruthy();
    first.unmount();
    // 4:30 AM UTC on the 17th is 10:30 PM on the 16th in Louisiana: past the 10 PM cutoff, no "Later today", and the
    // strip starts on the 17th (Louisiana's tomorrow), not the 18th.
    draw(new Date("2026-12-17T04:30:00Z"));
    expect(screen.queryByText("Later today")).toBeNull();
    const pills = screen.getAllByRole("radio");
    expect(pills.length).toBe(29);
    expect(pills[0].textContent).toMatch(/\b17\b/);
  });
});
