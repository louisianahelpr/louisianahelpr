/**
 * Fix queue 1203, packet Q4-16, reviewer round (12-07): FTU-0476 (the chat card takes a poster to the applicant they
 * are talking to) and the FTU-0464 nit (Mute in the phone row's long-press sheet; the empty states name the long press).
 *
 * FTU-0476 lands in the job's Applicants list (/posts?highlight=<job>&applicants=1, the list the job page's "See
 * applicants" opens): the job page itself has no applicant list, so `#applicant-<helperId>` rides that link.
 *
 * @mutate src/components/messages/chatView/DealCard.tsx | const reviewApp = viewerIsPoster && job.status === "open" | const reviewApp = false && job.status === "open"
 * @mutate src/components/job-card/useManageDeepLink.ts | linkedApplicant = applicant ? { jobId: target, helperId: applicant } : null; | linkedApplicant = null;
 * @mutate src/pages/posts/postedJobs/applicantsPanel/useScrollToLinkedApplicant.ts |     el.scrollIntoView({ block: "center" }); |     void el;
 * @mutate src/pages/posts/postedJobs/applicantsPanel/useScrollToLinkedApplicant.ts |       setShown(i + 1); |       void i;
 * @mutate src/pages/posts/postedJobs/ApplicantsPanel.tsx | <div key={app.id} id={applicantAnchorId(app.helper_id)}> | <div key={app.id}>
 * @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantsDesktopTable.tsx | <tr key={app.id} id={applicantAnchorId(app.helper_id)} | <tr key={app.id}
 * @mutate src/components/messages/ConversationRowLongPress.tsx |               {mute && (\n                <ListRow |               {false && mute && (\n                <ListRow
 * @mutate src/components/messages/ConversationListBody.tsx | mute={c.otherUserId === null ? undefined : rowMute} | mute={undefined}
 * @mutate src/components/messages/ConversationListBody.tsx | (isWebDesktop ? t("msg.nonePinned") : t("msg.nonePinnedPhone")) | t("msg.nonePinned")
 */
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "../helpers/blankNonCode";
import type { Conversation } from "@/components/messages/types";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

const POSTER = "aaaaaaaa-0000-4000-8000-000000000001";
const HELPR = "bbbbbbbb-0000-4000-8000-000000000002";
const JOB = "cccccccc-0000-4000-8000-000000000003";

const db = vi.hoisted(() => ({ status: "open", application: "pending" as string | null }));
const ROW = () => ({
  id: JOB,
  title: "Two-room clean",
  category: "cleaning",
  date_needed: jobLocalDateISO(3),
  start_time: "09:00:00",
  budget: 40,
  status: db.status,
  helper_id: db.status === "open" ? null : HELPR,
  customer_id: POSTER,
  payment_status: "escrow",
  parish: "East Baton Rouge",
  urgent_fee: 0,
  helpers_needed: 1,
  is_group_job: false,
  helper_fee_flat_cents: 70,
  helper_fee_percent: 5,
});

vi.mock("@/integrations/supabase/client", () => {
  const chain = (result: () => unknown) => {
    const c: Record<string, unknown> = {};
    for (const k of ["select", "eq", "order", "limit"]) c[k] = () => c;
    c.maybeSingle = async () => ({ data: result(), error: null });
    return c;
  };
  return {
    supabase: {
      from: (table: string) =>
        chain(() => (table === "jobs" ? ROW() : table === "applications" ? (db.application ? { status: db.application } : null) : null)),
      rpc: async () => ({ data: [], error: null }),
    },
  };
});
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: POSTER }, profile: null, isLoading: false }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false }));
vi.mock("@/lib/jobRealtimeBus", () => ({ subscribeJobRealtime: () => () => undefined }));

import { DealCard } from "@/components/messages/chatView/DealCard";
import { takeLinkedApplicant, useReviewApplicantsDeepLink } from "@/components/job-card/useManageDeepLink";
import { applicantAnchorId, useScrollToLinkedApplicant } from "@/pages/posts/postedJobs/applicantsPanel/useScrollToLinkedApplicant";

afterEach(() => {
  cleanup();
  db.status = "open";
  db.application = "pending";
});

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search + loc.hash}</p>;
}

function showCard(name = "Hallie Brou") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const convo = { otherUserId: HELPR, otherUserName: name, jobTitle: "Two-room clean", jobId: JOB, viewerIsPoster: true } as Conversation;
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/messages"]}>
        <Routes>
          <Route path="/messages" element={<DealCard convo={convo} userId={POSTER} />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Q4-16 reviewer round", () => {
  it("FTU-0476: a poster chatting with a pending applicant gets 'Review Hallie's application', straight to Hallie in the list", async () => {
    showCard();
    fireEvent.click(await screen.findByRole("button", { name: "Review Hallie's application" }));
    expect(screen.getByTestId("where").textContent).toBe(`/posts?highlight=${JOB}&applicants=1#applicant-${HELPR}`);
    const { enMessages } = await import("@/lib/i18n/enMessages");
    const { esMessages } = await import("@/lib/i18n/esMessages");
    expect(enMessages["msg.dc.reviewApp"]).toBe("Review {first}'s application");
    expect(esMessages["msg.dc.reviewApp"]).toBe("Revisar la solicitud de {first}");
    expect(esMessages["msg.dc.reviewTheirApp"]).toBeTruthy();
  });

  it("FTU-0476: no applicant pending (or the job is taken) keeps Open job to the job page", async () => {
    db.application = null;
    showCard();
    fireEvent.click(await screen.findByRole("button", { name: "Open job" }));
    expect(screen.getByTestId("where").textContent).toBe(`/jobs/${JOB}`);
    cleanup();
    db.status = "accepted";
    db.application = "accepted";
    showCard();
    expect(await screen.findByRole("button", { name: "Open job" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /application/ })).toBeNull();
  });

  it("FTU-0476: the Posts link opens that job's panel and scrolls to the named applicant, past the first 10", async () => {
    const open = vi.fn();
    function Posts() {
      useReviewApplicantsDeepLink("j1", [{ id: "j1", payment_status: "escrow" }], open, () => true);
      return null;
    }
    render(
      <MemoryRouter initialEntries={[`/posts?highlight=j1&applicants=1#applicant-h12`]}>
        <Posts />
      </MemoryRouter>,
    );
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));

    const scrolled: string[] = [];
    const spy = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) {
      scrolled.push(this.id);
    });
    try {
      const rows = Array.from({ length: 14 }, (_, i) => ({ app: { helper_id: `h${i + 1}` } }));
      function Panel() {
        const [shown, setShown] = useState(10);
        useScrollToLinkedApplicant("j1", rows, shown, setShown);
        return <ul>{rows.slice(0, shown).map((r) => <li key={r.app.helper_id} id={applicantAnchorId(r.app.helper_id)}>{r.app.helper_id}</li>)}</ul>;
      }
      render(<Panel />);
      await waitFor(() => expect(scrolled).toEqual(["applicant-h12"]));
      expect(document.getElementById("applicant-h12")).not.toBeNull();
      // Once per link: the next panel opens at the top.
      expect(takeLinkedApplicant("j1")).toBeNull();
    } finally {
      spy.mockRestore();
    }
    // Both the phone cards and the desktop table rows carry the anchor; the panel runs the scroll.
    expect(src("src/pages/posts/postedJobs/ApplicantsPanel.tsx")).toContain("<div key={app.id} id={applicantAnchorId(app.helper_id)}>");
    expect(src("src/pages/posts/postedJobs/ApplicantsPanel.tsx")).toContain("useScrollToLinkedApplicant(selectedJob.id, sortedApplications, shown, setShown)");
    expect(src("src/pages/posts/postedJobs/applicantsPanel/ApplicantsDesktopTable.tsx")).toContain("<tr key={app.id} id={applicantAnchorId(app.helper_id)}");
  });

  it("FTU-0464: the phone long-press sheet has Mute (the chat's snooze picker) and Unmute, never for a deleted account", async () => {
    vi.useFakeTimers();
    const { ConversationRowLongPress } = await import("@/components/messages/ConversationRowLongPress");
    const snooze = vi.fn();
    const unmute = vi.fn();
    const press = async (convo: Conversation, withMute: boolean) => {
      vi.useFakeTimers();
      render(
        <ConversationRowLongPress convo={convo} isPinned={false} onArchive={() => {}} mute={withMute ? { snooze, unmute } : undefined}>
          <button type="button">row</button>
        </ConversationRowLongPress>,
      );
      const row = screen.getByRole("button", { name: "row" });
      fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 10 }] });
      vi.advanceTimersByTime(600);
      fireEvent.touchEnd(row);
      vi.useRealTimers();
      return screen.findByTestId("conversation-row-sheet");
    };
    try {
      const ana = { jobId: "j1", otherUserId: "u2", otherUserName: "Ana C." } as Conversation;
      await press(ana, true);
      fireEvent.click(screen.getByRole("button", { name: "Mute notifications…" }));
      fireEvent.click(await screen.findByRole("button", { name: /For 1 hour/ }));
      expect(snooze).toHaveBeenCalledTimes(1);
      expect(snooze.mock.calls[0][0]).toBe(ana);
      cleanup();

      const muted = { ...ana, isMuted: true, muteUntil: null } as Conversation;
      await press(muted, true);
      fireEvent.click(screen.getByRole("button", { name: "Unmute notifications" }));
      expect(unmute).toHaveBeenCalledWith(muted);
      cleanup();

      await press({ ...ana, otherUserId: null } as unknown as Conversation, false);
      expect(screen.getByTestId("conversation-row-sheet").textContent).not.toMatch(/Mute/);
    } finally {
      vi.useRealTimers();
    }
    const body = src("src/components/messages/ConversationListBody.tsx");
    expect(body).toContain("mute={c.otherUserId === null ? undefined : rowMute}");
    expect(src("src/pages/messages/Messages.tsx")).toContain("rowMute={{ snooze: handleSnoozeMute, unmute: handleUnmute }}");
  });

  it("FTU-0464: on a phone the empty Pinned and Archived lists name the long press, the computer keeps the ⋯ menu", async () => {
    const { enMessages } = await import("@/lib/i18n/enMessages");
    const { esMessages } = await import("@/lib/i18n/esMessages");
    expect(enMessages["msg.nonePinnedPhone"]).toMatch(/Press and hold/);
    expect(enMessages["msg.noneHiddenPhone"]).toMatch(/Press and hold/);
    expect(enMessages["msg.nonePinnedPhone"]).not.toMatch(/⋯/);
    expect(esMessages["msg.nonePinnedPhone"]).toMatch(/Mantenga presionada/);
    expect(esMessages["msg.noneHiddenPhone"]).toMatch(/Mantenga presionada/);
    const body = src("src/components/messages/ConversationListBody.tsx");
    expect(body).toContain('(isWebDesktop ? t("msg.nonePinned") : t("msg.nonePinnedPhone"))');
    expect(body).toContain('(isWebDesktop ? t("msg.noneHidden") : t("msg.noneHiddenPhone"))');
  });
});
