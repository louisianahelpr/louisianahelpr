/**
 * DEC-336: AiPriceLine shows the server's "Items like this sold for ..." line by default (the Helpr list-for-seller panel
 * and the saved-draft panel have no PriceHint under it), and hides it only where the caller draws PriceHint.
 *
 * @mutate src/components/declutter/SellAiDraft.tsx | hideGroundedReason = false | hideGroundedReason = true
 */
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { AiPriceLine } from "@/components/declutter/SellAiDraft";
import type { AiDraft } from "@/lib/declutter/api";

const base: AiDraft = { title: "Oak dresser", description: "Six drawers.", category: "furniture", deliverySize: "large", conditionStars: 4, flagged: false, priceDollars: 40, priceReason: "Items like this sold for $30-$60 nearby." };

describe("AiPriceLine range sentence", () => {
  it("shows it by default", () => {
    const { container } = render(<AiPriceLine draft={base} />);
    expect(container.textContent).toContain("Items like this sold for $30-$60 nearby.");
  });
  it("hides it when the caller draws PriceHint", () => {
    const { container } = render(<AiPriceLine draft={base} hideGroundedReason />);
    expect(container.textContent).not.toContain("Items like this sold for");
    expect(container.querySelector("[data-ai-price]")).not.toBeNull();
  });
  it("keeps a different reason even when hidden", () => {
    const { container } = render(<AiPriceLine draft={{ ...base, priceReason: "Solid wood, light wear." }} hideGroundedReason />);
    expect(container.textContent).toContain("Solid wood, light wear.");
  });
});
