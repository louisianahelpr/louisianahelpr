/**
 * FTU-0034 (audit 12-16): the landing's "I want to work" side says a new Helpr verifies a photo ID at the first hire,
 * and only while the viewer's ID check is on. The "I need help" side says the poster's own, at the first offer.
 *
 * @mutate src/components/landing/HowWorkIdLine.tsx |   if (!on) return null; |   void on;
 * @mutate src/components/landing/HowItWorksSection.tsx | {side === "work" && i === 1 ? | {side === "hire" && i === 5 ?
 * @mutate src/components/landing/HowHireIdLine.tsx |   if (!on) return null; |   void on;
 * @mutate src/components/landing/HowItWorksSection.tsx | {side === "hire" && i === 1 ? | {side === "hire" && i === 5 ?
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import HowItWorksSection from "@/components/landing/HowItWorksSection";
import HowWorkIdLine from "@/components/landing/HowWorkIdLine";
import HowHireIdLine from "@/components/landing/HowHireIdLine";

const idCheck = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/useIdCheckOnForViewer", () => ({ useIdCheckOnForViewer: () => idCheck.on }));
afterEach(() => {
  cleanup();
  idCheck.on = true;
});

describe("FTU-0034: the work side says when the ID check happens", () => {
  it("shows the sentence on the work side's step 2 only", async () => {
    render(<MemoryRouter><HowItWorksSection /></MemoryRouter>);
    expect(document.querySelector("[data-how-id-line]")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "I want to work" }));
    await waitFor(() => expect(document.querySelector("[data-how-id-line]")).toBeTruthy());
    const card = document.querySelector("[data-how-id-line]")!.closest("[data-how-step]")!;
    expect(card.textContent).toContain("Get picked");
    expect(card.textContent).toContain(enLanding["landing.how.work2Id"]);
    expect(esLanding["landing.how.work2Id"]).toMatch(/identificación/);
  });

  it("says nothing about ID while the check is off", () => {
    idCheck.on = false;
    const { container } = render(<HowWorkIdLine />);
    expect(container.textContent).toBe("");
  });
});

describe("FTU-0034: the hire side says when the poster's own ID check happens", () => {
  it("shows the sentence on the hire side's step 2 only", async () => {
    render(<MemoryRouter><HowItWorksSection /></MemoryRouter>);
    await waitFor(() => expect(document.querySelector("[data-how-hire-id-line]")).toBeTruthy());
    const card = document.querySelector("[data-how-hire-id-line]")!.closest("[data-how-step]")!;
    expect(card.textContent).toContain("Pick your Helpr");
    expect(card.textContent).toContain(enLanding["landing.how.hire2Id"]);
    expect(esLanding["landing.how.hire2Id"]).toMatch(/identificación/);
    fireEvent.click(screen.getByRole("tab", { name: "I want to work" }));
    await waitFor(() => expect(document.querySelector("[data-how-id-line]")).toBeTruthy());
    expect(document.querySelector("[data-how-hire-id-line]")).toBeNull();
  });

  it("says nothing about ID while the check is off", () => {
    idCheck.on = false;
    const { container } = render(<HowHireIdLine />);
    expect(container.textContent).toBe("");
  });
});
