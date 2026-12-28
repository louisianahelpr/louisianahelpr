/**
 * Fix queue 1203, Q1-22 (Jobs: Messages and notifications). One test per finding, named by its id. Findings:
 * Deep audits 1203/Jobs/findings.json (JOB-) and First-time user audit 1203/visual-findings.json (V-).
 *
 * Backend proofs (real Postgres, each migration applied 3x; red on the definition before it and on each planted defect):
 *   JOB-539 src/test/pglite/jobStatusNoticeOnlyOnTheJob.pglite.mjs
 *   JOB-604 src/test/pglite/blockStopsMessageReminders.pglite.mjs
 *   JOB-603 src/test/pglite/jobTalkNotObjectionable.pglite.mjs
 *
 * @mutate src/components/richMessageInput/ViolationDialog.tsx | "Phone numbers can't be sent in Helpr chat. Keep talking here: | "Phone numbers can't be sent in Helpr chat. Helpr texts the other person your contact details automatically. Keep talking here:
 * @mutate src/components/QuickReplies.tsx |   const showMarkDone = audience === "helper" && hiredHelpr && jobStatus === "in_progress" && !!onMarkDone; |   const showMarkDone = false;
 * @mutate src/components/QuickReplies.tsx |     if (!markOnTheWay \|\| !onSend \|\| !(await markOnTheWay())) return; |     if (!markOnTheWay \|\| !onSend) return; void markOnTheWay();
 * @mutate src/components/QuickReplies.tsx | && isTodayJob(jobDateNeeded) && | &&
 * @mutate src/components/messages/chatView/ChatQuickReplies.tsx |       onMarkDone={() => navigate(`/jobs/${encodeURIComponent(jobId)}`)} |       onMarkDone={() => navigate("/jobs")}
 * @mutate src/components/messages/MessageBubble.tsx |         ) : mine && m.flagged_hidden ? ( |         ) : false ? (
 * @mutate src/pages/messages/messagesData/loadConversations.ts |   if (blockedProblem) return { problem: blockedProblem }; |
 * @mutate src/pages/messages/useMessagesData.ts |       setDeepLinkPerson(await fetchDeepLinkPerson(deepLinkUserId)); |
 * @mutate src/pages/messages/messagesData/personOnlyLink.ts |     .filter((c) => c.otherUserId === userId && !c.teamThread) |     .filter((c) => !c.teamThread)
 * @mutate supabase/migrations/20261207173929_job_status_rows_hired_not_on_the_way.sql |     AND NOT public.is_off_job(NEW.id, p.participant)\n |
 * @mutate supabase/migrations/20261228084052_every_message_gets_its_alert.sql | WHERE (ub.blocker_id = m.receiver_id AND ub.blocked_id = m.sender_id) | WHERE (ub.blocker_id = m.receiver_id AND ub.blocked_id = m.receiver_id)
 * @mutate supabase/migrations/20261206162933_job_talk_not_objectionable.sql |   IF NEW.flag_reason = 'objectionable' THEN | IF false THEN
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { join, resolve } from "node:path";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { NavigateFunction } from "react-router-dom";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import type { Conversation, Message } from "@/components/messages/types";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  fromCalls: [] as string[],
  blocks: [] as { blocker_id: string; blocked_id: string }[],
  fetchConversations: vi.fn(),
}));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/userBlocks", () => ({
  getBlockedUserIds: async (uid: string) =>
    new Set(h.blocks.flatMap((b) => (b.blocker_id === uid ? [b.blocked_id] : b.blocked_id === uid ? [b.blocker_id] : []))),
  readUserBlockRows: async () => ({ data: h.blocks, error: null, status: 200 }),
  areUsersBlocked: async (a: string, b: string) => h.blocks.some((x) => (x.blocker_id === a && x.blocked_id === b) || (x.blocker_id === b && x.blocked_id === a)),
}));
vi.mock("@/pages/messages/messagesData/loadConversations", async (orig) => ({
  ...(await orig<typeof import("@/pages/messages/messagesData/loadConversations")>()),
  fetchConversations: (...args: unknown[]) => h.fetchConversations(...args),
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (result: unknown) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or", "order", "limit", "lt", "lte", "gt", "like", "in", "is", "not", "update"]) c[m] = () => c;
    c.maybeSingle = () => Promise.resolve(result);
    c.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej);
    return c;
  };
  return {
    supabase: {
      from: (table: string) => {
        h.fromCalls.push(table);
        if (table === "jobs") return chain({ data: { id: "job-1", title: "Fix the fence", status: "accepted", customer_id: "user-1", helper_id: "other-1" }, error: null });
        return chain({ data: [], error: null });
      },
      rpc: (fn: string, args: unknown) => h.rpc(fn, args),
      auth: { refreshSession: () => Promise.resolve({ data: {}, error: null }) },
      channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}) }),
      removeChannel: () => {},
    },
  };
});

import { toast } from "sonner";
import { ViolationDialog, violationTitle } from "@/components/richMessageInput/ViolationDialog";
import { scanMessage } from "@/lib/messageScanner";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { QuickReplies } from "@/components/QuickReplies";
import { ChatQuickReplies } from "@/components/messages/chatView/ChatQuickReplies";
import { markOnTheWayFromChat } from "@/components/messages/chatView/markOnTheWayFromChat";
import { MessageBubble } from "@/components/messages/MessageBubble";
import { todayYmd } from "@/lib/jobDate";
import { buildDeepLinkPlaceholder } from "@/pages/messages/messagesData/loadConversations";
import { newestThreadWith } from "@/pages/messages/messagesData/personOnlyLink";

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

beforeEach(() => {
  h.rpc.mockReset();
  h.rpc.mockResolvedValue({ data: [], error: null });
  h.fromCalls.length = 0;
  h.blocks = [];
  vi.mocked(toast).mockClear();
  vi.mocked(toast.error).mockClear();
});
afterEach(() => cleanup());

describe("JOB-536: the phone-number dialog promises nothing the app does not do", () => {
  it("JOB-536: no dictionary string or dialog fallback promises Helpr texts the other person your contact details", () => {
    const dialog = readFileSync(resolve(ROOT, "src/components/richMessageInput/ViolationDialog.tsx"), "utf8");
    expect(Object.keys(enMessages).length).toBeGreaterThan(250);
    expect(Object.keys(esMessages).length).toBeGreaterThan(250);
    const promises = (text: string) => /contact details automatically|sus datos de contacto por mensaje de texto/.test(text);
    expect(Object.entries(enMessages).filter(([, v]) => promises(v)).map(([k]) => k)).toEqual([]);
    expect(Object.entries(esMessages).filter(([, v]) => promises(v)).map(([k]) => k)).toEqual([]);
    expect(promises(dialog)).toBe(false);
    // The keys the dialog reads are the ones checked above.
    expect(enMessages["msg.vd.why.phone_number"]).toContain("Keep talking here");
  });

  it("JOB-536: the chat dialog says to keep talking here, with a title that promises no later reveal", () => {
    render(<ViolationDialog violations={scanMessage("it is 504-555-0100")} onOpenChange={() => {}} />);
    expect(screen.getByRole("heading", { name: "Let's keep it on Helpr" })).toBeTruthy();
    expect(document.body.textContent).toContain(
      "Phone numbers can't be sent in Helpr chat. Keep talking here: this chat stays open through the job day, and the other person is alerted to new messages.",
    );
    expect(document.body.textContent).not.toContain("Kept private for now");
    expect(violationTitle(["email"])).toBe("Let's keep it on Helpr");
  });

  it("JOB-536: the application dialog says the chat opens once hired", () => {
    render(<ViolationDialog where="application" violations={scanMessage("it is 504-555-0100")} onOpenChange={() => {}} />);
    expect(document.body.textContent).toContain(
      "Phone numbers can't go in your application. Once you're hired, you and the person who posted the job can talk on Helpr.",
    );
  });
});

describe("JOB-537: the chat's job chips run the job step, or are not there", () => {
  it("JOB-537: no 'Job complete' reply in any status, and no one-tap 'Done' while the work is under way", () => {
    for (const jobStatus of ["open", "accepted", "in_progress", "completed"]) {
      const onSend = vi.fn();
      render(<QuickReplies onSelect={vi.fn()} onSend={onSend} audience="helper" jobStatus={jobStatus} />);
      expect(screen.queryByText("Job complete"), jobStatus).toBeNull();
      expect(screen.queryByRole("button", { name: /^Send "Done"$/ }), jobStatus).toBeNull();
      cleanup();
    }
  });

  it("JOB-537: Mark job done shows only for the hired Helpr while the work is under way, and opens the job step", () => {
    const onMarkDone = vi.fn();
    const onSend = vi.fn();
    render(<QuickReplies onSelect={vi.fn()} onSend={onSend} audience="helper" jobStatus="in_progress" hiredHelpr onMarkDone={onMarkDone} />);
    fireEvent.click(screen.getByRole("button", { name: /Mark job done/ }));
    expect(onMarkDone).toHaveBeenCalledTimes(1);
    expect(onSend).not.toHaveBeenCalled();
    cleanup();
    for (const [jobStatus, hired] of [["accepted", true], ["completed", true], ["in_progress", false]] as const) {
      render(<QuickReplies onSelect={vi.fn()} onSend={vi.fn()} audience="helper" jobStatus={jobStatus} hiredHelpr={hired} onMarkDone={onMarkDone} />);
      expect(screen.queryByRole("button", { name: /Mark job done/ }), `${jobStatus} hired=${hired}`).toBeNull();
      cleanup();
    }
  });

  it("JOB-537: On my way sets the job step on the server first, and only then sends the line", async () => {
    const order: string[] = [];
    const markOnTheWay = vi.fn(async () => { order.push("server"); return true; });
    const onSend = vi.fn(() => { order.push("send"); });
    const onSelect = vi.fn();
    render(<QuickReplies onSelect={onSelect} onSend={onSend} audience="helper" jobStatus="accepted" hiredHelpr jobDateNeeded={todayYmd()} markOnTheWay={markOnTheWay} />);
    fireEvent.click(screen.getByRole("button", { name: /^On my way$/ }));
    fireEvent.click(screen.getByRole("button", { name: "15 min" }));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith(expect.stringMatching(/^🚗 On my way, about 15 min \(around \d{1,2}:\d{2} [AP]M\)\.$/)));
    expect(order).toEqual(["server", "send"]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("JOB-537: a refused On my way sends nothing", async () => {
    const markOnTheWay = vi.fn(async () => false);
    const onSend = vi.fn();
    render(<QuickReplies onSelect={vi.fn()} onSend={onSend} audience="helper" jobStatus="accepted" hiredHelpr jobDateNeeded={todayYmd()} markOnTheWay={markOnTheWay} />);
    fireEvent.click(screen.getByRole("button", { name: /^On my way$/ }));
    fireEvent.click(screen.getByRole("button", { name: "10 min" }));
    await waitFor(() => expect(markOnTheWay).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("JOB-537: On my way is hidden on another day, in every other status, and for anyone not hired", () => {
    const base = { onSelect: vi.fn(), onSend: vi.fn(), audience: "helper" as const, markOnTheWay: async () => true };
    const cases: [string, string | null, boolean][] = [
      ["accepted", "2099-01-01", true],
      ["accepted", null, true],
      ["open", todayYmd(), true],
      ["in_progress", todayYmd(), true],
      ["completed", todayYmd(), true],
      ["accepted", todayYmd(), false],
    ];
    for (const [jobStatus, date, hired] of cases) {
      render(<QuickReplies {...base} jobStatus={jobStatus} jobDateNeeded={date} hiredHelpr={hired} />);
      expect(screen.queryByRole("button", { name: /^On my way$/ }), `${jobStatus} ${date} hired=${hired}`).toBeNull();
      cleanup();
    }
  });

  it("JOB-537: in the chat, Mark job done opens this job's page", () => {
    const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
    render(
      <MemoryRouter initialEntries={["/messages"]}>
        <Routes>
          <Route path="/messages" element={<ChatQuickReplies jobId="job-9" onSelect={vi.fn()} onSend={vi.fn()} audience="helper" jobStatus="in_progress" hiredHelpr />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Mark job done/ }));
    expect(screen.getByTestId("where").textContent).toBe("/jobs/job-9");
  });

  it("JOB-537: the chat's On my way calls helper_mark_on_the_way for the job, and a refusal reads the server's reason", async () => {
    h.rpc.mockResolvedValueOnce({ data: "ok", error: null });
    expect(await markOnTheWayFromChat("job-7")).toBe(true);
    expect(h.rpc).toHaveBeenCalledWith("helper_mark_on_the_way", { p_job_id: "job-7" });
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "on_the_way_too_early", code: "23514" } });
    expect(await markOnTheWayFromChat("job-7")).toBe(false);
    expect(vi.mocked(toast.error)).toHaveBeenCalledTimes(1);
  });

  it("JOB-537: the composer hands the chips the hired flag and the job's date, and the inbox reads date_needed", () => {
    const composer = code("src/components/messages/chatView/ChatComposer.tsx");
    expect(composer).toMatch(/<ChatQuickReplies\s+jobId=\{activeConvo\.jobId\}/);
    expect(composer).toMatch(/hiredHelpr=\{!!activeConvo\.viewerIsAssignedHelper && !activeConvo\.viewerIsOfferedHelper && !activeConvo\.viewerIsPoster\}/);
    expect(composer).toMatch(/jobDateNeeded=\{activeConvo\.jobDateNeeded\}/);
    const loader = code("src/pages/messages/messagesData/loadConversations.ts");
    expect((loader.match(/cancellation_reason(, photos)?, date_needed"/g) ?? []).length).toBe(2);
  });
});

describe("JOB-539: job-status rows reach only people on the job", () => {
  it("JOB-539: the newest insert_job_status_system_message skips anyone off the job, and hire/start/finish rows go to the hired Helpr or crew only", () => {
    const { file, body } = newest("insert_job_status_system_message");
    // Restated by Q3-22 (20261207173929: "✓ Hired", no row for on-the-way); the JOB-539 filters are verbatim.
    expect(file).toBe(migration("_job_status_rows_hired_not_on_the_way.sql"));
    expect(body).toContain("AND NOT public.is_off_job(NEW.id, p.participant)");
    expect(body).toMatch(/NEW\.status::text NOT IN \('accepted', 'in_progress', 'completed', 'disputed'\)\s+OR p\.participant = NEW\.helper_id\s+OR EXISTS \(SELECT 1 FROM public\.group_job_helpers g WHERE g\.job_id = NEW\.id AND g\.helper_id = p\.participant\)/);
    // FTU-0451 (Q3-22): the hire row now says "✓ Hired"; the client reads it and older "✓ Job awarded" rows by regex
    // (jobStatusAnnouncement.ts, SystemEventRow.tsx; checked in src/test/fixQueue1203/q3-22.test.tsx).
    expect(body).toContain("WHEN 'accepted'    THEN '✓ Hired'");
  });
});

describe("JOB-604: a block ends the reminders and the alerts about that person", () => {
  it("JOB-604: the newest reminder sweep skips a conversation with a block either way, and a block clears the unread alerts", () => {
    const sweep = newest("sweep_unread_message_reminders");
    // Restated by Q4-61 (20261209214117: JOB-606 skips a closed or left chat, JOB-542 emails the first reminder); the
    // JOB-604 block filter is verbatim. Restated by MNO-08 (20261228084052: later messages get their own reminder).
    expect(sweep.file).toBe(migration("_every_message_gets_its_alert.sql"));
    expect(sweep.body).toMatch(/NOT EXISTS \(\s*SELECT 1 FROM public\.user_blocks ub\s+WHERE \(ub\.blocker_id = m\.receiver_id AND ub\.blocked_id = m\.sender_id\)\s+OR \(ub\.blocker_id = m\.sender_id AND ub\.blocked_id = m\.receiver_id\)\)/);
    const clear = newest("clear_message_alerts_across_block");
    expect(clear.body).toMatch(/DELETE FROM public\.notifications n\s+WHERE n\.type = 'message'\s+AND n\.read IS NOT TRUE/);
    const sql = blankSqlComments(readFileSync(join(MIG_DIR, migration("_block_stops_message_reminders.sql")), "utf8"));
    expect(sql).toMatch(/CREATE TRIGGER trg_clear_message_alerts_across_block\s+AFTER INSERT ON public\.user_blocks/);
  });

  it("JOB-604: an old alert's chat link to someone I blocked says the chat is closed, never an empty chat", async () => {
    h.blocks = [{ blocker_id: "user-1", blocked_id: "other-1" }];
    const mine = await buildDeepLinkPlaceholder("user-1", "job-1", "other-1");
    expect(mine).toEqual({ problem: "You've blocked this person, so this chat is closed." });
    const theirs = await buildDeepLinkPlaceholder("other-1", "job-1", "user-1");
    expect(theirs).toEqual({ problem: "This chat is closed." });
    h.blocks = [];
    const open = await buildDeepLinkPlaceholder("user-1", "job-1", "other-1");
    expect("problem" in open).toBe(false);
  });
});

describe("JOB-603: everyday job talk is not 'objectionable', and a hidden message says so", () => {
  it("JOB-603: the newest objectionable_reason drops coons and chinks and needs a first-person threat at 'you'", () => {
    const { file, body } = newest("objectionable_reason");
    expect(file).toBe(migration("_job_talk_not_objectionable.sql"));
    expect(body).not.toMatch(/coons\?|chinks\?/);
    expect(body).toContain("(i(''| wi)ll|i''m gonna|im gonna|i''m going to|im going to|i am going to|i am gonna) (kill|shoot|stab|rape|murder) (you|u|ya)\\M'");
  });

  it("JOB-603: an objectionable hit files objectionable_language, tells the sender, and never runs the contact ladder", () => {
    const { body } = newest("apply_message_scan_consequence");
    const branch = body.slice(body.indexOf("IF NEW.flag_reason = 'objectionable' THEN"), body.indexOf("END IF;", body.indexOf("'Message not delivered'")));
    expect(branch).toContain("'objectionable_language'");
    expect(branch).toContain("'Message not delivered'");
    expect(branch).not.toContain("message_violation_ladder");
    expect(branch).toContain("RETURN NULL;");
  });

  it("JOB-603: my own hidden message says the other person didn't get it, never Delivered", () => {
    const convo = { otherUserId: "other-1", otherUserName: "Hank H.", jobTitle: "Fix the fence", jobId: "job-1", lastMessage: "", lastAt: "", unread: 0 } as Conversation;
    const m = {
      id: "m1", job_id: "job-1", sender_id: "user-1", receiver_id: "other-1", content: "we have coons in the attic", read: false,
      created_at: "2026-12-06T15:00:00Z", attachment_url: null, attachment_mime: null, attachment_size: null, attachment_duration: null,
      flagged_hidden: true,
    } as Message;
    const props = { mine: true, showReadReceipt: true, activeConvo: convo, retryMessage: vi.fn(), setLightboxPhoto: vi.fn(), onLongPress: vi.fn() };
    render(<MessageBubble m={m} {...props} />);
    expect(screen.getByText("Hank didn't get this message")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delivered" })).toBeNull();
    cleanup();
    render(<MessageBubble m={{ ...m, flagged_hidden: false }} {...props} />);
    expect(screen.queryByText(/didn't get this message/)).toBeNull();
  });
});

describe("V-255: a link to a person opens a chat with them, or says why it can't", () => {
  const CONVO = (over: Partial<Conversation>): Conversation => ({
    otherUserId: "other-1", otherUserName: "Dana R.", jobTitle: "Fix the fence", jobId: "job-1", lastMessage: "hi",
    lastAt: "2026-12-01T10:00:00.000Z", unread: 0, ...over,
  });

  async function renderPersonLink(convos: Conversation[]) {
    h.fetchConversations.mockResolvedValue(convos);
    const { useMessagesData } = await import("@/pages/messages/useMessagesData");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    return renderHook(
      () => useMessagesData({
        userId: null,
        cachedUser: { id: "user-1" },
        deepLinkJobId: null,
        deepLinkUserId: "other-1",
        navigate: vi.fn() as unknown as NavigateFunction,
        scrollToBottom: vi.fn(),
        activeConvoRef: { current: null },
        chatContainerRef: { current: null },
      }),
      { wrapper },
    );
  }

  it("V-255: picks the newest chat with that person, never someone else's", () => {
    const list = [CONVO({ jobId: "a", lastAt: "2026-12-01T10:00:00Z" }), CONVO({ jobId: "b", lastAt: "2026-12-03T10:00:00Z" }), CONVO({ jobId: "c", otherUserId: "x", lastAt: "2026-12-05T10:00:00Z" })];
    expect(newestThreadWith(list, "other-1")?.jobId).toBe("b");
    expect(newestThreadWith(list, "nobody")).toBeUndefined();
  });

  it("V-255: /messages?userId=<person> opens the chat with that person and loads it", async () => {
    const { result } = await renderPersonLink([CONVO({ jobId: "job-old", lastAt: "2026-11-01T10:00:00Z" }), CONVO({ jobId: "job-1" }), CONVO({ jobId: "job-x", otherUserId: "x" })]);
    await waitFor(() => expect(result.current.activeConvo?.jobId).toBe("job-1"));
    expect(result.current.activeConvo?.otherUserId).toBe("other-1");
    expect(h.fromCalls).toContain("messages");
  });

  it("V-255: with no chat with that person, it hands the inbox their first name and photo (no toast)", async () => {
    vi.mocked(toast).mockClear();
    h.rpc.mockImplementation(async (fn: string) =>
      fn === "get_safe_profiles"
        ? { data: [{ user_id: "other-1", full_name: "Dana Robichaux", avatar_url: "https://x.test/dana.jpg" }], error: null }
        : { data: [], error: null });
    const { result } = await renderPersonLink([CONVO({ otherUserId: "x" })]);
    await waitFor(() => expect(result.current.deepLinkPerson).toEqual({ userId: "other-1", firstName: "Dana", avatarUrl: "https://x.test/dana.jpg" }));
    expect(result.current.activeConvo).toBeNull();
    expect(vi.mocked(toast)).not.toHaveBeenCalled();
  });

  it("V-255: an existing chat with that person opens it and leaves no notice", async () => {
    const { result } = await renderPersonLink([CONVO({ jobId: "job-1" })]);
    await waitFor(() => expect(result.current.activeConvo?.jobId).toBe("job-1"));
    expect(result.current.deepLinkPerson).toBeNull();
  });
});
