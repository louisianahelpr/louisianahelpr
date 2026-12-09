/**
 * Fix queue 12-03, packet Q3-08, third round (12-09): the Holiday Deals code chip.
 * One test per finding, named by its id. The chip's words are the guides' own translated G.copyCode / G.copiedCode, so a
 * Spanish reader sees Copiar / Copiado (the @mutate hard-codes the English word again, which the Spanish test catches).
 *
 * @mutate src/pages/info/giftGuides/GiftGuideDealCards.tsx | <span className="gg-code-act" aria-hidden="true"><Copy />{G.copyCode}</span> | <span className="gg-code-act" aria-hidden="true"><Copy />{"Copy"}</span>
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { CARD_CSS, CodeChip } from "@/pages/info/giftGuides/GiftGuideDealCards";
import { __setGuideSpanishForTests } from "@/content/giftGuidesLang";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { setCurrentLang } from "@/lib/i18n/currentLang";

afterEach(() => {
  cleanup();
  setCurrentLang("en");
  __setGuideSpanishForTests(null);
});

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

  it("V-531: in Spanish the chip says Copiar, and Copiado once tapped", async () => {
    setCurrentLang("es");
    __setGuideSpanishForTests(giftGuidesEs);
    Object.assign(navigator, { clipboard: { writeText: () => Promise.resolve() } });
    const { container } = render(<CodeChip code="LEXI20" />);
    const chip = container.querySelector<HTMLButtonElement>("[data-gift-code-copy]")!;
    expect(chip.querySelector(".gg-code-act")?.textContent).toBe("Copiar");
    expect(chip.textContent).not.toContain("Copy");
    await act(async () => { fireEvent.click(chip); });
    await waitFor(() => expect(container.querySelector("[data-gift-code-copied]")?.textContent).toBe("Copiado"));
  });
});
