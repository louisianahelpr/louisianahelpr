/**
 * FTU-1543 (first-time user audit 12-3): /safety already says who is ID checked and when (all three moments), to pay
 * only in the app, 911 first and where to report; it now also names the Helpr Guarantee, with GUARANTEE_RULES' hours,
 * in English and Spanish.
 * @mutate src/pages/info/Safety.tsx | { hours: GUARANTEE_RULES.claimWindowHours } | { hours: 1 }
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/useIdCheckOnForViewer", () => ({ useIdCheckOnForViewer: () => true }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import Safety from "@/pages/info/Safety";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { GUARANTEE_RULES } from "@/lib/guarantee/rules";

describe("FTU-1543: /safety names the Helpr Guarantee", () => {
  it("draws the Guarantee row with the rule's hours", () => {
    const { container } = render(<MemoryRouter><Safety /></MemoryRouter>);
    const row = container.querySelector("[data-safety-guarantee]");
    expect(row?.textContent).toBe(`A one-Helpr job is covered by the Helpr Guarantee for ${GUARANTEE_RULES.claimWindowHours} hours after it's done.`);
  });

  it("has a Spanish twin, and the ID line names hiring, the first hire and deliveries", () => {
    expect((esPublic as Record<string, string>)["safety.guarantee"]).toContain("Garantía Helpr");
    expect((esPublic as Record<string, string>)["safety.guarantee"]).toContain("{hours}");
    const id = (enPublic as Record<string, string>)["safety.idChecked"];
    expect(id).toMatch(/first offer/);
    expect(id).toMatch(/first hired/);
    expect(id).toMatch(/first delivery/);
  });
});
