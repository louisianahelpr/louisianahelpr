/**
 * Fix queue 1203, Q3-12 (Jobs: Post a job entry, the abandoned-checkout nudge, Applicants, the done / dispute words).
 * One test per finding, named by its id. FTU-0270's SQL is proven on PGlite by
 * src/test/pglite/checkoutNudgeSuperseded.pglite.mjs (3x; red with NEW_MIGRATION=skip).
 *
 * @mutate src/pages/post-job/EntryChoice.tsx |         {t("postJob.howItWorks")} |         {null}
 * @mutate src/pages/post-job/EntryChoice.tsx |         {form.isGuest ? ` ${t("postJob.guestNote")}` : ""} |         {""}
 * @mutate src/components/postjob/PostJobStepHeader.tsx |               {t(`postJob.rail.${s.key}`)} |               {null}
 * @mutate supabase/migrations/20261207143951_checkout_nudge_skips_reposted_job.sql |       AND newer.payment_status IN ('escrow', 'payout_pending', 'released', 'held') |       AND newer.payment_status IN ('nope')
 * @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantsStates.tsx | detail="Date, time, category or details" | detail="Budget, date, category or detail"
 * @mutate src/pages/posts/EditJobDialog.tsx | {job.payment_status === "held" ? | {false ?
 * @mutate src/pages/posts/postedJobCard/posterDisputeControls.ts |     ? `Tap ${closeIt} if it's settled, or Ask support to decide. If nobody | ? `Resolve & pay to close this out, or escalate to an admin. If nobody
 * @mutate src/pages/posts/postedJobCard/steps/DisputedStep.tsx | "Take it back") : "Close and release"} | "Take it back") : "Resolve & pay"}
 * @mutate src/pages/posts/CompletionChoiceSheet.tsx | {submitting ? "Sending…" : `Send to ${whoMid}`} | {submitting ? "Sending…" : "Send revision request"}
 * @mutate supabase/functions/_shared/notification-templates.ts | Next: when they mark it done, check the work and tap Approve and release.` | Next: check it and confirm it's done once they mark it done.`
 * @mutate src/pages/posts/CompletionChoiceSheet.tsx | toast.error("Couldn’t send that. Try again."); | toast.error("Couldn't send the revision request. Try again.");
 * @mutate src/pages/posts/CompletionChoiceSheet.tsx | ? "Some photos couldn’t be attached. Your note was still sent." | ? "Some photos couldn't be attached — your revision request was still sent."
 * @mutate src/lib/posterJobStatusLabel.ts |   if (status === "revision_requested") return t("cp.chip.revision_requested.poster"); |   if (false) return "";
 * @mutate src/components/StatusBadge.tsx | const label = poster ? posterJobStatusLabel(status) : jobStatusLabel(status); | const label = jobStatusLabel(status);
 * @mutate src/lib/expiredListingInThread.ts | if (status === "revision_requested" && view?.viewerIsPoster === true) | if (false)
 * @mutate src/pages/jobs/jobPage/reviewTimeLeft.ts | return t("jl.approveLeftV2", | return t("jl.approveLeft",
 * @mutate supabase/functions/_shared/noticeEs.ts | ['Your Helpr marked it done on "{q}" and we haven\'t heard from you. | ['Your Helpr marked it done on "{q}" and we have not heard from you.
 * @mutate src/pages/posts/postedJobCard/steps/DisputedStep.tsx | : "Close and release: close this dispute | : "Close this dispute
 * @mutate e2e/journeys/02-marketplace.spec.ts | await pp.getByRole("button", { name: /^Send to / }).click(); | await pp.getByRole("button", { name: "Send revision request" }).click();
 * @mutate e2e/happy-path/state-matrix/stateMatrix.ts | Close and release + Ask support to decide row visible | Resolve & Pay + Escalate row visible
 * @mutate supabase/functions/instant-job-match/index.ts |         message: `${job.title} in ${displayLocation}. Open it to see the details and apply.`, |         message: `${job.title} in ${displayLocation} · $${job.budget}. Tap to review and apply.`,
 * @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantsCompareCard.tsx |                 variant="outline" |                 variant={a === picked[0] ? "primary" : "outline"}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ComponentProps } from "react";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

vi.mock("@/hooks/useSpendableGiftCards", () => ({ useSpendableGiftCards: () => ({ userId: "u1", ids: [], settled: true }) }));
vi.mock("@/hooks/useRecentPostedJobs", () => ({ useRecentPostedJobs: () => [], usePostedBefore: () => false }));
vi.mock("@/pages/post-job/useDraftCheckoutState", () => ({ useDraftCheckout: () => ({ state: null, settled: true }) }));
vi.mock("@/pages/post-job/OfferToSavedHelpr", () => ({
  useSavedHelpersLite: () => ({ data: [], fetchStatus: "idle", status: "success" }),
  OfferToSavedHelpr: () => null,
}));
vi.mock("@/components/postjob/AiJobBuilder", () => ({ AiJobBuilder: () => null }));
vi.mock("@/components/SuggestCategory", () => ({ SuggestCategory: () => null }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

import { EntryChoice } from "@/pages/post-job/EntryChoice";
import { PostJobStepHeader } from "@/components/postjob/PostJobStepHeader";
import { posterDisputeControls } from "@/pages/posts/postedJobCard/posterDisputeControls";
import { CompareBar } from "@/pages/posts/postedJobs/applicantsPanel/ApplicantCompare";
import { StatusBadge } from "@/components/StatusBadge";
import { posterJobStatusLabel } from "@/lib/posterJobStatusLabel";
import { jobStatusLabel } from "@/lib/statusLabels";
import { threadJobChipLabel } from "@/lib/expiredListingInThread";
import { reviewTimeLeft } from "@/pages/jobs/jobPage/reviewTimeLeft";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

type Form = ComponentProps<typeof EntryChoice>["form"];
const makeForm = (over: Record<string, unknown> = {}) =>
  ({
    draftLoaded: true,
    hasDraft: false,
    openJobCount: 0,
    entryPanel: null,
    category: "",
    setCategory: vi.fn(),
    setCategoryGroup: vi.fn(),
    setFormPage: vi.fn(),
    setEntryPanel: vi.fn(),
    startFresh: vi.fn(),
    setStep: vi.fn(),
    useTemplate: vi.fn(),
    applyAiJob: vi.fn(),
    applyTemplateFields: vi.fn(),
    loadDraftAndContinue: vi.fn(),
    ...over,
  }) as unknown as Form;
const mountEntry = (form: Form) =>
  render(
    <MemoryRouter initialEntries={["/post-job"]}>
      <EntryChoice form={form} />
    </MemoryRouter>,
  );
const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const NO_AI = /—|seamless|effortless|elevate|unlock|empower|journey|Whether you're/i;

beforeEach(() => cleanup());

describe("Q3-12", () => {
  it("FTU-0271 / V-117: the first Post a job screen says what it is, who does the work and how the money works", () => {
    mountEntry(makeForm({ isGuest: false }));
    const how = document.querySelector("[data-post-job-how]") as HTMLElement;
    expect(how.textContent).toBe(en["postJob.howItWorks"]);
    expect(how.textContent).toMatch(/Helprs are local people who take jobs/);
    expect(how.textContent).toMatch(/what you'll pay/);
    expect(how.textContent).toMatch(/held until the job is done/);
    // Under the question, above the grid (the grid stays the first control).
    const grid = screen.getByRole("region", { name: "Category groups" });
    expect(how.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(how.textContent).not.toMatch(NO_AI);
    expect(es["postJob.howItWorks"]).toMatch(/Helprs/);
    // A signed-in member is not told about an account.
    expect(how.textContent).not.toContain(en["postJob.guestNote"]);
  });

  it("FTU-0153: a guest is told up front an account comes before it goes live, and what they typed is kept", () => {
    mountEntry(makeForm({ isGuest: true }));
    const how = document.querySelector("[data-post-job-how]") as HTMLElement;
    expect(how.textContent).toContain(en["postJob.guestNote"]);
    expect(en["postJob.guestNote"]).toMatch(/free account before it goes live/);
    expect(en["postJob.guestNote"]).toMatch(/keep what you typed/);
    expect(es["postJob.guestNote"]).toMatch(/cuenta gratis/);
    expect(en["postJob.guestNote"]).not.toMatch(NO_AI);
  });

  it("V-118: the step bar names its three steps, the current one in bold", () => {
    const { container } = render(<PostJobStepHeader screen="where" question="Q" helper="H" />);
    const names = container.querySelector("[data-step-names]") as HTMLElement;
    const spans = Array.from(names.querySelectorAll("span"));
    expect(spans.map((s) => s.textContent)).toEqual([en["postJob.rail.what"], en["postJob.rail.when"], en["postJob.rail.budget"]]);
    expect(spans.length).toBeGreaterThan(2);
    expect(spans[1].className).toContain("font-semibold");
    expect(spans[0].className).not.toContain("font-semibold");
    // The bar's screen-reader value is untouched; the names are visual only.
    expect(names.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBe("Step 2 of 3");
  });

  it("FTU-0270: claim_checkout_nudge refuses a job the poster already re-posted and paid (newest definition)", () => {
    const defs = effectiveDefs("supabase/migrations");
    const def = defs.get("claim_checkout_nudge");
    expect(def?.file).toMatch(/20261207143951_checkout_nudge_skips_reposted_job\.sql$/);
    const body = blankSqlComments(def?.stmt ?? "");
    const block = body.slice(body.indexOf("FROM public.jobs this_job"), body.indexOf("INSERT INTO public.job_checkout_nudges"));
    expect(block.length).toBeGreaterThan(100);
    expect(block).toMatch(/newer\.customer_id = this_job\.customer_id/);
    expect(block).toMatch(/newer\.created_at > this_job\.created_at/);
    expect(block).toMatch(/newer\.created_at <= this_job\.created_at \+ INTERVAL '24 hours'/);
    expect(block).toMatch(/newer\.payment_status IN \('escrow', 'payout_pending', 'released', 'held'\)/);
    expect(block).toMatch(/lower\(btrim\(newer\.title\)\) = lower\(btrim\(this_job\.title\)\) OR newer\.category = this_job\.category/);
    expect(block).toMatch(/FOR SHARE OF newer;\s*IF FOUND THEN\s*RETURN 'not_nudgeable'/);
    // The proof exists and reads this migration.
    expect(readFileSync("src/test/pglite/checkoutNudgeSuperseded.pglite.mjs", "utf8")).toContain("20261207143951_checkout_nudge_skips_reposted_job.sql");
  });

  it("FTU-0238: no blame on the price the poster can't change; the price row is true for held and paid jobs", () => {
    const states = src("src/pages/posts/postedJobs/applicantsPanel/ApplicantsStates.tsx");
    // The train's JOB-152 fix already took the price out of the edit row; this pins it.
    expect(states).toContain('detail="Date, time, category or details"');
    expect(states).not.toMatch(/Budget, date, category or detail/);
    expect(states).not.toMatch(/it is usually the/);
    expect(states).toContain("When a post gets opened and skipped, it usually needs more detail so Helprs can tell what the work is.");
    expect(states).not.toMatch(/(price|budget) is (usually )?(the|too)/i);
    const dialog = src("src/pages/posts/EditJobDialog.tsx");
    expect(dialog).toContain(`job.payment_status === "held" ? wordInLang("ej.priceHeld", "Set when you posted. Your card isn't charged until a Helpr accepts."`);
    expect(dialog).toContain("Set when you paid. To change it, cancel and post again. The cancel screen shows what comes back to you before you confirm.");
  });

  it("FTU-0392: the dispute card says Close and release, and its lines name the buttons that are on screen", () => {
    const filer = posterDisputeControls({ disputed_by: "me", dispute_status: "open", dispute_deadline: "2026-12-10T00:00:00Z", helper_completed_at: "2026-12-08T00:00:00Z" }, "me");
    expect(filer.canResolve && filer.canEscalate).toBe(true);
    expect(filer.consequenceText).toMatch(/^Tap Close and release if it's settled, or Ask support to decide\./);
    expect(filer.policyText).toBe("Tap Close and release if it's settled, or Ask support to decide.");
    const helprFiled = posterDisputeControls({ disputed_by: "them", dispute_status: "open", dispute_deadline: "2026-12-10T00:00:00Z" }, "me");
    expect(helprFiled.canResolve).toBe(false);
    expect(helprFiled.consequenceText).toMatch(/Tap Ask support to decide to have our team decide now/); // JOB-467 (Q4-73): the decider is "our team"
    expect(helprFiled.policyText).toMatch(/Tap Ask support to decide/);
    for (const c of [filer, helprFiled]) {
      for (const line of [c.consequenceText, c.policyText]) {
        expect(line).not.toMatch(/escalate|admin|Resolve & pay|—/i);
      }
    }
    const step = src("src/pages/posts/postedJobCard/steps/DisputedStep.tsx");
    // JWO-23: a crew still at work has nothing to release, so its button is Take it back (and the lines say so).
    expect(step).toContain('label={takesBack ? wordInLang("jw.crewTakeBack", "Take it back") : "Close and release"}');
    const crew = posterDisputeControls({ disputed_by: "me", dispute_status: "open", is_group_job: true, helper_completed_at: null }, "me");
    expect(crew.policyText).toBe("Tap Take it back if it's settled, or Ask support to decide.");
    // W-NOWITHDRAW: a one-Helpr job not marked done has nothing to release either.
    expect(posterDisputeControls({ disputed_by: "me", dispute_status: "open", helper_completed_at: null }, "me").policyText).toBe("Tap Take it back if it's settled, or Ask support to decide.");
    // WCAG 2.5.3: the accessible name starts with the visible label.
    expect(step).toContain(': "Close and release: close this dispute and release the payment to your Helpr"}');
    expect(step).toContain('primaryLabel="Release payment"');
    expect(step).not.toMatch(/Resolve & pay|Release Payment/);
  });

  it("FTU-0390: the fix ask and the approval go by their button names, Something's not right and Approve and release", () => {
    const sheet = src("src/pages/posts/CompletionChoiceSheet.tsx");
    expect(sheet).toContain('<SheetHero title="What needs fixing?" />');
    expect(sheet).toContain("{submitting ? \"Sending…\" : `Send to ${whoMid}`}");
    expect(sheet).toContain("Your money stays held until you tap Approve and release."); // JOB-294 wording
    expect(sheet).not.toMatch(/Send revision request|until you mark it complete/);
    // The nightly journey clicks the sheet's real button, and the state matrix names the real dispute buttons.
    const journey = src("e2e/journeys/02-marketplace.spec.ts");
    expect(journey).toContain('await pp.getByRole("button", { name: /^Send to / }).click();');
    expect(journey).not.toContain("Send revision request");
    const matrix = src("e2e/happy-path/state-matrix/stateMatrix.ts");
    expect(matrix).toContain("Close and release + Ask support to decide row visible");
    expect(matrix).not.toContain("Resolve & Pay + Escalate");
    const progress = src("src/pages/posts/postedJobCard/steps/InProgressStep.tsx");
    expect(progress).toContain("If something's wrong, tap Something's not right now.");
    expect(progress).not.toMatch(/Request a revision now/);
    const templates = src("supabase/functions/_shared/notification-templates.ts");
    expect(templates).toContain("Next: when they mark it done, check the work and tap Approve and release.");
    expect(templates).toContain("Next: tap Approve and release once it's fixed.");
    expect(templates).not.toMatch(/saw your fix request|confirm it's done once/);
    expect(src("supabase/functions/auto-release-payment/index.ts")).toContain("Tap Approve and release, or Something's not right if it needs a fix.");
    const reminder = src("supabase/functions/payment-confirm-reminder/index.ts");
    expect(reminder).toContain("tap Approve and release, or Something's not right if it needs a fix.");
    expect(reminder).not.toMatch(/please approve it or request a revision/);
    // The two new notices read in Spanish with the Spanish button name.
    expect(noticeInSpanish('Eli B. started work on "Mow my yard". Next: when they mark it done, check the work and tap Approve and release.'))
      .toBe('Eli B. empezó a trabajar en "Mow my yard". Siguiente: cuando lo marquen como terminado, revise el trabajo y toque Aprobar y pagar.');
    expect(noticeInSpanish("Eli B. saw what needs fixing on \"Mow my yard\" and will fix it. Payment stays held until you approve. Next: tap Approve and release once it's fixed."))
      .toMatch(/^Eli B\. vio lo que hay que arreglar en "Mow my yard".*Aprobar y pagar/);
  });

  it("FTU-0390 review: toasts, the poster's status word, the approve clock and the two money notices", async () => {
    const sheet = src("src/pages/posts/CompletionChoiceSheet.tsx");
    expect(sheet).toContain('"Some photos couldn’t be attached. Your note was still sent."');
    expect(sheet).toContain('"Your photos couldn’t be attached. Your note was still sent."');
    expect(sheet).toContain('toast.error("Couldn’t send that. Try again.");');
    expect(sheet).not.toMatch(/revision request|—/);

    // The poster reads "Fix asked"; the Helpr and admin keep the canonical word.
    expect(posterJobStatusLabel("revision_requested")).toBe("Fix asked");
    expect(posterJobStatusLabel("in_progress")).toBe(jobStatusLabel("in_progress"));
    expect(jobStatusLabel("revision_requested")).toBe("Revision requested");
    const { unmount } = render(<StatusBadge status="revision_requested" poster />);
    expect(screen.getByText("Fix asked")).toBeInTheDocument();
    unmount();
    render(<StatusBadge status="revision_requested" />);
    expect(screen.getByText("Revision requested")).toBeInTheDocument();
    expect(threadJobChipLabel("revision_requested", { viewerIsPoster: true })).toBe("Fix asked");
    expect(threadJobChipLabel("revision_requested", { viewerIsPoster: false })).toBe("Revision requested");
    expect(src("src/components/profile/schedule/ScheduleCard.tsx")).toContain("<StatusBadge status={job.status} poster={isPosted}");
    expect(src("src/pages/user/JobsList.tsx")).toContain("viewerId && job.customer_id === viewerId ? posterJobStatusLabel(job.status)");

    // The job page's approve clock names the two buttons, in English and Spanish.
    const now = Date.parse("2026-12-07T12:00:00Z");
    expect(reviewTimeLeft(now + (3 * 60 + 4) * 60_000, now))
      .toBe("3h 4m left to check the work. Tap Approve, or tap the three dots at the top if something's not right. After that, Helpr support steps in. Your money stays held until you approve.");
    expect(es["jl.approveLeftV2"]).toMatch(/Toque Aprobar, o toque los tres puntos de arriba si algo no está bien/); // JOBS-09
    expect(es["cp.chip.revision_requested.poster"]).toBe("Arreglo pedido");
    for (const k of ["jl.approveLeftV2", "cp.chip.revision_requested.poster"] as const) expect(en[k]).not.toMatch(NO_AI);

    // payment-confirm-reminder and auto-release-payment's poster notices read in Spanish, with the Spanish button names.
    const tail = " Tap Approve and release, or Something's not right if it needs a fix. Our team will also reach out. Your payment stays held until then.";
    const english = [
      "\"Mow my yard\": tap Approve and release, or Something's not right if it needs a fix. If we don't hear from you within a day of it being marked done, our team steps in. Your payment stays held until then.",
      `Your Helpr marked it done on "Mow my yard" and we haven't heard from you.${tail}`,
      `Your Helpr finished the change you asked for on "Mow my yard" and we haven't heard from you.${tail}`,
    ];
    for (const e of english) {
      const out = noticeInSpanish(e);
      expect(out).not.toBe(e);
      expect(out).toContain('"Mow my yard"');
      expect(out).toMatch(/Aprobar y pagar.*Algo no está bien/);
    }
    // The server still writes exactly those English sentences.
    expect(src("supabase/functions/payment-confirm-reminder/index.ts")).toContain("message: `\"${job.title}\": tap Approve and release, or Something's not right if it needs a fix. If we don't hear from you within a day of it being marked done, our team steps in. Your payment stays held until then.`");
    const auto = src("supabase/functions/auto-release-payment/index.ts");
    expect(auto).toContain('const waited = reason === "revision" ? "finished the change you asked for" : "marked it done";');
    expect(auto).toContain("message: `Your Helpr ${waited} on \"${title}\" and we haven't heard from you." + tail + "`");

    // In Spanish the poster's chip word follows.
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
    try {
      expect(posterJobStatusLabel("revision_requested")).toBe("Arreglo pedido");
    } finally {
      __resetLangForTests();
    }
  });

  it("FTU-0252: Compare shows from the first pick, drops the payout row, adds Jobs done, and no Hire is nudged", () => {
    const app = (id: string, name: string) =>
      ({ id, helper_id: `h-${id}`, status: "pending", message: "", flagged_hidden: false, reviewCount: 2, avgRating: 5,
        profiles: { full_name: name, is_id_verified: true, is_payout_ready: false } }) as never;
    const apps = [app("a", "Andre Lafleur"), app("b", "Bree Simon")];
    const done = (a: { id: string }) => (a.id === "a" ? 7 : 0);
    const { rerender } = render(<CompareBar apps={apps} ids={["a"]} clear={() => {}} distanceOf={() => null} onHire={() => {}} completedCount={done as never} />);
    expect(screen.getByText("1 selected · pick 1 more to compare")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Compare side by side" })).toBeDisabled();
    rerender(<CompareBar apps={apps} ids={["a", "b"]} clear={() => {}} distanceOf={() => null} onHire={() => {}} completedCount={done as never} />);
    fireEvent.click(screen.getByRole("button", { name: "Compare side by side" }));
    const cards = document.querySelector("[data-compare-cards]") as HTMLElement;
    expect(within(cards).getAllByText("Jobs done").length).toBeGreaterThan(0);
    expect(within(cards).getByText("7")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Payout set up|You can still hire/);
    // The panel passes each applicant's completed jobs to the phone bar.
    expect(src("src/pages/posts/postedJobs/ApplicantsPanel.tsx")).toMatch(/<CompareBar [^>]*completedCount=\{\(a\) => completedCountsMap\.get\(a\.helper_id\) \?\? 0\}/);
    // The desktop side card: every Hire is outline.
    const card = src("src/pages/posts/postedJobs/applicantsPanel/ApplicantsCompareCard.tsx");
    expect(card).toMatch(/<Button\s+key=\{a\.id\}\s+variant="outline"/);
    expect(card).not.toMatch(/i === 0 \? "primary"/);
  });

  it("FTU-0347 / FTU-0562: job-match alerts and the daily parish list print no posted price, in English or Spanish", () => {
    const edge = blankComments(readFileSync("supabase/functions/instant-job-match/index.ts", "utf8"));
    const line = edge.split("\n").find((l) => /^\s*message: `\$\{job\.title\}/.test(l)) ?? "";
    expect(line).toContain("Open it to see the details and apply.");
    expect(line).not.toMatch(/budget|\$\$\{/);
    expect(edge).not.toMatch(/\$\$\{job\.budget\}/);
    const digest = blankSqlComments(effectiveDefs("supabase/migrations").get("sweep_daily_job_digest")?.stmt ?? "");
    expect(digest.length).toBeGreaterThan(200);
    expect(digest).toContain("'%s new %s posted in the last 24 hours.'");
    expect(digest).not.toMatch(/budget_lo|budget_hi|\$%s/);
    expect(noticeInSpanish("Mow the yard in Lafayette, LA. Open it to see the details and apply.")).toMatch(/Ábralo para ver los detalles y postularse/);
    expect(noticeInSpanish("2 new jobs posted in the last 24 hours.")).toBe("2 trabajos nuevos en las últimas 24 horas.");
  });
});
