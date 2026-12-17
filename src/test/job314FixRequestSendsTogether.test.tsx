/**
 * JOB-314: sending a fix request uploaded up to 3 photos one after another and then closed the sheet with only a
 * haptic. Now the photos upload together and the poster is told who got it and that the money stays held.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({ started: 0, resolvers: [] as Array<() => void>, toasts: [] as unknown[] }));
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
      from: () => ({ ...chain, insert: async () => ({ error: null }) }),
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
    fireEvent.click(screen.getByRole("button", { name: /Send to Lexi/ }));
    // All three start before any finishes.
    await waitFor(() => expect(h.started).toBe(3));
    h.resolvers.forEach((r) => r());
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(h.toasts).toEqual(["Sent to Lexi. Your money stays held while they fix it."]);
  });

  it("a crew request names the crew", () => {
    expect(revisionSentLine(null)).toBe("Sent to your crew. Your money stays held while they fix it.");
  });
});
