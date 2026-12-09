/**
 * Fix queue 12-03, packet Q3-23 (Jobs: the hired steps, the empty tabs, the pending card, reviews, settings, no-show).
 *
 * - FTU-0510 / FTU-0323: the "You're hired" sheet walks the whole job day with the numbers the app enforces, and it
 *   opens after the payout pop-up closes, so a first-time Helpr sees it too. Help has the same list, linked from the
 *   confirmed card.
 * - FTU-0249 / FTU-0337 / FTU-1131: the empty Posted tab says how hiring works; the empty Working tab says what lands
 *   there; the panel and the Jobs feed's empty words read Spanish in Spanish.
 * - FTU-0325: a pending application waits on the poster to pick a Helpr, never on a "reply", and says what happens next.
 * - FTU-0421: the review box says the words are public, held until both review, and final; the Job done prompt confirms.
 * - FTU-0428: the Reviews tab's empty line speaks to posters and Declutter sellers too.
 * - FTU-0628: Jobs settings has an intro line and plain row lines.
 * - FTU-0516: the 2-hour reminder names the real path to Directions (More), in both languages.
 * - FTU-0382: a no-show repost whose date has passed says to pick a new date or cancel, and the page drops Share.
 * - FTU-1714: past the approve window the page's line no longer reads as a warning and says where "Something's not
 *   right" is (the top bar's ••• button, which has no text, so never "More"; owner pick 11-08 JP2 keeps it in the
 *   menu), in both languages. The Posted card's countdown says the same thing in a plain box, not a red one.
 *
 * @mutate src/components/job-card/PaymentHeldDialog.tsx |     { key: "start", label: wordInLang("jw.hired.start", "Add a before photo, then tap Start working"), state: "later" as const }, |
 * @mutate src/components/job-card/PaymentHeldDialog.tsx |       detail: idCheckOn\n | detail: true\n
 * @mutate src/components/job-card/PaymentHeldDialog.tsx |       label: wordInLang("jw.hired.paid", "You get paid"), |       label: "You get paid",
 * @mutate src/pages/info/helpCenter/helpCenterContentEs.ts | horas antes del inicio${identityCheckOn() ? ", cuando su identificación ya esté verificada" : ""}. | horas antes del inicio, cuando su identificación ya esté verificada.
 * @mutate src/components/dashboard/EmptyFeedActions.tsx | secondary={{ label: wordInLang("jh.empty.notifyWhenLands", "Notify me when one lands"), | secondary={{ label: "Notify me when one lands",
 * @mutate src/components/reviewPanel/reviewLiveNow.ts | wordInLang("rv.sentHeld", "Review sent. They'll see it once they review you too, or in 14 days.") | "Review sent. They'll see it once they review you too, or in 14 days."
 * @mutate src/lib/helpSuggestions.ts | helpQuestionAnchor("Finding Work", 1) | helpQuestionAnchor("Finding Work", 0)
 * @mutate src/components/job-card/ActivityOfferDialogs.tsx | { actions.hiredPayout?.close(); actions.setPaymentHeldSide("helpr"); } | { actions.hiredPayout?.close(); }
 * @mutate src/components/job-card/ActivityEmptyState.tsx | : wordInLang("jw.emptyWorkingTitle", "You haven't applied to any jobs yet")) | : "No jobs yet")
 * @mutate src/components/job-card/jobStatusLine.ts |   applied: (n) => inLang("cl.hn.applied", `Waiting for ${n} to pick a Helpr`, { name: n }), |   applied: (n) => `${n} hasn't replied yet`,
 * @mutate src/components/tracker/jobNextStep.ts |     if (o.noShowRepostedOn != null && o.noShowStartPassed) return | if (false) return
 * @mutate src/pages/jobs/jobPage/reviewTimeLeft.ts | if (ms <= 0) return t("jl.approveLateV2"); | if (ms <= 0) return t("jl.approveLate");
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | label: t("jp.notRight"), go: posterActions.notRight | label: "Something's not right", go: posterActions.notRight
 * @mutate src/lib/i18n/enJobLines.ts | Something wrong? Tap ••• at the top, then Something's not right. | Something wrong? Tap More, then Something's not right.
 * @mutate src/lib/i18n/esJobLines.ts | Toque los ••• arriba y luego Algo no está bien. | Toque Más y luego Algo no está bien.
 * @mutate src/components/job-card/DeadlineCountdown.tsx | const colorClasses = isExpired && calmWhenExpired | const colorClasses = isExpired && false
 * @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx | expiredText={wordInLang("jp.approveLateCard", | expiredText={("You can still approve. Helpr support will check in, and your payment stays held.",
 * @mutate src/components/reviewPanel/ReviewQuestionCard.tsx |         placeholder={wordInLang("rv.placeholderPublic", "Add a few words (shown on their profile)")} |         placeholder="Add a few words (optional)"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_k: string, fn: () => void) => fn, gatedProps: () => ({}) }) }));
const toastCalls = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/toastPolicy", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  confirmConsequential: (msg: string) => { toastCalls.push(msg); },
}));
const reviewRead = vi.hoisted(() => ({ visibleAt: null as string | null }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: { feedback_visible_at: reviewRead.visibleAt }, error: null });
  chain.then = (resolveFn: (v: unknown) => void) => resolveFn({ data: [], error: null });
  return { supabase: { from: () => chain, rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) } } };
});
vi.mock("@/components/payouts/HiredPayoutSetupDialog", () => ({
  HiredPayoutSetupDialog: ({ onOpenChange }: { onOpenChange: (o: boolean) => void }) => (
    <button type="button" onClick={() => onOpenChange(false)}>Not now</button>
  ),
}));

const { PaymentHeldDialog } = await import("@/components/job-card/PaymentHeldDialog");
const { ActivityOfferDialogs } = await import("@/components/job-card/ActivityOfferDialogs");
const { ActivityEmptyState } = await import("@/components/job-card/ActivityEmptyState");
const { helperStatusLine } = await import("@/components/job-card/jobStatusLine");
const { jobNextStep } = await import("@/components/tracker/jobNextStep");
const { ReviewQuestionCard } = await import("@/components/reviewPanel/ReviewQuestionCard");
const { sayReviewSent } = await import("@/components/reviewPanel/reviewLiveNow");
const { FAQ_SECTIONS } = await import("@/pages/info/helpCenter/helpCenterContent");
const { FAQ_SECTIONS_ES } = await import("@/pages/info/helpCenter/helpCenterContentEs");
const { enJobsHelpr } = await import("@/lib/i18n/enJobsHelpr");
const { esJobsHelpr } = await import("@/lib/i18n/esJobsHelpr");
const { enJobsSettings } = await import("@/lib/i18n/enJobsSettings");
const { esJobsSettings } = await import("@/lib/i18n/esJobsSettings");
const { JOBS_SETTINGS_GROUPS } = await import("@/components/profile/profileLanding/jobsSettingsGroups");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
const { setIdentityCheckOn } = await import("@/lib/identityCheckSwitch");
const { EmptyFeedActions } = await import("@/components/dashboard/EmptyFeedActions");
const { FIRST_JOB_DAY_HELP_HREF } = await import("@/lib/helpSuggestions");
const { noticeInSpanish } = await import("../../../supabase/functions/_shared/noticeEs");

afterEach(() => { cleanup(); __resetLangForTests(); setIdentityCheckOn(false); toastCalls.length = 0; });

const ROOT = resolve(__dirname, "../../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const wrap = (node: ReactNode) => render(<MemoryRouter>{node}</MemoryRouter>);

describe("FTU-0510 / FTU-0323: the 'You're hired' sheet is the whole job day, and every new Helpr sees it", () => {
  it("FTU-0510: walks confirm, On my way (2 hours, ID), arrival, before photo, after photo (30 minutes), approval and pay", () => {
    setIdentityCheckOn(true);
    render(<PaymentHeldDialog side="helpr" who={{ name: "Dana Guidry", dateNeeded: "2099-03-05", jobId: "j1" }} onClose={() => {}} />);
    const sheet = screen.getByTestId("what-next-sheet");
    const steps = within(sheet).getAllByRole("listitem").map((s) => s.textContent ?? "");
    expect(steps.length).toBeGreaterThan(5);
    const text = steps.join(" | ");
    expect(text).toContain("offered to other Helprs");
    expect(text).toMatch(/I'm on my way.*turns on 2 hours before the start, once your ID is checked/);
    expect(text).toContain("Tap \"I've arrived\"");
    expect(text).toContain("Dana confirms it, unless your location already did.");
    expect(text).toContain("Add a before photo, then tap Start working");
    expect(text).toContain("You can mark it done 30 minutes after you arrive.");
    expect(text).toContain("Dana has 24 hours to approve it. You're paid 3 days after that, and your bank shows it within 2 business days.");
    expect(sheet.textContent).not.toMatch(/—/);
  });

  const hiredSteps = () => within(screen.getByTestId("what-next-sheet")).getAllByRole("listitem").map((s) => s.textContent ?? "").join(" | ");

  it("FTU-0510 (review): with the identity_check switch off, the sheet promises no ID step", () => {
    setIdentityCheckOn(false);
    render(<PaymentHeldDialog side="helpr" who={{ name: "Dana Guidry", dateNeeded: "2099-03-05", jobId: "j1" }} onClose={() => {}} />);
    const text = hiredSteps();
    expect(text).toContain("It turns on 2 hours before the start. Dana sees you're coming.");
    expect(text).not.toMatch(/\bID\b/);
  });

  it("FTU-0510 (review): in Spanish every step reads Spanish, and the ID clause follows the switch", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    setIdentityCheckOn(false);
    render(<PaymentHeldDialog side="helpr" who={{ name: "Dana Guidry", dateNeeded: null, jobId: "j1" }} onClose={() => {}} />);
    let text = hiredSteps();
    expect(text).toContain("Usted aceptó");
    expect(text).toContain("Confirme el día antes");
    expect(text).toContain("Se activa 2 horas antes del inicio. Dana ve que usted va en camino.");
    expect(text).toContain("Toque \"Ya llegué\"");
    expect(text).toContain("Agregue una foto de antes y toque Empezar a trabajar");
    expect(text).toContain("Puede marcarlo como hecho 30 minutos después de llegar.");
    expect(text).toContain("Le pagan");
    expect(text).toContain("Dana tiene 24 horas para aprobarlo. Se le paga 3 días después, y su banco lo muestra en un plazo de 2 días hábiles.");
    expect(text).not.toMatch(/identificación|You accepted|Today|Tap |Add a|You get paid|business days|sees you're coming/);
    cleanup();
    setIdentityCheckOn(true);
    render(<PaymentHeldDialog side="helpr" who={{ name: null, dateNeeded: null, jobId: "j1" }} onClose={() => {}} />);
    text = hiredSteps();
    expect(text).toContain("Se activa 2 horas antes del inicio, cuando su identificación ya esté verificada. La persona que lo publicó ve que usted va en camino.");
  });

  it("FTU-0510 (review): Help's answer names the ID step only while the switch is on, in both languages", () => {
    const en = () => FAQ_SECTIONS.find((s) => s.topic === "Finding Work")!.items.find((i) => i.q.startsWith("Your first job:"))!.a;
    const es = () => FAQ_SECTIONS_ES.find((s) => s.topic === "Finding Work")!.items.find((i) => i.q.startsWith("Su primer trabajo:"))!.a;
    setIdentityCheckOn(false);
    expect(en()).toContain("turns on 2 hours before the job starts. When you get there");
    expect(en()).not.toMatch(/\bID\b/);
    expect(es()).toContain("se activa 2 horas antes del inicio. Al llegar");
    expect(es()).not.toMatch(/identificación/);
    setIdentityCheckOn(true);
    expect(en()).toContain("turns on 2 hours before the job starts, once your ID is checked.");
    expect(es()).toContain("se activa 2 horas antes del inicio, cuando su identificación ya esté verificada.");
  });

  it("FTU-0323: closing the payout pop-up opens the 'You're hired' steps", async () => {
    const setPaymentHeldSide = vi.fn();
    const actions = {
      awardBlockReason: null, paymentHeldSide: null, paymentHeldWho: null, setPaymentHeldSide,
      hiredPayout: { open: true, close: vi.fn(), offer: vi.fn() },
    } as unknown as Parameters<typeof ActivityOfferDialogs>[0]["actions"];
    wrap(<ActivityOfferDialogs actions={actions} />);
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(actions.hiredPayout?.close).toHaveBeenCalled();
    expect(setPaymentHeldSide).toHaveBeenCalledWith("helpr");
  });

  it("FTU-0323: when the payout pop-up opens, the accept still hands the sheet this job (both accept paths)", () => {
    const src = code("src/components/job-card/activityActions/useOfferHandlers.ts");
    const elses = src.match(/\} else \{\s*setPaymentHeldWho\(\{ name: null, dateNeeded: null, jobId: app\.job_id \}\);\s*\}/g) ?? [];
    expect(elses.length).toBe(2);
  });

  it("FTU-0510: Help has 'Your first job: how the day works' in both languages, and the confirmed card links to it", () => {
    const work = FAQ_SECTIONS.find((s) => s.topic === "Finding Work")!;
    const q = work.items.find((i) => i.q.startsWith("Your first job:"));
    expect(q?.a).toContain("2 hours before the job starts");
    expect(q?.a).toContain("30 minutes after you arrive");
    const es = FAQ_SECTIONS_ES.find((s) => s.topic === "Finding Work")!;
    expect(es.items.some((i) => i.q.startsWith("Su primer trabajo:"))).toBe(true);
    const confirmed = code("src/pages/jobs/appliedJobCard/ConfirmedSection.tsx");
    expect(confirmed).toContain("navigate(FIRST_JOB_DAY_HELP_HREF)");
    // The chip opens the question itself: its anchor is this item's place in Finding Work, in both languages.
    expect(FIRST_JOB_DAY_HELP_HREF).toBe("/help#faq-finding-work-q2");
    expect(work.items[1].q).toBe("Your first job: how the day works");
    expect(es.items[1].q).toBe("Su primer trabajo: cómo es el día");
    expect(confirmed).toMatch(/key="how-the-day-works"[\s\S]{0,120}label=\{wordInLang\("jw\.howTheDayWorks", "How the day works"\)\}/);
  });
});

describe("FTU-0249 / FTU-0337 / FTU-1131: the empty Posted and Working tabs", () => {
  const empty = (tab: "posted" | "applied") => wrap(
    <ActivityEmptyState tab={tab} loadError={false} postedJobsCount={0} appliedAppsCount={0} statusFilter="all" hasSearch={false}
      onRetry={vi.fn()} onNavigate={vi.fn()} />,
  );

  it("FTU-0249: Posted says how hiring works (what a job is, who does it, when you pay)", () => {
    empty("posted");
    expect(screen.getByText("Nothing posted yet")).toBeTruthy();
    // Q3-30 (V-125 / V-136) rewrote the body: what a job is, who does it, when the money moves.
    expect(screen.getByText("Need a hand? Post a job, like mowing, moving or cleaning, and local people can offer to do it. You pay when you hire (by card) or when you post (by bank).")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Post a job" })).toBeTruthy();
  });

  it("FTU-0337: Working says what collects there, not 'No jobs yet'", () => {
    empty("applied");
    expect(screen.queryByText("No jobs yet")).toBeNull();
    expect(screen.getByText("You haven't applied to any jobs yet")).toBeTruthy(); // V-136 (Q3-30)
    expect(screen.getByText(/^Neighbors post paid jobs like moving furniture or yard work\./)).toBeTruthy();
  });

  it("FTU-1131: in Spanish the panel, the Jobs feed's and the guest's empty words have no English left", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    empty("posted");
    expect(screen.getByText("Todavía no ha publicado nada")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Publicar un trabajo" })).toBeTruthy();
    cleanup();
    empty("applied");
    expect(screen.getByText("Todavía no se ha postulado a ningún trabajo")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ver trabajos" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Browse jobs|You haven't applied|Neighbors post/);
    expect(esJobsHelpr["jh.empty.newJobsShowUp"]).toBe("Los trabajos nuevos aparecen aquí a medida que se publican.");
    const feed = code("src/components/dashboard/BrowseTasksFeed.tsx");
    expect(feed).toContain('"New jobs show up here as people post them.": "jh.empty.newJobsShowUp"');
    expect(feed).toContain('wordInLang("jh.empty.allLocations", "Show all locations")');
    const guest = code("src/components/dashboard/GuestEmptyStateActions.tsx");
    expect(guest).toContain('wordInLang("g.notifyWorkLands", "Notify me when work lands")');
    expect(guest).toContain('wordInLang("g.declutterWhileYouWait", "Browse used items for sale (Declutter)")');
  });

  it("FTU-1131 (review): the Jobs feed's empty buttons read Spanish in Spanish, with no English left", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    wrap(<EmptyFeedActions onNotify={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Publicar un trabajo" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Avisarme cuando haya uno/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Post a job|Notify me when one lands/);
    cleanup();
    __resetLangForTests();
    wrap(<EmptyFeedActions onNotify={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Post a job" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Notify me when one lands/ })).toBeTruthy();
  });
});

describe("FTU-0325: a pending application", () => {
  const app = { id: "a1", status: "pending", job_id: "j1", posterName: "Sam Lee", expires_at: "2099-01-01T00:00:00Z", job: { id: "j1", status: "open", date_needed: "2099-01-05" } };
  it("FTU-0325: waits on the poster to pick a Helpr, never a 'reply'", () => {
    const line = helperStatusLine(app as unknown as Parameters<typeof helperStatusLine>[0]).detail;
    expect(line).toBe("Waiting for Sam to pick a Helpr");
    expect(line).not.toMatch(/replied/);
  });
  it("FTU-0325: the expanded card says what happens next", () => {
    const src = code("src/pages/jobs/appliedJobCard/PendingApplicationSection.tsx");
    expect(src).toContain("you'll get an offer here to accept or decline. Nothing is booked until you accept.");
  });
});

describe("FTU-0421: reviews say they are public, held, and final", () => {
  it("FTU-0421: the box says it shows on their profile, and who sees it when", () => {
    render(<ReviewQuestionCard question="How did Andre do?" rating={0} onRating={() => {}} tags={[]} feedback="" onFeedback={() => {}} otherName="Andre" />);
    expect(screen.getByPlaceholderText("Add a few words (shown on their profile)")).toBeTruthy();
    expect(screen.getByText("Andre won't see your review until they leave theirs, or after 14 days. You can't change it once it's sent.")).toBeTruthy();
  });
  it("FTU-0421: the Job done prompt confirms the review it sent, held or live", async () => {
    reviewRead.visibleAt = "2099-01-01T00:00:00Z";
    await sayReviewSent("r1");
    reviewRead.visibleAt = new Date().toISOString();
    await sayReviewSent("r2");
    expect(toastCalls).toEqual(["Review sent. They'll see it once they review you too, or in 14 days.", "Your reviews are both live now."]);
    expect(code("src/components/CompletionPrompts.tsx")).toContain("if (insertedId) void sayReviewSent(insertedId);");
  });
  it("FTU-0421 (review): the toast reads Spanish for a Spanish reader", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    reviewRead.visibleAt = "2099-01-01T00:00:00Z";
    await sayReviewSent("r1");
    reviewRead.visibleAt = new Date().toISOString();
    await sayReviewSent("r2");
    expect(toastCalls).toEqual(["Reseña enviada. La verán cuando le dejen la suya, o en 14 días.", "Sus reseñas ya están publicadas."]);
  });
});

describe("FTU-0428 / FTU-0628: plain words", () => {
  it("FTU-0428: the Reviews tab's empty line names jobs and Declutter sales, in both languages", () => {
    expect(enJobsHelpr["jh.r.noneBody"]).toMatch(/^After a job or a Declutter sale, the other person can rate you\./);
    expect(esJobsHelpr["jh.r.noneBody"]).toMatch(/Declutter/);
    expect(code("src/components/profile/ReviewsTab.tsx")).toContain('wordInLang("jh.r.noneBody", "After a job or a Declutter sale');
  });
  it("FTU-0628: Jobs settings has an intro and no jargon row lines", () => {
    expect(enJobsSettings["jset.intro"]).toBe("Tools for the jobs you post and the jobs you do. All optional.");
    expect(esJobsSettings["jset.intro"]).toBeTruthy();
    expect(code("src/pages/jobs/JobsSettings.tsx")).toContain('{t("jset.intro")}');
    const lines = JOBS_SETTINGS_GROUPS.flatMap((g) => g.items.map((i) => i.desc)).join(" | ");
    expect(lines).not.toMatch(/signal|direct offer|instant payment|verified earnings/);
    expect(Object.values(enJobsSettings).join(" | ")).not.toMatch(/signal|direct offer/);
  });
});

describe("FTU-0516: the 2-hour reminder says where Directions is", () => {
  it("FTU-0516: the newest sweep_helpr_start_reminders says More, then Directions, and Spanish has both forms", () => {
    const dir = resolve(ROOT, "supabase/migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const defs = files.filter((f) => /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.sweep_helpr_start_reminders\s*\(/i.test(blankSqlComments(readFileSync(resolve(dir, f), "utf8"))));
    expect(defs.length).toBeGreaterThan(2);
    const newest = blankSqlComments(readFileSync(resolve(dir, defs[defs.length - 1]), "utf8"));
    expect(newest).toContain("Tap to open the job, then More, then Directions.");
    expect(newest).not.toContain("Tap for directions.");
    expect(noticeInSpanish('"Mow" starts at 2:00 PM at 12 Oak St. Tap to open the job, then More, then Directions.')).toBe('"Mow" empieza a las 2:00 PM en 12 Oak St. Toque para abrir el trabajo, luego Más, luego Cómo llegar.');
    expect(noticeInSpanish('"Mow" starts at 2:00 PM. Tap to open the job, then More, then Directions.')).toBe('"Mow" empieza a las 2:00 PM. Toque para abrir el trabajo, luego Más, luego Cómo llegar.');
  });
});

describe("FTU-0382: a no-show repost whose date has passed", () => {
  const progress = { stage: 0, unpaid: false, word: null, next: null, waitingOnYou: false } as unknown as Parameters<typeof jobNextStep>[0];
  it("FTU-0382: says pick a new date or cancel, never 'waiting for Helprs to apply'", () => {
    const stale = jobNextStep(progress, { side: "poster", noShowRepostedOn: "Sat, Nov 1", noShowStartPassed: true });
    expect(stale?.text).toBe("No-show reported. Pick a new date to repost it, or cancel for a full refund.");
    expect(stale?.body).toContain("Edit job");
    expect(JSON.stringify(stale)).not.toMatch(/waiting for Helprs/);
    const moved = jobNextStep(progress, { side: "poster", noShowRepostedOn: "Sat, Nov 1", noShowStartPassed: false });
    expect(moved?.by).toBe("waiting for Helprs to apply");
  });
  it("FTU-0382: the page drops Share on it, and the report sheet says the next step and the automatic refund", () => {
    expect(code("src/pages/jobs/jobPage/JobPage.tsx")).toContain("!(noShowAt != null && hasJobStarted(job.date_needed, job.start_time ?? null))");
    expect(code("src/pages/jobs/jobPage/JobPageParts.tsx")).toContain("noShowStartPassed: noShowRepostedOn != null && hasJobStarted(job.date_needed, job.start_time ?? null)");
    const dialog = code("src/components/job-card/NoShowDialog.tsx");
    expect(dialog).toContain("Next, pick a new date so Helprs can see it again, or cancel and get your money back. Our team is told.");
    expect(dialog).not.toContain("If you do neither");
  });
});

describe("FTU-1714: the 'done, waiting for you' line past the approve window", () => {
  afterEach(() => __resetLangForTests());
  it("FTU-1714: says check the work and where Something's not right is, never 'your payment stays held'", async () => {
    const { reviewTimeLeft } = await import("@/pages/jobs/jobPage/reviewTimeLeft");
    const now = Date.parse("2026-11-10T15:00:00Z");
    const line = reviewTimeLeft(now - 60_000, now);
    expect(line).toBe("Check the work, then tap Approve and release. Something wrong? Tap ••• at the top, then Something's not right.");
    expect(line).not.toMatch(/payment stays held/);
    // Review: nothing on the page reads "More". The menu button is a three-dots icon with no text, put in the top bar.
    expect(line).not.toMatch(/\bMore\b/);
    const row = code("src/pages/jobs/jobPage/JobPageActionRow.tsx");
    expect(row).toMatch(/aria-label="More options"[^]*?<MoreHorizontal className="h-5 w-5" aria-hidden \/>/);
    expect(row).toContain("{menuHost && more && createPortal(more, menuHost)}");
    expect(code("src/pages/jobs/jobPage/JobPage.tsx")).toContain("], { noCardSteps: continueDay.doneAhead, menuHost })}");
    // The line's promise holds: the page's More list carries "Something's not right", in the reader's language.
    expect(code("src/pages/jobs/jobPage/JobPage.tsx")).toContain('{ key: "not-right", label: t("jp.notRight"), go: posterActions.notRight, inMenu: true }');
    const { t: say } = await import("@/lib/i18n/language");
    await import("@/lib/i18n/enJobPoster"); // the page loads this table; so does the reader's English here
    const { NOT_RIGHT_LABEL } = await import("@/lib/releaseCopy");
    expect(say("jp.notRight")).toBe(NOT_RIGHT_LABEL);
    setLang("es");
    await ensureLangLoaded("es");
    expect(reviewTimeLeft(now - 60_000, now)).toBe("Revise el trabajo y luego toque Aprobar y pagar. ¿Algo está mal? Toque los ••• arriba y luego Algo no está bien.");
    expect(reviewTimeLeft(now - 60_000, now)).not.toMatch(/\bMás\b/);
    // FTU-1714 (review): the Spanish line names "Algo no está bien", so the Spanish menu item must read exactly that.
    const { esJobPoster } = await import("@/lib/i18n/esJobPoster");
    expect(esJobPoster["jp.notRight"]).toBe("Algo no está bien");
    expect(say("jp.notRight")).toBe(esJobPoster["jp.notRight"]);
    expect(reviewTimeLeft(now - 60_000, now)).toContain(esJobPoster["jp.notRight"]);
  });
});

describe("FTU-1714 (review): the Posted card says the same thing past the approve window", () => {
  afterEach(() => __resetLangForTests());
  it("FTU-1714: the card's expired line says check the work and Something's not right, in both languages", async () => {
    const src = code("src/pages/posts/postedJobCard/steps/InProgressStep.tsx");
    expect(src).toContain('expiredText={wordInLang("jp.approveLateCard", "Check the work, then approve. Something wrong? Tap Something\'s not right.")}');
    expect(src).not.toContain("Helpr support will check in, and your payment stays held.");
    // The line's promise holds: the card's own chip reads Something's not right, in the reader's language.
    expect(src).toContain('label={wordInLang("jp.notRight", "Something\'s not right")}');
    expect(src).toMatch(/inline\s+calmWhenExpired\s+\/>/);
    const { enJobPoster } = await import("@/lib/i18n/enJobPoster");
    const { esJobPoster } = await import("@/lib/i18n/esJobPoster");
    expect(enJobPoster["jp.approveLateCard"]).toContain(enJobPoster["jp.notRight"]);
    expect(esJobPoster["jp.approveLateCard"]).toBe("Revise el trabajo y luego apruebe. ¿Algo está mal? Toque Algo no está bien.");
    expect(esJobPoster["jp.approveLateCard"]).toContain(esJobPoster["jp.notRight"]);
  });

  it("FTU-1714: past the deadline the card's box is plain, not red", async () => {
    const { default: DeadlineCountdown } = await import("@/components/job-card/DeadlineCountdown");
    const past = new Date(Date.now() - 60_000).toISOString();
    const { container } = render(<DeadlineCountdown deadline={past} expiredText="Check the work, then approve." consequenceText="to review" inline calmWhenExpired />);
    const box = container.querySelector("[data-deadline-countdown]") as HTMLElement;
    expect(box.textContent).toBe("Check the work, then approve.");
    expect(box.className).not.toMatch(/destructive/);
    expect(box.className).toContain("bg-muted/40");
    cleanup();
    // Other countdowns keep the red expired box.
    const red = render(<DeadlineCountdown deadline={past} expiredText="Time's up" consequenceText="to review" inline />);
    expect((red.container.querySelector("[data-deadline-countdown]") as HTMLElement).className).toMatch(/destructive/);
  });
});
