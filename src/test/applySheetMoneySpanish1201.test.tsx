/**
 * Audit 11-30 High #4, the money part round 1 left (lead queue round 2: "apply-sheet money Spanish"): in Spanish the
 * apply sheet's pay lines stayed English: "Paid 3 days after the job is approved." and the one-time setup-fee line.
 * They now read the reader's language (jh.ap.paidWhen / jh.ap.setupFee, enJobsHelpr/esJobsHelpr twins); the figure,
 * the fee maths and the English words are unchanged (copy only, no money logic touched). The apply button's
 * "Applying…" / "Try again" and the offline toast moved to the same dictionary (source check below).
 *
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyEarningsBreakdown.tsx | {wordInLang("jh.ap.paidWhen", `Paid ${STANDARD_PAYOUT_PHRASE}.`, { n: STANDARD_PAYOUT_DAYS_AFTER_APPROVAL })} | Paid {STANDARD_PAYOUT_PHRASE}.
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyEarningsBreakdown.tsx | {wordInLang("jh.ap.setupFee", setupFeeWords(firstPayoutFee), { fee: formatPriceExact(firstPayoutFee) })} | {setupFeeWords(firstPayoutFee)}
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyBody.tsx | wordInLang("jh.ap.applying", "Applying…") | "Applying…"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import type { EnrichedJob } from "@/components/dashboard/types";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: { onboarding_fee_paid: false } }) }));
vi.mock("@/hooks/useOnboardingFee", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useOnboardingFee")>()),
  useOnboardingFeeCents: () => 200,
}));

const { ApplyEarningsBreakdown } = await import("@/components/dashboard/applyConfirmDialog/ApplyEarningsBreakdown");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
const { es } = await import("@/lib/i18n/es");

const job = { id: "j", title: "t", budget: 100, is_group_job: false, helpers_needed: 1, urgent_fee: 0 } as unknown as EnrichedJob;
const draw = () => render(<ApplyEarningsBreakdown confirmApplyJob={job} platformFee={10} />);

afterEach(() => { cleanup(); __resetLangForTests(); });

describe("the apply sheet's pay lines in Spanish (audit 11-30 #4, money part)", () => {
  it("English: the same words as before, byte for byte", () => {
    __resetLangForTests();
    draw();
    expect(screen.getByText("$88")).toBeTruthy();
    expect(document.querySelector("[data-apply-paid-when]")!.textContent).toBe("Paid 3 days after the job is approved.");
    expect(screen.getByTestId("apply-setup-fee-line").textContent).toBe("Includes the one-time $2 account setup fee, taken from your first payout.");
  });

  it("Spanish: when the pay comes and the setup fee read Spanish; the figure is unchanged", async () => {
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
    draw();
    expect(screen.getByText("$88")).toBeTruthy();
    expect(document.querySelector("[data-apply-paid-when]")!.textContent).toBe("Se le paga 3 días después de que se apruebe el trabajo.");
    expect(screen.getByTestId("apply-setup-fee-line").textContent).toBe("Incluye el cargo único de configuración de la cuenta de $2, descontado de su primer pago.");
    expect(document.body.textContent).not.toMatch(/Paid|Includes|setup fee/);
  });

  it("the apply button's busy and retry words and the offline toast go through the dictionary, with Spanish twins", () => {
    const body = blankComments(readFileSync("src/components/dashboard/applyConfirmDialog/ApplyBody.tsx", "utf8"));
    for (const k of ["jh.ap.applying", "jh.ap.tryAgain", "jh.ap.offline", "jh.ap.offlineBody"]) {
      expect(body).toContain(`wordInLang("${k}"`);
      expect((es as Record<string, string>)[k], k).toBeTruthy();
    }
    expect(body).not.toMatch(/\? "Applying…"|: "Try again"|errorToast\("You're offline"/);
  });
});
