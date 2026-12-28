/**
 * ADM-03 (audit 2026-12-27): Notification logs said "No notifications sent yet" with 26,332 rows on file, and "View history"
 * on a member said nothing was ever sent to them. The screen read 50 rows, dropped the test ones, searched only what was
 * left, and switched Next off by what was left. The server does all three now (proof: adminAudit1227.pglite.mjs).
 *
 * @mutate src/components/admin/AdminNotificationLogs.tsx | total === null \|\| (page + 1) * PAGE_SIZE < total | rows.length === PAGE_SIZE
 * @mutate src/components/admin/AdminNotificationLogs.tsx | fetchNotificationLog({ search: asked, | fetchNotificationLog({ search: "",
 * @mutate src/components/admin/AdminNotificationLogs.tsx | { setAsked(search); setPage(0); } | { setAsked(search); }
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Args = { p_search?: string; p_offset: number; p_limit: number };
const server = vi.hoisted(() => ({ total: 0, onPage: 0, calls: [] as Record<string, unknown>[], fail: false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (_fn: string, args: Args) => {
      server.calls.push(args);
      if (server.fail) return { data: null, error: { message: "down", code: "XX000" } };
      const n = Math.min(server.onPage, Math.max(0, server.total - args.p_offset));
      const rows = Array.from({ length: n }, (_, i) => ({
        id: `n${args.p_offset + i}`, user_id: "u", recipient_email: null, category: "messages", channel: "in_app", status: "sent",
        subject: `Notice ${args.p_offset + i}`, job_id: null, error_message: null, message_id: null, created_at: "2026-12-24T10:00:00Z",
      }));
      return { data: { rows, total: server.total }, error: null };
    },
  },
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "admin-1" }, isReady: true }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import AdminNotificationLogs from "@/components/admin/AdminNotificationLogs";

const show = (initialSearch?: string) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminNotificationLogs initialSearch={initialSearch} /></QueryClientProvider>);
const last = () => server.calls[server.calls.length - 1] as unknown as Args;
const next = () => screen.getByRole("button", { name: "Next" }) as HTMLButtonElement;
beforeEach(() => { server.total = 0; server.onPage = 50; server.calls = []; server.fail = false; });

describe("the notification log", () => {
  it("Next goes by how many the server has, even when a page comes back short", async () => {
    server.total = 120;
    server.onPage = 40;
    show();
    expect(await screen.findByText("1 to 40 of 120")).toBeTruthy();
    expect(next().disabled).toBe(false);
    await act(async () => { fireEvent.click(next()); });
    await waitFor(() => expect(last().p_offset).toBe(50));
  });

  it("View history asks the server for that member", async () => {
    server.total = 18;
    show("member@example.com");
    expect(await screen.findByText("1 to 18 of 18")).toBeTruthy();
    expect(last().p_search).toBe("member@example.com");
    expect(next().disabled).toBe(true);
  });

  it("a search looks through every row, from the first page", async () => {
    server.total = 500;
    show();
    await screen.findByText("1 to 50 of 500");
    await act(async () => { fireEvent.click(next()); });
    await waitFor(() => expect(last().p_offset).toBe(50));
    fireEvent.change(screen.getByLabelText("Search notifications"), { target: { value: "Rake" } });
    await waitFor(() => expect(last()).toMatchObject({ p_search: "Rake", p_offset: 0 }));
  });

  it("a failed read is an error, never 'none sent'", async () => {
    server.fail = true;
    show();
    expect(await screen.findByText("We couldn't load notification logs.")).toBeTruthy();
    expect(screen.queryByText("No notifications sent yet")).toBeNull();
  });
});
