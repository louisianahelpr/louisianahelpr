/**
 * JOB-299 (Jobs deep audit 12-03): a dollar amount on the release button read as a new charge. Both release sheets
 * now say the money was paid at booking, that releasing charges nothing new, and the day the pay goes out.
 *
 * @mutate src/components/jobs/PosterFinishSheet.tsx | This doesn't charge your card again: it releases | This releases
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PosterFinishSheet } from "@/components/jobs/PosterFinishSheet";
import { payoutDayLabel, standardPayoutAtIso } from "../../supabase/functions/_shared/escrowTiming";

describe("JOB-299: Mark done and release says nothing new is charged", () => {
  it("names the booking, the no-new-charge rule and the payout day", () => {
    render(
      <PosterFinishSheet open onOpenChange={() => {}} jobTitle="Mow the yard" helperFirst="Lexi" jobPrice={40}
        onContinueDay={false} missedOffered={false} busy={false} onConfirm={() => {}} />,
    );
    const note = document.querySelector("[data-poster-finish-amount]")?.textContent ?? "";
    expect(note).toContain('You already paid the $40 job price for "Mow the yard" when you booked.');
    expect(note).toContain("This doesn't charge your card again");
    expect(note).toContain(`to Lexi, whose pay goes out ${payoutDayLabel(standardPayoutAtIso(null))}.`);
    expect(screen.queryByText(/days after the job is approved/)).toBeNull();
  });
});
