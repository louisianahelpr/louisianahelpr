/**
 * Fix queue 12-03, packet Q3-30 (Jobs: crew jobs and repeating jobs, Posted / Working copy). One test per finding,
 * each named by its id.
 *
 * @mutate src/lib/crewLifecycle.ts | proof_after_urls, poster_confirmed_completion_at, response_deadline"; | proof_after_urls, poster_confirmed_completion_at";
 * @mutate src/lib/crewLifecycle.ts |     ...(slot.response_deadline ? { response_deadline: slot.response_deadline } : {}),\n |
 * @mutate src/components/job-card/jobStatusLine.ts |     case "confirm_spot":\n | case "never_a_wait":\n
 * @mutate src/components/tracker/crewPosterStep.ts | answerBy.getTime() > now ? instantLabel(answerBy.getTime()) : slotLabel | false ? instantLabel(answerBy.getTime()) : slotLabel
 * @mutate src/hooks/useActivityData.ts | helper_completed_at, poster_confirmed_completion_at, response_deadline") | helper_completed_at, poster_confirmed_completion_at")
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx | {step === "confirm" && slot.response_deadline ? ( | {false ? (
 * @mutate src/components/quotes/JobListQuotes.tsx |     return <NoRequestsYet focus={focus} className={className} />; |     return null;
 * @mutate src/pages/post-job/usePostJobForm.ts | (searchParams.get("price") === "quotes" ? "quotes" : "price") | ("price" as PriceMode)
 * @mutate src/components/quotes/JobListQuotes.tsx | className={focus ? "mb-2 text-page-title" : | className={focus ? "mb-2 text-sm font-semibold text-foreground" :
 * @mutate src/components/quotes/JobListQuotes.tsx | className={focus ? `mb-4 rounded-2xl bg-primary/5 p-3 ring-1 ring-primary/20 ${className}` : | className={focus ? `mb-4 ${className}` :
 * @mutate supabase/functions/_shared/notification-templates.ts |       const stamped = f.crewSlotDeadline ?? f.job.response_deadline; |       const stamped = f.job.response_deadline;
 * @mutate src/components/job-card/ActivityEmptyState.tsx | wordInLang("jw.quotesEmptyNoneTitle", "No quote requests yet") | wordInLang("jw.emptyQuotesTitle", "Nothing here yet")
 * @mutate src/components/job-card/ActivityEmptyState.tsx |           ) : quotesEmpty ? ( |           ) : false ? (
 * @mutate src/components/job-card/ActivityEmptyState.tsx | wordInLang("jw.emptyWorkingTitle", "You haven't applied to any jobs yet") | "No jobs yet"
 * @mutate src/components/tracker/JobProgress.tsx | {s === "you" \|\| s === "them" ? problemWord ?? stepDrawn(i) : stepDrawn(i)} | {problemWord ?? stepDrawn(i)}
 * @mutate src/components/tracker/JobProgress.tsx | <AlertTriangle data-step-problem-icon="" className="job-step-cur-icon h-3 w-3 shrink-0" /> | <AlertTriangle className="job-step-wide h-3 w-3 shrink-0" />
 * @mutate src/pages/posts/postedJobCard/posterFaceAction.ts | tone: "secondary", note: t("jp.noShowNote") } | tone: "secondary" }
 * @mutate src/pages/posts/postedJobCard/posterFaceAction.ts | , note: t("jp.shareMyJobNote") } | }
 * @mutate src/pages/posts/postedJobCard/posterFaceAction.ts | shareLabel: opensSheet ? t("jp.shareJob") : t("jp.shareMyJob"), | shareLabel: opensSheet ? t("jp.shareJob") : t("jp.copyJobLink"),
 * @mutate src/components/job-card/jobStatusLine.ts |   const runningLate = posterHelprRunningLate(id, job, now); |   const runningLate = false;
 * @mutate src/components/job-card/jobStatusLine.ts | : lateNamed ? lateNamed : helperName ? | : helperName ?
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "../helpers/blankNonCode";

vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_: string, fn: () => void) => fn, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useHelprTakesTips", () => ({ useHelprTakesTips: () => true }));
vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());
vi.mock("@/lib/quotes/api", () => ({ fetchMyQuoteRequests: async () => [], fetchMyJobQuotes: async () => [] }));

import { CREW_SLOT_COLUMNS, withCrewSlotStamps, type CrewSlot } from "@/lib/crewLifecycle";
import { helperDeadline } from "@/components/job-card/jobStatusLine";
import { crewPosterStep } from "@/components/tracker/crewPosterStep";
import { JobListQuotes, ASK_FOR_QUOTES_PATH } from "@/components/quotes/JobListQuotes";
import { ActivityEmptyState } from "@/components/job-card/ActivityEmptyState";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import type { Job } from "@/components/job-card/activityConstants";
import { NOTIFICATION_TEMPLATES } from "../../../supabase/functions/_shared/notification-templates";
import { JobProgress } from "@/components/tracker/JobProgress";
import { MineFaceNote } from "@/components/job-card/MineJobFace";
import { posterFaceAction, usePosterFaceAction, type PosterFaceHandlers } from "@/pages/posts/postedJobCard/posterFaceAction";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { esJobPoster } from "@/lib/i18n/esJobPoster";
import { renderHook } from "@testing-library/react";
import { posterStatusLine } from "@/components/job-card/jobStatusLine";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enCardLines } from "@/lib/i18n/enCardLines";
import { esCardLines } from "@/lib/i18n/esCardLines";

const ROOT = resolve(__dirname, "../../..");
const navigateSpy = vi.fn();
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

const slot = (over: Partial<CrewSlot> = {}): CrewSlot => ({
  id: "s1",
  job_id: "j1",
  helper_id: "h1",
  status: "accepted",
  helper_confirmed_at: null,
  helper_on_the_way_at: null,
  helper_arrived_at: null,
  helper_arrival_verified_at: null,
  poster_confirmed_arrival_at: null,
  poster_confirmed_working_at: null,
  helper_completed_at: null,
  proof_before_urls: null,
  proof_after_urls: null,
  ...over,
});

const NEW_KEYS = [
  "jw.crewSpotLeft", "jw.crewSpotExpired", "jw.crewSpotStart", "jw.crewSpotStarted", "jw.crewSpotNote",
  "jw.quotesSectionTitle", "jw.quotesNoneTitle", "jw.quotesNoneBody", "jw.quotesAskButton",
  "jw.emptyWorkingTitle", "jw.emptyPostedBody", "jw.emptyWorkingBody",
  "jw.quotesEmptyNoneTitle", "jw.quotesEmptyNoneBody", "jw.quotesEmptyPostJob",
] as const;

const renderQuotes = (focus: boolean) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <JobListQuotes tab="posted" focus={focus} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("fix queue 12-03 Q3-30", () => {
  it("JOB-504 FTU-0321: a crew member's card, strip and the poster's line show when the spot offer runs out", () => {
    // The roster read carries the member's own answer-by.
    expect(CREW_SLOT_COLUMNS.split(",").map((c) => c.trim())).toContain("response_deadline");
    expect(src("src/hooks/useActivityData.ts")).toMatch(/\.from\("group_job_helpers"\)\s*\.select\("[^"]*\bresponse_deadline\b[^"]*"\)\s*\.in\("job_id", groupIds\)/);

    // The collapsed strip: "Accept your spot" gets its clock from the member's row.
    // A fixed Thu/Sat pair more than a year past, with `now` passed in: the job day never meets the real clock
    // (jobDayFixtureTimezone's time-bomb guard).
    const deadline = "2020-12-10T21:30:00Z";
    const job = withCrewSlotStamps({ id: "j1", is_group_job: true, response_deadline: null } as unknown as Job, slot({ response_deadline: deadline }));
    expect(job.response_deadline).toBe(deadline);
    expect(helperDeadline("confirm_spot", job)).toMatchObject({ at: deadline, consequenceText: "left to accept", expiredText: "Spot expired" });
    // A slot with no answer-by leaves the job alone.
    expect(withCrewSlotStamps({ response_deadline: null } as unknown as Job, slot()).response_deadline).toBeNull();

    // The poster's next step names the member's answer-by, not the job's start.
    const now = Date.parse("2020-12-10T12:00:00Z");
    const step = crewPosterStep(
      [{ helper_id: "h1", status: "accepted", helper_confirmed_at: null, response_deadline: deadline }],
      { h1: "Marcus Lee" },
      { date_needed: "2020-12-12", start_time: "09:00" },
      now,
    );
    expect(step?.text).toBe("Waiting on Marcus to confirm their spot");
    expect(step?.by).toMatch(/^by Thu 3:30\sPM$/);
    // No answer-by on the row: the job's start, as before.
    const fallback = crewPosterStep([{ helper_id: "h1", status: "accepted", helper_confirmed_at: null }], { h1: "Marcus" }, { date_needed: "2020-12-12", start_time: "09:00" }, now);
    expect(fallback?.by).toMatch(/^by Sat 9:00\sAM$/);

    // The expanded card's confirm step draws the two-clock panel with the answer-by and the no-strike note.
    const card = src("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx");
    expect(card).toContain('{step === "confirm" && slot.response_deadline ? (');
    expect(card).toMatch(/\{ id: "answer", at: slot\.response_deadline, text: wordInLang\("jw\.crewSpotLeft", "left to accept"\)/);
    expect(card).toContain('note={wordInLang("jw.crewSpotNote"');
  });

  it("V-124: the quotes explainer says what a quote is, that asking is free, and has an Ask for quotes button", async () => {
    renderQuotes(true);
    expect(await screen.findByText("Not sure what to pay? Ask for quotes.")).toBeTruthy();
    const text = document.body.textContent ?? "";
    expect(text).toContain("local people who do this kind of work send you their price. Asking is free");
    expect(text).not.toContain("Budget step");
    expect(screen.getByRole("button", { name: "Ask for quotes" })).toBeTruthy();
    // The button opens Post a job with Get quotes already picked.
    expect(ASK_FOR_QUOTES_PATH).toBe("/post-job?price=quotes");
    expect(src("src/pages/post-job/usePostJobForm.ts")).toMatch(/const linkPriceMode = \(\): PriceMode => \(searchParams\.get\("price"\) === "quotes" \? "quotes" : "price"\);\s*const \[priceMode, setPriceMode\] = useState<PriceMode>\(linkPriceMode\);/);
  });

  it("V-131: arriving from a quotes link, the quotes heading is at the page-title size and the section is highlighted", async () => {
    const focused = renderQuotes(true);
    const h = await screen.findByRole("heading", { name: "Your quote requests" });
    // The same token as the Jobs page title (PageHeader's h1), not the 20px section size.
    expect(h.className.split(/\s+/)).toContain("text-page-title");
    expect(h.className).not.toContain("text-headline-section");
    expect(h.getAttribute("data-quotes-heading")).toBe("focus");
    const section = h.closest("section")!;
    expect(section.hasAttribute("data-quotes-highlight")).toBe(true);
    expect(section.className).toContain("bg-primary/5");
    expect(section.className).toContain("ring-primary/20");
    focused.unmount();
  });

  const noPostsQuotes = () =>
    render(
      <MemoryRouter>
        <ActivityEmptyState
          tab="posted" loadError={false} postedJobsCount={0} appliedAppsCount={0} statusFilter="all" hasSearch={false}
          onRetry={() => {}} onNavigate={navigateSpy} noQuoteRequests
        />
      </MemoryRouter>,
    );

  it("V-124 V-131: no posts and no quote requests, the quotes link names quotes, explains them and has Ask for quotes", () => {
    navigateSpy.mockClear();
    noPostsQuotes();
    const text = document.body.textContent ?? "";
    expect(screen.getByText("No quote requests yet")).toBeTruthy();
    expect(text).toContain("Not sure what to pay? Ask for quotes. Describe the job, and local people who do this kind of work send you their price. Asking is free, and you don't have to accept any.");
    expect(text).not.toContain("Budget step");
    expect(text).not.toContain("Nothing here yet");
    screen.getByRole("button", { name: "Ask for quotes" }).click();
    expect(navigateSpy).toHaveBeenCalledWith("/post-job?price=quotes");
    screen.getByRole("button", { name: "Post a job" }).click();
    expect(navigateSpy).toHaveBeenLastCalledWith("/post-job");
  });

  it("JOB-504 FTU-0321: a crew offer notice says accept by the member's own answer-by when the job has none", () => {
    const tpl = NOTIFICATION_TEMPLATES.job_offer;
    expect(tpl.needs).toContain("crewSlot");
    const now = new Date("2026-12-10T12:00:00Z");
    const base = {
      job: { id: "j1", title: "Move a couch", customer_id: "p1", helper_id: null, response_deadline: null, dispute_status: null },
      senderRole: "poster" as const,
      application: { status: "accepted", decline_reason: null },
      senderFirstName: "Dana",
      now,
    };
    const crew = tpl.build({ ...base, crewSlotDeadline: "2026-12-10T21:30:00Z" })!;
    expect(crew.message).toMatch(/^Dana picked you for "Move a couch"\. Next: accept by Thu 3:30\sPM, or the offer expires\.$/);
    // Without the slot's answer-by it is the old "soon" line, so the test above reads the slot.
    expect(tpl.build(base)!.message).toContain("Next: accept soon, or the offer expires.");
    // The edge function loads the member's row for it.
    expect(src("supabase/functions/create-notification/index.ts")).toMatch(/needs\.includes\("crewSlot"\)[\s\S]{0,200}\.from\("group_job_helpers"\)\s*\.select\("response_deadline"\)\s*\.eq\("job_id", job\.id\)\s*\.eq\("helper_id", user_id\)/);
  });

  it("V-125 V-136: the empty Posted and Working tabs say what a job is, who does it and how the money works", () => {
    const base = { loadError: false, postedJobsCount: 0, appliedAppsCount: 0, statusFilter: "all", hasSearch: false, onRetry: () => {}, onNavigate: () => {} };
    const posted = render(<MemoryRouter><ActivityEmptyState tab="posted" {...base} /></MemoryRouter>);
    let text = document.body.textContent ?? "";
    expect(text).toContain("Need a hand? Post a job, like mowing, moving or cleaning, and local people can offer to do it.");
    expect(text).toContain("You pay when you hire (by card) or when you post (by bank).");
    expect(text).not.toContain("Post a job and Helprs near you can apply.");
    posted.unmount();

    render(<MemoryRouter><ActivityEmptyState tab="applied" {...base} /></MemoryRouter>);
    text = document.body.textContent ?? "";
    expect(text).toContain("You haven't applied to any jobs yet");
    expect(text).toContain("Neighbors post paid jobs like moving furniture or yard work.");
    expect(text).not.toContain("No jobs yet");
    expect(text).not.toContain("Apply to jobs near you.");
  });

  it("JOB-504 V-124 V-125 V-136: every new string is in English and Spanish and reads like a person wrote it", () => {
    expect(NEW_KEYS.length).toBeGreaterThan(10);
    const en = enJobWorking as Record<string, string>;
    const es = esJobWorking as Record<string, string>;
    for (const k of NEW_KEYS) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      expect(en[k], k).not.toMatch(/—|seamless|effortless|elevate|unlock|empower|journey|Whether you/i);
    }
  });
  const faceHandlers = (): PosterFaceHandlers => {
    const noop = () => {};
    return {
      pendingApplicants: 0, helperName: "Hallie", confirmingArrival: false, completing: false,
      openApplicants: noop, confirmArrival: noop, approve: noop, review: noop, tip: noop, postAgain: noop, message: noop,
      manage: noop, confirm: noop, noShow: noop, cancel: noop, viewDispute: noop, share: noop, shareLabel: "Share my job",
    };
  };
  const drawn = (el: Element | null) => (el?.textContent ?? "").replace(/\u00ad/g, "");

  it("V-122: a late or no-show card keeps the same step names on its bar and marks the stuck step with the warning icon", () => {
    // Running late (set out, never arrived): Arrived, not "Late"; No-show (never confirmed): Confirmed, not "No-show".
    const cases = [
      { stage: 5 as const, label: "Running late", name: "Arrived" },
      { stage: 3 as const, label: "No-show?", name: "Confirmed" },
      { stage: 6 as const, label: "Overdue", name: "Working" },
    ];
    expect(cases.length).toBeGreaterThan(2);
    for (const c of cases) {
      const { container, unmount } = render(<JobProgress barOnly progress={{ stage: c.stage, waitingOnYou: false, tone: "problem", label: c.label, word: "", next: "", held: false }} />);
      const steps = [...container.querySelectorAll("[data-step-state]")].map(drawn);
      // The same six names as an on-time card's bar.
      expect(steps, c.label).toEqual(["Hired", "Confirmed", "On the way", "Arrived", "Working", "Done"]);
      const stuck = container.querySelector("[data-step-state='problem']");
      expect(drawn(stuck), c.label).toBe(c.name);
      // The warning icon is drawn at every width (only a tracker under 260px drops it, with the current-step icons).
      const icon = stuck?.querySelector("[data-step-problem-icon]");
      expect(icon, c.label).not.toBeNull();
      expect(icon?.getAttribute("class")).toContain("job-step-cur-icon");
      expect(icon?.getAttribute("class")).not.toContain("job-step-wide");
      // The problem is still said aloud.
      expect(container.querySelector("[role='img']")?.getAttribute("aria-label"), c.label).toContain("needs attention");
      unmount();
    }
  });

  // The fixed clock and the job's day sit ten years out, so the day can never age from future to past
  // (jobDayFixtureTimezone); late October is daylight time in 2036 as in 2026.
  it("V-122: a Helpr on the way who hasn't arrived past the start is running late on the card line, never a no-show", async () => {
    const NOW = new Date("2036-10-29T12:50:00Z"); // 7:50 AM the morning after an 11 PM job
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      const job = {
        id: "job-late", customer_id: "poster-1", helper_id: "eli-1", title: "Mow", status: "in_progress",
        payment_status: "held", date_needed: "2036-10-28", start_time: "23:00:00", is_flexible_schedule: false,
        helper_confirmed_at: "2036-10-24T12:00:00Z", helper_dayof_confirmed_at: "2036-10-26T13:00:00Z", poster_confirmed_at: "2036-10-26T13:00:00Z",
        helper_on_the_way_at: "2036-10-26T15:00:00Z", helper_arrived_at: null, poster_confirmed_arrival_at: null,
        poster_confirmed_working_at: null, helper_completed_at: null, is_group_job: false,
      } as unknown as Job;
      const named = posterStatusLine(job, 0, NOW, undefined, false, "Eli Broussard");
      const plain = posterStatusLine(job, 0, NOW, undefined, false, null);
      // Still the no-show wait (Report no-show stays on the face); only the words say late.
      expect(named.id).toBe("overdue_no_show");
      expect(named.detail).toBe("Eli is running late");
      expect(plain.detail).toBe("Your Helpr is running late");
      for (const l of [named, plain]) expect(l.detail).not.toMatch(/didn't show up/);
      // A Helpr who never set out is still a no-show.
      const never = { ...job, helper_on_the_way_at: null } as unknown as Job;
      expect(posterStatusLine(never, 0, NOW, undefined, false, "Eli Broussard").detail).toBe("Did Eli show up?");
      expect(posterStatusLine(never, 0, NOW, undefined, false, null).detail).toBe("Did your Helpr show up?");
      // JOBS-15 (audit 12-25): and so is one still "on the way" days later.
      const days = { ...job, date_needed: "2036-10-26" } as unknown as Job;
      expect(posterStatusLine(days, 0, NOW, undefined, false, "Eli Broussard").detail).toBe("Did Eli show up?");
      // Spanish.
      setLang("es");
      await ensureLangLoaded();
      expect(posterStatusLine(job, 0, NOW, undefined, false, "Eli Broussard").detail).toBe("Eli va tarde");
      expect(posterStatusLine(job, 0, NOW, undefined, false, null).detail).toBe("Su Helpr va tarde");
      const keys = ["cl.p.overdue_running_late", "cl.pn.overdue_running_late"] as const;
      expect(keys.length).toBeGreaterThan(1);
      for (const k of keys) {
        expect(esCardLines[k], k).toBeTruthy();
        expect(esCardLines[k], k).not.toBe(enCardLines[k]);
        expect(enCardLines[k], k).not.toMatch(/—|!/);
      }
    } finally {
      __resetLangForTests();
      vi.useRealTimers();
    }
  });

  it("V-127: a job with no applicants offers Share my job, with a line saying what to do with the link", () => {
    const a = posterFaceAction("no_applicants", { is_group_job: false, helper_id: null }, faceHandlers());
    expect(a).toMatchObject({ label: "Share my job", note: "Post the link on Facebook or send it by text to reach more people." });
    // Where the device only copies the link (no share sheet in jsdom), the hook's own words are Share my job too.
    const noop = () => {};
    const { result } = renderHook(() => usePosterFaceAction({
      job: { id: "j1", title: "SEED Mow", status: "open", helper_id: null }, wait: "no_applicants", isExpanded: false, helperName: "",
      pendingApplicants: 0, confirmingArrival: false, completing: false, toggle: noop, navigate: noop, onLoadApplications: noop,
      onConfirmArrival: noop, onReview: noop, onTip: noop, onNoShow: noop, onCancel: noop, onViewDispute: noop,
    } as unknown as Parameters<typeof usePosterFaceAction>[0]));
    expect(result.current.faceAction?.label).toBe("Share my job");
    expect(result.current.faceAction?.label).not.toBe("Copy job link");
    // The face draws the note as the grey line under the button.
    render(<MineFaceNote note={a.note} />);
    expect(screen.getByText("Post the link on Facebook or send it by text to reach more people.").hasAttribute("data-mine-face-note")).toBe(true);
  });

  it("V-129: Report no-show says what reporting does, the same outcome the No-show sheet gives", () => {
    for (const wait of ["overdue_no_show", "started_no_checkin"] as const) {
      const a = posterFaceAction(wait, { is_group_job: false, helper_id: "h1" }, faceHandlers());
      expect(a.label, wait).toBe("Report no-show");
      expect(a.note, wait).toBe("Report it and you can pick a new date or get a full refund.");
    }
    // The sheet's own outcome line (NoShowDialog) is the source of that promise.
    expect(src("src/components/job-card/NoShowDialog.tsx")).toContain("If you don't pick a new date within 24 hours, you get a full refund");
  });

  it("V-127 V-129: the new face words are in English and Spanish and read like a person wrote them", () => {
    const keys = ["jp.shareMyJob", "jp.shareMyJobNote", "jp.noShowNote"] as const;
    expect(keys.length).toBeGreaterThan(2);
    const en = enJobPoster as Record<string, string>;
    const es = esJobPoster as Record<string, string>;
    for (const k of keys) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      expect(en[k], k).not.toMatch(/—|seamless|effortless|elevate|unlock|empower|journey|Whether you|!/i);
    }
  });
});
