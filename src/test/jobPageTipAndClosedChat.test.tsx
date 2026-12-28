/**
 * JWO-21 (jobs audit 2026-12-27): after a tip, neither person's job page said so.
 * JWO-18: "Message" on a cancelled or long-finished job opened a chat nobody can write in.
 *
 * @mutate src/pages/jobs/jobPage/JobTipLine.tsx | filter((r) => r[key] === userId) | filter(() => true)
 * @mutate src/pages/jobs/jobPage/useThreadClosed.ts |   return over && isThreadClosed(q.data); |   return false;
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | label: threadClosed ? t("jp.seeChat") : `Message | label: `Message
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ tips: [] as unknown[], closes: null as string | null, rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq"]) chain[m] = () => chain;
  chain.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: h.tips, error: null }).then(ok);
  return {
    supabase: {
      from: () => chain,
      rpc: async (fn: string, args: unknown) => {
        h.rpc(fn, args);
        return { data: h.closes ? [{ job_id: "j", closes_at: h.closes, server_now: new Date().toISOString() }] : [], error: null };
      },
    },
  };
});
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const { JobTipLine } = await import("@/pages/jobs/jobPage/JobTipLine");
const { useThreadClosed } = await import("@/pages/jobs/jobPage/useThreadClosed");

afterEach(() => { cleanup(); h.rpc.mockClear(); });
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

describe("JWO-21: the tip is on both job pages", () => {
  const job = { id: "j", status: "completed" };
  it("the poster reads what they sent, the Helpr what they got, to the cent when it has cents", async () => {
    h.tips = [{ amount: 15, tipper_id: "p", helper_id: "h" }];
    render(<JobTipLine job={job} userId="p" />, { wrapper });
    expect(await screen.findByText("You tipped $15.")).toBeTruthy();
    cleanup();
    h.tips = [{ amount: 7.5, tipper_id: "p", helper_id: "h" }];
    render(<JobTipLine job={job} userId="h" posterFirst="Lexi" />, { wrapper });
    expect(await screen.findByText("Lexi tipped you $7.50. All of it is yours.")).toBeTruthy();
  });
  it("a crew member never reads another member's tip", async () => {
    h.tips = [{ amount: 15, tipper_id: "p", helper_id: "other" }, { amount: 5, tipper_id: "p", helper_id: "h" }];
    render(<JobTipLine job={job} userId="h" />, { wrapper });
    expect(await screen.findByText("You got a $5 tip. All of it is yours.")).toBeTruthy();
  });
});

describe("JWO-18: a chat that has closed", () => {
  it("is closed only once the server says so, and asked only for a job that can have closed", async () => {
    h.closes = new Date(Date.now() - 60_000).toISOString();
    const shut = renderHook(() => useThreadClosed({ id: "j", status: "cancelled" }), { wrapper });
    await waitFor(() => expect(shut.result.current).toBe(true));
    h.closes = new Date(Date.now() + 3_600_000).toISOString();
    const open = renderHook(() => useThreadClosed({ id: "j", status: "completed" }), { wrapper });
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(2));
    expect(open.result.current).toBe(false);
    h.rpc.mockClear();
    renderHook(() => useThreadClosed({ id: "j", status: "in_progress" }), { wrapper });
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("both sides' Message button follows it", () => {
    const src = (f: string) => readFileSync(resolve(__dirname, "../pages/jobs/jobPage", f), "utf8");
    expect(src("JobPage.tsx")).toContain('label: threadClosed ? t("jp.seeChat") : `Message');
    expect(src("posterPageActions.tsx")).toContain('label: threadClosed ? tr("jp.seeChat") : helperFirst');
  });
});
