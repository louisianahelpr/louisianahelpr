/**
 * audit-1201 #197 (Low, 12-02): inbox select mode showed the count TWICE — an
 * English-only "2/3 selected" in the header row (English for Spanish users
 * too) and the translated "2 of 3 selected" in the bottom action bar — and the
 * bar's Archive button wore a trash can, which reads as delete when Archive
 * keeps every message.
 *
 * Rendered, not source-scanned: the inbox is put in select mode through its
 * own menu, two rows are tapped, and the screen is read.
 *
 * @mutate src/components/messages/ConversationList.tsx | {embedded \|\| isWebDesktop ? null : listTitle} | {selectedKeys.size}/{MAX_SELECT} selected
 * @mutate src/components/messages/ConversationListBody.tsx | <Archive className="w-4 h-4" aria-hidden /> | <Trash2 className="w-4 h-4" aria-hidden />
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent, screen, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
// jsdom has no layout, so the real virtualizer renders zero rows: render them all.
vi.mock("@/components/VirtualList", () => ({
  VirtualList: <T,>({ items, getKey, renderItem }: {
    items: T[];
    getKey: (item: T, i: number) => string;
    renderItem: (item: T, i: number) => import("react").ReactNode;
  }) => (
    <div>{items.map((it, i) => <div key={getKey(it, i)}>{renderItem(it, i)}</div>)}</div>
  ),
}));
vi.mock("@/lib/pinnedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).pinnedConversationsOffline(io));
vi.mock("@/lib/archivedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).archivedConversationsOffline(io));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title, search }: { title?: string; search?: import("react").ReactNode }) => <header data-testid="app-top-bar"><h1>{title}</h1>{search}</header>,
}));
// Trash2 and Archive render as plain svgs; tag each with its icon name so the
// assertion reads which icon is on the button, not a class name lucide may change.
vi.mock("lucide-react", async (io) => {
  const real = await io<Record<string, unknown>>();
  const tag = (name: string) => (props: Record<string, unknown>) => <svg data-icon={name} {...props} />;
  return { ...real, Trash2: tag("Trash2"), Archive: tag("Archive") };
});

import { ConversationList } from "@/components/messages/ConversationList";
import type { Conversation } from "@/components/messages/types";

const thread = (i: number): Conversation => ({
  otherUserId: `u${i}`,
  otherUserName: `Neighbor ${i}`,
  jobTitle: `Job number ${i}`,
  jobId: `job-${i}`,
  viewerIsPoster: true,
  jobStatus: "in_progress",
  lastMessage: `Message ${i}`,
  lastAt: new Date(Date.now() - i * 60_000).toISOString(),
  unread: 1,
});
const THREADS = [1, 2, 3, 4].map(thread);

afterEach(cleanup);

async function renderInSelectMode() {
  render(
    <MemoryRouter>
      <ConversationList
        conversations={THREADS}
        loading={false}
        loadError={false}
        retryInbox={vi.fn()}
        userId="user-1"
        loadConversations={vi.fn(async () => {})}
        openConvo={vi.fn()}
        setDeleteConvoConfirm={vi.fn()}
        onBatchArchive={vi.fn()}
      />
    </MemoryRouter>,
  );
  await screen.findByText("Neighbor 1");
  const trigger = screen.getAllByRole("button", { name: /options/i })[0];
  act(() => {
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
  });
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: /select conversations/i }));
  });
  for (const name of ["Neighbor 1", "Neighbor 2"]) {
    const row = screen.getAllByRole("button", { pressed: false }).find((b) => b.textContent?.includes(name));
    expect(row, `no selectable row for ${name}`).toBeTruthy();
    act(() => {
      fireEvent.click(row!);
    });
  }
}

describe("inbox select mode: one count, and Archive looks like archive", () => {
  it("shows the selection count exactly once, translated, and never the English-only header count", async () => {
    await renderInSelectMode();
    expect(screen.getAllByRole("button", { pressed: true }).length).toBe(2);
    const counts = screen.getAllByText(/selected/i);
    expect(counts.map((n) => n.textContent)).toEqual(["2 of 3 selected"]);
    expect(screen.queryByText(/\d+\/\d+ selected/)).toBeNull();
  });

  it("the Archive button carries the archive icon, not a trash can", async () => {
    await renderInSelectMode();
    const archive = screen.getByRole("button", { name: /archive 2/i });
    expect(archive.textContent).toContain("Archive");
    expect(archive.querySelector('[data-icon="Trash2"]')).toBeNull();
    expect(archive.querySelector('[data-icon="Archive"]')).not.toBeNull();
  });
});
