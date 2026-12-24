/**
 * FTUD-299..304 (Declutter first-time-user audit 12-11, admin wording): the small admin words and links a new admin
 * tripped on. 294-298 are checked in the cards' own tests (q5-16, q1-16, DeclutterProblemsCard, q4-55, q1-05.orderLookup).
 *
 * @mutate src/pages/admin/preview/DeclutterPreviewPage.tsx | backTo="/admin?view=declutter" | backTo="/admin?tab=settings"
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { funnelDetailWords } from "@/lib/declutter/funnelDetailWords";
import { DeclutterPreviewCard } from "@/components/admin/settings/DeclutterPreviewCard";

const src = (p: string) => readFileSync(p, "utf8");

describe("FTUD admin polish", () => {
  it("FTUD-299: Held for review explains how to check Stripe in two steps, with a link to Stripe transfers", () => {
    const s = src("src/components/admin/adminPayoutBatches/HeldForReview.tsx");
    expect(s).toContain('data-testid="held-howto"');
    expect(s).toContain('href="https://dashboard.stripe.com/connect/transfers"');
    expect(s).toContain("tap Release to automatic");
    expect(s).toContain("tap Mark settled by hand");
  });

  it("FTUD-300: decline codes read as plain words, and an unknown code still shows", () => {
    expect(funnelDetailWords("do_not_honor")).toBe("The bank said no, no reason given");
    expect(funnelDetailWords("insufficient_funds")).toBe("Not enough money on the card");
    expect(funnelDetailWords("back")).toBe("Left without paying");
    expect(funnelDetailWords("brand_new_code")).toBe("brand new code");
  });

  it("FTUD-301: the preview card says what it is", () => {
    render(<DeclutterPreviewCard />);
    expect(screen.getByText("See what buyers and sellers see (practice data)")).toBeTruthy();
    expect(screen.queryByText("Declutter stage preview")).toBeNull();
  });

  it("FTUD-302: the preview's back arrow goes to Admin > Declutter, not the Dashboard", () => {
    const s = src("src/pages/admin/preview/DeclutterPreviewPage.tsx");
    expect(s).toContain('backTo="/admin?view=declutter"');
    expect(s).not.toContain('backTo="/admin?tab=settings"');
  });

  it("FTUD-303: Declutter cards call the payouts page by its menu name, Payout batches", () => {
    const nav = src("src/components/admin/adminNavGroups.tsx");
    expect(nav).toContain('{ id: "payouts", label: "Payout batches"');
    expect(src("src/components/admin/settings/DeclutterFlaggedSalesCard.tsx")).toContain("see Payout batches.");
    expect(src("src/components/admin/settings/DeclutterFlaggedSalesCard.tsx")).not.toContain("see Payouts.");
    // FTUD-59: the Problems card's check-hold note became CheckHoldPrompt, which lifts the hold itself; its fallback names the page.
    expect(src("src/components/admin/settings/DeclutterCheckHoldPrompt.tsx")).toContain("Look for them in Payout batches, Other payout holds.");
  });

  it("FTUD-304: the claim error doesn't name a vendor the admin never sees", () => {
    const s = src("src/components/admin/settings/DeclutterShippingClaimsCard.tsx");
    expect(s).toContain('"Enter the claim number from the carrier."');
    expect(s).not.toContain("from EasyPost");
  });
});
