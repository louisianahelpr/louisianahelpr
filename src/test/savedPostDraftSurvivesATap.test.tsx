/**
 * W-DRAFT (walk 12-29, 4 times): a saved post-a-job draft was wiped by one tap on a category or a template: two seconds
 * later the autosave wrote the new, empty form over it. The real form hook and the real draft store, one case per way to
 * start a new job; only words of the poster's own may take the draft's place.
 *
 * @mutate src/pages/post-job/usePostJobForm.ts | if (noDraft \|\| keepsOlderDraft(draftGuard.current, d, !draftLoaded \|\| hasDraft)) return; | if (noDraft) return;
 * @mutate src/pages/post-job/useJobEntry.ts |     if (params.draftGuard) params.draftGuard.current = { holdsIt: false, template: null };\n |
 * @mutate src/pages/post-job/useJobEntry.ts |     if (params.draftGuard?.current) params.draftGuard.current.template = { title: sample.title, description: sample.description };\n |
 * @mutate src/pages/post-job/useJobEntry.ts |     if (params.draftGuard?.current) params.draftGuard.current.holdsIt = true;\n    prefilledFrom.current = "draft"; |     prefilledFrom.current = "draft";
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { id: "u1" }, isLoading: false }) }));
vi.mock("@/hooks/useRecentPostedJobs", () => ({ useRecentPostedJobs: () => ({ data: [], isLoading: false }), usePostedBefore: () => false }));
vi.mock("@/lib/jobPostDraftAccount", () => ({ readDraftFromAccount: async () => null, saveDraftToAccount: async () => {}, clearDraftOnAccount: async () => {} }));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), track: () => {} }));
vi.mock("@/lib/haptics", () => ({ hapticLight: () => {} }));
vi.mock("@/integrations/supabase/client", () => {
  const done = Promise.resolve({ data: null, error: null });
  const chain: unknown = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? done.then.bind(done) : chain), apply: () => chain });
  return { supabase: chain };
});

import { usePostJobForm } from "@/pages/post-job/usePostJobForm";
import { draftHadMedia } from "@/pages/post-job/EntryChoice";
import { POST_DRAFT_KEY } from "@/lib/postDraftDevice";

const TITLE = "Trim my two oak trees";
const saved = () => JSON.parse(localStorage.getItem(POST_DRAFT_KEY) ?? "{}") as { title?: string; description?: string };
const open = async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}><MemoryRouter initialEntries={["/post-job"]}>{children}</MemoryRouter></QueryClientProvider>;
  const { result } = renderHook(() => usePostJobForm(), { wrapper });
  await act(async () => {});
  expect(result.current.hasDraft).toBe(true);
  return result;
};
/** Past the form's 2 s autosave and the store's 5 s write. */
const wait = () => act(async () => { await vi.advanceTimersByTimeAsync(9_000); });
type Form = Awaited<ReturnType<typeof open>>["current"];
const TEMPLATE = { id: "t1", category: "cleaning", title: "Clean my kitchen", description: "Counters, sink and floor.", typical_duration_minutes: 120 } as Parameters<Form["applyTemplateFields"]>[0];

describe("a saved draft survives starting another job", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    localStorage.clear();
    localStorage.setItem(POST_DRAFT_KEY, JSON.stringify({ title: TITLE, description: "Two big limbs", category: "yard_work", location: "", dateNeeded: "", startTime: "", estimatedHours: "", budget: "90", specialRequirements: "", isRecurring: false, recurrenceInterval: "weekly", recurrenceEndDate: "", jobDuration: "none", savedAt: Date.now() }));
  });
  afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

  const starts: [string, (f: Form) => void][] = [
    ["a category", (f) => { f.setCategory("cleaning"); f.startFresh(); }],
    ["a category group", (f) => { f.startFresh({ keepCategory: false }); }],
    ["a template", (f) => { f.useTemplate(() => f.applyTemplateFields(TEMPLATE)); }],
    ["a category, with the address filled from the profile", (f) => { f.setCategory("cleaning"); f.startFresh(); f.setStreetAddress("12 Main St"); f.setCity("Lafayette"); }],
  ];
  for (const [name, start] of starts) {
    it(`${name}: one tap leaves it as it was`, async () => {
      const form = await open();
      act(() => start(form.current));
      await wait();
      expect(saved()).toMatchObject({ title: TITLE, description: "Two big limbs" });
    });

    it(`${name}, after the draft itself was opened and backed out of`, async () => {
      const form = await open();
      act(() => { form.current.loadDraftAndContinue(); });
      await wait();
      act(() => start(form.current));
      await wait();
      expect(saved()).toMatchObject({ title: TITLE, description: "Two big limbs" });
    });

    it(`${name}: words of the poster's own are saved`, async () => {
      const form = await open();
      act(() => start(form.current));
      act(() => form.current.setTitle("Wash my truck"));
      await wait();
      expect(saved().title).toBe("Wash my truck");
    });
  }

  it("changes to the opened draft are saved, an emptied title too", async () => {
    const form = await open();
    act(() => { form.current.loadDraftAndContinue(); });
    act(() => form.current.setTitle(""));
    await wait();
    expect(saved()).toMatchObject({ title: "", description: "Two big limbs" });
  });

  it("W-DRAFTPHOTO: only a draft that had photos or a video asks for them again", () => {
    expect(draftHadMedia({})).toBe(false);
    expect(draftHadMedia({ photoCount: 0, hasVideo: false })).toBe(false);
    expect(draftHadMedia({ photoCount: 2 })).toBe(true);
    expect(draftHadMedia({ hasVideo: true })).toBe(true);
  });
});
