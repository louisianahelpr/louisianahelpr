/**
 * Audit 11-30 Medium #17 (landing hero search, 375/390): the pill is 62px tall but the input was 24px, so a tap on the
 * pill's padding or its icon did not focus the field. The field is now the input's <label> (a tap anywhere in it
 * focuses the input) and the input fills the field's height. No visual change to the locked hero.
 *
 * @mutate src/components/landing/HeroSection.tsx | <label htmlFor={inputId} className="landing-search-field | <div data-for={inputId} className="landing-search-field
 * @mutate src/components/landing/HeroSection.tsx | w-full min-w-0 h-full self-stretch bg-transparent | w-full min-w-0 bg-transparent
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HeroSection from "@/components/landing/HeroSection";

vi.mock("@/components/landing/LandingProof", () => ({ LandingProof: () => null }));

describe("landing hero search tap target (audit 11-30 Medium #17)", () => {
  it("the whole field is the input's label, and the input fills its height", () => {
    const { container } = render(<MemoryRouter><HeroSection /></MemoryRouter>);
    const input = container.querySelector("[data-testid='landing-search'] input[type='search']") as HTMLInputElement;
    expect(input).not.toBeNull();
    const field = container.querySelector(".landing-search-field") as HTMLElement;
    expect(field.tagName).toBe("LABEL");
    expect(field.getAttribute("for")).toBe(input.id);
    expect(field.contains(input)).toBe(true);
    // The field is the pill's 48px row; the input stretches to it.
    expect(field.className).toMatch(/\bh-12\b/);
    expect(input.className).toContain("h-full");
    // The search still has its accessible name.
    expect(input.labels?.[0]?.textContent?.trim().length ?? 0).toBeGreaterThan(3);
  });
});
