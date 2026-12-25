// @mutate src/components/sponsor/ClaimSection.tsx | <a href="/privacy" target="_blank" | <a href="/terms" target="_blank"
// FTU-1119: the /sponsor form says what the contact details are for, under the button, with the Privacy Policy linked.
import { freezeSponsorSeason } from "@/test/helpers/sponsorSeason";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { sponsorPage as C } from "@/content/sponsorPage";
import { ClaimSection } from "@/components/sponsor/ClaimSection";
import type { SponsorPublicState } from "@/lib/sponsor/types";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const ST: SponsorPublicState = { on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false };

freezeSponsorSeason();

describe("FTU-1119: privacy line by the sponsor sign-up button", () => {
  it("shows the use line and a /privacy link right after the submit button", () => {
    render(<ClaimSection state={ST} greetingBrand={null} refCode={null} onSubmit={async () => ({ ok: false, kind: "error" })} />);
    const line = screen.getByTestId("sponsor-privacy-line");
    expect(line.textContent).toContain(C.claim.form.privacyLine);
    const link = screen.getByRole("link", { name: C.claim.form.privacyLink });
    expect(link.getAttribute("href")).toBe("/privacy");
    const submit = screen.getByRole("button", { name: C.claim.form.submit });
    expect(submit.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
