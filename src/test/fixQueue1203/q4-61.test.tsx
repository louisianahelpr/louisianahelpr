/**
 * Fix queue 1203, Q4-61 (Jobs: messages and notifications). One test per finding, named by its id. Findings:
 * Deep audits 1203/Jobs/findings.json (JOB-) and First-time user audit 1203/full-audit-findings-from-journal.json
 * (FTU-0498 = item 498).
 *
 * Backend proofs (real Postgres, each migration applied 3x; red on the definition before it and on each planted defect):
 *   JOB-541 JOB-542 JOB-606 src/test/pglite/q461MessageAlerts.pglite.mjs
 *   JOB-609                 src/test/pglite/q461TextsFollowReminderSwitches.pglite.mjs
 *   JOB-610                 src/test/pglite/q461RunningLate.pglite.mjs, src/test/pglite/q461RunningLateTime.pglite.mjs
 *   JOB-608                 src/test/pglite/q461PushDevices.pglite.mjs
 *   JOB-611                 src/test/pglite/q461TestPush.pglite.mjs (+ src/test/fixQueue1203/q4-61.edge.test.ts)
 *
 * @mutate supabase/migrations/20261209214117_q4_61_message_alerts_follow_the_chat.sql |        AND n.read = false\n |
 * @mutate supabase/migrations/20261209214117_q4_61_message_alerts_follow_the_chat.sql |     AND NEW.team_thread_user_id IS NOT NULL; |     AND true;
 * @mutate supabase/migrations/20261209214117_q4_61_message_alerts_follow_the_chat.sql |        AND NOT public.is_off_job(m.job_id, m.receiver_id)\n |
 * @mutate supabase/migrations/20261211030000_q4_98_declutter_checkout_texts_open_the_step.sql |       IF v_rem_kind IS NOT NULL AND v_rem_always IS TRUE THEN |       IF false THEN
 * @mutate supabase/migrations/20261209214119_q4_61_running_late_reaches_the_poster.sql | 'job_updates', 'Running late', NULL, 15) | 'job_updates', 'Running later', NULL, 15)
 * @mutate src/components/job-card/RunningLateSheet.tsx |       const { error } = await supabase.rpc("helper_running_late", { p_job_id: jobId, p_minutes: minutes }); |       const error = { code: "PGRST202" };
 * @mutate src/components/notificationPanel/arrivalGate.ts |   if (!prefs \|\| !prefs.push_enabled) return false; |   if (!prefs) return false;
 * @mutate src/components/notificationPanel/arrivalGate.ts |   if (typeof document === "undefined" \|\| document.visibilityState !== "visible") return false; |   if (typeof document === "undefined") return false;
 * @mutate src/components/notificationPanel/arrivalGate.ts |   if (QUIET_ARRIVAL_TYPES.has(n.type)) return false; |
 * @mutate src/components/notificationPanel/arrivalAlert.ts |   if (isNativePlatform) return true; |
 * @mutate src/components/notificationPanel/arrivalGate.ts |   return categoryAllows(n, prefs, lookups); |   return true;
 * @mutate src/components/notificationPanel/arrivalCategory.ts |   if (reminder && reminder.always_on === true) return true; |
 * @mutate src/components/notificationPanel/arrivalCategory.ts |   if (reminder && reminder.pref_column) return prefs[reminder.pref_column] === true; |
 * @mutate src/components/notificationPanel/arrivalCategory.ts |   if (n.type === "info" && n.title === "Test from Helpr") return true; |
 * @mutate src/components/job-card/RunningLateSheet.tsx | an alert right away saying you're about {minutes} minutes late. | an alert right away with your new arrival time.
 * @mutate supabase/migrations/20261209231600_q4_61_running_late_counts_from_the_start.sql | GREATEST(now(), v_start) + make_interval | now() + make_interval
 * @mutate supabase/functions/_shared/noticeEs.ts |   ['{name} is running about {n} min late on "{q}".', '{name} va unos {n} min tarde a "{q}".'],\n |
 * @mutate src/lib/nativePush.ts |       if (isNativePlatform && !currentDeviceToken) return; |
 * @mutate src/lib/authSignOut.ts |     if (userId && push && options.scope === "global") await push.revokePushDevices("none");\n |
 * @mutate supabase/migrations/20261209214121_q4_61_test_push_checks_the_device.sql |   ELSIF NEW.type = 'info' AND NEW.title = 'Test from Helpr' THEN |   ELSIF false THEN
 * @mutate src/components/notificationPreferences/useSendTestPush.ts |       if (devices > 0 && !pushHeld) { |       if (devices > 0) {
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor, act } from "@testing-library/react";
import { toast } from "sonner";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import type { Notification } from "@/components/notificationPanel/types";

const h = vi.hoisted(() => ({
  prefs: { push_enabled: true, quiet_start: null as string | null, quiet_end: null as string | null } as Record<string, unknown> | null,
  native: false,
  typeMap: [
    { type: "application", pref_column: "job_applications" }, { type: "work_status", pref_column: "work_status" },
    { type: "job_updates", pref_column: "job_updates" }, { type: "info", pref_column: "work_status" },
  ] as { type: string; pref_column: string | null }[],
  reminders: [
    { kind: "running_late", always_on: true, pref_column: null, match_type: "job_updates", match_title: "Running late", match_message_like: null },
    { kind: "start_soon", always_on: false, pref_column: "remind_start_soon", match_type: "job_updates", match_title: "Starting soon", match_message_like: "%starts in%" },
  ] as Record<string, unknown>[],
  rpc: vi.fn(),
  inserts: [] as unknown[],
  invoke: vi.fn(),
  showLocal: vi.fn(),
}));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/pushNotifications", () => ({ showLocalNotification: h.showLocal, getPushPermission: () => "granted" }));
vi.mock("@/lib/nativeInit", () => ({ get isNativePlatform() { return h.native; } }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const rows = () => (table === "notification_type_pref_map" ? h.typeMap : table === "job_reminder_types" ? h.reminders : []);
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq"]) chain[m] = () => chain;
    chain.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok);
    chain.maybeSingle = async () => ({ data: h.prefs, error: null });
    chain.insert = (row: unknown) => { h.inserts.push(row); return { select: async () => ({ data: [{ id: "m1" }], error: null }) }; };
    return chain;
  };
  return { supabase: { from, rpc: (...a: unknown[]) => h.rpc(...a), functions: { invoke: (...a: unknown[]) => h.invoke(...a) } } };
});

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));
const MIG_DIR = join(ROOT, "supabase", "migrations");
const migration = (suffix: string) => {
  const f = readdirSync(MIG_DIR).find((x) => x.endsWith(suffix));
  if (!f) throw new Error(`migration *${suffix} not found`);
  return f;
};
const defs = effectiveDefs(MIG_DIR);
const newest = (fn: string) => {
  const d = defs.get(fn);
  if (!d) throw new Error(`${fn}: no definition`);
  return { file: d.file, body: blankSqlComments(d.stmt) };
};

const note = (over: Partial<Notification> = {}): Notification => ({
  id: "n1", user_id: "u1", title: "New application", message: "Ana P. applied to \"Mow\".", type: "application",
  read: false, link: "/posts?job=j1", job_id: "j1", created_at: "2026-12-09T15:00:00Z", ...over,
});

let chimes = 0;
beforeEach(() => {
  h.prefs = { push_enabled: true, quiet_start: null, quiet_end: null, job_applications: true, work_status: true, job_updates: true, remind_start_soon: true };
  h.native = false;
  h.rpc.mockReset();
  h.inserts.length = 0;
  h.showLocal.mockReset();
  vi.mocked(toast).mockClear();
  chimes = 0;
  class FakeAudio {
    currentTime = 0;
    destination = {};
    constructor() { chimes += 1; }
    createOscillator() { return { connect() {}, frequency: { setValueAtTime() {} }, start() {}, stop() {}, onended: null }; }
    createGain() { return { connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
    close() { return Promise.resolve(); }
  }
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudio;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
});
afterEach(() => cleanup());

describe("JOB-541 / JOB-542 / JOB-606: message alerts follow the chat", () => {
  it("JOB-541: only an UNREAD alert holds the next one back", () => {
    const fn = newest("notify_message_recipient");
    expect(fn.file).toBe(migration("_q4_61_message_alerts_follow_the_chat.sql"));
    expect(fn.body).toMatch(/AND n\.link = v_link\s+AND n\.read = false\s+AND n\.created_at > now\(\) - interval '15 minutes'/);
  });

  it("JOB-542: a job chat is emailed with the 15-minute reminder, a support thread at once", () => {
    const fn = newest("notify_message_recipient");
    expect(fn.body).toMatch(/v_email_on := COALESCE\(v_email_on, true\) AND NOT COALESCE\(NEW\.is_system, false\)\s+AND NEW\.team_thread_user_id IS NOT NULL;/);
    const sweep = newest("sweep_unread_message_reminders");
    expect(sweep.file).toBe(migration("_q4_61_message_alerts_follow_the_chat.sql"));
    expect(sweep.body).toMatch(/IF v_rung = 1 THEN\s+SELECT p\.email_messages INTO v_email_on/);
    expect(sweep.body).toContain("'/functions/v1/send-notification-email'");
    // The settings row says when the email comes, in both languages.
    const en = code("src/lib/i18n/enNotifPrefs.ts");
    expect(en).toContain("A job chat is emailed with the first reminder.");
    expect(code("src/lib/i18n/esNotifPrefs.ts")).toContain("El correo de un chat de trabajo llega con el primer recordatorio.");
    expect(code("src/components/notificationPreferences/constants.tsx")).toContain("A job chat is emailed with the first reminder.");
  });

  it("JOB-606: no 'waiting on your reply' for a chat that can no longer be answered", () => {
    const sweep = newest("sweep_unread_message_reminders");
    expect(sweep.body).toContain("AND (public.job_messaging_closes_at(m.job_id) IS NULL OR public.job_messaging_closes_at(m.job_id) > p_now)");
    expect(sweep.body).toContain("AND NOT public.is_off_job(m.job_id, m.receiver_id)");
    expect(sweep.body).toContain("AND NOT public.is_off_job(m.job_id, m.sender_id)");
    // The JOB-604 block check (Q1-22) is still there.
    expect(sweep.body).toMatch(/SELECT 1 FROM public\.user_blocks ub/);
  });
});

describe("JOB-609: texts follow the Job reminders switches", () => {
  it("JOB-609: sms_claim_due reads job_reminder_kind before the category, like the push", () => {
    const fn = newest("sms_claim_due");
    expect(fn.file).toBe(migration("_q4_98_declutter_checkout_texts_open_the_step.sql")); // Q4-98 restated it verbatim plus the link, over Q4-61's switches
    const reminder = fn.body.indexOf("FROM public.job_reminder_kind(n.type, n.title, n.message) k");
    const category = fn.body.indexOf("FROM public.notification_type_pref_map WHERE type = n.type");
    expect(reminder).toBeGreaterThan(0);
    expect(category).toBeGreaterThan(reminder);
    expect(fn.body).toMatch(/IF v_rem_kind IS NOT NULL AND v_rem_always IS TRUE THEN\s+NULL;/);
    // Q4-46's needs-you return steps are kept (restated from the newest definition).
    expect(fn.body).toContain("'no_show_answer'");
  });
});

describe("JOB-610: Running late reaches the poster", () => {
  it("JOB-610: the RPC, the always-on reminder row, the urgent text and the email", () => {
    expect(newest("helper_running_late").body).toContain("'Running late'");
    const sql = blankSqlComments(readFileSync(join(MIG_DIR, migration("_q4_61_running_late_reaches_the_poster.sql")), "utf8"));
    expect(sql).toMatch(/\('running_late', 'Running late', [^)]*true, NULL, 'job_updates', 'Running late', NULL, 15\)/);
    expect(newest("sms_kind_for").body).toContain("WHEN p_type = 'job_updates' AND p_title = 'Running late' THEN 'starting_soon'");
    expect(newest("jobs_notice_email_type").body).toContain("WHEN p_type = 'job_updates' AND p_title = 'Running late' THEN 'job_updates'");
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.helper_running_late\(uuid, integer\) FROM PUBLIC, anon;/);
  });

  it("JOB-610: the sheet sends through helper_running_late and says it was sent, not that the poster knows", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    const { RunningLateSheet } = await import("@/components/job-card/RunningLateSheet");
    const close = vi.fn();
    render(<RunningLateSheet open onOpenChange={close} jobId="j1" posterId="p1" posterName="Lexi Lambert" userId="h1" />);
    fireEvent.click(screen.getByRole("button", { name: "20 min" }));
    fireEvent.click(screen.getByRole("button", { name: "Tell Lexi" }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(h.rpc).toHaveBeenCalledWith("helper_running_late", { p_job_id: "j1", p_minutes: 20 });
    expect(h.inserts).toHaveLength(0);
    expect(toast).toHaveBeenCalledWith("Sent to Lexi.");
    // JOB-610 review: the sheet promises only what every notice says (how late). A job with no start time gets no
    // arrival time, so "your new arrival time" would be a promise the alert cannot always keep.
    expect(screen.getByText("Lexi gets an alert right away saying you're about 20 minutes late.")).toBeTruthy();
    expect(screen.queryByText(/new arrival time/)).toBeNull();
    // The arrival time counts from the start time (or from now, once the start passed), never from the tap alone.
    const fn = newest("helper_running_late");
    expect(fn.file).toBe(migration("_q4_61_running_late_counts_from_the_start.sql"));
    expect(fn.body).toContain("v_start := (v_job.date_needed + v_job.start_time) AT TIME ZONE 'America/Chicago';");
    expect(fn.body).toContain("GREATEST(now(), v_start) + make_interval(mins => p_minutes)");
    expect(fn.body).toMatch(/IF v_job\.start_time IS NOT NULL THEN[\s\S]*' They expect to arrive around '/);
    expect(vi.mocked(toast).mock.calls.flat().join(" ")).not.toMatch(/knows/);
  });

  it("JOB-610: the notice and its Settings row read in Spanish too", async () => {
    const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
    expect(noticeInSpanish("Running late")).toBe("Va tarde");
    expect(noticeInSpanish('Yusef B. is running about 20 min late on "Mow the yard". They expect to arrive around 9:38 AM.'))
      .toBe('Yusef B. va unos 20 min tarde a "Mow the yard". Espera llegar como a las 9:38 AM.');
    // No start time: no arrival time, in both languages.
    expect(noticeInSpanish('Yusef B. is running about 30 min late on "Wash the car".')).toBe('Yusef B. va unos 30 min tarde a "Wash the car".');
    const { enNotifPrefs } = await import("@/lib/i18n/enNotifPrefs");
    const { esNotifPrefs } = await import("@/lib/i18n/esNotifPrefs");
    expect(enNotifPrefs["np.jr.l.running_late"]).toBe("Running late");
    expect((esNotifPrefs as Record<string, string>)["np.jr.l.running_late"]).toBe("Va tarde");
    // The Settings row's English must match the server row word for word (jobReminderWords).
    const sql = readFileSync(join(MIG_DIR, migration("_q4_61_running_late_reaches_the_poster.sql")), "utf8");
    expect(sql).toContain(enNotifPrefs["np.jr.d.running_late"].replace(/'/g, "''"));
  });
});

describe("JOB-607 / FTU-0498: the website's arrival alert", () => {
  const run = async (n: Notification) => {
    const { arrivalAlerted } = await import("@/components/notificationPanel/arrivalAlert");
    const { resetArrivalGate } = await import("@/components/notificationPanel/arrivalGate");
    resetArrivalGate();
    return arrivalAlerted(n);
  };

  it("JOB-607: a hidden tab gets no local pop-up and no chime (the web push delivers it, once)", async () => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    expect(await run(note())).toBe(false);
    expect(h.showLocal).not.toHaveBeenCalled();
    expect(chimes).toBe(0);
    expect(code("src/components/notificationPanel/arrivalAlert.ts")).not.toContain("showLocalNotification");
  });

  it("JOB-607: Push off or quiet hours: no chime, no toast", async () => {
    h.prefs = { push_enabled: false, quiet_start: null, quiet_end: null };
    expect(await run(note())).toBe(false);
    h.prefs = { push_enabled: true, quiet_start: "00:00", quiet_end: "23:59" };
    expect(await run(note())).toBe(false);
    expect(chimes).toBe(0);
    expect(toast).not.toHaveBeenCalled();
  });

  it("JOB-607: a message in the chat the member has open does not chime", async () => {
    const { arrivalAlerted } = await import("@/components/notificationPanel/arrivalAlert");
    const { resetArrivalGate, setOpenChat } = await import("@/components/notificationPanel/arrivalGate");
    resetArrivalGate();
    setOpenChat({ jobId: "j1", otherUserId: "p1" });
    expect(await arrivalAlerted(note({ type: "message", link: "/messages?jobId=j1&userId=p1" }))).toBe(false);
    expect(await arrivalAlerted(note({ type: "message", link: "/messages?jobId=j2&userId=p1" }))).toBe(true);
    expect(code("src/pages/messages/Messages.tsx")).toMatch(/activeConvoRef\.current = activeConvo;\s+return setOpenChat\(activeConvo\);/);
  });

  it("FTU-0498: a visible tab shows what arrived with a View button; job matches and giveaway reminders stay quiet", async () => {
    const { setArrivalNavigate } = await import("@/components/notificationPanel/arrivalAlert");
    const go = vi.fn();
    setArrivalNavigate(go);
    expect(await run(note())).toBe(true);
    expect(chimes).toBe(1);
    const [title, opts] = vi.mocked(toast).mock.calls[0] as [string, { description?: string; action?: { label: string; onClick: () => void } }];
    expect(title).toBe("New application");
    expect(opts.description).toBe('Ana P. applied to "Mow".');
    expect(opts.action?.label).toBe("View");
    act(() => opts.action?.onClick());
    expect(go).toHaveBeenCalledWith("/posts?job=j1");
    setArrivalNavigate(null);
    vi.mocked(toast).mockClear();
    expect(await run(note({ type: "job_match", title: "New job posted" }))).toBe(false);
    expect(await run(note({ type: "giveaway_reminders", title: "Today's giveaway" }))).toBe(false);
    expect(toast).not.toHaveBeenCalled();
    expect(chimes).toBe(1);
    expect(code("src/components/inbox/InboxButton.tsx")).toContain("m.holdArrivalAlerts((path) => navigate(path))");
  });

  it("JOB-607: in the iPhone/Android app the push listener owns the toast; the page only chimes", async () => {
    h.native = true;
    expect(await run(note())).toBe(true);
    expect(chimes).toBe(1);
    expect(toast).not.toHaveBeenCalled();
    h.native = false;
    expect(await run(note())).toBe(true);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("FTU-0498: a row whose own switch is off does not chime or pop up, with Push on", async () => {
    h.prefs = { ...h.prefs, job_applications: false };
    expect(await run(note())).toBe(false);
    expect(chimes).toBe(0);
    expect(toast).not.toHaveBeenCalled();
    // Another category with its switch on still does.
    expect(await run(note({ type: "work_status", title: "Helpr started" }))).toBe(true);
    // A switchable job reminder follows its own remind_* switch, not the category.
    h.prefs = { ...h.prefs, job_updates: true, remind_start_soon: false };
    expect(await run(note({ type: "job_updates", title: "Starting soon", message: "Mow starts in 1 hour." }))).toBe(false);
    h.prefs = { ...h.prefs, job_updates: false, remind_start_soon: true };
    expect(await run(note({ type: "job_updates", title: "Starting soon", message: "Mow starts in 1 hour." }))).toBe(true);
    // An always-on reminder (Running late) comes through with its category off.
    expect(await run(note({ type: "job_updates", title: "Running late", message: "x" }))).toBe(true);
    // Any other job update follows the category, which is off now.
    expect(await run(note({ type: "job_updates", title: "Job updated", message: "x" }))).toBe(false);
    // The member's own test push checks the device only.
    h.prefs = { ...h.prefs, work_status: false };
    expect(await run(note({ type: "info", title: "Test from Helpr", message: "x" }))).toBe(true);
  });

  it("JOB-607: the website's quiet hours are the push's quiet hours (same code)", () => {
    const body = (f: string) => readFileSync(resolve(ROOT, f), "utf8").slice(readFileSync(resolve(ROOT, f), "utf8").indexOf("// Parse a Postgres"))
      .replace(/;/g, "").replace(/'/g, '"').replace(/\s+/g, " ");
    expect(body("src/lib/quietHours.ts")).toBe(body("supabase/functions/send-push-notification/quietHours.ts"));
  });
});

describe("JOB-608: Log out everywhere and a password reset stop the other devices' pushes", () => {
  it("JOB-608: the global sign-out revokes every push device before the session ends; the reset keeps this one", () => {
    const src = code("src/lib/authSignOut.ts");
    const helper = src.slice(src.indexOf("export async function signOutWithPushCleanup"));
    const revoke = helper.indexOf('if (userId && push && options.scope === "global") await push.revokePushDevices("none");');
    expect(revoke).toBeGreaterThan(0);
    expect(helper.indexOf("supabase.auth.signOut")).toBeGreaterThan(revoke);
    // Land #5225: signOutOtherDevices lives in its own module (off every signed-in first screen).
    const othersSrc = code("src/lib/authSignOutOthers.ts");
    const others = othersSrc.slice(othersSrc.indexOf("export async function signOutOtherDevices"));
    expect(others.length).toBeGreaterThan(100);
    const keep = others.indexOf('await push.revokePushDevices("this_device")');
    expect(keep).toBeGreaterThan(0);
    expect(others.indexOf('supabase.auth.signOut({ scope: "others" })')).toBeGreaterThan(keep);
    expect(code("src/pages/auth/ResetPassword.tsx")).toContain("setOthersSignedOut(await signOutOtherDevices());");
    const native = code("src/lib/nativePush.ts");
    expect(native).toContain('supabase.rpc("revoke_push_devices", { p_keep_token: keepToken, p_keep_endpoint: keepEndpoint })');
    expect(native).toContain("if (endpoint === undefined) return;");
    // A phone that has not registered this session keeps its own row (its token is unknown).
    expect(native).toContain("if (isNativePlatform && !currentDeviceToken) return;");
    // The old doc comments still sit directly above their own functions.
    const raw = (f: string) => readFileSync(resolve(ROOT, f), "utf8");
    expect(raw("src/lib/nativePush.ts")).toMatch(/exception to monitoring, then let sign-out proceed regardless\.\n \*\/\nexport async function unregisterPushOnSignOut/);
    expect(raw("src/lib/webPush.ts")).toMatch(/notifications\. Never throws; never blocks sign-out\.\n \*\/\nexport async function removeWebPushSubscription/);
    expect(newest("revoke_push_devices").body).toMatch(/DELETE FROM public\.push_subscriptions\s+WHERE user_id = v_uid/);
    expect(newest("push_token_one_account").body).toContain("DELETE FROM public.push_tokens WHERE token = NEW.token AND user_id <> NEW.user_id;");
  });
});

describe("JOB-611: Send a test says when the push was held back", () => {
  it("JOB-611: the test row skips the unrelated category switch in the fan-out", () => {
    const fn = newest("fan_out_push_on_notification");
    // Q5-38 (DEC-476) restated the function after Q4-61, carrying the test-row branch unchanged.
    expect(fn.file).toBe(migration("_q5_38_declutter_notices_push_and_emails.sql"));
    expect(fn.body).toMatch(/ELSIF NEW\.type = 'info' AND NEW\.title = 'Test from Helpr' THEN\s+NULL;/);
  });

  it("JOB-611: Push off and quiet hours are named, and no device is claimed", async () => {
    const { useSendTestPush } = await import("@/components/notificationPreferences/useSendTestPush");
    const setCount = vi.fn();
    h.invoke.mockResolvedValue({ data: { success: true, channels: {
      in_app: { status: "sent" }, email: { status: "sent", detail: "le…@x.com" },
      push: { status: "skipped", devices: 1, reason: "push_off" },
    } }, error: null });
    const { result } = renderHook(() => useSendTestPush("u1", setCount));
    await act(() => result.current.sendTestPush());
    const said = vi.mocked(toast.warning).mock.calls.flat().join(" ");
    expect(said).toContain("the Push switch on the All notifications row is off");
    expect(said).not.toMatch(/push to 1 device/);
    vi.mocked(toast.warning).mockClear();
    h.invoke.mockResolvedValue({ data: { success: true, channels: {
      in_app: { status: "sent" }, email: { status: "sent" },
      push: { status: "skipped", devices: 2, reason: "quiet_hours", until: "07:00" },
    } }, error: null });
    await act(() => result.current.sendTestPush());
    expect(vi.mocked(toast.warning).mock.calls.flat().join(" ")).toContain("quiet hours are on until 7:00 AM");
  });
});
