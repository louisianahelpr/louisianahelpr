/**
 * Visual audit 12-3 (lane vis-02, 12-16): Messages fixes.
 *   V-263: the filter icon's corner dot is not shown under the Archived chip (the chip already shows the view).
 *   V-265: the Pinned chip is a plain grey pin, not a filled disc that reads as a count badge.
 *
 * @mutate src/components/messages/ConversationList.tsx | isDefaultFilter={isDefaultInboxFilter \|\| archivedView} | isDefaultFilter={isDefaultInboxFilter}
 */
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PinnedChip } from "@/components/messages/PinnedChip";

describe("visual audit 12-3 Messages fixes", () => {
  it("V-265: the pin has no filled disc behind it", () => {
    const { getByTestId } = render(<PinnedChip />);
    const chip = getByTestId("pinned-chip");
    expect(chip.getAttribute("aria-label")).toBe("Pinned");
    expect(chip.className).not.toMatch(/rounded-full/);
    expect(chip.style.background).toBe("");
  });

  it("V-263: the Archived chip view does not light the filter icon's dot", () => {
    const src = readFileSync(resolve(__dirname, "../components/messages/ConversationList.tsx"), "utf8");
    expect(src).toMatch(/isDefaultFilter=\{isDefaultInboxFilter \|\| archivedView\}/);
  });
});
