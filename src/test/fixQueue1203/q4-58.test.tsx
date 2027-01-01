/**
 * Fix queue 1203, packet Q4-58 (Jobs: offers, hiring, accepting and ID checks).
 *
 *   JOB-175 / FTU-0758 / FTU-1438: the applicants list says Helprs verify their ID with Stripe after they accept, before
 *     they head out (the accept waits on no ID while payout_after_hire is on; the ID is enforced before the start).
 *   JOB-181: an answer-by that runs to the job's start never promises the job "will be reopened"; the Hire sheet picks a
 *     window that leaves time to hire someone else; the Helpr's card and the server's lost-offer notice say so too.
 *   JOB-178: the Hire sheet and the offer card in Spanish.
 *   JOB-182 / FTU-0200: one name for "offer this Helpr a job" (Jobs small call Q22): "Offer Lexi a job".
 *   FTU-0241 (dialog half): the held-card line on the Hire sheet carries the same safety sentence as the paid one.
 *   JOB-174: an offer the Helpr has not accepted is not a booking: no "booked for two jobs" notice, no card clash line and
 *     no schedule-change refusal from it; the notice fires when the accept lands (20261217110120; PGlite proof
 *     src/test/pglite/q458BookingClashAfterAccept.pglite.mjs: all PASS, NEW_MIGRATION=skip: 4 FAILED).
 *   FTU-1775 (invite half): a profile opened from Declutter (?from=declutter) shows no "Offer a job" button.
 *
 * @mutate src/lib/awardGate.ts | export const APPLICANTS_ID_NOTE = "Helprs verify their ID with Stripe after they accept, before they head out to your job."; | export const APPLICANTS_ID_NOTE = "Helprs verify their ID when they accept your offer.";
 * @mutate supabase/migrations/20261025162003_payout_after_hire.sql | WHEN public.feature_enabled_for_user('payout_after_hire', p.user_id) THEN ARRAY[]::text[] | WHEN false THEN ARRAY[]::text[]
 * @mutate src/components/ResponseDeadlineDialog.tsx |   return roomy.length ? String(Math.max(...roomy)) : options[options.length - 1].value; |   return options.some((o) => o.value === "24") ? "24" : options[options.length - 1].value;
 * @mutate src/lib/i18n/enJobPoster.ts | "jp.hire.cappedLine": "{name} has until {when}, when the job starts, to answer. If they don't, the offer ends and there won't be time to hire someone else.", | "jp.hire.cappedLine": "{name} has until {when}, when the job starts, to answer. If they don't, the job will be reopened automatically.",
 * @mutate src/pages/jobs/appliedJobCard/OfferedActions.tsx | ? answerRunsToStart ? wordInLang( | ? false ? wordInLang(
 * @mutate src/components/ResponseDeadlineDialog.tsx | <DialogHero title={t("jp.hire.title", { name: them })} /> | <DialogHero title={`Hire ${them}`} />
 * @mutate src/components/job-card/CountdownRows.tsx | {formatCountdown(left)}</span> {say(c.text)} | {formatCountdown(left)}</span> {c.text}
 * @mutate src/pages/jobs/appliedJobCard/OfferedActions.tsx | : acceptPending ? wordInLang("jh.offer.finishAccepting", "Finish accepting") : wordInLang("jh.offer.acceptJob", "Accept job"); | : acceptPending ? "Finish accepting" : "Accept job";
 * @mutate src/lib/i18n/enDeclSell.ts | "up.q415.hire": "Offer {name} a job", | "up.q415.hire": "Hire {name}",
 * @mutate src/lib/offerJobLabel.ts | NO_NAME.test(shown) ? "" : shown | shown
 * @mutate src/lib/offerJobLabel.ts |     ? wordInLang("pub.helprs.offerNamed", `Offer ${first} a job`, { name: first }) |     ? "Offer a job"
 * @mutate src/pages/post-job/DirectOfferBanner.tsx | {wordInLang("pub.offerBanner.title", `Offering this job to ${name}`, { name })} | Direct offer to {name}
 * @mutate src/components/ResponseDeadlineDialog.tsx |               {!job?.is_group_job && <>{" "}{t(capped ? "jp.hire.heldSafetyCapped" : "jp.hire.heldSafety", { name: them })}</>} |
 *
 * Review pass (12-9): the rest of JOB-178 (Withdraw offer, the accept gate, the you're-hired pop-ups, the double-booking
 * line, the whole direct-offer banner), JOB-181's money lines on a capped sheet, JOB-182 / FTU-0200 on Saved Helprs and
 * the saved-Helpr push, and the offer card's Spanish "No cuenta como falta".
 * @mutate src/components/ResponseDeadlineDialog.tsx | t(capped ? "jp.hire.soloReleaseCapped" : "jp.hire.soloRelease" | t(false ? "jp.hire.soloReleaseCapped" : "jp.hire.soloRelease"
 * @mutate src/components/ResponseDeadlineDialog.tsx | t(capped ? "jp.hire.heldSafetyCapped" | t(false ? "jp.hire.heldSafetyCapped"
 * @mutate src/pages/jobs/jobPage/useWithdrawOffer.tsx | title={wordInLang("jp.wd.title", "Withdraw your offer?")} | title="Withdraw your offer?"
 * @mutate src/pages/post-job/DirectOfferBanner.tsx | aria-label={wordInLang("pub.offerBanner.cancel", `Stop offering this job to ${name}`, { name })} | aria-label="Cancel direct offer"
 * @mutate src/pages/post-job/DirectOfferBanner.tsx | : wordInLang("pub.offerBanner.body", `They’ll have ${windowWords(responseHours)} to accept before this job opens to all Helprs.`, { window: windowWords(responseHours) })} | : `They’ll have ${windowWords(responseHours)} to accept before this job opens to all Helprs.`}
 * @mutate src/components/AwardGateDialog.tsx | label={wordInLang("jh.gate.payoutRow", "Payout account connected")} | label="Payout account connected"
 * @mutate src/lib/awardGate.ts |     body: wordInLang(key, english), |     body: english,
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx | wordInLang("mny.hp.pausedTitle", HIRED_PAYOUT_PAUSED_TITLE) | HIRED_PAYOUT_PAUSED_TITLE
 * @mutate src/components/job-card/PaymentHeldDialog.tsx | title={wordInLang("jp.wn.title", "Offer sent")} | title="Offer sent"
 * @mutate src/lib/scheduleClashes.ts |   return wordInLang(key, english, { title: c.otherTitle ?? "", when }); |   return english;
 * @mutate src/components/profile/savedHelpersTab/SavedHelperCard.tsx |           {offerJobLabel(h.full_name)} |           {wordInLang("sh.offer", "Offer a job")}
 * @mutate supabase/functions/saved-helper-availability-push/index.ts | Tap to offer them a job.` | Tap to send a direct offer.`
 * @mutate supabase/functions/_shared/noticeEs.ts | ["{name} has new openings. Tap to offer them a job.", | ["{name} has new openings. Tap to send a direct offer.",
 * @mutate src/lib/i18n/esJobsHelpr.ts | "jh.offer.beforeStartNote": "Conteste antes de que empiece el trabajo. Acepte o no, no cuenta como falta.", | "jh.offer.beforeStartNote": "Conteste antes de que empiece el trabajo. Sin falta, diga lo que diga.",
 * @mutate supabase/migrations/20261217110120_q4_58_booking_clash_after_accept.sql |              AND j.helper_confirmed_at IS NOT NULL |              AND true
 * @mutate supabase/migrations/20261217110650_job14_notice_words_say_the_next_step.sql | \n             AND o.helper_confirmed_at IS NOT NULL | \n             AND true
 * @mutate supabase/migrations/20261217110650_job14_notice_words_say_the_next_step.sql | a booking.\n             AND o.helper_confirmed_at IS NOT NULL | a booking.\n             AND true
 * @mutate supabase/migrations/20261217110120_q4_58_booking_clash_after_accept.sql | estimated_hours, helper_confirmed_at ON public.jobs | estimated_hours ON public.jobs
 * @mutate src/pages/user/UserProfile.tsx | showInvite={!isOwnProfile && !!currentUserId && !declutterFirst} | showInvite={!isOwnProfile && !!currentUserId}
 * @mutate src/pages/user/UserProfile.tsx | {!isOwnProfile && currentUserId && !declutterFirst && <InviteToJobBar | {!isOwnProfile && currentUserId && <InviteToJobBar
 */
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "../helpers/effectiveFunctionDefs";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/hooks/useAwardBlockReason", () => ({ useAcceptGate: () => ({ loading: false, reason: null, missing: [] }) }));
vi.mock("@/hooks/useAcceptPendingJobs", () => ({ useAcceptPendingJobs: () => new Set<string>() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "h1" }, profile: null, isLoading: false }) }));
vi.mock("@/lib/cardHoldRead", () => ({ readCardHoldLine: async () => ({ amountCents: 8960 }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: null, error: null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
const { APPLICANTS_ID_NOTE, APPLICANTS_ID_NOTE_WITH_POSTER, applicantIdNote } = await import("@/lib/awardGate");
const { ResponseDeadlineDialog, defaultDeadlineHours } = await import("@/components/ResponseDeadlineDialog");
const { OfferedActions } = await import("@/pages/jobs/appliedJobCard/OfferedActions");
const { InviteToJobBar } = await import("@/pages/user/InviteToJobBar");
const { DirectOfferBanner } = await import("@/pages/post-job/DirectOfferBanner");
const { offerJobLabel } = await import("@/lib/offerJobLabel");
const { enJobPoster } = await import("@/lib/i18n/enJobPoster");
const { esJobPoster } = await import("@/lib/i18n/esJobPoster");
const { enJobsHelpr } = await import("@/lib/i18n/enJobsHelpr");
const { esJobsHelpr } = await import("@/lib/i18n/esJobsHelpr");
const { enPublic } = await import("@/lib/i18n/enPublic");
const { esPublic } = await import("@/lib/i18n/esPublic");
const { enPostJob } = await import("@/lib/i18n/enPostJob");
const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
const { useWithdrawOffer } = await import("@/pages/jobs/jobPage/useWithdrawOffer");
const { AwardGateDialog } = await import("@/components/AwardGateDialog");
const { awardBlockCopy, acceptPendingCopy, pendingAcceptStatus } = await import("@/lib/awardGate");
const { HiredPayoutSetupDialog } = await import("@/components/payouts/HiredPayoutSetupDialog");
const { PaymentHeldDialog } = await import("@/components/job-card/PaymentHeldDialog");
const { scheduleClashText } = await import("@/lib/scheduleClashes");
const { SavedHelperCard } = await import("@/components/profile/savedHelpersTab/SavedHelperCard");
const { HIRED_PAYOUT_BODY, HIRED_PAYOUT_PAUSED_BODY, HIRED_PAYOUT_PAUSED_TITLE, HIRED_PAYOUT_TITLE, FINISH_PAYOUT_SETUP_LABEL } = await import("@/lib/payoutAfterHire");
const REPO = join(__dirname, "..", "..", "..");

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);
async function spanish() {
  await act(async () => {
    setLang("es");
    await ensureLangLoaded();
  });
}

/** A Louisiana date and HH:MM `hours` from now. */
function laIn(hours: number): { date: string; time: string } {
  const at = new Date(Date.now() + hours * 3_600_000);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(at).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}:00` };
}
const hireJob = (hours: number, over: Record<string, unknown> = {}) => {
  const at = laIn(hours);
  return { id: "job-1", title: "Rake the yard", budget: 80, date_needed: at.date, start_time: at.time, payment_status: "escrow", ...over };
};
const sheet = (job: Record<string, unknown>) =>
  wrap(<ResponseDeadlineDialog open helperName="Andre Lee" onConfirm={vi.fn()} onClose={vi.fn()} job={job} />);
const line = () => document.querySelector("[data-offer-deadline-line]")?.textContent ?? "";

const offerJob = (startInHours: number, over: Record<string, unknown> = {}) => {
  const at = laIn(startInHours);
  return {
    id: "job-1", title: "Rake the yard", category: "yard", budget: 120, customer_id: "poster-1", helper_id: null,
    date_needed: at.date, start_time: at.time, status: "open", payment_status: "escrow",
    recurrence_days: null, recurrence_weeks: null, series_split_ok: false, updated_at: new Date().toISOString(), ...over,
  } as unknown as Job;
};
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const offerApp = (answerInHours: number) => ({
  id: "app-1", job_id: "job-1", helper_id: "h1", status: "accepted", posterName: "Lexi L.",
  response_deadline: inHours(answerInHours),
}) as unknown as AppliedApp;
const card = (app: AppliedApp, job: Job) =>
  wrap(<OfferedActions app={app} job={job} onHelperResponse={vi.fn()} respondingHelperAppId={null} />);

describe("JOB-175 / FTU-0758 / FTU-1438: the applicants list's ID line matches the live rule", () => {
  it("JOB-175 / FTU-0758 / FTU-1438: the note says the ID is checked with Stripe after the accept, before they head out (both languages)", () => {
    expect(APPLICANTS_ID_NOTE).toBe("Helprs verify their ID with Stripe after they accept, before they head out to your job.");
    expect(APPLICANTS_ID_NOTE_WITH_POSTER.startsWith(APPLICANTS_ID_NOTE)).toBe(true);
    expect(applicantIdNote("Andre")).toBe("Andre verifies their ID with Stripe before heading out.");
    for (const s of [APPLICANTS_ID_NOTE, APPLICANTS_ID_NOTE_WITH_POSTER, applicantIdNote("Andre")]) expect(s, s).not.toMatch(/when they accept/);
    expect(enJobPoster["jp.idNoteHelprs"]).toBe(APPLICANTS_ID_NOTE);
    expect(enJobPoster["jp.idNoteWithPoster"]).toBe(APPLICANTS_ID_NOTE_WITH_POSTER);
    expect(esJobPoster["jp.idNoteHelprs"]).toBe("Los Helprs verifican su identificación con Stripe después de aceptar, antes de salir para su trabajo.");
    expect(esJobPoster["jp.idNoteWithPoster"]).toMatch(/^Los Helprs verifican su identificación con Stripe después de aceptar/);
  });

  it("JOB-175: pinned to the server: the newest helper_accept_missing returns [] under payout_after_hire before it can list stripe_id", () => {
    const def = effectiveDefs("supabase/migrations").get("helper_accept_missing");
    const body = blankSqlComments(def?.stmt ?? "").replace(/\s+/g, " ");
    expect(body.length).toBeGreaterThan(300);
    const shortCircuit = body.search(/WHEN public\.feature_enabled_for_user\('payout_after_hire', p\.user_id\) THEN ARRAY\[\]::text\[\]/);
    const stripeId = body.indexOf("'stripe_id'");
    expect(shortCircuit, def?.file).toBeGreaterThan(0);
    expect(stripeId).toBeGreaterThan(shortCircuit);
  });
});

describe("JOB-181: an offer clock that runs to the start never promises a reopen", () => {
  it("JOB-181: the default window leaves 2 hours to hire someone else; Until it starts only when nothing shorter does", () => {
    const opts = (hs: number[]) => hs.map((h) => ({ value: String(h) }));
    expect(defaultDeadlineHours(opts([1, 2, 4, 8, 12, 24, 48]), Infinity)).toBe("24");
    expect(defaultDeadlineHours(opts([1, 2, 4, 8, 12, 24, 48]), 25)).toBe("12");
    expect(defaultDeadlineHours(opts([1, 2, 4, 8, 48]), 10)).toBe("8");
    expect(defaultDeadlineHours(opts([1, 48]), 2.5)).toBe("48");
  });

  it("JOB-181: a job 10 hours out opens on 8 hours, and the line still says it reopens (there's time)", () => {
    sheet(hireJob(10.5));
    // JOB-190 (same train): the line names the answer-by time.
    expect(line()).toMatch(/^They have until .+ to answer\. If they don't, your job reopens automatically\.$/);
  });

  it("JOB-181: a job 90 minutes out runs to the start, and the line says there won't be time to hire someone else", () => {
    sheet(hireJob(1.5));
    expect(line()).toMatch(/^Andre has until .+, when the job starts, to answer\. If they don't, the offer ends and there won't be time to hire someone else\.$/);
    expect(line()).not.toMatch(/reopen/);
  });

  it("JOB-181: the Helpr's card says answer before the start when the answer-by is the start; otherwise the job reopens", () => {
    const { container } = card(offerApp(3), offerJob(3, { response_deadline: inHours(3) }));
    expect(container.querySelector("[data-countdown-note]")?.textContent).toBe("Answer before the job starts. No strike either way.");
    cleanup();
    const again = card(offerApp(20), offerJob(72, { response_deadline: inHours(20) }));
    expect(again.container.querySelector("[data-countdown-note]")?.textContent).toBe("If you don't answer in time, the job reopens to everyone. No strike.");
  });

  it("JOB-181: the server's lost-offer notice at the start says the offer closed, and has its Spanish", () => {
    const body = blankSqlComments(effectiveDefs("supabase/migrations").get("expire_unanswered_offers")?.stmt ?? "");
    expect(body).toMatch(/CASE WHEN v_cap_ended\s+THEN '" when the job started, so the offer closed\. No strike\.'/);
    expect(body).not.toMatch(/when the job started, so it went back to everyone/);
    const es = noticeInSpanish('The deadline passed on "Rake" when the job started, so the offer closed. No strike.');
    expect(es).toBe('El plazo de "Rake" pasó cuando empezó el trabajo, así que la oferta se cerró. Sin penalización.');
    expect(es).not.toMatch(/sin falta/i);
  });
});

describe("JOB-178: the Hire sheet and the offer card in Spanish", () => {
  it("JOB-178: every new key has Spanish that isn't the English, with the same blanks", () => {
    const pairs: [Record<string, string>, Record<string, string>, RegExp][] = [
      [enJobPoster, esJobPoster, /^jp\.hire\./],
      [enJobsHelpr, esJobsHelpr, /^jh\.offer\.(untilStart|startArrived|leftToAnswer|deadlinePassed|beforeStartNote|reopensNote|beforeDeadline|msgHidden|expired|stillOpen|respondWithin|beforeWindow|accepting|finishAccepting|acceptJob|declin|decline|answerBar|directGoesBack|appliedBody|cantUndo|goesBackCantUndo|cancel)/],
      [enPublic, esPublic, /^pub\.(helprs\.offer|offerBanner)/],
    ];
    let n = 0;
    for (const [en, es, re] of pairs) {
      for (const k of Object.keys(en).filter((key) => re.test(key))) {
        n++;
        expect(es[k], k).toBeTruthy();
        expect(es[k], `${k} still English`).not.toBe(en[k]);
        const blanks = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
        expect(blanks(es[k]), k).toEqual(blanks(en[k]));
      }
    }
    expect(n).toBeGreaterThan(60);
  });

  it("JOB-178: the Hire sheet renders in Spanish", async () => {
    await spanish();
    sheet(hireJob(72));
    expect(screen.getByRole("heading", { name: "Ofrecerle el trabajo a Andre" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enviar oferta" })).toBeTruthy();
    expect(screen.getByText(/¿Cuánto tiempo tiene/)).toBeTruthy();
    expect(screen.getByText("Andre puede rechazarlo o no contestar, y nunca cuenta en su contra.")).toBeTruthy();
    expect(line()).toMatch(/^Tiene hasta .+ para contestar\. Si no contesta, su trabajo se vuelve a abrir solo\.$/);
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/How long should|Include a message|can turn this down/);
  });

  it("JOB-178: the offer card renders in Spanish", async () => {
    await spanish();
    const { container } = card(offerApp(20), offerJob(72, { response_deadline: inHours(20) }));
    expect(screen.getByRole("button", { name: /Aceptar trabajo/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Rechazar/ })).toBeTruthy();
    expect(container.querySelector("[data-countdown-note]")?.textContent).toBe("Si no contesta a tiempo, el trabajo vuelve a estar abierto para todos. No cuenta como falta.");
    expect(container.querySelector('[data-countdown-row="answer"]')?.textContent).toMatch(/para aceptar$/); // JOB-197 (same train): "left to accept"
    expect(container.textContent).not.toMatch(/left to answer|Accept job|If you don't answer/);
  });
});

describe("JOB-182 / FTU-0200: one name for offering a Helpr a job", () => {
  it("JOB-182 / FTU-0200: the profile bar, Find Helprs, the Post a job banner and its entry all say Offer ... a job", () => {
    wrap(<InviteToJobBar userId="u1" firstName="Lexi" />);
    expect(screen.getByRole("button", { name: "Offer Lexi a job" })).toBeTruthy();
    cleanup();
    wrap(<InviteToJobBar userId="u1" firstName={null} />);
    expect(screen.getByRole("button", { name: "Offer a job" })).toBeTruthy();
    expect(offerJobLabel("Lexi L.")).toBe("Offer Lexi a job");
    expect(offerJobLabel("  ")).toBe("Offer a job");
    expect(offerJobLabel("A neighbor")).toBe("Offer a job"); // NEW-04: the no-name label read "Offer A a job"
    cleanup();
    render(<DirectOfferBanner offerToHelperName="Lexi Lombas" onCancel={() => {}} responseHours={24} onResponseHoursChange={() => {}} />);
    expect(screen.getByText("Offering this job to Lexi L.")).toBeTruthy();
    expect(enPostJob["postJob.hireSaved"]).toBe("Offer a job to a saved Helpr");
  });

  it("JOB-182: in Spanish too", async () => {
    await spanish();
    expect(offerJobLabel("Lexi L.")).toBe("Ofrecerle un trabajo a Lexi");
    wrap(<InviteToJobBar userId="u1" firstName="Lexi" />);
    expect(screen.getByRole("button", { name: "Ofrecerle un trabajo a Lexi" })).toBeTruthy();
  });
});

describe("FTU-0241: the held-card line on the Hire sheet", () => {
  it("FTU-0241: names the charge, who holds it, and that a no or no answer charges nothing", async () => {
    sheet(hireJob(72, { payment_status: "held" }));
    const held = await screen.findByText(/Your card is charged/);
    await vi.waitFor(() => expect(held.textContent).toContain("$89.60"));
    expect(held.textContent).toBe("Your card is charged $89.60 when Andre accepts. Louisiana Helpr holds it and releases it to Andre after the job is done. If Andre says no or doesn't answer, the job reopens and your card isn't charged.");
  });
});

describe("JOB-181 (review): the capped Hire sheet never promises a reopen anywhere", () => {
  it("JOB-181: a paid job 90 minutes out: the money note and the deadline line say no reopen", () => {
    sheet(hireJob(1.5));
    const text = document.body.textContent ?? "";
    expect(text).toContain("If Andre says no or doesn't answer, your payment stays on the job.");
    expect(text).not.toMatch(/reopen/i);
  });

  it("JOB-181: a held card 90 minutes out: the safety line says the card isn't charged, with no reopen", async () => {
    sheet(hireJob(1.5, { payment_status: "held" }));
    const held = await screen.findByText(/Your card is charged/);
    await vi.waitFor(() => expect(held.textContent).toContain("$89.60"));
    expect(held.textContent).toBe("Your card is charged $89.60 when Andre accepts. Louisiana Helpr holds it and releases it to Andre after the job is done. If Andre says no or doesn't answer, your card isn't charged.");
    expect(document.body.textContent).not.toMatch(/reopen/i);
  });

  it("JOB-181: with time to rehire the sheet still says the job reopens", () => {
    sheet(hireJob(72));
    expect(document.body.textContent).toContain("If Andre says no or doesn't answer, the job reopens and your payment stays on it.");
  });

  it("JOB-181: the capped lines in Spanish never say it reopens", async () => {
    await spanish();
    sheet(hireJob(1.5));
    expect(document.body.textContent).toContain("Si Andre dice que no o no contesta, su pago se queda en el trabajo.");
    expect(document.body.textContent).not.toMatch(/vuelve a abrir|reopen/i);
  });
});

function WithdrawHarness() {
  const w = useWithdrawOffer({ id: "job-1", status: "open", direct_offer_status: "pending" }, "Andre", () => {});
  return <>{w.action && <button type="button" onClick={w.action.go}>{w.action.label}</button>}{w.dialog}</>;
}
const banner = () => render(<DirectOfferBanner offerToHelperName="Lexi Lombas" onCancel={() => {}} responseHours={24} onResponseHoursChange={() => {}} />);

describe("JOB-178 (review): the rest of the offer flow in Spanish", () => {
  it("JOB-178: the new keys have Spanish that isn't the English, with the same blanks", () => {
    const pairs: [Record<string, string>, Record<string, string>, RegExp][] = [
      [enJobPoster, esJobPoster, /^jp\.(wd\.|wn\.|hire\.(soloReleaseCapped|heldSafetyCapped))/],
      [enJobsHelpr, esJobsHelpr, /^jh\.(gate|payout|hired|clash)\.|^jh\.offer\.(leftToDecline|booked|instantNote)$/],
      [enPublic, esPublic, /^pub\.offerBanner\./],
    ];
    let n = 0;
    for (const [en, es, re] of pairs) {
      for (const k of Object.keys(en).filter((key) => re.test(key))) {
        n++;
        expect(es[k], k).toBeTruthy();
        expect(es[k], `${k} still English`).not.toBe(en[k]);
        const blanks = (x: string) => [...x.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
        expect(blanks(es[k]), k).toEqual(blanks(en[k]));
        expect(es[k], `${k}: no em dash`).not.toContain("\u2014");
      }
    }
    expect(n).toBeGreaterThan(70);
    // The you're-hired pop-up's keys carry payoutAfterHire.ts's English word for word.
    expect(enJobsHelpr["jh.payout.title"]).toBe(HIRED_PAYOUT_TITLE);
    expect(enJobsHelpr["jh.payout.body"]).toBe(HIRED_PAYOUT_BODY);
    expect(enJobsHelpr["jh.payout.pausedTitle"]).toBe(HIRED_PAYOUT_PAUSED_TITLE);
    expect(enJobsHelpr["jh.payout.pausedBody"]).toBe(HIRED_PAYOUT_PAUSED_BODY);
    expect(enJobsHelpr["jh.payout.finish"]).toBe(FINISH_PAYOUT_SETUP_LABEL);
  });

  it("JOB-178: the poster's Withdraw offer confirm, in English and in Spanish", async () => {
    render(<WithdrawHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Withdraw offer" }));
    expect(await screen.findByText("Withdraw your offer?")).toBeTruthy();
    expect(screen.getByText("Andre won't be able to accept it. Your job opens to other Helprs again, and your payment stays with the job.")).toBeTruthy();
    cleanup();
    await spanish();
    render(<WithdrawHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Retirar oferta" }));
    expect(await screen.findByText("¿Retirar su oferta?")).toBeTruthy();
    expect(screen.getByText("Andre ya no podrá aceptarla. Su trabajo se abre otra vez para otros Helprs y su pago se queda con el trabajo.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Withdraw|won't be able|Cancel\b/);
  });

  it("JOB-178 / JOB-182: the whole direct-offer banner reads Spanish, its X says what it stops", async () => {
    banner();
    expect(screen.getByText("They’ll have 24 hours to accept before this job opens to all Helprs.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop offering this job to Lexi L." })).toBeTruthy();
    cleanup();
    await spanish();
    const { container } = banner();
    expect(screen.getByText("Le está ofreciendo este trabajo a Lexi L.")).toBeTruthy();
    expect(screen.getByText("Tiene 24 horas para aceptar antes de que el trabajo se abra para todos los Helprs.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dejar de ofrecerle este trabajo a Lexi L." })).toBeTruthy();
    expect(screen.getByText("Tiempo para aceptar")).toBeTruthy(); // JOB-191 (same train): "Time to accept"
    expect(container.textContent).not.toMatch(/They['’]ll have|accept before|First look|hours\b/);
  });

  it("JOB-178: the accept gate pop-up and its words read Spanish", async () => {
    await spanish();
    wrap(<AwardGateDialog open onOpenChange={() => {}} reason="helper_payout_setup_incomplete" pendingMissing={["payout_setup", "stripe_id"]} />);
    expect(await screen.findByText("Gracias por aceptar")).toBeTruthy();
    expect(screen.getByText("Cuenta de pagos conectada")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Más tarde" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Thanks for accepting|Payout account connected|not booked yet|Later\b|Needed/);
    expect(awardBlockCopy("helper_identity_unverified").title).toBe("Verifique su identificación con Stripe");
    expect(acceptPendingCopy(["payout_setup", "stripe_id"]).body).toMatch(/^Todavía no tiene el trabajo\. Para aceptarlo del todo, agregue su banco y verifique/);
    expect(pendingAcceptStatus(["stripe_id"]).headline).toBe("Todavía no lo aceptó: falta verificar su identificación con Stripe.");
  });

  it("JOB-178: the accept gate's English is unchanged (and has no em dash)", () => {
    expect(acceptPendingCopy(["payout_setup"]).body).toBe("You're not booked yet. To fully accept, add your bank. As soon as that's done, your accept goes through and we let the person who posted the job know.");
    expect(enJobsHelpr["jh.gate.pendBoth"]).toBe(acceptPendingCopy(["payout_setup", "stripe_id"]).body);
    expect(enJobsHelpr["jh.gate.pendId"]).toBe(acceptPendingCopy(["stripe_id"]).body);
    expect(enJobsHelpr["jh.gate.pendOther"]).toBe(acceptPendingCopy([]).body);
    expect(enJobsHelpr["jh.gate.waitBoth"]).toBe(pendingAcceptStatus(["payout_setup", "stripe_id"]).headline);
    expect(awardBlockCopy("helper_unknown").body).not.toContain("\u2014");
  });

  // Q4-71 (JOB-345) gave this pop-up its own mny.hp.* keys on the train; the jh.payout.* keys stay (append-only).
  it("JOB-178: the you're-hired payout pop-up reads Spanish", async () => {
    await spanish();
    wrap(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    expect(await screen.findByText("Lo contrataron.")).toBeTruthy();
    expect(screen.getByText("El trabajo es suyo. Su pago por este trabajo se guarda seguro hasta que su cuenta de pagos esté lista.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entendido" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/You're hired|The job is yours|\bOK\b/);
  });

  it("JOB-178: the Offer sent and You're hired sheets read Spanish", async () => {
    await spanish();
    wrap(<PaymentHeldDialog side="poster" who={{ name: "Andre Lee", dateNeeded: null }} onClose={() => {}} />);
    expect(await screen.findByText("Oferta enviada")).toBeTruthy();
    for (const w of ["Louisiana Helpr guarda el pago hasta que termine el trabajo.", "Usted envió la oferta", "Andre acepta", "Le avisamos cuando Andre conteste", "Después se le paga a Andre"]) {
      expect(screen.getByText(w), w).toBeTruthy();
    }
    expect(document.body.textContent).not.toMatch(/Offer sent|You sent|accepts|We'll let you know|is paid|Got it/);
    cleanup();
    wrap(<PaymentHeldDialog side="helpr" who={{ name: "Lexi Lombas", dateNeeded: null }} onClose={() => {}} />);
    expect(await screen.findByText("Ya tiene el trabajo")).toBeTruthy();
    expect(document.body.textContent).toContain("Lexi le dio el trabajo. Louisiana Helpr guarda el pago");
    expect(document.body.textContent).not.toMatch(/You're hired|picked you|The payment is held|Got it/);
  });

  it("JOB-178: the double-booking line reads Spanish, with a Spanish date", async () => {
    // English leaves the year off a date of the current year, so the clock is fixed beside the clash.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T15:00:00Z"));
    onTestFinished(() => void vi.useRealTimers());
    const clash = { otherJobId: "j2", otherTitle: "Fence", otherDate: "2026-12-06", otherStartTime: "09:00:00" };
    expect(scheduleClashText(clash)).toMatch(/^You're also booked for "Fence" \(Dec 6 at 9:00 AM\) at an overlapping time\./);
    await spanish();
    expect(scheduleClashText(clash)).toBe('También tiene "Fence" (dom 6 dic, 9:00 AM) a una hora que se cruza con esta. Abra cualquiera de los dos trabajos y toque "Pedir otra fecha u hora".');
    expect(scheduleClashText({ ...clash, otherTitle: null, otherDate: null, otherStartTime: null }))
      .toBe('También tiene otro trabajo a una hora que se cruza con esta. Abra cualquiera de los dos trabajos y toque "Pedir otra fecha u hora".');
  });

  it("JOB-178: the files are on the dictionary guard's list", () => {
    const guard = readFileSync(join(REPO, "src/test/spanishScreensUseDictionary.test.ts"), "utf8");
    for (const f of ["ResponseDeadlineDialog.tsx", "appliedJobCard/OfferedActions.tsx", "post-job/DirectOfferBanner.tsx", "jobPage/useWithdrawOffer.tsx", "components/AwardGateDialog.tsx", "HiredPayoutSetupDialog.tsx", "IdentityPromptCard.tsx", "PaymentHeldDialog.tsx"]) {
      expect(guard, f).toMatch(new RegExp(`^  "src/[\\w/-]*${f.replace(/[./]/g, (c) => `\\${c}`)}",`, "m"));
    }
  });
});

describe("JOB-182 / FTU-0200 (review): Saved Helprs and the saved-Helpr push use the one name", () => {
  const saved = {
    helper_id: "00000000-0000-4000-8000-0000000000a1", full_name: "Lexi Lombas", avatar_url: null, bio: null, parish: null, skills: null,
    saved_at: "2026-08-01T12:00:00Z", completed_jobs_together: 0, last_job_at: null, private_note: null,
  };
  const savedCard = () => wrap(
    <SavedHelperCard h={saved} editingNoteFor={null} noteDraft="" setNoteDraft={vi.fn()} savingNote={false} openNoteEditor={vi.fn()} cancelNoteEditor={vi.fn()} saveNote={vi.fn()} handleRemove={vi.fn()} />,
  );

  it("JOB-182 / FTU-0200: the Saved Helprs card says Offer Lexi a job (and Spanish)", async () => {
    savedCard();
    expect(screen.getByRole("button", { name: "Offer Lexi a job" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Offer a job" })).toBeNull();
    cleanup();
    await spanish();
    savedCard();
    expect(screen.getByRole("button", { name: "Ofrecerle un trabajo a Lexi" })).toBeTruthy();
  });

  it("FTU-0200: the saved-Helpr push says offer them a job, and has its Spanish", () => {
    const fn = readFileSync(join(REPO, "supabase/functions/saved-helper-availability-push/index.ts"), "utf8");
    expect(fn).toContain("message: `${helperName} has new openings. Tap to offer them a job.`,");
    expect(fn).not.toMatch(/direct offer\./);
    expect(noticeInSpanish("Lexi has new openings. Tap to offer them a job.")).toBe("Lexi tiene horarios libres. Toque para ofrecerle un trabajo.");
    expect(noticeInSpanish("Lexi updated availability")).toBe("Lexi actualizó su disponibilidad");
  });
});

describe("Spanish offer-card notes say 'no cuenta como falta', never 'sin falta'", () => {
  it("both notes read plainly", () => {
    expect(esJobsHelpr["jh.offer.beforeStartNote"]).toBe("Conteste antes de que empiece el trabajo. Acepte o no, no cuenta como falta.");
    expect(esJobsHelpr["jh.offer.reopensNote"]).toBe("Si no contesta a tiempo, el trabajo vuelve a estar abierto para todos. No cuenta como falta.");
    for (const k of ["jh.offer.beforeStartNote", "jh.offer.reopensNote"] as const) expect(esJobsHelpr[k], k).not.toMatch(/sin falta/i);
  });
});

describe("JOB-174: an offer the Helpr has not accepted is not a booking", () => {
  const defs = effectiveDefs(join(REPO, "supabase/migrations"));
  const flat = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "").replace(/\s+/g, " ");

  it("JOB-174: the rule and both schedule-change checks count a solo job only once the Helpr accepted it", () => {
    expect(flat("helpr_booking_clashes")).toMatch(/j\.helper_id = p_helper_id AND j\.status::text IN \('accepted', 'in_progress'\) AND j\.helper_confirmed_at IS NOT NULL AND j\.helper_completed_at IS NULL/);
    for (const f of ["request_job_schedule_change", "respond_job_schedule_change"]) {
      expect(flat(f), f).toMatch(/o\.helper_id = v_job\.helper_id AND o\.status::text IN \('accepted', 'in_progress'\) AND o\.helper_confirmed_at IS NOT NULL AND o\.helper_completed_at IS NULL/);
    }
  });

  it("JOB-174: the notice trigger also fires when the accept is stamped, and never before it", () => {
    // Each piece is read from the NEWEST migration that states it (the schedule-change functions were restated later).
    const mig = (f: string) => blankSqlComments(readFileSync(join(REPO, "supabase/migrations", f), "utf8"));
    const newestWith = (needle: string) => migrationFiles(join(REPO, "supabase/migrations")).filter((f) => readFileSync(join(REPO, "supabase/migrations", f), "utf8").includes(needle)).pop() ?? "";
    const trigSql = mig(newestWith("CREATE TRIGGER zz_notify_helpr_of_booking_clash"));
    const trig = trigSql.slice(trigSql.lastIndexOf("CREATE TRIGGER zz_notify_helpr_of_booking_clash"));
    expect(trig).toMatch(/AFTER UPDATE OF helper_id, status, date_needed, start_time, estimated_hours, helper_confirmed_at ON public\.jobs/);
    expect(trig).toMatch(/AND NEW\.helper_confirmed_at IS NOT NULL/);
    expect(trig).toMatch(/OR OLD\.helper_confirmed_at IS NULL/);
    // Each function is restated with the same grants: the raw rule stays service_role only.
    const grantsOf = (fn: string) => mig(defs.get(fn)?.file ?? "");
    expect(grantsOf("helpr_booking_clashes")).toMatch(/REVOKE ALL ON FUNCTION public\.helpr_booking_clashes\(uuid\) FROM PUBLIC, anon, authenticated;/);
    expect(grantsOf("request_job_schedule_change")).toMatch(/REVOKE ALL ON FUNCTION public\.request_job_schedule_change\(uuid, date, time\) FROM PUBLIC, anon;/);
    expect(grantsOf("respond_job_schedule_change")).toMatch(/REVOKE ALL ON FUNCTION public\.respond_job_schedule_change\(uuid, boolean\) FROM PUBLIC, anon;/);
  });
});

describe("FTU-1775: a seller's profile opened from Declutter", () => {
  it("FTU-1775: shows no Offer a job button, in the masthead or the phone bar", () => {
    const src = blankComments(readFileSync(join(REPO, "src/pages/user/UserProfile.tsx"), "utf8"));
    expect(src).toContain("const declutterFirst = searchParams.get(PROFILE_FROM_PARAM) === PROFILE_FROM_DECLUTTER;");
    expect(src).toContain("showInvite={!isOwnProfile && !!currentUserId && !declutterFirst}");
    const bars = src.match(/<InviteToJobBar [^>]*\/>/g) ?? [];
    expect(bars).toHaveLength(1);
    expect(src).toContain("{!isOwnProfile && currentUserId && !declutterFirst && <InviteToJobBar userId={userId!} firstName={inviteFirstName} />}");
  });
});
