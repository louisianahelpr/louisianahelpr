/**
 * Fix queue 1203, Q4-08 (deep audit 12-03, Jobs: confirming, date changes and reminders).
 * One test per finding, named by its id. The SQL findings are proved by executing the migration in PGlite
 * (src/test/pglite/confirmRemindersSayTheDeadline.pglite.mjs, red before / green after); the tests here pin the
 * NEWEST definition of each restated function so a later restatement cannot quietly undo them.
 *
 * @mutate supabase/migrations/20261228101502_job_day_notices_one_rule.sql | AND n.title IN ('Confirm you''ll be there', 'Please confirm')\n                            AND n.created_at > now() - interval '3 hours') THEN | AND n.title IN ('Confirm you''ll be there', 'Please confirm')\n                            AND false) THEN
 * @mutate src/components/schedule/ChangeJobSheet.tsx |   const [date, setDate] = useState(dateNeeded); |   const [date, setDate] = useState("");
 * @mutate src/components/jobConfirmationWords.ts | toLocaleString(getLang() === "es" ? "es-US" : "en-US", { | toLocaleString("en-US", {
 * @mutate src/components/job-card/confirmationOpensClock.ts |   const confirmBy = confirmByWhen(confirmDeadlineMs(dateNeeded, startTime), now.getTime()); |   const confirmBy = new Date(confirmDeadlineMs(dateNeeded, startTime)).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" });
 * @mutate src/components/jobConfirmationWords.ts | const left = compactCountdown((deadlineMs - nowMs) / 60_000); | const left = `${Math.max(1, Math.round((deadlineMs - nowMs) / 3_600_000))}h`;
 * @mutate src/components/tracker/jobProgressState.ts |       return at(3, false, "Confirmed", helprSetOutLine(job, status, now), held); |       return atBy(3, false, "Confirmed", t("jl.waitConfirm", { name: otherLow }), t("jl.by", { when: posterBy }), held);
 * @mutate src/components/schedule/ChangeJobSheet.tsx |         <SheetHero title={t("jw.askNewDateTimeTitle")} /> |         <SheetHero title="Change this job" />
 * @mutate src/components/schedule/ChangeJobSheet.tsx |                   {d === dateNeeded ? <span | {d === "never" ? <span
 * @mutate src/components/jobConfirmationWords.ts |     ? wordInLang("jw.helprWaitingNamed", | ? (() => "")("jw.helprWaitingNamed",
 * @mutate supabase/migrations/20261222200205_helpr_leaving_after_start_can_stamp_the_clock.sql |      AND NEW.helper_dayof_confirmed_at IS NOT NULL | AND false
 * @mutate supabase/migrations/20261206043000_dayof_confirm_through_rpc.sql |      AND NEW.poster_confirmed_at IS NOT NULL | AND false
 * @mutate src/components/JobConfirmation.tsx | await supabase.rpc("confirm_job_still_on", { p_job_id: jobId }) | await supabase.from("jobs").update({ [field]: confirmedAt } as never).eq("id", jobId).select("id")
 * @mutate supabase/migrations/20261217110650_job14_notice_words_say_the_next_step.sql |     INSERT INTO public.notifications (user_id, title, message, type, link, job_id)\n    VALUES (v_recipient, v_title, v_message, 'info', v_link, p_job_id) |     INSERT INTO public.notifications_off (user_id, title, message, type, link, job_id)\n    VALUES (v_recipient, v_title, v_message, 'info', v_link, p_job_id)
 * @mutate src/components/JobConfirmation.tsx |       const notOpen = code === "confirm_not_open"; |       const notOpen = false;
 * (JOB-238's SQL is proved by executing it: src/test/pglite/dayofConfirmThroughRpc.pglite.mjs, red before / green after.)
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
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
// JOB-238 review: confirm_job_still_on's answer, per test; the notice and Sentry are watched, never sent.
const rpcAnswer: { data: unknown; error: { message: string } | null } = { data: null, error: null };
const rpcCalls: [string, unknown][] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => builder(t),
    rpc: (name: string, args: unknown) => { rpcCalls.push([name, args]); return Promise.resolve(rpcAnswer); },
  },
}));
const notifyJobParty = vi.fn();
vi.mock("@/lib/notifications", () => ({ notifyJobParty: (...a: unknown[]) => notifyJobParty(...a) }));
const reportSpy = vi.fn();
vi.mock("@/lib/errorLogger", async (orig) => ({
  ...(await orig<typeof import("@/lib/errorLogger")>()),
  report: (...a: unknown[]) => reportSpy(...a),
}));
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
const { helprWaitingLead } = await import("@/components/jobConfirmationWords");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
const { enJobWorking } = await import("@/lib/i18n/enJobWorking");
const { esJobWorking } = await import("@/lib/i18n/esJobWorking");
const { enCardLines } = await import("@/lib/i18n/enCardLines");

const MIG = join(process.cwd(), "supabase", "migrations");
const DEFS = effectiveDefs(MIG);
const fn = (name: string) => {
  const d = DEFS.get(name);
  if (!d) throw new Error(`no definition of ${name}`);
  return blankSqlComments(d.stmt);
};

beforeEach(() => {
  calls.length = 0; for (const k of Object.keys(tables)) delete tables[k];
  rpcCalls.length = 0; rpcAnswer.data = null; rpcAnswer.error = null; notifyJobParty.mockReset(); reportSpy.mockReset();
});
afterEach(() => vi.useRealTimers());

function sheet(today: Date, dateNeeded = "2026-10-24", startTime = "13:00:00") {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ChangeJobSheet open onOpenChange={() => {}} jobId="j1" jobTitle="Assemble a bookshelf" helperName="Jolie Thibodeaux" userId="u1"
        dateNeeded={dateNeeded} startTime={startTime} onCancelJob={() => {}} today={today} />
    </QueryClientProvider>,
  );
}

describe("Q4-08", () => {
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
    // JOB-249: read from today, 2037 is more than 6 days away, so the date is named too.
    expect(confirmDeadlineSentence("2037-10-22", null)).toBe("Confirm by Wed, Oct 21, 10:00 PM, the night before, or it's reposted to other Helprs.");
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
      // The day and time are in Spanish too (es-US, like jobProgressState's when()): never "antes del Thu 7:00 AM".
      expect(confirmDeadlineSentence("2037-10-22", "09:00")).toBe("Confirme antes del jue, 22 de oct, 7:00 a.m., o el trabajo se vuelve a ofrecer a otros Helprs.");
      expect(confirmDeadlineSentence("2037-10-22", "09:00", deadline - 6 * 60_000)).toBe("Confirme antes del jue 7:00 a.m. (le quedan 6m), o el trabajo se vuelve a ofrecer a otros Helprs.");
      expect(confirmDeadlineSentence("2037-10-22", null)).toBe("Confirme antes del mié, 21 de oct, 10:00 p.m., la noche anterior, o el trabajo se vuelve a ofrecer a otros Helprs.");
      expect(confirmDeadlineSentence("2037-10-22", null, Date.parse("2037-10-22T03:00:00Z") - 6 * 60_000)).toBe("Confirme antes del mié 10:00 p.m., la noche anterior (le quedan 6m), o el trabajo se vuelve a ofrecer a otros Helprs.");
      expect(confirmationOpensClock("2037-10-22", "accepted", false, new Date("2037-10-19T15:00:00Z"), null)?.note).toBe(esJobWorking["jw.confirmByNight"].replace("{when}", "mié 10:00 p.m."));
      expect(confirmationOpensClock("2037-10-22", "accepted", false, new Date("2037-10-19T15:00:00Z"), "09:00")?.note).toBe(esJobWorking["jw.confirmBy"].replace("{when}", "jue 7:00 a.m."));
      for (const out of [confirmDeadlineSentence("2037-10-22", "09:00"), confirmationOpensClock("2037-10-22", "accepted", false, new Date("2037-10-19T15:00:00Z"), "09:00")?.note ?? ""]) {
        expect(out).not.toMatch(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b|\b[AP]M\b/);
      }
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
    // The visible button says just "Confirm" (buttonLabel), so the line names that word and nothing longer.
    expect(enJobWorking["jw.confirmBelow"]).toBe("Tap Confirm below. I'm on my way turns on after that.");
    expect(esJobWorking["jw.confirmBelow"]).toBe("Toque Confirmar abajo. Voy en camino se activa después.");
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

  it("JOB-244: the repost sweep wraps each job and logs a failure instead of rolling back the run", () => {
    const body = fn("sweep_confirm_reminders_and_repost");
    expect(body).toMatch(/EXCEPTION WHEN OTHERS THEN\s+PERFORM set_config\('app\.repost_unconfirmed', '0', true\);\s+PERFORM public\.log_cron_defect\(\s*'sweep_confirm_reminders_and_repost'/);
  });

  it("JOB-617: the 3-hourly reminder waits for 'Still on for tomorrow?' (or T-23h30m)", () => {
    expect(fn("sweep_confirm_reminders_and_repost")).toMatch(/r\.dayof_confirm_reminder_sent_at IS NOT NULL OR r\.starts_at <= now\(\) \+ interval '23 hours 30 minutes'/);
  });

  it("JOB-617 (review): a late hire is asked once: the day-before ask skips a Helpr who got a confirm ask in the last 3 hours", () => {
    // Proved in PGlite (confirmRemindersSayTheDeadline: hired 20h out, one repost-sweep run then one day-before run).
    const body = fn("sweep_dayof_confirm_reminders");
    // JOB-250: the title is v_title ("today" or "tomorrow"); the Helpr's insert is where pass 1's ask goes out.
    const ask = body.indexOf("VALUES (rec.helper_id, 'job_update', v_title,");
    expect(ask).toBeGreaterThan(0);
    const pass1 = body.slice(0, ask);
    expect(pass1).toMatch(/IF rec\.helper_dayof_confirmed_at IS NULL AND rec\.helper_confirmed_at IS NOT NULL\s+AND NOT EXISTS \(SELECT 1 FROM public\.notifications n\s+WHERE n\.user_id = rec\.helper_id AND n\.job_id = rec\.id\s+AND n\.title IN \('Confirm you''ll be there', 'Please confirm'\)\s+AND n\.created_at > now\(\) - interval '3 hours'\) THEN/);
    // The job is still stamped whether or not the Helpr's ask went out, so it is not re-asked next run.
    expect(body.slice(ask)).toMatch(/UPDATE public\.jobs SET dayof_confirm_reminder_sent_at = NOW\(\) WHERE id = rec\.id;/);
  });

  it("JOB-239: at the repost the poster gets a bell row at once, in the banner's words, and the banner is marked pushed", () => {
    const body = fn("sweep_confirm_reminders_and_repost");
    expect(body).toMatch(/VALUES \(r\.customer_id, v_text\.title, v_text\.message, 'warning', '\/posts\?job='/);
    expect(body).toMatch(/UPDATE public\.backout_notices SET last_push_at = now\(\)/);
    // The newest three-argument text: 20261221203010's four-argument overload (a visit) calls it for everything else.
    const three = /CREATE OR REPLACE FUNCTION public\.backout_notice_text\([^,)]*,[^,)]*,[^,)]*\)/;
    const text = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort()
      .map((f) => blankSqlComments(readFileSync(join(MIG, f), "utf8"))).filter((sql) => three.test(sql)).slice(-1)[0] ?? "";
    expect(text.slice(text.search(three))).toMatch(/Your payment stays held for whoever you hire next\. If nobody is hired before the start, it comes back to you\./);
  });

  it("JOB-241: no 24-hour 'accept counts' grace, and no 'Still on for tomorrow?' to an unaccepted offer", () => {
    const body = fn("sweep_dayof_confirm_reminders");
    expect(body).toMatch(/IF rec\.helper_dayof_confirmed_at IS NULL AND rec\.helper_confirmed_at IS NOT NULL\s+AND NOT EXISTS/); // JOB-617 review adds the fresh-ask check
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
    // Every confirm button shows just "Confirm" (pairLabel.ts buttonLabel, owner 11-01), so the notice says "tap Confirm".
    expect(repost).toMatch(/'Open "' \|\| COALESCE\(r\.title, 'the job'\) \|\| '" and tap Confirm by ' \|\| v_by \|\| ', or the job is reposted to other Helprs\.'/);
    expect(repost).not.toMatch(/Confirm you''ll be at the job|Confirm You''ll Be at the Job/);
    // 20261205180016 restates this over Q5-154 (20261203210000) and keeps its "This isn't a strike.".
    expect(repost).toMatch(/Don''t go\. This isn''t a strike\./);
    const nudge = fn("nudge_confirm");
    expect(nudge).toMatch(/Confirm by '\s*\|\| v_by \|\| ', or the job is reposted to other Helprs\./);
    // Q4-08 review: no date means no v_by; the Helpr still gets the nudge, with the rule in words, never a NULL message.
    expect(nudge).toMatch(/WHEN v_target = v_job\.helper_id AND v_by IS NOT NULL/);
    // JWO-03 (20261228101502): v_by is also NULL once the deadline has gone, and the repost is minutes away.
    expect(nudge).toMatch(/Tap Confirm now, or the job is reposted to other Helprs\.'/);
    const start = fn("sweep_helpr_start_reminders");
    expect(start).toMatch(/Confirm you''ll be there by %s, or the job is reposted to other Helprs\./);
    expect(start).toMatch(/Head out now and tap I''m on my way\./);
  });

  it("JOB-614: the nudge to the poster ends with the next step", () => {
    const nudge = fn("nudge_confirm");
    expect(nudge).toMatch(/Next: tap Confirm so '\s*\|\| COALESCE\(NULLIF\(v_sender, 'They'\), 'your Helpr'\) \|\| ' knows to come\.'/);
    expect(nudge).not.toMatch(/tap Confirm it''s still on/);
  });

  it("JOB-240: a pending date/time request closes when the job is cancelled, reposted or loses its Helpr; the expiry notice only goes to a job still booked", () => {
    const files = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort();
    const withTrigger = files.filter((f) => /CREATE TRIGGER trg_jobs_close_pending_schedule_changes/.test(blankSqlComments(readFileSync(join(MIG, f), "utf8"))));
    expect(withTrigger.length).toBeGreaterThan(0);
    expect(fn("close_pending_schedule_changes_on_job_change")).toMatch(/SET status = 'expired', decided_at = now\(\)\s+WHERE job_id = NEW\.id AND status = 'pending'/);
    // JOB-240 (review): the request lapses at the start, by when auto_start_due_jobs has usually moved the booked job to
    // in_progress, so in_progress still counts as booked (PGlite: confirmRemindersSayTheDeadline, auto-started case).
    expect(fn("expire_unanswered_schedule_changes")).toMatch(/CONTINUE WHEN NOT \(\s+v_status IN \('accepted', 'in_progress'\) OR \(v_crew AND v_status IN \('open', 'in_progress'\)\)\s+\);/);
  });

  it("JOB-240 (3): lapsed date/time requests close every 10 minutes on their own cron job, not only in the hourly edge run", () => {
    const all = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort().map((f) => blankSqlComments(readFileSync(join(MIG, f), "utf8"))).join("\n");
    expect(all).toMatch(/cron\.schedule\('expire-time-asks', '6-59\/10 \* \* \* \*',\s*\$c\$SELECT public\.cron_record_work\('expire-time-asks', to_jsonb\(public\.expire_unanswered_schedule_changes\(\)\)\);\$c\$\)/);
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

  it("JOB-612 (review): On my way's refusal keeps Q5-154's 'tap Confirm' (the button's visible word)", () => {
    const body = fn("helper_mark_on_the_way");
    expect(body).toContain("HINT = 'Open the job and tap Confirm before heading out.'");
    expect(body).not.toMatch(/Confirm you''ll be at the job|Confirm You''ll Be at the Job/);
  });

  it("JOB-238: the day-before confirm stamps go through confirm_job_still_on; a direct client stamp is refused", () => {
    const wl = fn("enforce_helper_jobs_column_whitelist");
    // Clears still pass (helper_cancel_booking, helper_abort_job, ban settlements); a stamp needs the RPC's flag.
    expect(wl).toMatch(/NEW\.helper_dayof_confirmed_at IS DISTINCT FROM OLD\.helper_dayof_confirmed_at\s+AND NEW\.helper_dayof_confirmed_at IS NOT NULL\s+AND current_setting\('app\.confirm_rpc', true\) IS DISTINCT FROM '1' THEN\s+RAISE EXCEPTION/);
    const pl = fn("enforce_poster_jobs_money_lock");
    expect(pl).toMatch(/NEW\.poster_confirmed_at IS DISTINCT FROM OLD\.poster_confirmed_at\s+AND NEW\.poster_confirmed_at IS NOT NULL\s+AND current_setting\('app\.confirm_rpc', true\) IS DISTINCT FROM '1' THEN\s+RAISE EXCEPTION/);
    const rpc = fn("confirm_job_still_on");
    expect(rpc).toMatch(/SECURITY DEFINER/);
    expect(rpc).toMatch(/v_job\.status NOT IN \('accepted', 'in_progress'\)/);
    expect(rpc).toMatch(/v_now < v_opens/);
    expect(rpc).toMatch(/v_now >= v_closes/);
    expect(rpc).toMatch(/SET poster_confirmed_at = v_now/);
    expect(rpc).toMatch(/SET helper_dayof_confirmed_at = v_now/);
    // The flag is set only around the one UPDATE and cleared right after.
    expect(rpc).toMatch(/set_config\('app\.confirm_rpc', '', true\)/);
    const mig = readFileSync(join(MIG, "20261206043000_dayof_confirm_through_rpc.sql"), "utf8");
    expect(mig).toMatch(/REVOKE ALL ON FUNCTION public\.confirm_job_still_on\(uuid\) FROM PUBLIC, anon;/);
    // The client never writes either stamp itself, and never sends its own clock.
    const card = blankSqlComments(readFileSync(join(process.cwd(), "src/components/JobConfirmation.tsx"), "utf8"));
    expect(card).toContain('supabase.rpc("confirm_job_still_on", { p_job_id: jobId })');
    expect(card).not.toMatch(/\.update\(\s*\{\s*\[field\]/);
  });

  // The other side's notice is written by the RPC, in the stamp's transaction, only on a real stamp.
  it("JOB-238 review: confirm_job_still_on writes the other side's job_confirmed notice after its UPDATE; a repeat tap returns first", () => {
    const rpc = fn("confirm_job_still_on");
    const early = rpc.indexOf("RETURN v_job.helper_dayof_confirmed_at;");
    const stamp = rpc.indexOf("SET helper_dayof_confirmed_at = v_now");
    const insert = rpc.indexOf("INSERT INTO public.notifications (user_id, title, message, type, link, job_id)");
    const email = rpc.indexOf("PERFORM public.send_notice_email(v_recipient, v_title, v_message, 'info', v_link, p_job_id)");
    expect(early).toBeGreaterThan(0);
    expect(stamp).toBeGreaterThan(early);
    expect(insert).toBeGreaterThan(stamp);
    expect(email).toBeGreaterThan(insert);
    // The template's own words (notification-templates.ts job_confirmed), so noticeEs's Spanish shapes still match.
    expect(rpc).toContain("v_who || ' confirmed the job'");
    // JOB-628 (20261217110650): the real deadline and the next step, both sides and both-confirmed.
    expect(rpc).toContain(`'". Next: tap Confirm you''ll be there'`);
    expect(rpc).toContain(`'". Next: tap Confirm it''s still on'`);
    expect(rpc).toContain("'You''re both confirmed'");
    // A row a BEFORE INSERT trigger dropped (seed boundary, exact duplicate) is not emailed.
    expect(rpc).toMatch(/RETURNING id INTO v_notice_id;\s+IF v_notice_id IS NOT NULL THEN\s+PERFORM public\.send_notice_email/);
    const card = blankSqlComments(readFileSync(join(process.cwd(), "src/components/JobConfirmation.tsx"), "utf8"));
    expect(card).not.toMatch(/notifyJobParty/);
    expect(card).not.toMatch(/\.from\("jobs"\)\.select\("title, customer_id, helper_id"\)/);
  });

  async function tapConfirm(onConfirm?: () => void) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2037-10-21T20:00:00Z")); // Wed 3 PM CT, the day before: window open
    render(
      <JobConfirmation jobId="j1" isOwner isHelper={false} posterConfirmedAt={null} helperConfirmedAt="t"
        helperDayofConfirmedAt={null} dateNeeded="2037-10-22" startTime="09:00" jobStatus="accepted" helperOnTheWayAt={null} otherFirstName="Yusef" onConfirm={onConfirm} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm it's still on" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes, it's still on" }));
    await waitFor(() => expect(rpcCalls).toHaveLength(1));
  }

  it("JOB-238 review: a confirm makes one request; the app sends no notice of its own", async () => {
    rpcAnswer.data = "2037-10-21T20:00:00.000Z";
    const onConfirm = vi.fn();
    await tapConfirm(onConfirm);
    const { toast } = await import("sonner");
    // Wait for the success branch itself (onConfirm), then the dialog it closes: the dialog was open before the tap.
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("button", { name: "Yes, it's still on" })).toBeNull();
    });
    expect(rpcCalls).toEqual([["confirm_job_still_on", { p_job_id: "j1" }]]);
    expect(notifyJobParty).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.table === "jobs")).toHaveLength(0);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("JOB-238 review: confirm_not_open gets its own plain toast and is not reported", async () => {
    const { toast } = await import("sonner");
    vi.mocked(toast.error).mockClear();
    rpcAnswer.error = { message: "confirm_not_open" };
    await tapConfirm();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You can confirm starting at midnight the day before."));
    expect(reportSpy).not.toHaveBeenCalled();
  });

  it("JOB-238 review: a cancelled job and a real fault read as plain sentences (no em dash), only the fault is reported", async () => {
    const { toast } = await import("sonner");
    vi.mocked(toast.error).mockClear();
    rpcAnswer.error = { message: "job_not_live" };
    await tapConfirm();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn’t save that. This job may have been cancelled. Refresh the page."));
    expect(reportSpy).not.toHaveBeenCalled();
  });

  it("JOB-238 review: an unknown error says try again and goes to Sentry; a lapsed session does not", async () => {
    const { toast } = await import("sonner");
    vi.mocked(toast.error).mockClear();
    rpcAnswer.error = { message: "connection reset" };
    await tapConfirm();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn’t confirm. Try again."));
    expect(reportSpy).toHaveBeenCalledTimes(1);
  });

  it("JOB-238 review: not_signed_in says sign in again and is not reported", async () => {
    const { toast } = await import("sonner");
    vi.mocked(toast.error).mockClear();
    rpcAnswer.error = { message: "not_signed_in" };
    await tapConfirm();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You’re signed out. Sign in and try again."));
    expect(reportSpy).not.toHaveBeenCalled();
  });

  it("JOB-238 review: the four toasts are append-only en and es keys, plain sentences with no em dash", () => {
    const keys = ["jw.confirmGone", "jw.confirmTryAgain", "jw.confirmNotOpen", "jw.confirmSignedOut"] as const;
    for (const k of keys) {
      expect(enJobWorking[k]).toBeTruthy();
      expect(esJobWorking[k]).toBeTruthy();
      expect(enJobWorking[k]).not.toMatch(/\u2014|please/i);
      expect(esJobWorking[k]).not.toMatch(/\u2014/);
    }
    expect(esJobWorking["jw.confirmNotOpen"]).toBe("Puede confirmar a partir de la medianoche del día anterior.");
    const card = blankSqlComments(readFileSync(join(process.cwd(), "src/components/JobConfirmation.tsx"), "utf8"));
    for (const k of keys) expect(card).toContain(`wordInLang("${k}", "${enJobWorking[k]}")`);
  });

});
