/**
 * FTU-0055 (audit 12-16 lane ftu-01): a visitor who picked Spanish never sees the English hero first. The HTML shell
 * (English) is skipped for them, and React's hero holds its words hidden (space kept) until the Spanish arrives.
 *
 * @mutate src/components/landing/useHeroWords.ts |   return waiting && words === null; |   return false;
 * @mutate index.html |           if (localStorage.getItem("helpr_lang") === "es") return;\n |
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { es } from "@/lib/i18n/es";
import HeroSection from "@/components/landing/HeroSection";

vi.mock("@/components/landing/LandingProof", () => ({ LandingProof: () => null }));

afterEach(() => {
  cleanup();
  localStorage.removeItem("helpr_lang");
});

describe("FTU-0055 Spanish hero, no English flash", () => {
  it("Spanish: the hero starts hidden (no English shown), then shows the Spanish words", async () => {
    localStorage.setItem("helpr_lang", "es");
    render(<MemoryRouter><HeroSection /></MemoryRouter>);
    const h1 = screen.getByRole("heading", { level: 1, hidden: true });
    expect(h1.style.visibility).toBe("hidden");
    if (h1.textContent === "Louisiana’s local partner.") expect(h1.style.visibility).toBe("hidden");
    await waitFor(() => expect(h1.textContent).toBe(`${es["hero.titleLead"]} ${es["hero.titleAccent"]}`));
    expect(h1.style.visibility).toBe("");
    expect(screen.getByTestId("landing-search").style.visibility).toBe("");
  });

  it("English: never hidden", () => {
    localStorage.setItem("helpr_lang", "en");
    render(<MemoryRouter><HeroSection /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1 }).style.visibility).toBe("");
  });

  it("the HTML landing shell is skipped for a saved Spanish choice", () => {
    const html = readFileSync("index.html", "utf8");
    const at = html.indexOf('document.documentElement.setAttribute("data-lh-landing-shell", "")');
    const script = html.slice(html.lastIndexOf("<script>", at), at);
    expect(script).toMatch(/if \(localStorage\.getItem\("helpr_lang"\) === "es"\) return;/);
  });
});
