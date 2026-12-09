/**
 * Q3-16 FTU-1133: with Declutter on, the empty Messages inbox already says "Chats about Declutter items show up here
 * too." (chat.emptyBodyDeclutter), so it also offers a quiet Browse Declutter link to /declutter beside Post a job and
 * Browse jobs. With Declutter off, the link is not there.
 *
 * @mutate src/components/messages/ConversationListBody.tsx |                     {browseDeclutter && ( |                     {false && (
 * @mutate src/pages/messages/useMessageSections.tsx |     browseDeclutter: live.declutter, |     browseDeclutter: false,
 * @mutate src/pages/messages/Messages.tsx |  browseDeclutter={inbox.browseDeclutter} |
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";
import { mainInboxEmptyBody } from "@/components/messages/messageSections";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
// No network (Q55a): ConversationList's mount-time pin/archive loads. See the helper.
vi.mock("@/lib/pinnedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).pinnedConversationsOffline(io));
vi.mock("@/lib/archivedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).archivedConversationsOffline(io));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));

import { ConversationList } from "@/components/messages/ConversationList";

const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderEmptyInbox(declutterOn: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={["/messages"]}>
      <QueryClientProvider client={client}>
        <Routes>
          <Route
            path="/messages"
            element={
              <ConversationList
                conversations={[]}
                loading={false}
                loadError={false}
                retryInbox={vi.fn()}
                userId="user-1"
                loadConversations={vi.fn(async () => {})}
                openConvo={vi.fn()}
                setDeleteConvoConfirm={vi.fn()}
                onBatchArchive={vi.fn()}
                mainEmptyBody={mainInboxEmptyBody(declutterOn)}
                browseDeclutter={declutterOn}
              />
            }
          />
          <Route path="*" element={<Where />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => cleanup());

describe("Q3-16 FTU-1133: the empty inbox points to Declutter when it is on", () => {
  it("FTU-1133: Declutter on: the body names Declutter and a Browse Declutter link opens /declutter", () => {
    renderEmptyInbox(true);
    expect(screen.getByText("Chats about Declutter items show up here too.", { exact: false })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Post a job" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Browse jobs" })).toBeTruthy();
    const link = screen.getByRole("button", { name: "Browse Declutter" });
    fireEvent.click(link);
    expect(screen.getByTestId("where").textContent).toBe("/declutter");
  });

  it("FTU-1133: Declutter off: no Browse Declutter link, Post a job and Browse jobs stay", () => {
    renderEmptyInbox(false);
    expect(screen.getByRole("button", { name: "Post a job" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Browse jobs" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Browse Declutter" })).toBeNull();
  });

  it("FTU-1133: the link's words have a Spanish twin, and Messages passes the Declutter switch through", () => {
    expect(enMessages["msg.empty.declutter.browse"]).toBe("Browse Declutter");
    expect(esMessages["msg.empty.declutter.browse"]).toBe("Ver Declutter");
    expect(src("src/pages/messages/useMessageSections.tsx")).toMatch(/browseDeclutter: live\.declutter,/);
    expect(src("src/pages/messages/Messages.tsx")).toContain("browseDeclutter={inbox.browseDeclutter}");
    expect(src("src/components/messages/ConversationList.tsx")).toContain("browseDeclutter={browseDeclutter}");
  });
});
