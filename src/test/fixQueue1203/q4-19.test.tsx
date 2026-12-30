/**
 * Fix queue 1203, packet Q4-19 + Q4-99 (Jobs messages and notifications; Declutter notices and chats).
 *
 * JOB-543 / FTU-0492: browser push (push_subscriptions) is counted with phones (push_tokens), so a member whose browser
 *   gets pushes no longer reads "Push notifications · Off"; the button on the website says "in this browser".
 * JOB-547 / V-271: a finished job's chat warns before it closes, and the closed notice points to the job's help icon
 *   with a View job link.
 * JOB-551 / FTU-0470: a Helpr with a pending direct offer can message the poster before accepting.
 * JOB-546: the empty Messages inbox says how a chat really starts, in both languages, with Post a job first.
 * JOB-548: the pending-approval chip keeps the tracker's "Done" and adds the viewer's next step.
 * FTU-0497: quiet hours say what really happens (pushes are skipped, job reminders too; Inbox and email still get them).
 * JOB-545: the job message alert, email, reminders and previews have Spanish shapes.
 * FTU-0821: the handover chat is titled "Work out how to get it" and names the item with its photo.
 * (The server half of JOB-543 is in q4-19.edge.test.ts.)
 *
 * @mutate src/components/notificationPreferences/pushDeviceCount.ts |   return (tokenRead.count ?? 0) + (webSubRead.count ?? 0); |   return tokenRead.count ?? 0;
 * @mutate src/components/messages/chatView/ChatComposer.tsx |         {closedAfterFinish && activeConvo.jobId && ( |         {false && (
 * @mutate src/components/messages/chatView/ChatComposer.tsx |         if (hoursLeft === null) return null; |         return null;
 * @mutate src/pages/jobs/appliedJobCard/OfferedActions.tsx |       {direct && !isExpired && job.customer_id ? ( |       {false && job.customer_id ? (
 * @mutate src/lib/expiredListingInThread.ts |   if (status === "pending_approval" && typeof view?.viewerIsPoster === "boolean") { |   if (false) {
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx |         <SheetHero title={tr("cp.ht.title")} /> |         <SheetHero title="Agree the handover" />
 * @mutate src/components/messages/chatView/ChatTimeline.tsx | : activeConvo.viewerIsOfferedHelper ? t("msg.offer.emptyAsk") : | : false ? t("msg.offer.emptyAsk") :
 * @mutate src/pages/messages/messagesData/loadConversations.ts | && jobRes.data?.status === "open", | ,
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "../helpers/blankNonCode";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import type { Conversation } from "@/components/messages/types";

let COUNTS: Record<string, number> = {};
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/hooks/useAwardBlockReason", () => ({ useAcceptGate: () => ({ loading: false, reason: null, missing: [] }) }));
vi.mock("@/hooks/useAcceptPendingJobs", () => ({ useAcceptPendingJobs: () => new Set<string>() }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn(), hapticWarning: vi.fn(), hapticSuccess: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: vi.fn(),
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: table === "notification_preferences" ? { user_id: "u1", push_enabled: true } : null, error: null }),
          then: (r: (v: unknown) => void) => r({ count: COUNTS[table] ?? 0, data: null, error: null }),
        }),
      }),
      upsert: async () => ({ error: null }),
    }),
    functions: { invoke: async () => ({ data: null, error: null }) },
  },
}));
// FTU-0821: the handover chat's reads.
vi.mock("@/lib/declutter/talkRead", () => ({ markTalkRead: async () => undefined }));
vi.mock("@/pages/user/useBlockedByMe", () => ({ useBlockedByMe: () => ({ data: false }) })); // F5: its proof is talkSafety.test.tsx
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "buyer-1" } }) }));
vi.mock("@/lib/declutter/handoverTalk", () => ({
  fetchHandoverTalk: async () => ({
    talk: {
      id: "t1", buyer_id: "buyer-1", seller_id: "seller-1", opened_by: "buyer-1", opened_at: "2026-12-01T10:00:00Z",
      expires_at: new Date(Date.now() + 86_400_000).toISOString(), closed_at: null,
    },
    messages: [],
  }),
  fetchTalkItems: async () => [{ item_id: "i1", title: "Brass lamp", handovers: ["meetup"], price_cents: 1500 }],
  fetchTalkItemPhoto: async () => "/photos/lamp.jpg",
  fetchMyOpenHandoverTalks: async () => [],
  sendHandoverMessage: async () => "m1",
  openHandoverTalk: async () => "t1",
  addHandover: async () => undefined,
}));

import NotificationPreferences from "@/components/NotificationPreferences";
import { ChatComposer } from "@/components/messages/chatView/ChatComposer";
import { ChatTimeline } from "@/components/messages/chatView/ChatTimeline";
import { OfferedActions } from "@/pages/jobs/appliedJobCard/OfferedActions";
import { HandoverTalkFromLink } from "@/components/declutter/DeclutterHandoverTalk";
import { hoursUntilThreadCloses, THREAD_CLOSED_NOTICE, resetServerClock } from "@/lib/messagingLockout";
import { mainInboxEmptyBody } from "@/components/messages/messageSections";
import { threadJobChipLabel } from "@/lib/expiredListingInThread";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";

const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));

afterEach(cleanup);
beforeEach(() => { COUNTS = {}; resetServerClock(); });

describe("JOB-543 FTU-0492: browser push counts as a device", () => {
  it("JOB-543: a member with only a browser subscription is not told push is off; the test line counts it", async () => {
    COUNTS = { push_tokens: 0, push_subscriptions: 1 };
    render(<NotificationPreferences />);
    await waitFor(() => expect(screen.getByText("Send a test").closest(".grid")!.textContent).toMatch(/Push to 1 phone or browser, plus email and in-app\./));
    expect(screen.queryByTestId("push-device-hint")).toBeNull();
  });

  it("JOB-543: phones and browsers add up", async () => {
    COUNTS = { push_tokens: 1, push_subscriptions: 2 };
    render(<NotificationPreferences />);
    await waitFor(() => expect(screen.getByText("Send a test").closest(".grid")!.textContent).toMatch(/Push to 3 phones or browsers/));
  });

  it("JOB-543: with no device at all, the website's button names the browser", async () => {
    render(<NotificationPreferences />);
    const hint = await screen.findByTestId("push-device-hint");
    expect(within(hint).getByRole("button", { name: "Turn on alerts in this browser" })).toBeTruthy();
    expect(enNotifPrefs["np.push.ctaWeb"]).toBe("Turn on alerts in this browser");
    expect(esNotifPrefs["np.push.ctaWeb"]).toBe("Activar alertas en este navegador");
    expect(esNotifPrefs["np.test.many"]).toContain("teléfonos o navegadores");
  });
});

const CONVO = { jobId: "job-9", otherUserId: "u2", otherUserName: "Perry P.", jobStatus: "completed", lastMessage: "", lastAt: "", unread: 0 } as unknown as Conversation;
const composer = (over: Partial<Conversation>, threadClosed: boolean) => render(
  <MemoryRouter>
    <ChatComposer threadClosed={threadClosed} composerLocked={false} chatLoadError={false} keyboardInset={0}
      activeConvo={{ ...CONVO, ...over }} messages={[]} userId="u1" draft="" setDraft={vi.fn()}
      sendMessage={vi.fn(async () => true)} broadcastTyping={vi.fn()} />
  </MemoryRouter>,
);

describe("JOB-547 V-271: the chat says when it closes, and where to get help after", () => {
  it("JOB-547: hours left round up; none once closed or unknown", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");
    expect(hoursUntilThreadCloses("2026-12-04T11:00:00Z", now)).toBe(23);
    expect(hoursUntilThreadCloses("2026-12-03T12:30:00Z", now)).toBe(1);
    expect(hoursUntilThreadCloses("2026-12-03T12:00:00Z", now)).toBeNull();
    expect(hoursUntilThreadCloses(null, now)).toBeNull();
  });

  it("JOB-547: an open finished-job chat warns above the box", () => {
    composer({ messagingClosesAt: new Date(Date.now() + 5 * 3_600_000 - 60_000).toISOString() }, false);
    expect(screen.getByTestId("thread-closes-soon").textContent).toBe("This chat closes in 5 h, 24 hours after the job was finished.");
  });

  it("JOB-547: in its last hour it says under an hour", () => {
    composer({ messagingClosesAt: new Date(Date.now() + 20 * 60_000).toISOString() }, false);
    expect(screen.getByTestId("thread-closes-soon").textContent).toBe("This chat closes in under an hour, 24 hours after the job was finished.");
  });

  it("JOB-547 V-271: the closed notice says how to get help, with a View job link to the job", () => {
    composer({}, true);
    expect(screen.getByRole("status").textContent).toBe(THREAD_CLOSED_NOTICE);
    expect(THREAD_CLOSED_NOTICE).toMatch(/Need help with this job\? Open the job and tap the help icon at the top\./);
    expect(screen.getByTestId("thread-closed-view-job").getAttribute("href")).toBe("/jobs/job-9");
    expect(esMessages["msg.closed.viewJob"]).toBe("Ver trabajo");
    expect(Object.keys(esMessages)).toEqual(expect.arrayContaining(Object.keys(enMessages)));
  });

  it("JOB-547: a cancelled chat keeps its own words and gets no link", () => {
    composer({ jobStatus: "cancelled" }, true);
    expect(screen.getByRole("status").textContent).toMatch(/the job was cancelled/);
    expect(screen.queryByTestId("thread-closed-view-job")).toBeNull();
  });
});

const job = {
  id: "job-1", title: "Rake the yard", category: "yard", budget: 120, customer_id: "poster-1", helper_id: null,
  date_needed: "2099-01-01", start_time: "09:00:00", status: "open", payment_status: "unpaid",
  direct_offer_status: "pending", direct_offer_expires_at: new Date(Date.now() + 20 * 3_600_000).toISOString(),
  updated_at: new Date().toISOString(),
} as unknown as Job;

describe("JOB-551 FTU-0470: ask before you accept a direct offer", () => {
  it("JOB-551: a pending direct offer has Message {poster} to the poster's thread", () => {
    const app = { id: "direct-job-1", job_id: "job-1", helper_id: "h1", status: "pending", posterName: "Lexi L.", job } as unknown as AppliedApp;
    render(<MemoryRouter><OfferedActions app={app} job={job} onHelperResponse={vi.fn()} respondingHelperAppId={null} /></MemoryRouter>);
    const link = screen.getByRole("link", { name: "Message Lexi" });
    expect(link.getAttribute("href")).toBe("/messages?jobId=job-1&userId=poster-1");
  });

  it("JOB-551: an application offer (no direct-offer messaging rule) gets no Message button", () => {
    const app = { id: "app-1", job_id: "job-1", helper_id: "h1", status: "accepted", posterName: "Lexi L.", job } as unknown as AppliedApp;
    render(<MemoryRouter><OfferedActions app={app} job={job} onHelperResponse={vi.fn()} respondingHelperAppId={null} /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: /^Message/ })).toBeNull();
  });
});

describe("JOB-551: the offered Helpr's empty thread asks them to ask first", () => {
  const convo = (over: Partial<Conversation>) => ({
    otherUserId: "poster-1", otherUserName: "Lexi L.", jobTitle: "Rake the yard", jobId: "job-1", jobStatus: "open",
    viewerIsPoster: false, viewerIsAssignedHelper: true, lastMessage: "", lastAt: new Date().toISOString(), unread: 0, ...over,
  }) as Conversation;
  const timeline = (activeConvo: Conversation) => render(
    <MemoryRouter>
      <ChatTimeline timeline={[]} userId="h1" activeConvo={activeConvo} lastOwnMessageId={null} hasMoreMessages={false}
        loadingMore={false} loadOlderMessages={vi.fn()} chatLoadError={false} chatLoading={false} onRetryLoad={vi.fn()}
        isOtherTyping={false} bottomRef={{ current: null }} retryMessage={vi.fn()} setLightboxPhoto={vi.fn()}
        setDeleteMessageConfirm={vi.fn()} setActionMessage={vi.fn()} />
    </MemoryRouter>,
  );

  it("JOB-551: a pending direct-offer Helpr reads Ask anything before you accept, in English and Spanish", () => {
    timeline(convo({ viewerIsOfferedHelper: true }));
    expect(screen.getByText("Ask anything before you accept.")).toBeTruthy();
    expect(screen.queryByText("Say hello.")).toBeNull();
    expect((esMessages as Record<string, string>)["msg.offer.emptyAsk"]).toBe("Pregunte lo que quiera antes de aceptar.");
  });

  it("JOB-551: a hired Helpr (no pending offer) still reads Say hello.", () => {
    timeline(convo({ viewerIsOfferedHelper: false }));
    expect(screen.getByText("Say hello.")).toBeTruthy();
    expect(screen.queryByText("Ask anything before you accept.")).toBeNull();
  });

  it("JOB-551: only an open job offered to me and not yet hired counts as a pending offer, on both load paths", () => {
    const src = blankComments(readFileSync(join(process.cwd(), "src/pages/messages/messagesData/loadConversations.ts"), "utf8"));
    expect(src).toContain('offerTargets.get(v.jobId) === uid && jobMap.get(v.jobId)?.helper_id !== uid && jobMap.get(v.jobId)?.status === "open"');
    expect(src).toContain('offerTargets.get(deepLinkJobId) === uid && jobRes.data?.helper_id !== uid && jobRes.data?.status === "open"');
  });
});

describe("JOB-546: the empty inbox says how a chat starts", () => {
  it("JOB-546: both sides are named, applying is not said to open a chat, and Spanish has it", () => {
    expect(mainInboxEmptyBody(false)).toBe(
      "Post a job and message the Helprs who apply, or apply to a job and the person who posted it can message you. Your chats show up here.",
    );
    expect(mainInboxEmptyBody(true)).toMatch(/Chats about Declutter items show up here too\.$/);
    expect(mainInboxEmptyBody(false)).not.toMatch(/accept a Helpr's offer/);
    expect(Object.keys(enScreens).filter((k) => k.startsWith("chat.")).length).toBeGreaterThan(39);
    for (const k of ["chat.emptyBody", "chat.emptyBodyDeclutter", "chat.postJob"] as const) {
      expect(enScreens[k]).toBeTruthy();
      expect((es as Record<string, string>)[k]).toBeTruthy();
    }
  });

  it("JOB-546: Post a job leads, Browse jobs beside it", () => {
    const src = read("src/components/messages/ConversationListBody.tsx");
    const at = src.indexOf('navigate("/post-job")');
    expect(at).toBeGreaterThan(0);
    expect(src.indexOf('navigate("/jobs")', at)).toBeGreaterThan(at);
    expect(src.slice(at, at + 400)).toContain('t("chat.postJob")');
  });
});

describe("JOB-548: the pending-approval chip says who acts next", () => {
  it("JOB-548: poster reads Done · Approve, Helpr reads Done · Awaiting approval, both start with Done", () => {
    expect(threadJobChipLabel("pending_approval", { viewerIsPoster: true })).toBe("Done · Approve");
    expect(threadJobChipLabel("pending_approval", { viewerIsPoster: false })).toBe("Done · Awaiting approval");
    expect(threadJobChipLabel("pending_approval", null)).toBe("Done");
    expect(esChatParts["cp.chip.pending_approval.poster"]).toBe("Hecho · Aprobar");
    expect(enChatParts["cp.chip.pending_approval.helpr"].startsWith("Done")).toBe(true);
  });
});

describe("FTU-0497: quiet hours say what really happens", () => {
  it("FTU-0497, FTU-0583: pushes wait for the end of the hours, job reminders too; Inbox and email have them at once", () => {
    expect(enNotifPrefs["np.quiet.desc"]).toBe(
      "App notifications wait during these hours, job reminders too. They come when the hours end, unless it’s too late for them to help. Your Inbox has them right away, and emails still come. Texts wait too.",
    );
    expect(enNotifPrefs["np.quiet.desc"]).not.toMatch(/Hold/);
    expect(esNotifPrefs["np.quiet.desc"]).toMatch(/esperan en estas horas/);
  });
});

describe("JOB-545: job message alerts in Spanish", () => {
  it("JOB-545: title, email body, both reminder rungs (with and without a title), preview-off and attachment", () => {
    expect(noticeInSpanish("New message from Dana")).toBe("Nuevo mensaje de Dana");
    expect(noticeInSpanish("New message from a shop")).toBe("Nuevo mensaje de una tienda");
    expect(noticeInSpanish("Dana sent you a message on Louisiana Helpr. Open the conversation to read it and reply."))
      .toBe("Dana le envió un mensaje en Louisiana Helpr. Abra la conversación para leerlo y responder.");
    expect(noticeInSpanish('Dana is waiting on your reply about "Paint a fence". Next: open the message and reply.'))
      .toBe('Dana espera su respuesta sobre "Paint a fence". Siguiente: abra el mensaje y responda.');
    expect(noticeInSpanish('Dana is still waiting on your reply about "Paint a fence". Next: open the message and reply.'))
      .toBe('Dana todavía espera su respuesta sobre "Paint a fence". Siguiente: abra el mensaje y responda.');
    expect(noticeInSpanish("Dana is waiting on your reply. Next: open the message and reply.")).toBe("Dana espera su respuesta. Siguiente: abra el mensaje y responda.");
    expect(noticeInSpanish("Someone is still waiting on your reply. Next: open the message and reply.")).toBe("Alguien todavía espera su respuesta. Siguiente: abra el mensaje y responda.");
    expect(noticeInSpanish("Sent you a message.")).toBe("Le envió un mensaje.");
    expect(noticeInSpanish("📎 Attachment")).toBe("📎 Archivo adjunto");
    // The Declutter seller shape still wins over the general one.
    expect(noticeInSpanish("The seller is waiting on your reply about your order. Next: open the message and reply."))
      .toBe("El vendedor espera su respuesta sobre su pedido. Siguiente: abra el mensaje y responda.");
  });
});

describe("FTU-0821: the handover chat names the item in plain words", () => {
  it("FTU-0821: titled Work out how to get it, with About “item” and its photo", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/declutter?talk=t1"]}><HandoverTalkFromLink /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Work out how to get it")).toBeTruthy();
    expect((await screen.findByText("About “Brass lamp”")).getAttribute("data-handover-talk-item")).toBe("");
    await waitFor(() => expect(document.querySelector("[data-handover-talk-photo]")?.getAttribute("src")).toBe("/photos/lamp.jpg"));
    expect(screen.queryByText("Agree the handover")).toBeNull();
    expect(esChatParts["cp.ht.title"]).toBe("Acuerden cómo recogerlo");
    expect(enChatParts["cp.ht.sellerHeading"]).toBe("Buyers asking how to get an item");
  });
});
