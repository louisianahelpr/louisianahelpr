/**
 * Fix queue 1203, packets Q4-16 (messages and notifications) and Q4-129 (posting a job), built together.
 * One test per finding, named by its id. The SQL halves (FTU-0329, JOB-054) are proven in real Postgres by
 * src/test/pglite/q416NoticesAndOfferEdits.pglite.mjs; the tests here pin the migration's text.
 *
 * @mutate src/components/notificationPanel/quickActions.ts | href: n.job_id ? `/post-job?rebook=${encodeURIComponent(n.job_id)}` : "/post-job" | href: "/post-job"
 * @mutate supabase/functions/send-push-notification/index.ts | const webTag = payload.link ?? crypto.randomUUID() | const webTag = payload.thread_id ?? null
 * @mutate src/components/NotificationPanelView.tsx |       {headerActions}\n | {markAllButton}\n
 * @mutate src/components/messages/MessageBubble.tsx | onContextMenu={actionable ? (e) => { e.preventDefault(); openOptions(); } : undefined} | onContextMenu={undefined}
 * @mutate src/components/messages/ConversationRowMenu.tsx |         {onTogglePin && ( |         {false && onTogglePin && (
 * @mutate src/pages/post-job/GiftCardTeaser.tsx | {count === 1 && useHereId && onUseHere ? ( | {false ? (
 * @mutate src/pages/posts/EditJobDialog.tsx |     if (movedTooSoon()) {\n      toast.error(SCHEDULE_TOO_SOON_COPY);\n      return;\n    }\n    // JOB-069 |     // JOB-069
 * @mutate src/pages/posts/EditJobDialog.tsx |     if (pendingApplicants > 0) setShowConfirm(true); |     if (true) setShowConfirm(true);
 * @mutate src/components/messages/chatView/DealCard.tsx |   if (keyboardOpen && !shownOverKeyboard) { |   if (false) {
 * @mutate src/components/messages/posterJobsWithManyThreads.ts | .filter(([, n]) => n > 1) | .filter(([, n]) => n > 99)
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "../helpers/blankNonCode";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const raw = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

const desktop = vi.hoisted(() => ({ on: true }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => desktop.on }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }) }));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) => (
    <input id={id} aria-label="Date needed" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
const db = vi.hoisted(() => ({ pending: 0, updates: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => {
  const countChain = (pendingOnly: boolean) => {
    const res = () => Promise.resolve({ count: pendingOnly ? db.pending : db.pending, error: null });
    const chain: Record<string, unknown> = {};
    chain.eq = (col: string) => (col === "status" ? res() : Object.assign(res(), chain));
    return chain;
  };
  return {
    supabase: {
      from: () => ({
        select: () => countChain(false),
        update: (data: unknown) => {
          db.updates.push(data);
          return { eq: () => ({ select: async () => ({ data: [{ id: "j1" }], error: null }) }) };
        },
      }),
    },
  };
});

beforeEach(() => {
  cleanup();
  toastError.mockClear();
  db.pending = 0;
  db.updates.length = 0;
  desktop.on = true;
});

describe("Q4-16 messages and notifications", () => {
  it("FTU-0496: the Post again pill opens the job filled in, not a blank form", async () => {
    const { quickActionFor } = await import("@/components/notificationPanel/quickActions");
    const none = () => null;
    expect(quickActionFor({ type: "expired", title: "Job expired", message: '"Rake" expired.', job_id: "j-9" }, none))
      .toEqual({ label: "Post again", href: "/post-job?rebook=j-9" });
    expect(quickActionFor({ type: "warning", title: "Your Helpr cancelled", message: "x", job_id: "j-9" }, none, "Publicar de nuevo"))
      .toEqual({ label: "Publicar de nuevo", href: "/post-job?rebook=j-9" });
    // No job id on the row: the plain form, never a broken link.
    expect(quickActionFor({ type: "expired", title: "Job expired", message: "x", job_id: null }, none)?.href).toBe("/post-job");
    expect(src("src/components/NotificationPanelView.tsx")).toContain('quickActionFor(n, destinationOf, t("notif.postAgain"))');
  });

  it("FTU-0571: web push tags each notice by its link, so two applicants or two senders do not replace each other", () => {
    const fn = src("supabase/functions/send-push-notification/index.ts");
    expect(fn).toContain("const webTag = payload.link ?? crypto.randomUUID()");
    expect(fn).toMatch(/link: payload\.link \?\? null, tag: webTag \}/);
    expect(fn).not.toMatch(/tag: payload\.thread_id/);
  });

  it("FTU-0494: the Inbox list and the bell both lead to notification settings in one tap", async () => {
    const panel = src("src/components/NotificationPanelView.tsx");
    expect(panel).toMatch(/aria-label=\{t\("notif\.settings"\)\}/);
    expect(panel).toContain('navigate("/profile?tab=notifications")');
    // The inline (Inbox) header and the bell's header both carry it.
    expect(panel.match(/\{headerActions\}/g)?.length ?? 0).toBe(2);
    expect(panel).toContain("actions={headerActions}");
    const { enNotifications } = await import("@/lib/i18n/enNotifications");
    const { esNotifications } = await import("@/lib/i18n/esNotifications");
    expect(enNotifications["notif.settings"]).toBe("Notification settings");
    expect(esNotifications["notif.settings"]).toBe("Ajustes de notificaciones");
  });

  it("FTU-0458: the deal card's buttons say where they go (Helpr: Open in Jobs; poster's approve: Review & approve)", async () => {
    const { enMessages } = await import("@/lib/i18n/enMessages");
    expect(enMessages["msg.dc.approve"]).toBe("Review & approve");
    expect(enMessages["msg.dc.openInJobs"]).toBe("Open in Jobs");
    expect(src("src/components/messages/chatView/DealCard.tsx"))
      .toContain('{approveDue ? t("msg.dc.approve") : viewerIsPoster ? t("msg.dc.openJob") : t("msg.dc.openInJobs")}');
  });

  it("FTU-0465: on a computer, right-click or the ⋯ beside a bubble opens the message options", async () => {
    const { MessageBubble } = await import("@/components/messages/MessageBubble");
    const onLongPress = vi.fn();
    const m = { id: "m1", content: "See you at 9", created_at: new Date().toISOString(), sender_id: "u1" } as never;
    render(
      <MemoryRouter>
        <MessageBubble m={m} mine showReadReceipt={false} activeConvo={{} as never} retryMessage={() => {}} setLightboxPhoto={() => {}} onLongPress={onLongPress} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Message options" }));
    expect(onLongPress).toHaveBeenCalledTimes(1);
    fireEvent.contextMenu(document.querySelector("[data-bubble]")!);
    expect(onLongPress).toHaveBeenCalledTimes(2);
    cleanup();
    desktop.on = false;
    render(
      <MemoryRouter>
        <MessageBubble m={m} mine showReadReceipt={false} activeConvo={{} as never} retryMessage={() => {}} setLightboxPhoto={() => {}} onLongPress={onLongPress} />
      </MemoryRouter>,
    );
    // A phone keeps the long press; no ⋯ button there.
    expect(screen.queryByRole("button", { name: "Message options" })).toBeNull();
  });

  it("FTU-0464: the desktop row menu can pin, and the empty states name the menu, not only a swipe", async () => {
    const { ConversationRowMenu } = await import("@/components/messages/ConversationRowMenu");
    const onTogglePin = vi.fn();
    const convo = { jobId: "j1", otherUserId: "u2", otherUserName: "Ana C." } as never;
    render(<ConversationRowMenu convo={convo} onArchive={() => {}} onTogglePin={onTogglePin} />);
    const trigger = screen.getByTestId("conversation-row-menu");
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Pin" }));
    expect(onTogglePin).toHaveBeenCalledWith(convo);
    const { enMessages } = await import("@/lib/i18n/enMessages");
    expect(enMessages["msg.nonePinned"]).toBe("No pinned conversations. Pin one from its ⋯ menu, or swipe right on a phone.");
    expect(enMessages["msg.noneHidden"]).toMatch(/^Nothing archived\. Archive a conversation from its ⋯ menu, or swipe left on a phone\./);
  });

  it("FTU-0499: the text alerts card says what you'll get before you opt in, Declutter included, and why Turn on is grey", async () => {
    const { enNotifPrefs } = await import("@/lib/i18n/enNotifPrefs");
    expect(enNotifPrefs["np.sms.what"]).toMatch(/Declutter checkouts, pickups, offers and refunds/);
    expect(enNotifPrefs["np.sms.turnOnHint"]).toBe("Enter your number and tick the box to turn on.");
    const card = src("src/components/notificationPreferences/SmsAlertsCard.tsx");
    // Rendered in the opted-in state AND the off/stopped state.
    expect(card.match(/t\("np\.sms\.what"\)/g)?.length).toBe(2);
    expect(card).toMatch(/\(!agreed \|\| !validPhone\) && \(\s*<p[^>]*>\{t\("np\.sms\.turnOnHint"\)\}/);
  });

  it("FTU-0467: with the phone keyboard up the deal card is one row and the safety banner steps aside", () => {
    const card = src("src/components/messages/chatView/DealCard.tsx");
    expect(card).toContain("if (keyboardOpen && !shownOverKeyboard) {");
    expect(card).toMatch(/data-deal-compact=""[\s\S]*?min-h-11/);
    const view = src("src/components/messages/ChatView.tsx");
    expect(view).toContain("keyboardOpen={keyboardInset > 0}");
    expect(view).toContain("!bannerDismissed && !isTeam && !threadClosed && !(keyboardInset > 0)");
  });

  it("FTU-0466: a poster's rows for several applicants on one job show who each is with", async () => {
    const { posterJobsWithManyThreads } = await import("@/components/messages/posterJobsWithManyThreads");
    const ids = posterJobsWithManyThreads([
      { jobId: "mow", viewerIsPoster: true },
      { jobId: "mow", viewerIsPoster: true },
      { jobId: "paint", viewerIsPoster: true },
      { jobId: "rake", viewerIsPoster: false },
      { jobId: "rake", viewerIsPoster: false },
    ]);
    expect([...ids]).toEqual(["mow"]);
    const row = src("src/components/messages/ConversationRow.tsx");
    expect(row).toContain('{sharedJob && c.jobPhotoUrl && !c.teamThread && (');
    expect(row).toContain('className={sharedJob ? "font-semibold" : "font-medium"}');
    expect(src("src/components/messages/ConversationListBody.tsx")).toContain("sharedJob={!!c.jobId && sharedJobIds.has(c.jobId)}");
  });

  it("FTU-0329: a pass on an open job names the poster; 'went with someone else' only once a Helpr holds it", () => {
    const sql = raw("supabase/migrations/20261203200000_passed_notice_and_offered_helpr_hears_edits.sql");
    expect(sql).toMatch(/IF job_helper IS NULL THEN[\s\S]*?' passed on your application for "'[\s\S]*?ELSE\s+v_message := 'They went with someone else for "'/);
  });
});

describe("Q4-129 posting a job", () => {
  it("JOB-054: the Helpr holding a funded direct offer is told of an edit, and the offer window follows the new start", () => {
    const sql = raw("supabase/migrations/20261203200000_passed_notice_and_offered_helpr_hears_edits.sql");
    expect(sql).toMatch(/NEW\.direct_offer_status = 'pending' AND NEW\.offered_to_helper_id IS NOT NULL\s+AND public\.job_payment_is_listed\(NEW\.payment_status\)/);
    expect(sql).toContain("NEW.direct_offer_expires_at := LEAST(NEW.direct_offer_expires_at, public.job_offer_cutoff(NEW.date_needed, NEW.start_time));");
  });

  it("JOB-090: one claimed gift goes straight onto this post", async () => {
    const { default: GiftCardTeaser } = await import("@/pages/post-job/GiftCardTeaser");
    const onUseHere = vi.fn();
    render(<MemoryRouter><GiftCardTeaser userId="u-gift-1" ids={["g1"]} useHereId="g1" onUseHere={onUseHere} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Use it on this job" }));
    expect(onUseHere).toHaveBeenCalledWith("g1");
    cleanup();
    // An unclaimed gift (no useHereId) still goes to the gifts page to be claimed.
    render(<MemoryRouter><GiftCardTeaser userId="u-gift-2" ids={["g1"]} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "See it" })).toBeTruthy();
    expect(src("src/pages/post-job/EntryChoice.tsx")).toContain('next.set("gift_card", id);');
  });

  const editJob = (over: Record<string, unknown> = {}) =>
    ({ id: "j1", title: "Shelves", description: "Hang two shelves.", category: "cleaning", location: "Baton Rouge", date_needed: jobLocalDateISO(7),
       start_time: "09:00", special_requirements: null, helper_id: null, payment_status: "unpaid", stripe_session_id: null,
       is_flexible_schedule: false, ...over }) as never;

  it("JOB-053: Edit job refuses a move to a start already past or under 2 hours away", async () => {
    Element.prototype.scrollTo = () => {};
    const { EditJobDialog } = await import("@/pages/posts/EditJobDialog");
    render(<EditJobDialog job={editJob({ start_time: "00:01" })} onClose={() => {}} onSaved={() => {}} />);
    // Today at 12:01 AM is always past (or, a minute after midnight, under 2 hours away).
    fireEvent.change(screen.getByLabelText("Date needed"), { target: { value: jobLocalDateISO(0) } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Pick a start at least 2 hours from now, so a Helpr has time to see it and get there."));
    expect(db.updates).toEqual([]);
  });

  it("JOB-069: with nobody waiting, Save saves on the first tap; with applicants the confirm says who is told", async () => {
    Element.prototype.scrollTo = () => {};
    const { EditJobDialog } = await import("@/pages/posts/EditJobDialog");
    render(<EditJobDialog job={editJob()} onClose={() => {}} onSaved={() => {}} />);
    fireEvent.change(screen.getByLabelText("Job title"), { target: { value: "Shelves and a mirror" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(db.updates.length).toBe(1));
    expect(screen.queryByText("Save these changes?")).toBeNull();
    cleanup();
    db.updates.length = 0;
    db.pending = 3;
    render(<EditJobDialog job={editJob()} onClose={() => {}} onSaved={() => {}} />);
    fireEvent.change(screen.getByLabelText("Job title"), { target: { value: "Shelves and a mirror" } });
    // The pending count arrives a tick after open.
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("3 people applied. We'll tell them what changed.")).toBeTruthy();
    expect(db.updates).toEqual([]);
  });
});
