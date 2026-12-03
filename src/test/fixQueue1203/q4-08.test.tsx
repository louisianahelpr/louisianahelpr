/**
 * Fix queue 1203, Q4-08 + Q4-117 (deep audit 12-03, Jobs: confirming, date changes, reminders, cancellations).
 * One test per finding, named by its id. The SQL findings are proved by executing the migration in PGlite
 * (src/test/pglite/confirmRemindersSayTheDeadline.pglite.mjs, red before / green after); the tests here pin the
 * NEWEST definition of each restated function so a later restatement cannot quietly undo them.
 *
 * @mutate src/components/schedule/ChangeJobSheet.tsx |   const [date, setDate] = useState(dateNeeded); |   const [date, setDate] = useState("");
 * @mutate src/components/jobConfirmationWords.ts | ${compactCountdown((deadlineMs - nowMs) / 60_000)} | ${Math.max(1, Math.round((deadlineMs - nowMs) / 3_600_000))}h
 * @mutate src/components/tracker/jobProgressState.ts |       return at(3, false, "Confirmed", helprSetOutLine(job, status, now), held); |       return atBy(3, false, "Confirmed", t("jl.waitConfirm", { name: otherLow }), t("jl.by", { when: posterBy }), held);
 * @mutate src/pages/jobs/appliedJobCard/helperCancelCopy.ts |   if (priorStrikes === 1) return | if (priorStrikes === 99) return
 * @mutate src/components/schedule/ChangeJobSheet.tsx |         <SheetHero title={t("jw.askNewDateTimeTitle")} /> |         <SheetHero title="Change this job" />
 * @mutate src/components/schedule/ChangeJobSheet.tsx |                   {d === dateNeeded ? <span | {d === "never" ? <span
 * @mutate src/components/jobConfirmationWords.ts |     ? wordInLang("jw.helprWaitingNamed", | ? (() => "")("jw.helprWaitingNamed",
 * @mutate src/pages/jobs/appliedJobCard/ActiveJobSection.tsx |           text: activeCancelCallout(priorStrikes), |           text: activeCancelCallout(undefined),
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx | Date.now(), priorStrikes, CREW_ACCEPT_COPY.lateLeaveStrike), | Date.now(), undefined, CREW_ACCEPT_COPY.lateLeaveStrike),
 * @mutate src/pages/jobs/appliedJobCard/helperCancelCopy.ts |   return (inside ? strikeWouldSentence(priorStrikes) : undefined) | return (strikeWouldSentence(priorStrikes))
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

/* A recording stand-in for the Supabase client: every builder call is logged, and a query resolves to the rows
   `tables` holds for its table. */
const calls: { table: string; chain: [string, unknown[]][] }[] = [];
const tables: Record<string, unknown[]> = {};
function builder(table: string) {
  const entry = { table, chain: [] as [string, unknown[]][] };
  calls.push(entry);
  const proxy: unknown = new Proxy(() => {}, {
    get(_t, prop: string) {
      if (prop === "then") return (res: (v: unknown) => unknown) => res({ data: tables[table] ?? [], error: null });
      return (...args: unknown[]) => { entry.chain.push([prop, args]); return proxy; };
    },
  });
  return proxy;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => builder(t) } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/components/TimePickerWheel", () => ({
  TimePickerWheel: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="New start time" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

const { ChangeJobSheet } = await import("@/components/schedule/ChangeJobSheet");
const { confirmDeadlineSentence } = await import("@/components/jobConfirmationWords");
const { confirmationOpensClock } = await import("@/components/job-card/confirmationOpensClock");
const { JobConfirmation } = await import("@/components/JobConfirmation");
const { jobProgress } = await import("@/components/tracker/jobProgressState");
const { useProfileSchedule } = await import("@/hooks/useProfileTabData");
const { helperCancelCallout, countsTowardStrikes, activeCancelCallout, crewLeaveCallout } = await import("@/pages/jobs/appliedJobCard/helperCancelCopy");
const { usePriorStrikes } = await import("@/pages/jobs/appliedJobCard/usePriorStrikes");
const { helprWaitingLead } = await import("@/components/jobConfirmationWords");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
const { enJobWorking } = await import("@/lib/i18n/enJobWorking");
const { esJobWorking } = await import("@/lib/i18n/esJobWorking");
const { enCardLines } = await import("@/lib/i18n/enCardLines");
const { quickActionFor } = await import("@/components/notificationPanel/quickActions");

const MIG = join(process.cwd(), "supabase", "migrations");
const DEFS = effectiveDefs(MIG);
const fn = (name: string) => {
  const d = DEFS.get(name);
  if (!d) throw new Error(`no definition of ${name}`);
  return blankSqlComments(d.stmt);
};

beforeEach(() => { calls.length = 0; for (const k of Object.keys(tables)) delete tables[k]; });
afterEach(() => vi.useRealTimers());

function sheet(today: Date, dateNeeded = "2026-10-24", startTime = "13:00:00") {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ChangeJobSheet open onOpenChange={() => {}} jobId="j1" jobTitle="Assemble a bookshelf" helperName="Jolie Thibodeaux" userId="u1"
        dateNeeded={dateNeeded} startTime={startTime} onCancelJob={() => {}} today={today} />
    </QueryClientProvider>,
  );
}

describe("Q4-08 / Q4-117", () => {
  it("JOB-243 + FTU-0394: the day strip starts TODAY, the job's own day is picked, and a same-day time needs an hour's notice", () => {
    sheet(new Date(2026, 9, 24, 12, 0), "2026-10-24", "15:00:00");
    const chips = [...screen.getByRole("group", { name: "New day" }).querySelectorAll("button")];
    expect(chips).toHaveLength(60);
    expect(chips[0].textContent).toMatch(/Oct 24|Today/);
    expect(chips[0].getAttribute("aria-pressed")).toBe("true"); // the job's own day, preselected
    const send = screen.getByRole("button", { name: "Send new time to Jolie" });
    expect(send).toBeDisabled(); // nothing changed yet
    // 12:30 is under an hour from noon: refused, with the reason.
    fireEvent.change(screen.getByLabelText("New start time"), { target: { value: "12:30" } });
    expect(send).toBeDisabled();
    expect(screen.getByText(enJobWorking["jw.newTimeHourOut"])).toBeInTheDocument();
    // 5 instead of 3, same day: one step.
    fireEvent.change(screen.getByLabelText("New start time"), { target: { value: "17:00" } });
    expect(send).not.toBeDisabled();
    expect(esJobWorking["jw.newTimeHourOut"]).toBeTruthy();
  });

  it("JOB-245: the time left reads in minutes under an hour (6m, 59m), never a rounded-up 1h", () => {
    const deadline = Date.UTC(2037, 9, 22, 12, 0); // Thu 2037-10-22 7:00 AM CT, 2 h before a 9:00 AM start
    expect(confirmDeadlineSentence("2037-10-22", "09:00", deadline - 6 * 60_000)).toBe("Confirm by Thu 7:00 AM (6m left), or it's reposted to other Helprs.");
    expect(confirmDeadlineSentence("2037-10-22", "09:00", deadline - 59 * 60_000)).toContain("(59m left)");
    expect(confirmDeadlineSentence("2037-10-22", "09:00", deadline - 3 * 3_600_000)).toContain("(3h 0m left)");
  });

  it("JOB-616: a job with no start time is due the night before, never '2 hours before it starts'", () => {
    expect(confirmDeadlineSentence("2037-10-22", null)).toBe("Confirm by Wed 10:00 PM, the night before, or it's reposted to other Helprs.");
    const note = confirmationOpensClock("2037-10-22", "accepted", false, new Date("2037-10-19T15:00:00Z"), null)?.note ?? "";
    expect(note).toBe("Confirm by Wed 10:00 PM, the night before, or it's reposted to other Helprs.");
    expect(note).not.toMatch(/hours before it starts/);
  });

  it("JOB-616 (review): the confirm deadline sentence is in the reader's language, all four forms", async () => {
    const deadline = Date.parse("2037-10-22T12:00:00Z"); // 7:00 AM CDT, 2 hours before a 9:00 AM start
    try {
      expect(enJobWorking["jw.confirmByNight"]).toBe("Confirm by {when}, the night before, or it's reposted to other Helprs.");
      setLang("es");
      await ensureLangLoaded();
      expect(confirmDeadlineSentence("2037-10-22", "09:00")).toBe("Confirme antes del Thu 7:00 AM, o el trabajo se vuelve a ofrecer a otros Helprs.");
      expect(confirmDeadlineSentence("2037-10-22", "09:00", deadline - 6 * 60_000)).toBe("Confirme antes del Thu 7:00 AM (le quedan 6m), o el trabajo se vuelve a ofrecer a otros Helprs.");
      expect(confirmDeadlineSentence("2037-10-22", null)).toBe("Confirme antes del Wed 10:00 PM, la noche anterior, o el trabajo se vuelve a ofrecer a otros Helprs.");
      expect(confirmDeadlineSentence("2037-10-22", null, Date.parse("2037-10-22T03:00:00Z") - 6 * 60_000)).toBe("Confirme antes del Wed 10:00 PM, la noche anterior (le quedan 6m), o el trabajo se vuelve a ofrecer a otros Helprs.");
      expect(confirmationOpensClock("2037-10-22", "accepted", false, new Date("2037-10-19T15:00:00Z"), null)?.note).toBe(esJobWorking["jw.confirmByNight"].replace("{when}", "Wed 10:00 PM"));
      expect(confirmationOpensClock("2037-10-22", "accepted", false, new Date("2037-10-19T15:00:00Z"), "09:00")?.note).toBe(esJobWorking["jw.confirmBy"].replace("{when}", "Thu 7:00 AM"));
      for (const f of ["src/components/jobConfirmationWords.ts", "src/components/job-card/confirmationOpensClock.ts"]) {
        const src = readFileSync(join(process.cwd(), f), "utf8");
        expect(src).not.toMatch(/return startTime\s*\?\s*`Confirm by/);
        expect(src).not.toMatch(/:\s*startTime\s*\?\s*`Confirm by/);
      }
    } finally {
      __resetLangForTests();
    }
  });

  it("JOB-615: the day-before rule is not repeated: hideNotYetOpen hides the poster's note, the Helpr's clock note is only the deadline, the collapsed line says you both", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2037-10-20T15:00:00Z"));
    render(
      <JobConfirmation variant="inline" hideNotYetOpen jobId="j1" isOwner isHelper={false} posterConfirmedAt={null} helperConfirmedAt="t"
        helperDayofConfirmedAt={null} dateNeeded="2037-10-22" startTime="09:00" jobStatus="accepted" helperOnTheWayAt={null} otherFirstName="Yusef" />,
    );
    expect(document.body.textContent).toBe("");
    const note = confirmationOpensClock("2037-10-22", "accepted", false, new Date("2037-10-20T15:00:00Z"), "09:00")?.note ?? "";
    expect(note).toBe("Confirm by Thu 7:00 AM, or it's reposted to other Helprs.");
    expect(enCardLines["cl.pn.acceptedDayBefore"]).toBe("{name} accepted · you both confirm the day before");
    expect(enJobWorking["jw.confirmBelow"]).not.toMatch(/unlock/);
  });

  it("JOB-614: a Helpr who confirmed is told to tap I'm on my way, never 'Waiting on Sam to confirm'", () => {
    const now = new Date("2037-10-21T20:00:00Z"); // Wed 3 PM CT, window open
    const job = { status: "accepted", helper_id: "h", helper_confirmed_at: "t", helper_dayof_confirmed_at: "2037-10-21T19:00:00Z", poster_confirmed_at: null, date_needed: "2037-10-22", start_time: "09:00" };
    const helpr = jobProgress(job, { viewer: "helpr", otherFirst: "Sam", now });
    expect(helpr.next).not.toMatch(/Waiting on/i);
    expect(helpr.next).toMatch(/on my way/i);
    expect(helpr.stage).toBe(3); // the rail still lights Confirmed only on both stamps
    // The poster still sees their own confirm to give.
    expect(jobProgress(job, { viewer: "poster", otherFirst: "Lexi", now }).next).toMatch(/still on/i);
  });

  it("JOB-242: the Schedule tab leaves out unanswered offers and shows crew seats", async () => {
    tables.jobs = [{ id: "solo", date_needed: "2037-10-22", status: "accepted" }];
    tables.group_job_helpers = [{ job_id: "crew" }];
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useProfileSchedule("me", true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const solo = calls.find((c) => c.table === "jobs" && c.chain.some(([m, a]) => m === "eq" && a[0] === "helper_id"));
    expect(solo?.chain).toContainEqual(["not", ["helper_confirmed_at", "is", null]]);
    const seats = calls.find((c) => c.table === "group_job_helpers");
    expect(seats?.chain).toContainEqual(["eq", ["helper_id", "me"]]);
    expect(seats?.chain).toContainEqual(["eq", ["status", "accepted"]]);
    const crewRead = calls.find((c) => c.table === "jobs" && c.chain.some(([m, a]) => m === "in" && a[0] === "id"));
    expect(crewRead?.chain).toContainEqual(["in", ["id", ["crew"]]]);
  });

  it("JOB-431 + FTU-0531: the Helpr's cancel sheet says which strike this cancel would be", () => {
    const now = Date.UTC(2026, 9, 31, 12);
    const at = (n?: number) => helperCancelCallout("2026-10-31", "18:00", now, n);
    expect(at(0)).toBe(enJobWorking["jw.strikeWould1"]);
    expect(at(1)).toBe("This would be your 2nd strike: a final warning. A 3rd suspends your account for 7 days.");
    expect(at(2)).toBe("This would be your 3rd strike: your account is suspended for 7 days.");
    expect(at(5)).toBe("This would restrict your account for 7 days while our team reviews it.");
    expect(at(undefined)).toMatch(/counts as a reliability strike/); // unknown: the whole ladder
    expect(helperCancelCallout("2026-11-05", "18:00", now, 2)).not.toMatch(/strike: your account/); // > 24 h: no strike
    // The count is the one apply_job_denial_consequence escalates on: an Elite-forgiven strike is not counted.
    expect(countsTowardStrikes({ violation_type: "job_denial", action_taken: "forgiven_elite_shield" })).toBe(false);
    expect(countsTowardStrikes({ violation_type: "job_denial", action_taken: null })).toBe(true);
    for (const k of ["jw.strikeWould1", "jw.strikeWould2", "jw.strikeWould3", "jw.strikeWould4"] as const) expect(esJobWorking[k]).toBeTruthy();
    const section = readFileSync(join(process.cwd(), "src/pages/jobs/appliedJobCard/ConfirmedSection.tsx"), "utf8");
    expect(section).toMatch(/helperCancelCallout\(job\.date_needed, job\.start_time, Date\.now\(\), priorStrikes\)/);
  });

  it("JOB-244: the repost sweep wraps each job and logs a failure instead of rolling back the run", () => {
    const body = fn("sweep_confirm_reminders_and_repost");
    expect(body).toMatch(/EXCEPTION WHEN OTHERS THEN\s+PERFORM set_config\('app\.repost_unconfirmed', '0', true\);\s+PERFORM public\.log_cron_defect\(\s*'sweep_confirm_reminders_and_repost'/);
  });

  it("JOB-617: the 3-hourly reminder waits for 'Still on for tomorrow?' (or T-23h30m)", () => {
    expect(fn("sweep_confirm_reminders_and_repost")).toMatch(/r\.dayof_confirm_reminder_sent_at IS NOT NULL OR r\.starts_at <= now\(\) \+ interval '23 hours 30 minutes'/);
  });

  it("JOB-239: at the repost the poster gets a bell row at once, in the banner's words, and the banner is marked pushed", () => {
    const body = fn("sweep_confirm_reminders_and_repost");
    expect(body).toMatch(/VALUES \(r\.customer_id, v_text\.title, v_text\.message, 'warning', '\/posts\?job='/);
    expect(body).toMatch(/UPDATE public\.backout_notices SET last_push_at = now\(\)/);
    expect(fn("backout_notice_text")).toMatch(/Your payment stays held for whoever you hire next\. If nobody is hired before the start, it comes back to you\./);
  });

  it("JOB-241: no 24-hour 'accept counts' grace, and no 'Still on for tomorrow?' to an unaccepted offer", () => {
    const body = fn("sweep_dayof_confirm_reminders");
    expect(body).toMatch(/IF rec\.helper_dayof_confirmed_at IS NULL AND rec\.helper_confirmed_at IS NOT NULL THEN/);
    const pass2 = body.slice(body.indexOf("dayof_unanswered_poster_alert_sent_at IS NULL"));
    expect(pass2).toMatch(/AND j\.helper_confirmed_at IS NOT NULL/);
    expect(pass2.slice(0, 800)).not.toMatch(/> INTERVAL '24 hours'/);
  });

  it("JOB-613: the poster's T-12h alert names the Helpr and the deadline, says we repost, and never says 'line up a backup'", () => {
    const body = fn("sweep_dayof_confirm_reminders");
    expect(body).not.toMatch(/line up a backup/);
    expect(body).toMatch(/we''ll repost your job so other Helprs can apply\. No need to cancel\./);
    expect(body).toMatch(/so %s knows it''s a go/);
  });

  it("JOB-616: the T-12h alert for a no-start job is measured from job-day midnight and says 'any time'", () => {
    const body = fn("sweep_dayof_confirm_reminders");
    const pass2 = body.slice(body.indexOf("dayof_unanswered_poster_alert_sent_at IS NULL"));
    expect(pass2.slice(0, 900)).toMatch(/COALESCE\(j\.start_time, '00:00'::time\)\) AT TIME ZONE 'America\/Chicago'\)\s+BETWEEN NOW\(\) AND NOW\(\) \+ INTERVAL '12 hours'/);
    expect(body).toMatch(/is tomorrow \(any time\)/);
  });

  it("JOB-612: every confirm notice names the deadline time and the real button words", () => {
    expect(fn("sweep_dayof_confirm_reminders")).toMatch(/Tap to confirm you''ll be there by %s, or the job is reposted to other Helprs\./);
    const repost = fn("sweep_confirm_reminders_and_repost");
    expect(repost).toMatch(/Tap "Confirm you''ll be at the job" on "/);
    expect(repost).not.toMatch(/Confirm You''ll Be at the Job/);
    expect(repost).toMatch(/Don''t go\. No strike\./);
    expect(fn("nudge_confirm")).toMatch(/Confirm by '\s*\|\| v_by \|\| ', or the job is reposted to other Helprs\./);
    const start = fn("sweep_helpr_start_reminders");
    expect(start).toMatch(/Confirm you''ll be there by %s, or the job is reposted to other Helprs\./);
    expect(start).toMatch(/Head out now and tap I''m on my way\./);
  });

  it("JOB-614: the nudge to the poster ends with the next step", () => {
    expect(fn("nudge_confirm")).toMatch(/Next: tap Confirm it''s still on so /);
  });

  it("JOB-240: a pending date/time request closes when the job is cancelled, reposted or loses its Helpr; the expiry notice only goes to a job still booked", () => {
    const files = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort();
    const withTrigger = files.filter((f) => /CREATE TRIGGER trg_jobs_close_pending_schedule_changes/.test(blankSqlComments(readFileSync(join(MIG, f), "utf8"))));
    expect(withTrigger.length).toBeGreaterThan(0);
    expect(fn("close_pending_schedule_changes_on_job_change")).toMatch(/SET status = 'expired', decided_at = now\(\)\s+WHERE job_id = NEW\.id AND status = 'pending'/);
    expect(fn("expire_unanswered_schedule_changes")).toMatch(/CONTINUE WHEN NOT \(\s+v_status = 'accepted'/);
  });

  it("JOB-173: lapsed offers are ended every 10 minutes by their own cron job, not only the hourly edge run", () => {
    const all = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort().map((f) => blankSqlComments(readFileSync(join(MIG, f), "utf8"))).join("\n");
    expect(all).toMatch(/cron\.schedule\('expire-offers-and-time-asks', '6-59\/10 \* \* \* \*',\s*\$c\$SELECT public\.cron_record_work\('expire-offers-and-time-asks', to_jsonb\(public\.expire_lapsed_offers_and_time_asks\(\)\)\);\$c\$\)/);
    expect(all).toMatch(/'offers', public\.expire_unanswered_offers\(\),\s*'direct_offers', public\.expire_pending_direct_offers\(\),\s*'time_asks', public\.expire_unanswered_schedule_changes\(\)\)/);
  });
  it("FTU-0394 (review): the sheet's title is the chip's own words, and the job's own day is marked Current", () => {
    sheet(new Date(2026, 9, 20, 12, 0), "2026-10-24", "15:00:00");
    expect(screen.getByRole("heading", { name: enJobWorking["jw.askNewDateTimeTitle"] })).toBeInTheDocument();
    expect(enJobWorking["jw.askNewDateTimeTitle"]).toBe("Ask for a new date or time");
    expect(screen.queryByText("Change this job")).toBeNull();
    const chips = [...screen.getByRole("group", { name: "New day" }).querySelectorAll("button")];
    const marked = chips.filter((c) => c.querySelector("[data-current-day]"));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toBe(chips[4]); // Oct 20 + 4 = the job's day, Oct 24
    expect(marked[0].textContent).toMatch(/Current$/);
    expect(marked[0].getAttribute("aria-pressed")).toBe("true");
    expect(esJobWorking["jw.askNewDateTimeTitle"]).toBeTruthy();
    expect(esJobWorking["jw.currentDay"]).toBeTruthy();
  });

  it("JOB-614 (review): the Helpr's 'not confirmed yet' lead is in the reader's language", async () => {
    try {
      expect(helprWaitingLead("Sam")).toBe("Sam hasn't confirmed yet. The job is still on unless they cancel");
      expect(helprWaitingLead(null)).toBe("The person who posted it hasn't confirmed yet. The job is still on unless they cancel");
      expect(enJobWorking["jw.helprWaitingNamed"]).toBe("{name} hasn't confirmed yet. The job is still on unless they cancel");
      setLang("es");
      await ensureLangLoaded();
      expect(helprWaitingLead("Sam")).toBe("Sam todavía no ha confirmado. El trabajo sigue en pie a menos que lo cancele");
      expect(helprWaitingLead(undefined)).toBe(esJobWorking["jw.helprWaitingPoster"]);
      const src = blankSqlComments(readFileSync(join(process.cwd(), "src/components/JobConfirmation.tsx"), "utf8"));
      expect(src).toContain("isHelper && myConfirmed ? helprWaitingLead(otherFirstName) : undefined");
      expect(src).not.toMatch(/hasn't confirmed yet\. The job is still on unless they cancel/);
    } finally {
      __resetLangForTests();
    }
  });

  it("FTU-0531 (review): cancelling once under way, and a crew member leaving, say which strike it would be", async () => {
    // Under way: helper_abort_job always files a strike. The count once read; the whole ladder until then.
    expect(activeCancelCallout(0)).toBe(`${enJobWorking["jw.strikeWould1"]} Telling us costs exactly the same as going quiet, and going quiet costs the person who posted it their whole day.`);
    expect(activeCancelCallout(2)).toMatch(/^This would be your 3rd strike: your account is suspended for 7 days\. Telling us/);
    expect(activeCancelCallout(undefined)).toMatch(/^Cancelling a job you committed to counts as a reliability strike — .+\. Telling us costs/);
    // Crew: helper_cancel_booking strikes only inside 24 hours.
    const now = Date.UTC(2026, 9, 31, 12);
    const rule = "Leaving a crew you accepted within 24 hours of the start counts as a reliability strike";
    expect(crewLeaveCallout("2026-10-31", "18:00", now, 1, rule)).toBe(enJobWorking["jw.strikeWould2"]);
    expect(crewLeaveCallout("2026-10-31", "18:00", now, 3, rule)).toBe(enJobWorking["jw.strikeWould4"]);
    expect(crewLeaveCallout("2026-10-31", "18:00", now, undefined, rule)).toMatch(new RegExp(`^${rule} — `));
    expect(crewLeaveCallout("2026-11-05", "18:00", now, 1, rule)).toMatch(new RegExp(`^${rule} — `)); // > 24 h: the rule, no count
    // The count is read when the dialog opens, from the Helpr's own job_denial rows, an Elite-forgiven one left out.
    tables.user_violations = [
      { violation_type: "job_denial", action_taken: null },
      { violation_type: "job_denial", action_taken: "forgiven_elite_shield" },
      { violation_type: "job_denial", action_taken: "warning" },
    ];
    const closed = renderHook(() => usePriorStrikes(false, "me"));
    expect(closed.result.current).toBeUndefined();
    expect(calls.some((c) => c.table === "user_violations")).toBe(false); // nothing read until it opens
    const open = renderHook(() => usePriorStrikes(true, "me"));
    await waitFor(() => expect(open.result.current).toBe(2));
    const read = calls.find((c) => c.table === "user_violations");
    expect(read?.chain).toContainEqual(["eq", ["user_id", "me"]]);
    expect(read?.chain).toContainEqual(["eq", ["violation_type", "job_denial"]]);
    // Both dialogs use it.
    const active = blankSqlComments(readFileSync(join(process.cwd(), "src/pages/jobs/appliedJobCard/ActiveJobSection.tsx"), "utf8"));
    expect(active).toContain("const priorStrikes = usePriorStrikes(abortOpen, userId);");
    expect(active).toContain("text: activeCancelCallout(priorStrikes),");
    const crew = blankSqlComments(readFileSync(join(process.cwd(), "src/pages/jobs/appliedJobCard/CrewMemberSection.tsx"), "utf8"));
    expect(crew).toContain("const priorStrikes = usePriorStrikes(cancelOpen, userId);");
    expect(crew).toContain("text: crewLeaveCallout(job.date_needed, job.start_time, Date.now(), priorStrikes, CREW_ACCEPT_COPY.lateLeaveStrike),");
  });

  it("JOB-612 (review): On my way's refusal names the button as the card shows it", () => {
    const body = fn("helper_mark_on_the_way");
    expect(body).toContain(`HINT = 'Tap "Confirm you''ll be at the job" before heading out.'`);
    expect(body).not.toMatch(/Confirm You''ll Be at the Job/);
  });

  it("FTU-0242: the expired-job notice is titled 'Job expired', a paid job hears its money comes back, the link is the job page; SMS and Repost still match", () => {
    const src = readFileSync(join(process.cwd(), "supabase/functions/auto-expire-jobs/index.ts"), "utf8");
    const at = src.indexOf('title: "Job expired",\n        // Q2399');
    expect(at).toBeGreaterThan(0);
    const notice = src.slice(at, at + 1500);
    expect(notice).toContain("You'll get a separate notice showing what comes back to you.");
    expect(notice).toContain("Your card was not charged.");
    expect(notice).toContain("link: `/jobs/${job.id}`");
    expect(src).not.toMatch(/title: "Job auto-cancelled"/);
    expect(fn("sms_kind_for")).toMatch(/p_title IN \('Job auto-cancelled', 'Job expired'\) THEN 'job_cancelled'/);
    expect(quickActionFor({ type: "job_updates", title: "Job expired", message: '"Rake" expired: the start time passed with no Helpr hired.' }, () => null))
      .toEqual({ label: "Repost", href: "/post-job" });
  });
});
