/**
 * JOB-314: sending a fix request uploaded up to 3 photos one after another and then closed the sheet with only a
 * haptic. Now the photos upload together and the poster is told who got it and that the money stays held.
 * @mutate src/pages/posts/CompletionChoiceSheet.tsx | : "Sent to your crew. Your money stays held while they fix it."; | : "Sent.";
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({ started: 0, resolvers: [] as Array<() => void>, toasts: [] as unknown[], calls: [] as unknown[][], refuse: null as null | { message: string }, writes: [] as string[] }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: toastError, success: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/components/PhotoProof", () => ({ PhotoProofGroup: () => null }));
vi.mock("@/lib/notifications", () => ({ notifyJobParty: vi.fn(async () => undefined) }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: (m: unknown) => { h.toasts.push(m); return 1; } }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "update"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: null, error: null });
  chain.single = async () => ({ data: { revision_count: 0 }, error: null });
  chain.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [{ id: "j" }], error: null }).then(ok);
  return {
    supabase: {
      from: (t: string) => { h.writes.push(t); return { ...chain, insert: async () => ({ error: null }) }; },
      rpc: async (...args: unknown[]) => { h.calls.push(args); return { data: h.refuse ? null : "r1", error: h.refuse }; },
      storage: {
        from: () => ({
          upload: () => {
            h.started += 1;
            return new Promise((res) => h.resolvers.push(() => res({ error: null })));
          },
        }),
      },
    },
  };
});

const { CompletionChoiceSheet, revisionSentLine } = await import("@/pages/posts/CompletionChoiceSheet");

describe("JOB-314: a fix request", () => {
  it("uploads its photos together and confirms who got it", async () => {
    const done = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <CompletionChoiceSheet open jobId="j" jobTitle="Move a couch" helperId="h" helperName="Lexi L." userId="u"
            jobPrice={null} onClose={() => {}} onConfirm={() => {}} onRevisionSubmitted={done} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /not right/i }));
    fireEvent.change(screen.getByLabelText("Describe what needs to be redone"), { target: { value: "Missed the back corner" } });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const files = [1, 2, 3].map((i) => new File(["x"], `p${i}.jpg`, { type: "image/jpeg" }));
    fireEvent.change(input, { target: { files } });
    h.writes.length = 0;
    fireEvent.click(screen.getByRole("button", { name: /Send to Lexi/ }));
    // All three start before any finishes.
    await waitFor(() => expect(h.started).toBe(3));
    h.resolvers.forEach((r) => r());
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(h.toasts).toEqual(["Sent to Lexi. Your money stays held while they fix it."]);
    // JOB-289: one call, not an insert, a count read, a jobs update and a browser-sent notice.
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]).toEqual(["rpc_request_fix", { p_job_id: "j", p_description: "Missed the back corner", p_photos: expect.any(Array) }]);
    expect(h.writes).toEqual([]);
  });

  it("a refused request says why and keeps the form open", async () => {
    h.refuse = { message: "fix_already_asked" };
    h.toasts = [];
    const done = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <CompletionChoiceSheet open jobId="j" jobTitle="Move a couch" helperId="h" helperName="Lexi L." userId="u"
            jobPrice={null} onClose={() => {}} onConfirm={() => {}} onRevisionSubmitted={done} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /not right/i }));
    fireEvent.change(screen.getByLabelText("Describe what needs to be redone"), { target: { value: "Again" } });
    fireEvent.click(screen.getByRole("button", { name: /Send to Lexi/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("You already asked for a fix. They haven't sent it yet."));
    expect(done).not.toHaveBeenCalled();
    expect(h.toasts).toEqual([]);
    h.refuse = null;
  });

  it("a crew request names the crew", () => {
    expect(revisionSentLine(null)).toBe("Sent to your crew. Your money stays held while they fix it.");
  });
});
