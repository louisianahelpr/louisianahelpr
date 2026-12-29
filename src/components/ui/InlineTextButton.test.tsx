/**
 * One height per button. The sign-up "referral code" row asked for 44px and drew 44px, but still carried the shared
 * `min-h-0`, so the accessibility sweep failed it as a size that never applied (a11y-webkit-prod 52373906447, #2375).
 *
 * @mutate src/components/ui/InlineTextButton.tsx | ? BASE.replace("min-h-0 ", "") : BASE | ? BASE : BASE
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { InlineTextButton } from "./InlineTextButton";

const classesOf = (className?: string) => {
  const { unmount } = render(<InlineTextButton className={className}>Go</InlineTextButton>);
  const out = screen.getByRole("button").className.split(/\s+/);
  unmount();
  return out;
};

describe("InlineTextButton asks for one height", () => {
  it("a caller's own height replaces the default", () => {
    expect(classesOf("flex min-h-11 underline").filter((c) => c.includes("min-h-"))).toEqual(["min-h-11"]);
    expect(classesOf("min-h-[44px]").filter((c) => c.includes("min-h-"))).toEqual(["min-h-[44px]"]);
  });
  it("inside a sentence it stays text-sized", () => {
    expect(classesOf("font-semibold")).toEqual(["link-standard", "min-h-0", "min-w-0", "p-0", "align-baseline", "font-semibold"]);
    expect(classesOf()).toContain("min-h-0");
  });
});
