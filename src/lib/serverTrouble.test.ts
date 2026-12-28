/**
 * BDQ-04: one signed-in phone sent about 14 requests a second for as long as the server failed (1,265 in 90 seconds on
 * 2026-12-27, no slower at the end than at the start). Now it backs off with a growing, random wait, shared by every
 * query, and recovers at the first real answer.
 *
 * @mutate src/lib/serverTrouble.ts |     if (Date.now() >= nextTryAt && trying <= Date.now()) return attempt(run); |     return attempt(run);
 * @mutate src/lib/serverTrouble.ts | const wait = Math.min(FIRST_WAIT_MS * 2 ** waits, LONGEST_WAIT_MS) * (0.5 + Math.random()); | const wait = FIRST_WAIT_MS;
 * @mutate src/lib/serverTrouble.ts |   if (Date.now() - lastGestureAt < (isRead ? READ_GESTURE_MS : STEP_GESTURE_MS)) return false; |
 * @mutate src/lib/serverTrouble.ts | const STEP_GESTURE_MS = 60_000; | const STEP_GESTURE_MS = 4_000;
 * @mutate src/lib/serverTrouble.ts |   if (isStep && res.ok) lastGestureAt = Date.now(); |
 * @mutate src/lib/serverTrouble.ts |     status: 503, |     status: 504,
 * @mutate src/lib/serverTrouble.ts |     if (isServerTrouble(res.status)) noteFailure(isTheTry); |     if (res.status >= 400) noteFailure(isTheTry);
 * @mutate src/integrations/supabase/client.ts | calmInTrouble(photoUploadFetch(noteReachableFetch(signOutAwareFetch))) | photoUploadFetch(noteReachableFetch(signOutAwareFetch))
 * @mutate src/lib/restInsert.ts |   if (serverInTrouble()) return 0; |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { askServerNow, calmInTrouble, onServerBack, resetServerTroubleForTests, serverInTrouble } from "./serverTrouble";
import { postRows } from "./restInsert";

const READ = "https://x.supabase.co/rest/v1/jobs?select=id";
const RPC = "https://x.supabase.co/rest/v1/rpc/feature_switches_for_me";
const POST = { method: "POST", body: "{}" };

describe("a phone while the server fails", () => {
  let status: number | "hang" | "refused";
  let sent: number[];
  let ask: typeof fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    resetServerTroubleForTests();
    status = 200;
    sent = [];
    ask = calmInTrouble((async () => {
      sent.push(Date.now());
      if (status === "refused") throw new TypeError("Failed to fetch");
      if (status === "hang") return new Promise<Response>(() => undefined);
      return new Response(status === 204 ? null : "{}", { status });
    }) as typeof fetch);
  });
  afterEach(() => { resetServerTroubleForTests(); vi.restoreAllMocks(); vi.useRealTimers(); });

  /** The measured storm: 14 background requests a second for `seconds`. */
  const storm = async (seconds: number) => {
    for (let i = 0; i < seconds * 14; i++) {
      void ask(i % 2 ? READ : RPC, i % 2 ? undefined : POST).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(1000 / 14);
    }
  };

  it.each([[503 as const], ["refused" as const]])("90 seconds of trouble (%s) sends a handful of requests, not 1,260", async (how) => {
    status = how;
    await storm(90);
    // Three to notice, then waits of 2, 4, 8, 16, 30 seconds.
    expect(sent.length).toBeGreaterThan(5);
    expect(sent.length).toBeLessThan(12);
    const last = sent.slice(-3);
    expect(last[2] - last[1]).toBeGreaterThan(last[1] - last[0]);
  });

  it("the wait is random, so many phones do not knock together", async () => {
    status = 503;
    vi.mocked(Math.random).mockReturnValue(0);
    await storm(4);
    const early = sent.length;
    resetServerTroubleForTests(); sent.length = 0;
    vi.mocked(Math.random).mockReturnValue(0.99);
    await storm(4);
    expect(early).toBeGreaterThan(sent.length);
  });

  it("recovers by itself at the next try, tells the screens once, and holds nothing back after", async () => {
    status = 503;
    await storm(20);
    const back = vi.fn();
    onServerBack(back);
    status = 200;
    // Nobody touches the screen and no query asks: the timer's own read finds the server.
    await vi.advanceTimersByTimeAsync(31_000);
    expect(back).toHaveBeenCalledTimes(1);
    expect(serverInTrouble()).toBe(false);
    sent.length = 0;
    await storm(2);
    expect(sent).toHaveLength(28);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("coming back to the app asks at once", async () => {
    status = 503;
    await storm(40);
    status = 200;
    sent.length = 0;
    askServerNow();
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toHaveLength(1);
    expect(serverInTrouble()).toBe(false);
  });

  it("a person's own tap is never held back", async () => {
    status = 503;
    await storm(10);
    sent.length = 0;
    await ask(RPC, POST);
    await ask(READ);
    expect(sent).toHaveLength(0);
    window.dispatchEvent(new Event("click"));
    await ask(RPC, POST);
    await ask(READ);
    expect(sent).toHaveLength(2);
  });

  const DELIVERED = "https://x.supabase.co/rest/v1/rpc/helpr_task_delivered";
  it("the last step of a tap goes too: 50 seconds of camera and location later, not 61", async () => {
    status = 503;
    await storm(10);
    window.dispatchEvent(new Event("click"));
    await vi.advanceTimersByTimeAsync(50_000);
    sent.length = 0;
    await ask(DELIVERED, POST);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(11_000);
    sent.length = 0;
    // The door may just be open for its one try; the second in a row is certainly held.
    await ask(DELIVERED, POST); await ask(DELIVERED, POST);
    expect(sent.length).toBeLessThan(2);
  });

  it.each([
    ["an upload", "https://x.supabase.co/storage/v1/object/photos/a.jpg", POST, true],
    ["an edge function", "https://x.supabase.co/functions/v1/check-photo", POST, true],
    ["a picture shown on the screen", "https://x.supabase.co/storage/v1/object/photos/a.jpg", undefined, false],
    ["a new sign-in token", "https://x.supabase.co/auth/v1/token?grant_type=refresh_token", POST, false],
  ])("after %s that worked, the next step is held or not", async (_what, url, init, counts) => {
    status = 503;
    await storm(20);
    await vi.advanceTimersByTimeAsync(61_000);
    status = 200;
    await ask(url, init);
    status = 503;
    sent.length = 0;
    await ask(DELIVERED, POST); await ask(DELIVERED, POST); await ask(DELIVERED, POST);
    expect(sent.length === 3).toBe(counts);
  });

  it("an upload that failed is no step", async () => {
    status = 503;
    await storm(20);
    await vi.advanceTimersByTimeAsync(61_000);
    status = 500;
    await ask("https://x.supabase.co/storage/v1/object/photos/a.jpg", POST);
    status = 503;
    sent.length = 0;
    await ask(DELIVERED, POST); await ask(DELIVERED, POST); await ask(DELIVERED, POST);
    expect(sent.length).toBeLessThan(3);
  });

  it("a short signal drop: the screen's reads load by themselves when the signal is back", async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const db = createClient("https://x.supabase.co", "key", { global: { fetch: ask }, auth: { persistSession: false, autoRefreshToken: false } });
    status = "refused";
    for (let i = 0; i < 3; i++) await ask(READ).catch(() => undefined);
    expect(serverInTrouble()).toBe(true);
    const reads = Promise.all(["jobs", "profiles", "messages"].map(async (t) => (await db.from(t).select("id")).error));
    await vi.advanceTimersByTimeAsync(100);
    status = 200;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await reads).toEqual([null, null, null]);
  });

  it("a write to a table, sign-in, uploads and edge functions always go", async () => {
    status = 503;
    await storm(10);
    sent.length = 0;
    await ask("https://x.supabase.co/rest/v1/messages", POST);
    await ask("https://x.supabase.co/auth/v1/token?grant_type=refresh_token", POST);
    await ask("https://x.supabase.co/storage/v1/object/photos/a.jpg", POST);
    await ask("https://x.supabase.co/functions/v1/create-payment", POST);
    expect(sent).toHaveLength(4);
  });

  it("a hanging try counts as failed after 10 seconds, so the door never stays shut", async () => {
    status = 503;
    await storm(3);
    status = "hang";
    await storm(20);
    const during = sent.length;
    status = 200;
    await storm(40);
    expect(during).toBeLessThan(10);
    expect(serverInTrouble()).toBe(false);
  });

  it("normal use is never slowed: refusals, one broken function and two blips in a row change nothing", async () => {
    for (const s of [400, 401, 404, 500, 503, 503, 200, 503, 503, 406]) { status = s; await ask(READ); }
    expect(serverInTrouble()).toBe(false);
    for (let i = 0; i < 20; i++) { status = 500; await ask(RPC, POST); }
    expect(sent).toHaveLength(30);
    expect(serverInTrouble()).toBe(false);
  });

  it("a screen that is left (an aborted read) says nothing about the server", async () => {
    const gone = calmInTrouble((async () => { throw new DOMException("left", "AbortError"); }) as typeof fetch);
    for (let i = 0; i < 6; i++) await gone(READ).catch(() => undefined);
    expect(serverInTrouble()).toBe(false);
  });

  it("error reports and visit counts wait too", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "k");
    const direct = vi.fn(async () => new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", direct);
    status = 503;
    for (let i = 0; i < 3; i++) await ask(READ);
    expect(await postRows("error_logs", ["message"], () => [{ message: "x" }], { waitForSession: false })).toBe(0);
    expect(direct).not.toHaveBeenCalled();
    resetServerTroubleForTests();
    expect(await postRows("error_logs", ["message"], () => [{ message: "x" }], { waitForSession: false })).toBe(201);
    vi.unstubAllGlobals(); vi.unstubAllEnvs();
  });

  it("the Supabase client's one fetch goes through it", () => {
    const client = readFileSync(resolve(__dirname, "../integrations/supabase/client.ts"), "utf8");
    expect(client).toContain("fetchImpl: calmInTrouble(photoUploadFetch(noteReachableFetch(signOutAwareFetch))),");
  });
});
