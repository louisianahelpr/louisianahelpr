/**
 * B46 (11-03, Q1158): one get_my_activity_cores answer serves BOTH cores (Posted and Working) when they ask moments
 * apart, not only while the read is in flight. Measured (cwv-lab, signed in, 375, cold /jobs?tab=posted): the first
 * read answered at 7.48 s and the other core asked 0.2 s later, so the whole payload was fetched twice.
 *
 * What must still hold: a part that already took an answer and asks again is REFETCHING (after an action) and reads
 * afresh; another member never gets the answer; it is shared only for ACTIVITY_CORES_SHARE_MS; a failed read (null)
 * is never handed on.
 */
// @mutate src/lib/activityCores.ts |   if (inFlight?.userId === userId && !(part && inFlight.served.has(part))) { |   if (inFlight?.userId === userId) {
// @mutate src/lib/activityCores.ts |     const fresh = inFlight.doneAt === null \|\| Date.now() - inFlight.doneAt <= ACTIVITY_CORES_SHARE_MS; |     const fresh = inFlight.doneAt === null;
// @mutate src/lib/activityCores.ts |     const fresh = inFlight.doneAt === null \|\| Date.now() - inFlight.doneAt <= ACTIVITY_CORES_SHARE_MS; |     const fresh = true;
// @mutate src/lib/activityCores.ts |   if (!payload) inFlight = null; |   if (!payload) return;
// @mutate src/hooks/useActivityData.ts |   const cores = await fetchActivityCores(userId, "applied"); |   const cores = await fetchActivityCores(userId, "posted");
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

// @mutate src/lib/activityCores.ts |   if (part === "applied") return appliedAlone(userId); |
// @mutate src/lib/activityCores.ts |       get posted() { return ask("posted"); }, |       posted: ask("posted"),
// @mutate src/lib/activityCores.ts |     if (oneAnswer \|\| whole \|\| (asked[other] && !good.has(other) && !alone.has(other))) return (whole ??= readCores()); |     return (whole ??= readCores());
// @mutate src/lib/activityCores.ts |         both = !sent; |
import { ACTIVITY_CORES_SHARE_MS, fetchActivityCores, fetchLeanPostedCores, forgetActivityCoresRead } from "./activityCores";

const PAYLOAD = {
  posted_jobs: [], poster_applications: [], offer_targets: [], my_applications: [],
  application_jobs: [], direct_offers: [], violations: [], reviews: [],
};
const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

beforeEach(() => {
  forgetActivityCoresRead();
  rpc.mockReset();
  rpc.mockImplementation(async () => ({ data: PAYLOAD, error: null }));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("one cores answer serves both cores (B46, Q1158)", () => {
  it("the other core asking just after the answer landed reuses it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await fetchActivityCores(A, "posted");
    vi.setSystemTime(Date.now() + 200);
    expect(await fetchActivityCores(A, "applied")).toEqual(PAYLOAD);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("a part asking again is a refetch and reads afresh", async () => {
    await fetchActivityCores(A, "posted");
    await fetchActivityCores(A, "posted");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("past the share window the other core reads afresh", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await fetchActivityCores(A, "posted");
    vi.setSystemTime(Date.now() + ACTIVITY_CORES_SHARE_MS + 1);
    await fetchActivityCores(A, "applied");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("another member never gets the answer", async () => {
    await fetchActivityCores(A, "posted");
    await fetchActivityCores(B, "applied");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("a failed read is never handed on", async () => {
    rpc.mockImplementationOnce(async () => ({ data: null, error: { code: "PGRST202", message: "x" } }));
    expect(await fetchActivityCores(A, "posted")).toBeNull();
    expect(await fetchActivityCores(A, "applied")).toEqual(PAYLOAD);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("both cores are still joined while the read is in flight", async () => {
    const [p, a] = await Promise.all([fetchActivityCores(A, "posted"), fetchActivityCores(A, "applied")]);
    expect(p).toBe(a);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  /** What each request asked for: undefined is the whole read, every job ever posted. */
  const asked = () => rpc.mock.calls.map((c) => (c[1] as { p_parts?: string[] }).p_parts);

  // SPQ-15 (2026-12-28): the REQUESTS Home sends, not only which function it calls. 816 posted jobs came down beside the
  // lean read on every page load, because the applied core sent the whole read.
  it("Home's two reads never ask for every job ever posted", async () => {
    rpc.mockImplementation(async (_: string, a: { p_parts?: string[] }) => ({ data: { ...PAYLOAD, posted_lean: a.p_parts?.[0] === "posted_lean" }, error: null }));
    await Promise.all([fetchLeanPostedCores(A), fetchActivityCores(A, "applied")]);
    expect(asked()).toEqual([["posted_lean"], ["applied"]]);
  });

  it("Activity, where both cores ask together, still sends one request, whichever asks first", async () => {
    const [a, p] = await Promise.all([fetchActivityCores(A, "applied"), fetchActivityCores(A, "posted")]);
    expect(a).toEqual(PAYLOAD);
    expect(p).toBe(a);
    expect(asked()).toEqual([undefined]);
  });

  it("the posted core asking a moment after the applied one reads its own part only", async () => {
    await fetchActivityCores(A, "applied");
    expect(await fetchActivityCores(A, "posted")).toEqual(PAYLOAD);
    expect(asked()).toEqual([["applied"], ["posted"]]);
  });

  // 2026-12-29: with the entry's reads (src/boot/activityCoresPrefetch.ts) SPQ-15 was still there. /home's posted part is
  // empty on purpose, and asking for the applied part took both, so the whole list came down on every fast link.
  const boot = (posted: Promise<unknown>, applied: Promise<unknown>) => {
    (window as unknown as Record<string, unknown>).__lhActivityCoresPrefetch = { at: Date.now(), userId: A, posted, applied };
  };
  it("Home with the entry's reads sends nothing more for the applied part", async () => {
    boot(Promise.resolve(null), Promise.resolve(PAYLOAD));
    expect(await fetchActivityCores(A, "applied")).toEqual(PAYLOAD);
    await new Promise((r) => setTimeout(r, 0));
    expect(asked()).toEqual([]);
    // The posted part asked later is its own part, never the applied rows again.
    expect(await fetchActivityCores(A, "posted")).toEqual(PAYLOAD);
    expect(asked()).toEqual([["posted"]]);
  });

  it("a Posted link's whole list starts only when it is asked for, however long after the first cards", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const started = vi.fn();
    const lazy = { then: (ok: (v: unknown) => unknown) => { started(); return Promise.resolve(PAYLOAD).then(ok); }, catch: () => { started(); return Promise.resolve(PAYLOAD); } };
    boot(lazy as unknown as Promise<unknown>, Promise.resolve(PAYLOAD));
    await fetchActivityCores(A, "applied");
    await Promise.resolve();
    expect(started).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + ACTIVITY_CORES_SHARE_MS + 1);
    expect(await fetchActivityCores(A, "posted")).toEqual(PAYLOAD);
    expect(started).toHaveBeenCalled();
    expect(asked()).toEqual([]);
  });

  it("when neither of the entry's reads worked, both parts asked together are one whole read", async () => {
    boot(Promise.resolve(null), Promise.resolve(null));
    await Promise.all([fetchActivityCores(A, "applied"), fetchActivityCores(A, "posted")]);
    expect(asked()).toEqual([undefined]);
  });

  it("an applied read that fails is handed to no one", async () => {
    rpc.mockImplementationOnce(async () => ({ data: null, error: { code: "PGRST202", message: "x" } }));
    expect(await fetchActivityCores(A, "applied")).toBeNull();
    expect(await fetchActivityCores(A, "posted")).toEqual(PAYLOAD);
    expect(asked()).toEqual([["applied"], undefined]);
  });

  it("the two fetchers name their own part", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../hooks/useActivityData.ts"), "utf8"));
    const posted = src.slice(src.indexOf("export async function fetchPostedActivity("));
    const applied = src.slice(src.indexOf("export async function fetchAppliedActivity("));
    expect(posted.length).toBeGreaterThan(1000);
    expect(posted.slice(0, 1500)).toMatch(/fetchActivityCores\(userId, "posted"\)/);
    expect(applied.slice(0, 1500)).toMatch(/fetchActivityCores\(userId, "applied"\)/);
  });
});
