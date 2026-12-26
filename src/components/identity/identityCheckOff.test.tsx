/**
 * ID check OFF (owner ruling 2026-10-23, switch `identity_check`): the places a
 * member met "Verify your ID" show nothing about it, and nothing reads as
 * "ID verified" for a member who never verified. Each case has an ON twin, so a
 * component that always (or never) shows the ask fails.
 * Class guard (every ask/claim reads the switch): src/test/identityCheckOffEntryPoints.test.ts.
 *
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx |     .filter((r) => r.key !== "id" \|\| r.done \|\| idUnderWay) |     .filter(() => true)
 * @mutate src/components/identity/IdentityPromptCard.tsx |   if (!idOn \|\| view === "verified") return null; |   if (view === "verified") return null;
 * @mutate src/components/landing/LandingProof.tsx |   const on = !isReady ? false : guest ? (guestAnswer ?? false) : (memberAnswer ?? false); |   const on = true;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { setIdentityCheckLastAnswer, setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { openIdentityCheck, needsIdentityCheck } from "@/lib/identityCheck";
import { acceptMissingFromProfile } from "@/lib/awardGate";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
// FTU-1449: the landing line reads the VIEWER's answer; here the viewer is a signed-in member.
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "member-1" }, isReady: true }) }));
// Payout setup open here: this file is about the ID check (payout pause: src/components/payouts/payoutSetupPaused.test.tsx).
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));

import { TrustMarksCard } from "@/components/profile/profileEditForm/TrustMarksCard";
import { IdentityPromptCard } from "@/components/identity/IdentityPromptCard";
import { LandingProof, useProofLine } from "@/components/landing/LandingProof";
import type { Profile } from "@/components/profile/profileEditForm/types";

afterEach(() => {
  cleanup();
  setIdentityCheckOn(false);
  setIdentityCheckLastAnswer(null);
});

const UNVERIFIED = { idv_status: "not_started", stripe_payouts_enabled: true } as unknown as Profile;
const inRouter = (n: React.ReactNode) => render(<MemoryRouter>{n}</MemoryRouter>);

describe("ID check off", () => {
  it("Trust marks: no Photo ID row for an unverified member, on or off (owner 2026-10-30: never an ask)", () => {
    inRouter(<TrustMarksCard profile={UNVERIFIED} phone="(337) 555-0142" />);
    expect(screen.queryByText("ID check")).toBeNull();
    cleanup();
    setIdentityCheckOn(true);
    inRouter(<TrustMarksCard profile={UNVERIFIED} phone="(337) 555-0142" />);
    expect(screen.queryByText("Verify now")).toBeNull();
    expect(screen.queryByText("ID check")).toBeNull();
  });

  it("Trust marks: a member who really verified still reads Done", () => {
    inRouter(<TrustMarksCard profile={{ ...UNVERIFIED, idv_status: "verified" } as Profile} phone="" />);
    expect(screen.getByText("ID check")).toBeTruthy();
  });

  it("the Home / job-card ID prompt draws nothing (on: it asks)", () => {
    const { container } = render(<IdentityPromptCard idvStatus="not_started" />);
    expect(container.textContent).toBe("");
    cleanup();
    setIdentityCheckOn(true);
    render(<IdentityPromptCard idvStatus="not_started" />);
    expect(screen.getByText(/verify your id/i)).toBeTruthy();
  });

  // Owner 11-09: the proof is the Jobs grid's finished-job card plus the section's line (useProofLine).
  it("the landing proof claims no ID check (on: 'Photo ID checked')", () => {
    const Line = () => <p>{useProofLine()}</p>;
    setIdentityCheckLastAnswer(false);
    render(<><LandingProof /><Line /></>);
    expect(document.body.textContent).not.toMatch(/photo id checked|verified id/i);
    cleanup();
    setIdentityCheckOn(true);
    setIdentityCheckLastAnswer(true);
    render(<><LandingProof /><Line /></>);
    expect(document.body.textContent).toMatch(/photo id checked/i);
  });

  it("the shared functions: the sheet does not open, nobody needs the check, accept never waits on the ID", () => {
    expect(openIdentityCheck("post")).toBe(false);
    expect(needsIdentityCheck({ idv_status: "not_started", is_seed: false })).toBe(false);
    expect(acceptMissingFromProfile({ stripe_account_id: "acct_x", stripe_payouts_enabled: true, idv_status: "not_started" })).toEqual([]);
    setIdentityCheckOn(true);
    expect(needsIdentityCheck({ idv_status: "not_started", is_seed: false })).toBe(true);
    expect(acceptMissingFromProfile({ stripe_account_id: "acct_x", stripe_payouts_enabled: true, idv_status: "not_started" })).toEqual(["stripe_id"]);
    expect(openIdentityCheck("post")).toBe(true);
  });
});
