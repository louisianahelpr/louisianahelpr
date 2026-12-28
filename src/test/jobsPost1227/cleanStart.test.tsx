// @mutate src/pages/post-job/useJobFormEffects.ts |         beginLink(`job:${rebookId}`); |         void beginLink;
// @mutate src/pages/post-job/useJobFormEffects.ts | if (notes && wantedJob.current === rebookId) setSpecialRequirements(notes); | if (notes) setSpecialRequirements(notes);
// @mutate src/pages/post-job/useJobEntry.ts |     clearAddress();\n    prefilledFrom.current = "link"; |     clearAddress();
// @mutate src/pages/post-job/useJobEntry.ts |     if (prefilledFrom.current) resetJobFields();\n    if (data.title) |     if (data.title)
// @mutate src/lib/postDraftDevice.ts |   return !!d?.owner && d.owner !== GUEST && authUserChangedFrom(d.owner); |   return false;
/**
 * JPO-01 / JPO-02: nothing of the last job survives into the next one. The last house's gate code used to go to the next
 * house's Helpr: a repost only ever SET its notes, never cleared them, and a new job after a repost kept all of it.
 *
 * The class, not the two paths: every way a job starts (a repost, another repost, Back and a new one, a template, the AI
 * builder, a draft) and every private or priced field, plus a late answer, a reload, and two members on one phone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const db = vi.hoisted(() => {
  const base = { estimated_hours: null, is_recurring: false, recurrence_interval: null, status: "completed", customer_id: "u1", created_at: "2026-11-01T00:00:00Z" };
  return {
    jobs: {
      a: { ...base, id: "a", title: "Mow the front yard", description: "Front yard only.", category: "yard_work", location: "100 Main St, Lafayette, LA 70501", budget: 60,
        estimated_hours: 3, materials_note: "Mower is in the shed", is_urgent: true, urgent_fee: 37, credential_tier: 2, is_group_job: true, helpers_needed: 4 },
      b: { ...base, id: "b", title: "Paint the porch", description: "One coat.", category: "painting", location: "200 Oak St, Broussard, LA 70518", budget: 90 },
      c: { ...base, id: "c", title: "Old job", description: "x", category: "cleaning", location: null, budget: 40 },
    } as Record<string, Record<string, unknown>>,
    notes: { a: "Gate code 4411, park on the left" } as Record<string, string>,
    slowNotes: null as null | Promise<void>,
  };
});
vi.mock("@/integrations/supabase/client", () => {
  const build = (table: string) => {
    let id = "";
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "neq", "in", "not", "or", "is", "gte", "lte", "gt", "lt", "order", "limit", "range", "filter", "match", "contains"]) chain[k] = () => chain;
    chain.eq = (_k: string, v: string) => { id = v; return chain; };
    chain.single = () => Promise.resolve({ data: table === "jobs" ? db.jobs[id] ?? null : null, error: null });
    chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
    chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(res, rej);
    return chain;
  };
  return {
    supabase: {
      from: (t: string) => build(t),
      rpc: () => Promise.resolve({ data: null, error: null }),
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }), getSession: async () => ({ data: { session: null } }) },
      functions: { invoke: async () => ({ data: null, error: null }) },
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: () => {},
    },
  };
});
vi.mock("@/hooks/useJobAccessNote", async (o) => ({
  ...(await o<typeof import("@/hooks/useJobAccessNote")>()),
  fetchJobAccessNote: vi.fn(async (id: string) => { if (id === "a" && db.slowNotes) await db.slowNotes; return db.notes[id] ?? null; }),
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { location: "Lafayette, LA" }, loading: false }) }));
vi.mock("@/hooks/useRecentPostedJobs", () => ({ useRecentPostedJobs: () => [], usePostedBefore: () => false }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));

import { usePostJobForm } from "@/pages/post-job/usePostJobForm";
import { safeStorage } from "@/lib/safeStorage";
import { noteAuthUser } from "@/lib/authUserChanged";
import { clearPostDraftAtSignOut, POST_DRAFT_CHECKOUT_KEY, POST_DRAFT_KEY } from "@/lib/postDraftDevice";
import { keptDraft } from "@/hooks/useDraftJob";

const mount = (url: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}>{children}</MemoryRouter></QueryClientProvider>
  );
  return renderHook(() => ({ form: usePostJobForm(), go: useNavigate() }), { wrapper });
};
type Mounted = ReturnType<typeof mount>["result"];
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });

/** Everything of job A that must never be on another job. */
const LEFT_OF_A = /4411|park on the left|shed|front yard|100 Main/i;
const privateOf = (r: Mounted) => {
  const f = r.current.form;
  return JSON.stringify([f.title, f.description, f.specialRequirements, f.materialsNote, f.streetAddress]);
};
const expectNothingOfA = (r: Mounted) => {
  const f = r.current.form;
  expect(privateOf(r)).not.toMatch(LEFT_OF_A);
  expect({ urgent: f.isUrgent, fee: f.urgentFee, crew: f.isGroupJob, n: f.helpersNeeded, tier: f.credentialTier, materials: f.includeMaterials, hours: f.estimatedHours })
    .toEqual({ urgent: false, fee: "5", crew: false, n: "2", tier: 0, materials: false, hours: "" });
};
const repostA = async () => {
  const { result } = mount("/post-job?rebook=a");
  await waitFor(() => expect(result.current.form.specialRequirements).toMatch(/4411/));
  expect(result.current.form.materialsNote).toMatch(/shed/);
  return result;
};

beforeEach(() => { safeStorage.removeItem(POST_DRAFT_KEY); safeStorage.removeItem(POST_DRAFT_CHECKOUT_KEY); sessionStorage.clear(); db.slowNotes = null; noteAuthUser(false, null); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("JPO-01: a repost after another repost", () => {
  it("has the second job's words, price and address, and nothing of the first", async () => {
    const r = await repostA();
    act(() => r.current.go("/post-job?rebook=b"));
    await waitFor(() => expect(r.current.form.title).toBe("Paint the porch"));
    await settle();
    expectNothingOfA(r);
    expect(r.current.form).toMatchObject({ budget: "90", streetAddress: "200 Oak St", city: "Broussard", zipCode: "70518" });
  });

  it("a slow answer with the first job's gate code never lands on the second", async () => {
    let answer = () => {};
    db.slowNotes = new Promise<void>((done) => { answer = done; });
    const { result: r } = mount("/post-job?rebook=a");
    await waitFor(() => expect(r.current.form.title).toBe("Mow the front yard"));
    act(() => r.current.go("/post-job?rebook=b"));
    await waitFor(() => expect(r.current.form.title).toBe("Paint the porch"));
    answer();
    await settle();
    expectNothingOfA(r);
  });

  it("a job whose address is gone does not keep the last one's", async () => {
    const r = await repostA();
    act(() => r.current.go("/post-job?rebook=c"));
    await waitFor(() => expect(r.current.form.title).toBe("Old job"));
    expect(r.current.form.streetAddress + r.current.form.zipCode).toBe("");
  });

  it("taking the offer off a Book again keeps what the poster changed", async () => {
    const { result: r } = mount("/post-job?rebook=a&offerTo=h1");
    await waitFor(() => expect(r.current.form.title).toBe("Mow the front yard"));
    expect(r.current.form.offerToHelperId).toBe("h1");
    act(() => { r.current.form.setTitle("Mow the back too"); r.current.form.setDateNeeded("2027-03-02"); });
    act(() => r.current.form.clearOffer());
    await settle();
    expect(r.current.form).toMatchObject({ offerToHelperId: null, title: "Mow the back too", dateNeeded: "2027-03-02" });
  });
});

describe("JPO-02: a new job after a repost", () => {
  it("Back, then a category: an empty form, on the poster's own town", async () => {
    const r = await repostA();
    act(() => r.current.go("/post-job"));
    await settle();
    act(() => { r.current.form.setCategory("pet_care"); r.current.form.startFresh(); });
    expectNothingOfA(r);
    expect(r.current.form).toMatchObject({ category: "pet_care", title: "", budget: "", city: "Lafayette", zipCode: "" });
  });

  it("a template and the AI builder start empty too", async () => {
    const r = await repostA();
    act(() => r.current.form.applyTemplateFields({ id: "t", category: "cleaning", title: "Clean the house", description: "Two rooms", typical_duration_minutes: 0 } as never));
    expect(privateOf(r)).not.toMatch(LEFT_OF_A);
    cleanup();
    const again = await repostA();
    act(() => again.current.form.applyAiJob({ title: "Walk my dog", description: "Around the block" } as never));
    expectNothingOfA(again);
  });

  it("what the poster typed on a fresh start stays when they go back to change the category", async () => {
    const { result: r } = mount("/post-job");
    await settle();
    act(() => { r.current.form.startFresh(); r.current.form.setTitle("My own words"); });
    act(() => { r.current.form.setCategory("cleaning"); r.current.form.startFresh(); });
    expect(r.current.form.title).toBe("My own words");
  });
});

describe("a draft carries only its own job, for its own member", () => {
  it("an older draft with fields missing puts them back to empty, not to the last job's", async () => {
    const r = await repostA();
    r.current.form.discardDraft({ done: "", undo: "" });
    cleanup();
    safeStorage.setItem(POST_DRAFT_KEY, JSON.stringify({ title: "Fix a door", description: "x", category: "handyman", location: "9 Elm St, Lafayette, LA 70501", dateNeeded: "", startTime: "", estimatedHours: "", budget: "50", specialRequirements: "", isRecurring: false, recurrenceInterval: "weekly", recurrenceEndDate: "", savedAt: Date.now() }));
    const { result } = mount("/post-job?rebook=a");
    await waitFor(() => expect(result.current.form.specialRequirements).toMatch(/4411/));
    act(() => result.current.form.loadDraft());
    expectNothingOfA(result);
  });

  it("a repost, a reload, then a new job: the saved copy holds the new job only", async () => {
    const r = await repostA();
    act(() => r.current.go("/post-job?rebook=b"));
    await waitFor(() => expect(r.current.form.title).toBe("Paint the porch"));
    act(() => { window.dispatchEvent(new Event("beforeunload")); });
    cleanup();
    expect(safeStorage.getItem(POST_DRAFT_KEY)).toMatch(/Paint the porch/);
    expect(safeStorage.getItem(POST_DRAFT_KEY)).not.toMatch(LEFT_OF_A);
  });

  const writeAs = async (user: string | null) => {
    noteAuthUser(true, user);
    await repostA();
    act(() => { window.dispatchEvent(new Event("beforeunload")); });
    cleanup();
    expect(safeStorage.getItem(POST_DRAFT_KEY)).toMatch(/4411/);
  };

  it("another member on the same phone never sees it, even when their sign-in is known only after the page opened", async () => {
    await writeAs("u1");
    act(() => noteAuthUser(false, null));
    const { result } = mount("/post-job");
    act(() => noteAuthUser(true, "u2"));
    await settle();
    expect(result.current.form.hasDraft).toBe(false);
    expect(JSON.stringify(result.current.form.draft)).not.toMatch(LEFT_OF_A);
    expect(keptDraft()).toBeNull();
    act(() => noteAuthUser(true, "u1"));
    await settle();
    expect(result.current.form.hasDraft).toBe(true);
  });

  it("log out takes it off the phone; a guest's own post stays for their sign-up", async () => {
    await writeAs("u1");
    safeStorage.setItem(POST_DRAFT_CHECKOUT_KEY, "job-1");
    clearPostDraftAtSignOut();
    expect(safeStorage.getItem(POST_DRAFT_KEY)).toBeNull();
    expect(safeStorage.getItem(POST_DRAFT_CHECKOUT_KEY)).toBeNull();
    await writeAs(null);
    clearPostDraftAtSignOut();
    expect(safeStorage.getItem(POST_DRAFT_KEY)).toMatch(/4411/);
  });
});
