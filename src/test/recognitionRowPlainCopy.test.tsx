/**
 * Polish 12-02 #198: tapping a badge on a Helpr's profile (/user/:id) opened a popover that began with internal
 * jargon and an em dash: "Verification ladder — ..." and "Career milestone — ...". The popover is now the plain
 * sentence: a capital first letter, one closing period, no prefix.
 *
 * @mutate src/pages/user/RecognitionRow.tsx |     description: meta.description, |     description: `Verification ladder — ${meta.description}`,
 * @mutate src/pages/user/RecognitionRow.tsx |     description: `${milestone.description}.`, |     description: `Career milestone — ${milestone.description}.`,
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RecognitionRow } from "@/pages/user/RecognitionRow";
import { TIER_META } from "@/components/profile/HelperTierBadge";

afterEach(cleanup);

// Tier 2 ("Trusted"): ID verified + payouts, 6 jobs at 4.9 from 4 reviews. Its highest career milestone is
// "Rising star" (careerLadder.ts: 5 jobs, read 2026-12-02), the one milestone chip the row draws.
function renderRow() {
  return render(
    <RecognitionRow
      milestoneStats={{ completedJobs: 6, avgRating: 4.9, reviewCount: 4, repeatHirePercent: 0, credentialTier: 0 }}
      idVerified
      ladderProfile={{ idv_status: "verified", stripe_account_id: "acct_test" }}
      ladderStats={{ completedJobs: 6, avgRating: 4.9, reviewCount: 4 }}
      credentials={{}}
      backgroundChecked={false}
    />,
  );
}

const popoverText = () => (document.querySelector("[data-radix-popper-content-wrapper]")?.textContent ?? "").trim();

describe("#198 the badge popovers on /user/:id are plain sentences", () => {
  it("the ladder rung's popover is its description, without 'Verification ladder —'", () => {
    renderRow();
    const chip = screen.getAllByRole("button").find((b) => /^Trusted\b/.test((b.getAttribute("aria-label") ?? b.textContent ?? "").trim()));
    expect(chip).toBeTruthy();
    fireEvent.click(chip!);
    const text = popoverText();
    expect(text).toContain(TIER_META[2].description);
    expect(text).not.toMatch(/Verification ladder|Career milestone|—/);
    expect(TIER_META[2].description).toMatch(/^[A-Z]/);
  });

  // The Top Rated wording quoted below is HelperTierBadge.tsx's as read on 2026-12-02.
  // @mutate src/components/profile/HelperTierBadge.tsx |     description: "25+ jobs delivered at a 4.8+ average.", |     description: "Top rung — 25+ jobs delivered at a 4.8+ average.",
  it("no rung's description carries a jargon lead-in or an em dash (Top Rated said 'Top rung —')", () => {
    for (const meta of Object.values(TIER_META)) {
      expect(meta.description).not.toMatch(/—|\brung\b|ladder/i);
      expect(meta.description).toMatch(/[^.]\.$/);
    }
  });

  it("a milestone's popover is its description with one closing period, without 'Career milestone —'", () => {
    renderRow();
    const chip = screen.getAllByRole("button").find((b) => /^Rising star\b/i.test(b.getAttribute("aria-label") ?? b.textContent ?? ""));
    expect(chip).toBeTruthy();
    fireEvent.click(chip!);
    const text = popoverText();
    expect(text).toContain("5 jobs completed.");
    expect(text).not.toContain("..");
    expect(text).not.toMatch(/Verification ladder|Career milestone|—/);
  });
});
