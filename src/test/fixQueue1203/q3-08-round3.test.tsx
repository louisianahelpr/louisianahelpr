/**
 * Fix queue 12-03, packet Q3-08, third round (12-09): the Holiday Deals code chip.
 * One test per finding, named by its id.
 *
 * @mutate src/pages/info/giftGuides/GiftGuideDealCards.tsx | <span className="gg-code-act" aria-hidden="true"><Copy />{CARD_WORDS.copy}</span> | <Copy aria-hidden="true" />
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { CARD_CSS, CodeChip } from "@/pages/info/giftGuides/GiftGuideDealCards";

afterEach(cleanup);

describe("Q3-08 round 3", () => {
  it("V-531: a code chip says Copy in words (not just an icon), and Copied once tapped", async () => {
    Object.assign(navigator, { clipboard: { writeText: () => Promise.resolve() } });
    const { container } = render(<CodeChip code="LEXI20" />);
    const chip = container.querySelector<HTMLButtonElement>("[data-gift-code-copy]")!;
    const word = chip.querySelector(".gg-code-act");
    expect(word?.textContent).toBe("Copy");
    expect(word?.classList.contains("sr-only")).toBe(false);
    expect(chip.querySelector("code")?.textContent).toBe("LEXI20");
    // The word is styled like the page's other small olive actions, not hidden.
    expect(CARD_CSS).toContain(".gg-code-act{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:700;color:var(--gg-olive)}");
    await act(async () => { fireEvent.click(chip); });
    await waitFor(() => expect(container.querySelector("[data-gift-code-copied]")?.textContent).toBe("Copied"));
    // After the tap the chip shows only the check, so "Copied" is never said twice beside a stale "Copy".
    expect(chip.querySelector(".gg-code-act")).toBeNull();
  });
});
