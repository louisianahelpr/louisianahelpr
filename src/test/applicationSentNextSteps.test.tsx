/**
 * FTU-1744 (audit 12-16): "Application sent" skipped accepting the offer, the day-before confirm and the one-time
 * payout setup, so the first offer came as a surprise. FTU-1748: on the job page its second button, "See the job",
 * only reopened the page behind the sheet; there it is "See my applications".
 *
 * @mutate src/components/dashboard/ApplicationSentDialog.tsx |   const setupLine = setupBlock !== "paused" && profile && !payoutAccountReady(profile) ? | const setupLine = false ?
 * @mutate src/pages/jobs/jobPage/PageApplySheet.tsx |         onSeeApplications={() => navigate("/jobs?tab=working&filter=applied")} /> | />
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { ApplicationSentDialog } from "@/components/dashboard/ApplicationSentDialog";

const state = vi.hoisted(() => ({ profile: null as null | Record<string, unknown>, block: "needs_hire" as "paused" | "needs_hire" | null }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
// An applicant is not hired yet ("needs_hire"); the line drops only while setup is paused for everyone.
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => state.block, usePayoutSetupPaused: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "h" }, profile: state.profile, loading: false }) }));

const sent = { jobId: "j1", title: "Rake leaves", noteWithheld: false, posterName: "Travis Boudreaux" };
const pickedStep = () => within(screen.getByTestId("what-next-sheet")).getAllByRole("listitem")[2].textContent ?? "";

afterEach(() => { cleanup(); state.profile = null; state.block = "needs_hire"; });

describe("FTU-1744: what happens once you're picked", () => {
  it("says to accept in Jobs > Working and confirm the day before", () => {
    state.profile = { stripe_account_id: "acct_1", stripe_payouts_enabled: true };
    render(<ApplicationSentDialog sent={sent} onClose={() => {}} onView={() => {}} />);
    expect(pickedStep()).toContain("Accept the offer in Jobs > Working, then confirm the day before.");
    expect(pickedStep()).not.toContain("set up payouts");
  });

  it("a member with no payout account is told the one-time setup", () => {
    state.profile = { stripe_account_id: null, stripe_payouts_enabled: false };
    render(<ApplicationSentDialog sent={sent} onClose={() => {}} onView={() => {}} />);
    expect(pickedStep()).toContain("The first time, you set up payouts with Stripe");
  });

  it("JOB-157: the whole sheet reads Spanish", async () => {
    const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
    state.profile = { stripe_account_id: null, stripe_payouts_enabled: false };
    setLang("es");
    await ensureLangLoaded();
    render(<ApplicationSentDialog sent={sent} onClose={() => {}} onView={() => {}} />);
    const words = document.body.textContent ?? "";
    __resetLangForTests();
    expect(words).toContain("Postulación enviada");
    expect(words).not.toMatch(/Application sent|Accept the offer|The first time|Got it/);
  });

  it("while payout setup is paused for everyone, no setup line", () => {
    state.profile = { stripe_account_id: null, stripe_payouts_enabled: false };
    state.block = "paused";
    render(<ApplicationSentDialog sent={sent} onClose={() => {}} onView={() => {}} />);
    expect(pickedStep()).not.toContain("set up payouts");
  });
});

describe("FTU-1748: on the job page the second button is the member's applications", () => {
  it("See my applications, not See the job, when the page passes it", () => {
    const go = vi.fn();
    const onView = vi.fn();
    render(<ApplicationSentDialog sent={sent} onClose={() => {}} onView={onView} onSeeApplications={go} />);
    expect(screen.queryByRole("button", { name: "See the job" })).toBeNull();
    screen.getByRole("button", { name: "See my applications" }).click();
    expect(go).toHaveBeenCalledOnce();
    expect(onView).not.toHaveBeenCalled();
  });

  it("the job page passes it, to the Applied chip", () => {
    const page = readFileSync("src/pages/jobs/jobPage/PageApplySheet.tsx", "utf8");
    expect(page).toContain('onSeeApplications={() => navigate("/jobs?tab=working&filter=applied")}');
  });
});
