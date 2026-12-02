/**
 * Walk 3 12-1, JP3-4 (~/.lh-shots/walk3-1201/jobs-poster): on Post a job's Review, the Helpr Guarantee box's
 * "How it works" link opened /legal in the same tab, so Back came up on step 1 with "Pick up your draft", and the
 * link was 19px tall. It now opens in a new tab (as the sign-up Terms links do) and has the 44px tap height.
 *
 * @mutate src/components/guarantee/GuaranteePromise.tsx | target="_blank" rel="noopener noreferrer" className="link-standard tap-44 inline-block font-semibold" | className="link-standard tap-44 inline-block font-semibold"
 * @mutate src/components/guarantee/GuaranteePromise.tsx | className="link-standard tap-44 inline-block font-semibold" | className="link-standard inline-block font-semibold"
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GuaranteePromise } from "@/components/guarantee/GuaranteePromise";
import { GUARANTEE_TERMS_HREF } from "@/lib/guarantee/promiseCopy";

describe("JP3-4: the Helpr Guarantee's How it works link keeps the page it is on", () => {
  it("opens the terms in a new tab and has a 44px tap height", () => {
    render(<GuaranteePromise />);
    const link = screen.getByRole("link", { name: "How it works" });
    expect(link.getAttribute("href")).toBe(GUARANTEE_TERMS_HREF);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.className).toMatch(/\btap-44\b/);
  });
});
