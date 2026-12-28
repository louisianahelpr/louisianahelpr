/**
 * FTU-1719 (audit 12-16, /post-job Review at 375): the Notes row was a right-aligned value clamped to two lines
 * ("Helpr should bring their own rake. Bags may need to be" cut) with no way to read the rest. It now sits under its
 * label like Details and shows every word.
 *
 * @mutate src/components/postjob/CheckoutGlanceCard.tsx | whitespace-pre-line" style={{ wordBreak: "break-word" }}>\n              {specialRequirements} | line-clamp-2" style={{ wordBreak: "break-word" }}>\n              {specialRequirements}
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CheckoutGlanceCard } from "@/components/postjob/CheckoutGlanceCard";

const NOTES = "Helpr should bring their own rake. Bags may need to be carried to the curb, and the side gate sticks.";

describe("FTU-1719: Review shows the whole Notes row", () => {
  it("Notes is never clamped and reads left-aligned under its label", () => {
    const { container } = render(
      <CheckoutGlanceCard
        title="Rake the front yard" categoryLabel="Yard work" description="Leaves" streetAddress="1 Main St" city="Lafayette"
        addrState="LA" zipCode="70501" dateNeeded="" dateWindowEnd={null} startTime="" isFlexibleSchedule={false} estimatedHours=""
        isRecurring={false} whenDate="" recurrenceDays={[]} visitCount={0} seriesEndDate="" imagePreviews={[]} specialRequirements={NOTES}
      />,
    );
    const row = container.querySelector("[data-glance-notes]");
    expect(row).not.toBeNull();
    const value = Array.from(row!.querySelectorAll("p")).find((p) => p.textContent === NOTES);
    expect(value).toBeTruthy();
    expect(value!.className).not.toMatch(/line-clamp/);
    expect(value!.className).not.toMatch(/text-right/);
  });
});
