/**
 * FTU-0034 (audit 12-16): the landing's "I want to work" side says a new Helpr verifies a photo ID at the first hire,
 * and only while the viewer's ID check is on.
 *
 * @mutate src/components/landing/HowWorkIdLine.tsx |   if (!on) return null; |   void on;
 * @mutate src/components/landing/HowItWorksSection.tsx | {side === "work" && i === 1 ? | {side === "hire" && i === 5 ?
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import HowItWorksSection from "@/components/landing/HowItWorksSection";
import HowWorkIdLine from "@/components/landing/HowWorkIdLine";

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
