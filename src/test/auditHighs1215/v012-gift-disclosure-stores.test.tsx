/**
 * First-time user audit 12-03, visual Highs (lane visual-a, 12-15).
 *
 * V-012: the gift guides' affiliate line named only Amazon while the guides link Walmart, Target and other stores. The
 * line now says any linked store can pay us, before Amazon's word-for-word statement. Its place (bottom, small) is the
 * owner's 11-18 / 11-22 choice and is unchanged.
 *
 * @mutate src/pages/info/giftGuides/GuidesDisclosure.tsx | <span data-gift-stores-statement="">{G.storesStatement}</span> | <span data-gift-stores-statement=""></span>
 */
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { useRef } from "react";
import { giftGuides as G } from "@/content/giftGuides";
import { GuidesDisclosure } from "@/pages/info/giftGuides/GuidesDisclosure";

function Page() {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref}>
      <a href="https://www.walmart.com/ip/1" rel="sponsored" data-gift-out="">Shop</a>
      <GuidesDisclosure scope={ref} />
    </div>
  );
}

describe("V-012: the gift guides' affiliate line names more than Amazon", () => {
  it("says the other linked stores can pay us, then Amazon's own statement", async () => {
    const { container, findByText } = render(<Page />);
    await findByText(G.amazonStatement);
    const line = container.querySelector("[data-gift-disclosure]")?.textContent ?? "";
    for (const store of ["Walmart", "Target", "Amazon"]) expect(line).toContain(store);
    expect(line).toMatch(/commission/);
    expect(line).toMatch(/no extra cost to you/);
    expect(line.endsWith(G.amazonStatement)).toBe(true);
    expect(line).toBe(G.disclosure);
  });
});
