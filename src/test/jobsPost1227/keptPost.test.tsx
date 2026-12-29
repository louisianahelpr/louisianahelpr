// @mutate src/pages/post-job/useJobSubmit.ts | params.holdsKeptDraft?.() === false ? null : savedKey; | savedKey;
// @mutate src/pages/post-job/useJobSubmit.ts |     if (kept && safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY) === kept) safeStorage.removeItem(DRAFT_CHECKOUT_JOB_KEY); |
// @mutate src/pages/post-job/useJobSubmit.ts |       if (attempt.mediaRev !== (params.mediaRev ?? 0)) { |       if (false) {
// @mutate src/pages/post-job/useJobSubmit.ts |       if (attempt.petsKey !== petsKeyOf(selectedPetIds)) { |       if (false) {
// @mutate src/pages/post-job/unpaidPost.ts |   if (offered && !targets.get(jobId)) throw new Error("offer_target_unread");\n |
// @mutate src/pages/post-job/useJobSubmit.ts |     if (safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY) === jobId) safeStorage.removeItem(DRAFT_CHECKOUT_JOB_KEY); |
// @mutate src/pages/post-job/finishPostLink.ts |     if (done.current === loads) return; |     if (done.current > 0 \|\| done.current === loads) return;
// @mutate src/pages/post-job/useJobSubmit.ts |     if (left === "unknown" && prior?.kept) { |     if (false) {
// @mutate src/pages/post-job/usePostJobForm.ts |       adoptUnpaidJob(keptPost.current); |       void adoptUnpaidJob;
// @mutate src/pages/post-job/usePostJobForm.ts |       void restoreMedia(kept);\n |       void kept;\n
// @mutate src/pages/post-job/usePostJobForm.ts |     if (jobLink && !authLoading && !user) navigate( |     if (false) navigate(
/**
 * JPO-04, 05, 19, 20 and MNO-19: one rule for a post that was started and not paid (src/pages/post-job/unpaidPost.ts).
 * The real form and submit, against a small fake of the jobs table, storage and create-payment.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

type Row = Record<string, unknown>;
const s = vi.hoisted(() => ({
  jobs: [] as Row[], pets: [] as Row[], uploads: [] as string[], updates: [] as Row[], pays: [] as string[],
  payFails: false, stripe: "" as "" | "paid" | "down" | "gone", asked: [] as string[], origin: null as unknown, targets: null as unknown, readError: null as null | { code: string }, user: { id: "u1" } as { id: string } | null, undone: [] as string[],
}));
vi.mock("@/integrations/supabase/client", () => {
  const build = (table: string) => {
    let op = "select"; let patch: Row | Row[] = {}; const eqs: Array<[string, unknown]> = [];
    const rows = () => (table === "jobs" ? s.jobs : table === "job_pets" ? s.pets : []);
    const match = () => rows().filter((r) => eqs.every(([k, v]) => r[k] === v));
    const run = () => {
      if (op === "insert") {
        const list = (Array.isArray(patch) ? patch : [patch]).map((r, i) => ({ status: "open", payment_status: "unpaid", stripe_session_id: null, id: `new-${s.jobs.length + i + 1}`, ...r }));
        rows().push(...list);
        return { data: Array.isArray(patch) ? list : list[0], error: null };
      }
      if (op === "update") { s.updates.push({ table, ...(patch as Row) }); match().forEach((r) => Object.assign(r, patch)); return { data: match().map((r) => ({ id: r.id })), error: null }; }
      if (op === "delete") {
        const gone = match().filter((r) => table !== "jobs" || r.payment_status === "abandoned" || r.stripe_session_id == null);
        for (const g of gone) rows().splice(rows().indexOf(g), 1);
        return { data: gone.map((r) => ({ id: r.id })), error: null };
      }
      return { data: match(), error: null, count: 0 };
    };
    const chain: Row = {};
    for (const k of ["neq", "in", "not", "or", "is", "gte", "lte", "gt", "lt", "order", "limit", "range", "filter", "match", "contains", "select"]) chain[k] = () => chain;
    chain.eq = (k: string, v: unknown) => { eqs.push([k, v]); return chain; };
    chain.insert = (r: Row) => { op = "insert"; patch = r; return chain; };
    chain.update = (r: Row) => { op = "update"; patch = r; return chain; };
    chain.delete = () => { op = "delete"; return chain; };
    const one = (missing: null | { code: string }) => {
      if (table === "jobs" && op === "select" && s.readError) return { data: null, error: s.readError };
      const r = run(); const d = Array.isArray(r.data) ? r.data[0] : r.data;
      return { data: d ?? null, error: d ? null : missing };
    };
    chain.single = () => Promise.resolve(one({ code: "PGRST116" }));
    chain.maybeSingle = () => Promise.resolve(one(null));
    chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej);
    return chain;
  };
  return {
    supabase: {
      from: (t: string) => build(t),
      rpc: (name: string) => Promise.resolve({ data: name === "declutter_job_origin" ? s.origin : name === "get_job_offer_targets" ? s.targets : null, error: null }),
      auth: { getUser: async () => ({ data: { user: s.user } }), getSession: async () => ({ data: { session: null } }) },
      functions: {
        invoke: async (_f: string, { body }: { body: Row }) => {
          if (body.action === "expire_checkout") {
            const j = s.jobs.find((r) => r.id === body.jobId);
            s.asked.push(String(body.jobId));
            // "paid": Stripe took the money and our row does not say so yet. "down": nobody answers.
            if (s.stripe === "paid") return { data: { paid: true }, error: null };
            if (s.stripe === "down") return { data: null, error: Object.assign(new Error("Failed to send a request to the Edge Function"), { name: "FunctionsFetchError" }) };
            // The server's own answer for a job that is not there: 404 "Job not found".
            if (s.stripe === "gone") return { data: null, error: Object.assign(new Error("Edge Function returned a non-2xx status code"), { name: "FunctionsHttpError", context: new Response(JSON.stringify({ error: "Job not found" }), { status: 404 }) }) };
            if (j && j.payment_status === "held") return { data: { paid: true }, error: null };
            if (j) { j.payment_status = "abandoned"; j.stripe_session_id = null; }
            return { data: { expired: true }, error: null };
          }
          s.pays.push(String(body.jobId));
          if (s.payFails) return { data: null, error: Object.assign(new Error("Failed to send a request to the Edge Function"), { name: "FunctionsFetchError" }) };
          return { data: { url: "https://checkout.stripe.com/c/pay/x" }, error: null };
        },
      },
      storage: { from: () => ({ upload: async (p: string) => { s.uploads.push(p); return { error: null }; }, getPublicUrl: (p: string) => ({ data: { publicUrl: `https://files/${p}` } }), list: async () => ({ data: [], error: null }), remove: async () => ({ data: [], error: null }) }) },
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: () => {},
    },
  };
});
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: s.user, profile: null, isLoading: false }) }));
vi.mock("@/hooks/useRecentPostedJobs", () => ({ useRecentPostedJobs: () => [], usePostedBefore: () => true }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useJobAccessNote", async (o) => ({ ...(await o<object>()), fetchJobAccessNote: async () => "Gate 7" }));
vi.mock("@/lib/jobAccessNotes", async (o) => ({ ...(await o<object>()), saveJobAccessNote: async () => undefined }));
vi.mock("@/lib/geocode", async (o) => ({ ...(await o<object>()), geocodeJobAddress: async () => null }));
vi.mock("@/lib/externalUrl", async (o) => ({ ...(await o<object>()), openExternalUrl: async () => undefined }));
vi.mock("@/lib/imageCompression", () => ({ compressImage: async (f: File) => f }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/parishLookup", async (o) => ({ ...(await o<object>()), resolveParishByZip: async () => ({ status: "resolved", parish: "East Baton Rouge" }) }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/declutter/haulAway", () => ({
  linkHaulAwayForJob: async (ids: string[]) => ids.length,
  deleteNeverPaidHaulJob: async (id: string) => { const i = s.jobs.findIndex((j) => j.id === id); if (i >= 0) s.jobs.splice(i, 1); return i >= 0; },
  undoHaulAwayForJob: async (ids: string[]) => { s.undone.push(...ids); return 0; },
  haulAwayErrorMessage: () => "",
}));

import { toast } from "sonner";
import { usePostJobForm } from "@/pages/post-job/usePostJobForm";
import { KeptDeclutterNote, LinkProblemNote, LostMediaNote } from "@/pages/post-job/KeptPostNotes";
import { safeStorage } from "@/lib/safeStorage";
import { finishPostHref } from "@/pages/post-job/finishPostLink";
import { POST_DRAFT_CHECKOUT_KEY, POST_DRAFT_KEY } from "@/lib/postDraftDevice";

const JOB = (over: Row = {}): Row => ({
  id: "j1", customer_id: "u1", title: "Walk my dog", description: "Around the block.", category: "pet_care", location: "955 Lee Dr, Apt 12, Baton Rouge, LA 70808",
  budget: 40, estimated_hours: null, is_recurring: false, recurrence_interval: null, date_needed: "2099-03-04", start_time: "09:00:00", is_flexible_schedule: false,
  photos: ["https://files/j1/a.jpg", "https://files/j1/b.jpg"], scope_video_url: null, status: "open", payment_status: "unpaid", stripe_session_id: "cs_1", stripe_payment_intent_id: null,
  created_at: new Date().toISOString(), ...over,
});
let where = "";
const Where = () => { const l = useLocation(); where = l.pathname + l.search; return null; };
const mount = (url: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}>{children}<Where /></MemoryRouter></QueryClientProvider>
  );
  return renderHook(() => usePostJobForm(), { wrapper }).result;
};
const settle = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const pay = async (r: ReturnType<typeof mount>) => { safeStorage.removeItem("helpr_last_job_submit"); await act(async () => { await r.current.handleSubmit(); }); };
const pick = () => ({ target: { files: [new File(["p"], "new.jpg", { type: "image/jpeg" })], value: "" } }) as unknown as React.ChangeEvent<HTMLInputElement>;

beforeEach(() => {
  Object.assign(s, { jobs: [], pets: [], uploads: [], updates: [], pays: [], payFails: false, stripe: "", asked: [], origin: null, targets: null, readError: null, user: { id: "u1" }, undone: [] });
  safeStorage.removeItem(POST_DRAFT_KEY); safeStorage.removeItem(POST_DRAFT_CHECKOUT_KEY); sessionStorage.clear();
  window.history.replaceState(null, "", "/post-job"); // the form asks where the poster is before it acts on an answer
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:x", configurable: true, writable: true });
  vi.stubGlobal("fetch", vi.fn(async (u: string) => ({ ok: !String(u).includes("b-gone"), status: 404, blob: async () => new Blob(["x"], { type: "image/jpeg" }) })));
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("JPO-04: back from the payment page", () => {
  it("the same post comes back with its photos, pets, notes and apartment, and paying again pays for THAT job", async () => {
    s.jobs.push(JOB()); s.pets.push({ job_id: "j1", pet_id: "p1" });
    const r = mount("/post-job?checkout=cancelled&left_job=j1");
    await waitFor(() => expect(r.current.step).toBe("checkout"));
    await waitFor(() => expect(r.current.imageFiles).toHaveLength(2));
    expect(r.current).toMatchObject({ checkoutCancelled: true, confirmed: true, streetAddress: "955 Lee Dr, Apt 12", specialRequirements: "Gate 7", selectedPetIds: ["p1"], startTime: "09:00", lostMedia: null });
    await pay(r);
    expect(s.pays).toEqual(["j1"]);
    expect(s.jobs).toHaveLength(1);
    expect(s.uploads, "its photos are already on it").toEqual([]);
  });

  it("an edit posts it fresh with the same photos, and the old one is gone", async () => {
    s.jobs.push(JOB());
    const r = mount("/post-job?checkout=cancelled&left_job=j1");
    await waitFor(() => expect(r.current.imageFiles).toHaveLength(2));
    act(() => r.current.setTitle("Walk both dogs"));
    await pay(r);
    expect(s.jobs.map((j) => j.title)).toEqual(["Walk both dogs"]);
    expect(s.uploads).toHaveLength(2);
    expect(s.jobs[0].photos).toHaveLength(2);
  });

  it("a photo that can't be brought back is said, and the box is not ticked for them", async () => {
    s.jobs.push(JOB({ photos: ["https://files/j1/a.jpg", "https://files/j1/b-gone.jpg"] }));
    const r = mount("/post-job?checkout=cancelled&left_job=j1");
    await waitFor(() => expect(r.current.lostMedia).toEqual({ photos: 1, video: false }));
    expect(r.current.confirmed).toBe(false);
    render(<LostMediaNote form={r.current} />);
    expect(screen.getByTestId("post-lost-media").textContent).toMatch(/Your photo didn't come back/);
  });

  it("a draft that had photos says so too", async () => {
    safeStorage.setItem(POST_DRAFT_KEY, JSON.stringify({ title: "Mow", description: "x", category: "yard_work", location: "1 Oak St, Lafayette, LA 70501", dateNeeded: "", startTime: "", budget: "40", specialRequirements: "", isRecurring: false, photoCount: 2, savedAt: Date.now() }));
    const r = mount("/post-job");
    await waitFor(() => expect(r.current.hasDraft).toBe(true));
    act(() => { r.current.loadDraft(); });
    expect(r.current.lostMedia).toEqual({ photos: 2, video: false });
  });
});

describe("JPO-05: what is added after a payment that did not go through", () => {
  it("a photo and a pet added on the way back are on the job before the next try", async () => {
    s.jobs.push(JOB({ photos: [] }));
    const r = mount(finishPostHref("j1"));
    await waitFor(() => expect(r.current.step).toBe("checkout"));
    s.payFails = true;
    await pay(r);
    expect(s.uploads).toHaveLength(0);
    await act(async () => { await r.current.handleImageSelect(pick()); });
    act(() => r.current.togglePet("p2"));
    await pay(r);
    expect(s.uploads).toHaveLength(1);
    expect(s.jobs[0].photos).toHaveLength(1);
    expect(s.pets).toEqual([expect.objectContaining({ job_id: "j1", pet_id: "p2" })]);
    await pay(r);
    expect(s.uploads, "nothing new, nothing uploaded twice").toHaveLength(1);
    act(() => r.current.removeImage(0));
    s.payFails = false;
    await pay(r);
    expect(s.jobs[0].photos, "taken off again, so off the job").toEqual([]);
    expect(s.pays).toEqual(["j1", "j1", "j1", "j1"]);
  });
});

describe("JPO-19: a haul-away that was not paid for", () => {
  it("comes back tied to its items, is never kept as a draft, and can be put back on sale", async () => {
    s.jobs.push(JOB({ category: "moving", title: "Haul away 2 items" }));
    s.origin = { kind: "haul_away", order_id: null, items: [{ id: "i1", title: "Desk" }, { id: "i2", title: "Fan" }] };
    const r = mount("/post-job?checkout=cancelled&left_job=j1");
    await waitFor(() => expect(r.current.step).toBe("checkout"));
    expect(r.current.haulAwayItemIds).toEqual(["i1", "i2"]);
    act(() => { window.dispatchEvent(new Event("beforeunload")); });
    expect(safeStorage.getItem(POST_DRAFT_KEY)).toBeNull();
    render(<MemoryRouter><KeptDeclutterNote form={r.current} /></MemoryRouter>);
    expect(screen.getByTestId("post-kept-haul").textContent).toMatch(/Your 2 items are still off sale/);
    await act(async () => { screen.getByRole("button", { name: "Put back on sale" }).click(); });
    await settle();
    expect(s.undone).toEqual(["i1", "i2"]);
    expect(s.jobs).toHaveLength(0);
  });

  it("an Add a Helpr job keeps its order", async () => {
    s.jobs.push(JOB());
    s.origin = { kind: "setup", order_id: "o1", items: [] };
    const r = mount(finishPostHref("j1"));
    await waitFor(() => expect(r.current.step).toBe("checkout"));
    expect(r.current.declutterOrderId).toBe("o1");
  });
});

describe("JPO-20 / MNO-19: the Finish posting link", () => {
  it("signed out, it goes to Log in and keeps the link; so does Post it again", async () => {
    s.user = null;
    s.jobs.push(JOB());
    const r = mount("/post-job?finish=j1");
    await settle();
    expect(where).toBe(`/login?redirect=${encodeURIComponent("/post-job?finish=j1")}`);
    expect(r.current.linkProblem).toBeNull();
    cleanup();
    mount("/post-job?rebook=j1");
    await settle();
    expect(where).toBe(`/login?redirect=${encodeURIComponent("/post-job?rebook=j1")}`);
  });

  it("a job that is gone: the first screen says so, where it stays", async () => {
    const r = mount("/post-job?finish=j1");
    await waitFor(() => expect(r.current.step).toBe("entry"));
    render(<LinkProblemNote form={r.current} />);
    expect(screen.getByTestId("post-link-problem").textContent).toMatch(/isn't saved anymore\. A post nobody paid for is only kept a short while/);
  });

  it("gone, but its draft is here: the draft opens on Review", async () => {
    safeStorage.setItem(POST_DRAFT_KEY, JSON.stringify({ title: "Walk my dog", description: "x", category: "pet_care", location: "1 Oak St, Lafayette, LA 70501", dateNeeded: "2099-01-02", startTime: "09:00", budget: "40", specialRequirements: "", isRecurring: false, savedAt: Date.now() }));
    safeStorage.setItem(POST_DRAFT_CHECKOUT_KEY, "j1");
    const r = mount("/post-job?finish=j1");
    await waitFor(() => expect(r.current.step).toBe("checkout"));
    expect(r.current.title).toBe("Walk my dog");
  });

  it("not reachable: says so and tries again", async () => {
    s.jobs.push(JOB()); s.readError = { code: "" };
    const r = mount("/post-job?finish=j1");
    await waitFor(() => expect(r.current.linkProblem).toBe("failed"));
    s.readError = null;
    act(() => r.current.retryJobLink());
    await waitFor(() => expect(r.current.step).toBe("checkout"));
    expect(r.current.linkProblem).toBeNull();
  });

  it("Review F4: an offer whose Helpr can't be read does not open as a post for everyone; it tries again", async () => {
    s.jobs.push(JOB({ direct_offer_status: "pending" }));
    const r = mount("/post-job?finish=j1");
    await waitFor(() => expect(r.current.linkProblem).toBe("failed"));
    s.targets = [{ job_id: "j1", offered_to_helper_id: "h1" }];
    act(() => r.current.retryJobLink());
    await waitFor(() => expect(r.current.step).toBe("checkout"));
    expect(r.current.linkProblem).toBeNull();
  });

  it("Review F5: a kept job that turns out paid at the press is let go, so the next post is not sent back to it", async () => {
    s.jobs.push(JOB());
    const r = mount("/post-job?finish=j1");
    await waitFor(() => expect(r.current.step).toBe("checkout"));
    safeStorage.setItem(POST_DRAFT_CHECKOUT_KEY, "j1");
    s.jobs[0].payment_status = "held";
    await pay(r);
    expect(s.pays).toEqual([]);
    expect(where).toMatch(/payment-success/);
    expect(safeStorage.getItem(POST_DRAFT_CHECKOUT_KEY)).toBeNull();
  });

  it("Review N9: coming back later and picking a category for another job leaves the kept one alone", async () => {
    s.jobs.push(JOB());
    safeStorage.setItem(POST_DRAFT_CHECKOUT_KEY, "j1");
    const r = mount("/post-job");
    await settle();
    act(() => { r.current.setCategory("cleaning"); r.current.startFresh(); });
    act(() => {
      r.current.setTitle("Clean the kitchen"); r.current.setDescription("The whole kitchen, floors too."); r.current.setStreetAddress("1 Oak St"); r.current.setCity("Lafayette");
      r.current.setAddrState("LA"); r.current.setZipCode("70501"); r.current.setDateNeeded("2099-03-05"); r.current.setStartTime("10:00"); r.current.setBudget("60"); r.current.setConfirmed(true);
    });
    await settle();
    await pay(r);
    expect(s.jobs.map((j) => j.title).sort()).toEqual(["Clean the kitchen", "Walk my dog"]);
    expect(s.jobs.find((j) => j.id === "j1")).toMatchObject({ status: "open", payment_status: "unpaid", stripe_session_id: "cs_1" });
    expect(safeStorage.getItem(POST_DRAFT_CHECKOUT_KEY)).not.toBe("j1");
  });

  it("Review F5: starting another job lets go of the kept one, so posting it never deletes the kept one", async () => {
    s.jobs.push(JOB());
    const r = mount("/post-job?finish=j1");
    await waitFor(() => expect(r.current.step).toBe("checkout"));
    safeStorage.setItem(POST_DRAFT_CHECKOUT_KEY, "j1");
    act(() => r.current.startFresh());
    expect(safeStorage.getItem(POST_DRAFT_CHECKOUT_KEY)).toBeNull();
    expect(s.jobs.map((j) => j.id)).toEqual(["j1"]);
  });

  it("already paid: opens the job, never a second payment", async () => {
    s.jobs.push(JOB({ payment_status: "held" }));
    mount("/post-job?finish=j1");
    await waitFor(() => expect(where).toBe("/posts?job=j1"));
    expect(s.pays).toEqual([]);
  });
});

describe("Review N11: a second finish link in a form that is still open", () => {
  const open = (url: string) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}>{children}<Where /></MemoryRouter></QueryClientProvider>
    );
    return renderHook(() => ({ f: usePostJobForm(), go: useNavigate() }), { wrapper }).result;
  };
  type Open = ReturnType<typeof open>;
  const follow = async (r: Open, url: string) => { act(() => { void r.current.go(url); }); await settle(150); };
  const press = async (r: Open) => { safeStorage.removeItem("helpr_last_job_submit"); await act(async () => { await r.current.f.handleSubmit(); }); await settle(); };
  const review = (r: Open) => waitFor(() => expect(r.current.f.step).toBe("checkout"));

  it("the same link again after tapping Post: Review opens and pays for that job, its old page closed first", async () => {
    s.jobs.push(JOB());
    const r = open("/post-job?finish=j1");
    await review(r);
    await follow(r, "/post-job");
    await follow(r, "/post-job?finish=j1");
    await review(r);
    await press(r);
    expect(s.jobs.map((j) => j.id)).toEqual(["j1"]);
    expect(s.asked).toEqual(["j1"]);
    expect(s.pays).toEqual(["j1"]);
  });

  it("the link of another job: that one is paid for, and the first stays as it was", async () => {
    s.jobs.push(JOB(), JOB({ id: "j2", title: "Mow my yard", stripe_session_id: "cs_2" }));
    const r = open("/post-job?finish=j1");
    await review(r);
    await follow(r, "/post-job?finish=j2");
    await waitFor(() => expect(r.current.f.title).toBe("Mow my yard"));
    await press(r);
    expect(s.jobs.map((j) => j.id)).toEqual(["j1", "j2"]);
    expect(s.asked).toEqual(["j2"]);
    expect(s.pays).toEqual(["j2"]);
    expect(s.jobs[0]).toMatchObject({ payment_status: "unpaid", stripe_session_id: "cs_1" });
  });

  it.each([["as it was", null], ["edited", "Walk my dog twice"]])("paid, but not recorded yet (%s): never paid for twice", async (_how, title) => {
    s.jobs.push(JOB());
    const r = open("/post-job?finish=j1");
    await review(r);
    await follow(r, "/post-job");
    await follow(r, "/post-job?finish=j1");
    await review(r);
    if (title) act(() => r.current.f.setTitle(title));
    s.stripe = "paid";
    await press(r);
    expect(s.pays).toEqual([]);
    expect(s.jobs.map((j) => j.id)).toEqual(["j1"]);
    expect(where).toBe("/payment-success?job_id=j1");
  });

  it.each([["as it was", null], ["edited", "Walk my dog twice"]])("the server can't be asked (%s): no second page, no copy, and it says so; the next press works", async (_how, title) => {
    s.jobs.push(JOB());
    const r = open("/post-job?finish=j1");
    await review(r);
    if (title) act(() => r.current.f.setTitle(title));
    s.stripe = "down";
    await press(r);
    expect(s.pays).toEqual([]);
    expect(s.jobs.map((j) => [j.id, j.title, j.stripe_session_id])).toEqual([["j1", "Walk my dog", "cs_1"]]);
    expect(r.current.f.saving).toBe(false);
    expect(vi.mocked(toast.error).mock.calls.slice(-1)[0]?.[0]).toBe("We couldn't check whether you already paid, so we didn't open a new payment page. Try again in a moment.");
    s.stripe = "";
    await press(r);
    expect(s.pays).toHaveLength(1);
    expect(s.jobs).toHaveLength(1);
  });

  // 2026-12-29: it said "couldn't check whether you already paid, try again in a moment", at every press, for good.
  // @mutate src/pages/post-job/useJobSubmit.ts |     if (left === "unknown" && prior?.kept && leftJob && (await jobIsGone(leftJob))) { |     if (false) {
  // @mutate src/pages/post-job/useJobSubmit.ts |   return data === null; |   return true;
  it.each([["as it was", null], ["edited", "Walk my dog twice"]])("the job was deleted while Review is open (%s): it says so and where to go, and the next press posts it as a new job", async (_how, title) => {
    s.jobs.push(JOB());
    const r = open("/post-job?finish=j1");
    await review(r);
    if (title) act(() => r.current.f.setTitle(title));
    s.jobs.length = 0;
    s.stripe = "gone";
    await press(r);
    expect(vi.mocked(toast.error).mock.calls.slice(-1)[0]?.[0]).toBe("This job isn't there anymore, so there's nothing to pay for. Look in Posts, or press the button again to post it as a new job.");
    expect([s.pays, s.jobs, r.current.f.saving]).toEqual([[], [], false]);
    s.stripe = "";
    await press(r);
    expect(s.jobs.map((j) => j.title)).toEqual([title ?? "Walk my dog"]);
    expect(s.pays).toEqual([s.jobs[0].id]);
  });
});
