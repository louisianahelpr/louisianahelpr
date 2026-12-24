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
 * JOB-157: and what follows the sheet, i.e. every server refusal, the toasts and the job page and card status lines.
 *
 * @mutate src/pages/home/applyErrorCopy.ts | if (exact) return applySentenceInLang(exact); | if (exact) return exact;
 * @mutate src/pages/jobs/jobPage/viewerState.ts | status: w("jw.page.st.applied", `You applied · Waiting on ${them}`, { who: them }) | status: `You applied · Waiting on ${them}`
 * @mutate src/pages/jobs/appliedJobCard/appliedJobCardHelpers.ts | return statusInLang(closedCardEnglish(app)); | return closedCardEnglish(app);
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
    expect(screen.getByTestId("apply-setup-fee-line").textContent).toBe("Incluye la tarifa única de configuración de la cuenta, de $2, descontada de su primer pago.");
    expect(document.body.textContent).not.toMatch(/Paid|Includes|setup fee/);
  });

  it("the apply button's busy and retry words and the offline toast go through the dictionary, with Spanish twins", () => {
    const body = blankComments(readFileSync("src/components/dashboard/applyConfirmDialog/ApplyBody.tsx", "utf8"));
    for (const k of ["jh.ap.applying", "jh.ap.tryAgain", "jh.ap.offline", "jh.ap.offlineBody"]) {
      expect(body).toContain(`wordInLang("${k}"`);
      expect((es as Record<string, string>)[k], k).toBeTruthy();
    }
    expect(body).not.toMatch(/\? "Applying…"|: "Try again"|errorToast\("You’re offline"/);
  });
});

describe("after the apply sheet, in Spanish (JOB-157)", () => {
  const spanish = async () => { __resetLangForTests(); setLang("es"); await ensureLangLoaded(); };
  const dict = es as Record<string, string>;

  it("every refusal the resolver can answer with has a Spanish twin, and English is untouched", async () => {
    const m = await import("@/pages/home/applyErrorCopy");
    const RATE_LIMIT_COPY = [
      "You've hit today's application limit — check back tomorrow.",
      "Slow down — you can apply again in a minute.",
      "You've applied to a lot of jobs this hour — try again in a bit.",
    ];
    const lifecycle = readFileSync("src/lib/lifecycleErrorCopy.ts", "utf8");
    for (const line of RATE_LIMIT_COPY) expect(lifecycle, line).toContain(line);
    const all = [...m.allApplySentences(), ...RATE_LIMIT_COPY];
    expect(all.length).toBeGreaterThan(25);
    __resetLangForTests();
    expect(all.filter((x) => m.applySentenceInLang(x) !== x)).toEqual([]);
    expect(m.resolveApplyErrorCopy("job_expired")).toBe("This posting has expired.");
    await spanish();
    expect(all.filter((x) => !dict[m.APPLY_SENTENCE_KEY[x]] || m.applySentenceInLang(x) === x)).toEqual([]);
    expect(m.resolveApplyErrorCopy("job_expired")).toBe("Esta publicación venció.");
  });

  it("the job page's status line", async () => {
    const { jobPageViewerState } = await import("@/pages/jobs/jobPage/viewerState");
    await spanish();
    const line = (job: object, app: object | null, extra: object = {}) =>
      jobPageViewerState({ isPoster: false, userId: "me", job, myApplication: app, posterFirst: "Ana", ...extra } as never).status;
    const open = { status: "open", helper_id: null };
    expect(line(open, { status: "pending", closed_reason: null })).toBe("Usted se postuló · Esperando a Ana");
    expect(line(open, null, { offeredToMe: true })).toBe("Ana le ofreció este trabajo");
    expect(line({ status: "completed", helper_id: "x" }, null)).toBe("Este trabajo ya no está disponible");
    expect(line(open, { status: "rejected", closed_reason: null })).toBe("No lo eligieron esta vez");
    expect(line(open, { status: "rejected", closed_reason: "offer_withdrawn" })).toBe("Se retiró la oferta");
  });

  it("the card's closed line and cancelled line", async () => {
    const h = await import("@/pages/jobs/appliedJobCard/appliedJobCardHelpers");
    const reasons = ["job_cancelled", "offer_expired", "offer_withdrawn", "not_confirmed", "no_show", "helper_cancelled", null];
    __resetLangForTests();
    const english = reasons.map((closed_reason) => h.closedCardLabel({ closed_reason, status: "rejected" }));
    await spanish();
    reasons.forEach((closed_reason, i) => {
      expect(h.closedCardLabel({ closed_reason, status: "rejected" }), String(closed_reason)).not.toBe(english[i]);
    });
  });

  it("the sending and could-not-send toasts and the Seen chip read the dictionary", () => {
    const flow = blankComments(readFileSync("src/pages/home/useApplyFlow.ts", "utf8"));
    for (const k of ["jh.ap.sending", "jh.ap.notSent", "jh.ap.notSentNet", "jh.ap.notSentRetry", "jh.ap.notSentTry"]) {
      expect(flow).toContain(`wordInLang("${k}"`);
      expect(dict[k], k).toBeTruthy();
    }
    expect(blankComments(readFileSync("src/pages/jobs/appliedJobCard/HelperPendingActions.tsx", "utf8"))).toContain('wordInLang("jh.ap.seen"');
    expect(dict["jh.ap.seen"]).toContain("{date}");
  });
});
