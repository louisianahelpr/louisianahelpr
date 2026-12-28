/**
 * Review of 2026-12-28 (IPH-01): back from Stripe, Post a job asks the server whether the job was paid. Someone who had
 * gone to another page by the time it answered was pulled back: to "Payment received", or to Post a job's clean address.
 * The real form hook, on a real browser address.
 *
 * @mutate src/pages/post-job/usePostJobForm.ts |       if (leftPostJob) return;\n |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { BrowserRouter, useNavigate, type NavigateFunction } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
const user = { id: "u1" };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user, profile: { id: "u1" }, isLoading: false }) }));
vi.mock("@/hooks/useRecentPostedJobs", () => ({ useRecentPostedJobs: () => ({ data: [], isLoading: false }), usePostedBefore: () => false }));
vi.mock("@/lib/haptics", () => ({ hapticLight: () => {} }));
vi.mock("@/integrations/supabase/client", () => {
  const done = Promise.resolve({ data: null, error: null });
  const chain: unknown = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? done.then.bind(done) : chain), apply: () => chain });
  return { supabase: chain };
});
const server = vi.hoisted(() => ({ asked: [] as string[], answer: null as null | ((o: "expired" | "paid" | "unknown") => void) }));
vi.mock("./checkoutCancelReturn", async (real) => ({
  ...(await real<object>()),
  expireCancelledCheckout: (id: string) => { server.asked.push(id); return new Promise((r) => { server.answer = r; }); },
}));

import { usePostJobForm } from "./usePostJobForm";

const JOB = "00000000-0000-4000-8000-0000000000a1";
let go: NavigateFunction;
const at = () => window.location.pathname + window.location.search;
/** Back from Stripe; the server has been asked and has not answered. */
async function backFromStripe() {
  window.history.replaceState(null, "", `/post-job?checkout=cancelled&left_job=${JOB}`);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}><BrowserRouter>{children}</BrowserRouter></QueryClientProvider>;
  renderHook(() => { go = useNavigate(); return usePostJobForm(); }, { wrapper });
  await waitFor(() => expect(server.asked).toEqual([JOB]));
}
beforeEach(() => { server.asked = []; server.answer = null; localStorage.clear(); });
afterEach(cleanup);

describe("back from Stripe while the server answers", () => {
  it.each(["paid", "expired", "unknown"] as const)("they went to Messages, and it says %s: they stay there", async (outcome) => {
    await backFromStripe();
    await act(async () => { await go("/messages"); });
    await act(async () => { server.answer!(outcome); });
    expect(at()).toBe("/messages");
  });

  it("still on Post a job: paid opens the paid page, unpaid cleans the address", async () => {
    await backFromStripe();
    await act(async () => { server.answer!("expired"); });
    await waitFor(() => expect(at()).toBe("/post-job"));
    cleanup();
    server.asked = [];
    await backFromStripe();
    await act(async () => { server.answer!("paid"); });
    await waitFor(() => expect(at()).toBe(`/payment-success?job_id=${JOB}`));
  });
});
