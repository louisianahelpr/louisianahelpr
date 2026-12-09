import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { blankComments } from "@/test/helpers/blankNonCode";

import {
  CHUNK_RELOAD_EPISODE_MS,
  CHUNK_RELOAD_MAX_ATTEMPTS,
  CHUNK_RELOAD_SCHEDULE_MS,
  cancelPendingChunkRetry,
  __resetChunkReloadForTests,
  decideChunkReload,
  isRecoveryReloadInFlight,
  markChunkLoadSucceeded,
  PURGE_STEP_TIMEOUT_MS,
  hardReloadBypassCache,
  isPageLeaving,
  LEAVING_CLEAR_MS,
  recoverFromChunkError,
  trackFailedAssetLoads,
  trackPageLeaving,
} from "./chunkReload";
import { resetConnectivityForTests, setConnectivity } from "./connectivity";

/**
 * The reload itself is `window.location.replace(...)` at the end of
 * hardReloadBypassCache (after its awaited SW/cache purges), so that is what
 * these tests count. sessionStorage is real jsdom storage, which survives a
 * "reload" here exactly as it does across a real one.
 */
let replace: ReturnType<typeof vi.fn>;
const originalLocation = window.location;

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/**
 * The network as these tests set it: the browser's hint AND the confirmed state agree (FTU-1125: recovery gives up
 * only on a CONFIRMED offline; the backend probe below answers what the hint says). The hint alone is tested in
 * src/test/fixQueue1203/q4-29.test.ts.
 */
const setOnline = (online: boolean) => {
  Object.defineProperty(window.navigator, "onLine", { value: online, configurable: true });
  setConnectivity(online);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-12T12:00:00Z"));
  sessionStorage.clear();
  __resetChunkReloadForTests();
  resetConnectivityForTests(async () => navigator.onLine);
  setOnline(true);
  replace = vi.fn();
  Object.defineProperty(window, "location", {
    value: { href: "https://www.louisianahelpr.com/browse", replace },
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  __resetChunkReloadForTests();
  vi.useRealTimers();
  Object.defineProperty(window, "location", { value: originalLocation, configurable: true, writable: true });
  setOnline(true);
});

/** Total of the schedule: how long a steadily failing page keeps trying. */
const WHOLE_SCHEDULE_MS = CHUNK_RELOAD_SCHEDULE_MS.reduce((a, b) => a + b, 0);

describe("recoverFromChunkError", () => {
  it("(a) Q199: reloads that land on the stale build keep going on the schedule, quietly, up to the cap", async () => {
    expect(recoverFromChunkError()).toBe(true);
    await flush();
    expect(replace).toHaveBeenCalledTimes(1);

    for (let attempt = 1; attempt < CHUNK_RELOAD_MAX_ATTEMPTS; attempt++) {
      // The reload landed on the OLD build again: the chunk fails 1s later.
      vi.advanceTimersByTime(1_000);
      // Still recovering, so the caller shows its quiet state, not the error card.
      expect(recoverFromChunkError()).toBe(true);
      expect(isRecoveryReloadInFlight()).toBe(true);
      await flush();
      expect(replace).toHaveBeenCalledTimes(attempt);
      // Just before this attempt's delay elapses: nothing yet.
      vi.advanceTimersByTime(CHUNK_RELOAD_SCHEDULE_MS[attempt] - 1_000 - 1);
      await flush();
      expect(replace).toHaveBeenCalledTimes(attempt);
      vi.advanceTimersByTime(1);
      await flush();
      expect(replace).toHaveBeenCalledTimes(attempt + 1);
      __resetChunkReloadForTests(); // the reload replaced the page's module state
    }

    // Spent: the honest card now, and nothing further however long we wait.
    vi.advanceTimersByTime(1_000);
    expect(recoverFromChunkError()).toBe(false);
    await vi.advanceTimersByTimeAsync(10 * WHOLE_SCHEDULE_MS);
    expect(replace).toHaveBeenCalledTimes(CHUNK_RELOAD_MAX_ATTEMPTS);
  });

  it("(a) the schedule rides out about a minute of deploy, and no more than two minutes", () => {
    expect(CHUNK_RELOAD_SCHEDULE_MS).toHaveLength(CHUNK_RELOAD_MAX_ATTEMPTS);
    expect(CHUNK_RELOAD_SCHEDULE_MS[0]).toBe(0);
    expect(WHOLE_SCHEDULE_MS).toBeGreaterThanOrEqual(45_000);
    expect(WHOLE_SCHEDULE_MS).toBeLessThanOrEqual(120_000);
    expect(WHOLE_SCHEDULE_MS).toBeLessThan(CHUNK_RELOAD_EPISODE_MS);
  });

  it("(b) N consecutive failures never exceed the cap", async () => {
    for (let i = 0; i < 80; i++) {
      recoverFromChunkError();
      await vi.advanceTimersByTimeAsync(5_000);
      if (i % 3 === 0) __resetChunkReloadForTests();
    }
    // 80 failures x 5s = 400s, longer than an episode: steady failure must
    // keep the episode alive rather than earn a fresh round of reloads.
    await vi.advanceTimersByTimeAsync(WHOLE_SCHEDULE_MS * 2);
    expect(replace).toHaveBeenCalledTimes(CHUNK_RELOAD_MAX_ATTEMPTS);
    expect(recoverFromChunkError()).toBe(false);
  });

  it("(b) the cap is four reloads, counted independently of the constant", async () => {
    for (let i = 0; i < 20; i++) {
      recoverFromChunkError();
      await vi.advanceTimersByTimeAsync(60_000);
      __resetChunkReloadForTests();
    }
    expect(replace).toHaveBeenCalledTimes(4);
  });

  // @mutate src/lib/chunkReload.ts |   if (pendingRetry) clearTimeout(pendingRetry);\n  pendingOnlineRetry?.();\n  pendingRetry = null;\n  pendingOnlineRetry = null;\n  setRecoveryReloadInFlight(false);\n  return true; |   return true;
  it("Q982 (2): leaving the page drops a scheduled retry: no reload of the page moved to, no attempt spent", async () => {
    recoverFromChunkError(); // attempt 1: reloads now
    await flush();
    expect(replace).toHaveBeenCalledTimes(1);
    __resetChunkReloadForTests(); // the reload replaced the page's module state
    vi.advanceTimersByTime(1_000);
    expect(recoverFromChunkError()).toBe(true); // attempt 2: scheduled, quiet state
    expect(isRecoveryReloadInFlight()).toBe(true);
    expect(cancelPendingChunkRetry()).toBe(true); // the visitor navigated away
    expect(isRecoveryReloadInFlight()).toBe(false);
    await vi.advanceTimersByTimeAsync(WHOLE_SCHEDULE_MS * 2);
    expect(replace).toHaveBeenCalledTimes(1);
    // The dropped retry spent nothing: a later failure still gets attempt 2.
    expect(sessionStorage.getItem("helpr_chunk_reload_count")).toBe("1");
    expect(cancelPendingChunkRetry()).toBe(false);
  });

  it("Q982 (2): a retry waiting for the network is dropped too", async () => {
    recoverFromChunkError();
    await flush();
    __resetChunkReloadForTests();
    vi.advanceTimersByTime(1_000);
    recoverFromChunkError(); // scheduled
    setOnline(false);
    await vi.advanceTimersByTimeAsync(CHUNK_RELOAD_SCHEDULE_MS[1] + 1); // fires offline: waits for `online`
    expect(cancelPendingChunkRetry()).toBe(true);
    setOnline(true);
    window.dispatchEvent(new Event("online"));
    await flush();
    await vi.advanceTimersByTimeAsync(PURGE_STEP_TIMEOUT_MS * 4);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("(b) repeated calls while a retry is pending schedule only one timer", async () => {
    recoverFromChunkError();
    await flush();
    for (let i = 0; i < 20; i++) expect(recoverFromChunkError()).toBe(true);
    await vi.advanceTimersByTimeAsync(CHUNK_RELOAD_SCHEDULE_MS[1] + 1);
    expect(replace).toHaveBeenCalledTimes(2);
  });

  it("(c) offline never reloads; a retry pending when the network drops waits for it to return", async () => {
    setOnline(false);
    expect(recoverFromChunkError()).toBe(false);
    await vi.advanceTimersByTimeAsync(CHUNK_RELOAD_EPISODE_MS);
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("helpr_chunk_reload_count")).toBeNull();

    // Online for attempt 1, then offline before the scheduled retry fires.
    setOnline(true);
    expect(recoverFromChunkError()).toBe(true);
    await flush();
    vi.advanceTimersByTime(1_000);
    expect(recoverFromChunkError()).toBe(true);
    setOnline(false);
    await vi.advanceTimersByTimeAsync(WHOLE_SCHEDULE_MS);
    expect(replace).toHaveBeenCalledTimes(1);

    setOnline(true);
    window.dispatchEvent(new Event("online"));
    await flush();
    expect(replace).toHaveBeenCalledTimes(2);
  });

  it("(d) a successful load resets the counter", async () => {
    sessionStorage.setItem("helpr_chunk_reload_at", String(Date.now()));
    sessionStorage.setItem("helpr_chunk_reload_count", String(CHUNK_RELOAD_MAX_ATTEMPTS));
    expect(recoverFromChunkError()).toBe(false);

    // A success right after an attempt must NOT reset (that would loop).
    markChunkLoadSucceeded();
    expect(sessionStorage.getItem("helpr_chunk_reload_count")).toBe(String(CHUNK_RELOAD_MAX_ATTEMPTS));

    // Once the app has run stably, a successful chunk load clears it.
    vi.advanceTimersByTime(CHUNK_RELOAD_EPISODE_MS);
    markChunkLoadSucceeded();
    expect(sessionStorage.getItem("helpr_chunk_reload_count")).toBeNull();
    expect(sessionStorage.getItem("helpr_chunk_reload_at")).toBeNull();

    // The next deploy gets a fresh immediate attempt.
    expect(recoverFromChunkError()).toBe(true);
    await flush();
    expect(replace).toHaveBeenCalledTimes(1);
  });

  // Audit 1110 F359n: the reloaded page's address loses `_v` once a chunk loads, so a shared link is clean.
  // @mutate src/lib/chunkReload.ts |   stripRecoveryCacheBuster();\n  try {\n    const rawLast |   try {\n    const rawLast
  // @mutate src/lib/chunkReload.ts |     url.searchParams.delete("_v");\n    history.replaceState |     history.replaceState
  // @mutate src/lib/chunkReload.ts |     if (!url.searchParams.has("_v")) return;\n    const probe |     const probe
  it("(e) a successful load removes the recovery `_v` from the address, keeping the other params and the hash", () => {
    window.location.href = "https://www.louisianahelpr.com/declutter/item/de8ae5ef?_v=1794341313312&from=share#photos";
    const replaceState = vi.spyOn(window.history, "replaceState");
    markChunkLoadSucceeded();
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState.mock.calls[0][2]).toBe("/declutter/item/de8ae5ef?from=share#photos");
    // Without `_v` the address is left alone.
    window.location.href = "https://www.louisianahelpr.com/declutter/item/de8ae5ef?from=share";
    markChunkLoadSucceeded();
    expect(replaceState).toHaveBeenCalledTimes(1);
    replaceState.mockRestore();
  });

  it("(f) with storage blocked, `_v` stays: it is the only marker against a reload loop", () => {
    window.location.href = "https://www.louisianahelpr.com/browse?_v=1794341313312";
    const replaceState = vi.spyOn(window.history, "replaceState");
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    markChunkLoadSucceeded();
    expect(replaceState).not.toHaveBeenCalled();
    set.mockRestore();
    replaceState.mockRestore();
  });

  it("without usable sessionStorage, reloads once and never again from the reloaded page", async () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      expect(recoverFromChunkError()).toBe(true);
      await flush();
      expect(replace).toHaveBeenCalledTimes(1);
      // Simulate landing on the reloaded URL (module state would be fresh too).
      window.location.href = String(replace.mock.calls[0][0]);
      __resetChunkReloadForTests();
      vi.advanceTimersByTime(2_000);
      for (let i = 0; i < 10; i++) expect(recoverFromChunkError()).toBe(false);
      await vi.advanceTimersByTimeAsync(WHOLE_SCHEDULE_MS * 3);
      expect(replace).toHaveBeenCalledTimes(1);
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });

  it("honours a guard armed the old way (timestamp only) as one spent attempt: the next waits its turn", async () => {
    sessionStorage.setItem("helpr_chunk_reload_at", String(Date.now()));
    expect(recoverFromChunkError()).toBe(true);
    await flush();
    expect(replace).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(CHUNK_RELOAD_SCHEDULE_MS[1]);
    expect(replace).toHaveBeenCalledTimes(1);
  });
});

describe("decideChunkReload (the one decision both layers make)", () => {
  const T = Date.parse("2026-09-12T12:00:00Z");
  it("reloads now on a first failure, waits its turn after, gives up at the cap", () => {
    expect(decideChunkReload({ count: 0, last: 0 }, T, false)).toEqual({ reload: true, delayMs: 0 });
    expect(decideChunkReload({ count: 1, last: T - 1_000 }, T, false)).toEqual({ reload: true, delayMs: 4_000 });
    expect(decideChunkReload({ count: 2, last: T - 1_000 }, T, false)).toEqual({ reload: true, delayMs: 14_000 });
    expect(decideChunkReload({ count: 3, last: T - 50_000 }, T, false)).toEqual({ reload: true, delayMs: 0 });
    expect(decideChunkReload({ count: 4, last: T - 1_000 }, T, false)).toEqual({ reload: false });
  });
  it("never reloads offline", () => {
    expect(decideChunkReload({ count: 0, last: 0 }, T, true)).toEqual({ reload: false });
  });
  it("a spent episode older than the window starts over", () => {
    expect(decideChunkReload({ count: 4, last: T - CHUNK_RELOAD_EPISODE_MS - 1 }, T, false)).toEqual({ reload: true, delayMs: 0 });
    expect(decideChunkReload({ count: 4, last: T - CHUNK_RELOAD_EPISODE_MS }, T, false)).toEqual({ reload: false });
  });
});

/**
 * index.html's boot watchdog runs before the bundle exists, so it carries its
 * own ES5 copy of decideChunkReload between BEGIN/END markers. Q199 was the two
 * layers disagreeing (the watchdog gave up 10s after ANY reload). This runs
 * the watchdog's copy, read from the real index.html, over a grid of states
 * and requires the same answer as the TypeScript one.
 */
describe("index.html boot watchdog agrees with decideChunkReload", () => {
  const html = readFileSync(path.resolve(__dirname, "../../index.html"), "utf8");
  const m = /\/\/ BEGIN decideChunkReload[^\n]*\n([\s\S]*?)\/\/ END decideChunkReload/.exec(html);
  it("finds the watchdog's decide()", () => {
    expect(m, "index.html: BEGIN/END decideChunkReload markers").not.toBeNull();
  });
  it("gives the same decision for every state in the grid", () => {
    const decide = new Function(`${m![1]}; return decide;`)() as (c: number, l: number, n: number, o: boolean) => number;
    const T = Date.parse("2026-09-12T12:00:00Z");
    let checked = 0;
    for (const count of [0, 1, 2, 3, 4, 5, 9]) {
      for (const ago of [0, 500, 4_999, 5_000, 14_999, 15_001, 39_999, 40_001, 120_000, CHUNK_RELOAD_EPISODE_MS, CHUNK_RELOAD_EPISODE_MS + 1]) {
        for (const offline of [false, true]) {
          const last = count === 0 && ago > 0 ? 0 : T - ago;
          const ts = decideChunkReload({ count, last }, T, offline);
          const es5 = decide(count, last, T, offline);
          expect(es5, `count=${count} ago=${ago} offline=${offline}`).toBe(ts.reload ? ts.delayMs : -1);
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(150);
  });
});

describe("hardReloadBypassCache follow-ups", () => {
  it("a hung cache delete does not strand the page: the reload still happens after the step timeout", async () => {
    const hung = new Promise<boolean>(() => {});
    Object.defineProperty(window, "caches", {
      value: { keys: async () => ["precache"], delete: () => hung },
      configurable: true,
    });
    void hardReloadBypassCache();
    await flush();
    expect(replace).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PURGE_STEP_TIMEOUT_MS + 10);
    await flush();
    expect(replace).toHaveBeenCalledTimes(1);
    // @ts-expect-error test cleanup
    delete window.caches;
  });

  it("WebKit replay: a failed /assets chunk is refetched with cache 'reload' BEFORE the reload", async () => {
    // WebKit keeps a failed module load in its memory cache and replays it into
    // the next document without asking the server (measured behind a real 404
    // proxy, e2e/journeys/stale-deploy.spec.ts "warm, guard armed").
    Object.defineProperty(window, "location", {
      value: { href: "https://www.louisianahelpr.com/terms", origin: "https://www.louisianahelpr.com", replace },
      configurable: true,
      writable: true,
    });
    const order: string[] = [];
    const fetchSpy = vi.fn(async (u: string, init?: RequestInit) => {
      order.push(`fetch ${u} ${init?.cache}`);
      return new Response("");
    });
    vi.stubGlobal("fetch", fetchSpy);
    replace.mockImplementation(() => order.push("replace"));
    trackFailedAssetLoads();
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = "https://www.louisianahelpr.com/assets/Legal-abc123.js";
    document.head.appendChild(link);
    link.dispatchEvent(new Event("error"));
    const css = document.createElement("link");
    css.href = "https://www.louisianahelpr.com/assets/index-abc.css";
    document.head.appendChild(css);
    css.dispatchEvent(new Event("error"));
    await hardReloadBypassCache();
    expect(order).toEqual(["fetch /assets/Legal-abc123.js reload", "replace"]);
    link.remove();
    css.remove();
    vi.unstubAllGlobals();
  });

  it("going offline between the attempt and the reload refunds the attempt", async () => {
    sessionStorage.setItem("helpr_chunk_reload_count", "1");
    setOnline(false);
    await hardReloadBypassCache();
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("helpr_chunk_reload_count")).toBe("0");
  });
});

/**
 * Journeys J8 on WebKit (run 41685221879, 2026-11-03): WebKit cancels the old
 * document's in-flight dynamic imports when a hard navigation starts, with the
 * stale-chunk message. Recovery reloaded the page being LEFT (/login?_v=...)
 * and ate the navigation to /home. While the page is being left, recovery is a
 * no-op; once it is plainly still alive, recovery works as before.
 */
describe("a hard navigation away does not trigger the recovery reload", () => {
  const count = () => sessionStorage.getItem("helpr_chunk_reload_count");

  it("a chunk error while leaving (beforeunload) does not reload and spends no attempt", async () => {
    trackPageLeaving();
    window.dispatchEvent(new Event("beforeunload"));
    expect(isPageLeaving()).toBe(true);
    expect(recoverFromChunkError()).toBe(false);
    await flush();
    await vi.advanceTimersByTimeAsync(PURGE_STEP_TIMEOUT_MS * 4);
    expect(replace).not.toHaveBeenCalled();
    expect(count()).toBeNull();
    expect(isRecoveryReloadInFlight()).toBe(false);
  });

  it("pagehide counts as leaving too", async () => {
    trackPageLeaving();
    window.dispatchEvent(new Event("pagehide"));
    expect(recoverFromChunkError()).toBe(false);
    await flush();
    expect(replace).not.toHaveBeenCalled();
  });

  it("the same error once the page is plainly still alive (LEAVING_CLEAR_MS later) recovers", async () => {
    trackPageLeaving();
    window.dispatchEvent(new Event("beforeunload"));
    expect(recoverFromChunkError()).toBe(false);
    await vi.advanceTimersByTimeAsync(LEAVING_CLEAR_MS + 1);
    expect(isPageLeaving()).toBe(false);
    expect(recoverFromChunkError()).toBe(true);
    await flush();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(count()).toBe("1");
  });

  it("pageshow (bfcache restore, cancelled unload) clears it at once", async () => {
    trackPageLeaving();
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pageshow"));
    expect(isPageLeaving()).toBe(false);
    expect(recoverFromChunkError()).toBe(true);
    await flush();
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("leaving that starts during the purge does not reload, and gives the attempt back", async () => {
    trackPageLeaving();
    const hung = new Promise<boolean>(() => {});
    Object.defineProperty(window, "caches", {
      value: { keys: async () => ["precache"], delete: () => hung },
      configurable: true,
    });
    expect(recoverFromChunkError()).toBe(true);
    expect(count()).toBe("1");
    await flush();
    window.dispatchEvent(new Event("beforeunload"));
    await vi.advanceTimersByTimeAsync(PURGE_STEP_TIMEOUT_MS + 10);
    await flush();
    expect(replace).not.toHaveBeenCalled();
    expect(count()).toBe("0");
    expect(isRecoveryReloadInFlight()).toBe(false);
    // @ts-expect-error test cleanup
    delete window.caches;
  });

  it("main.tsx installs the leaving listeners at boot", () => {
    const main = blankComments(readFileSync(path.resolve(__dirname, "../main.tsx"), "utf8"));
    expect(main).toMatch(/^trackPageLeaving\(\);$/m);
  });

  it("a scheduled retry that fires while leaving spends nothing, and fires once the page is still alive", async () => {
    trackPageLeaving();
    sessionStorage.setItem("helpr_chunk_reload_at", String(Date.now()));
    sessionStorage.setItem("helpr_chunk_reload_count", "1");
    expect(recoverFromChunkError()).toBe(true);
    await vi.advanceTimersByTimeAsync(CHUNK_RELOAD_SCHEDULE_MS[1] - 100);
    window.dispatchEvent(new Event("beforeunload"));
    await vi.advanceTimersByTimeAsync(200);
    await flush();
    expect(replace).not.toHaveBeenCalled();
    expect(count()).toBe("1");
    await vi.advanceTimersByTimeAsync(LEAVING_CLEAR_MS + 10);
    await flush();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(count()).toBe("2");
  });
});

// Shown able to fail:
// The WebKit replay refetch. Without it iOS Try again replays the cached 404 forever.
// @mutate src/lib/chunkReload.ts | if (failedAssetUrls.size > 0 && typeof fetch === "function") { | if (false) {
// The cap itself. Without it a tab whose chunk keeps 404ing reloads forever.
// @mutate src/lib/chunkReload.ts | if (count >= CHUNK_RELOAD_MAX_ATTEMPTS) return { reload: false }; | if (count >= 99) return { reload: false };
// The cap's VALUE, checked independently of the constant the tests import —
// test (b) asserts `toHaveBeenCalledTimes(CHUNK_RELOAD_MAX_ATTEMPTS)`, so the
// constant is both input and oracle there; this one is not.
// @mutate src/lib/chunkReload.ts | export const CHUNK_RELOAD_MAX_ATTEMPTS = 4; | export const CHUNK_RELOAD_MAX_ATTEMPTS = 5;
// The offline guard. A chunk that failed because the device is offline is not
// stale, and hardReloadBypassCache deletes the precache that serves offline.html.
// @mutate src/lib/chunkReload.ts | if (offline) return { reload: false }; | if (false) return { reload: false };
// Fail-closed with no usable sessionStorage: without the counter there is no
// cap across reloads, so the `_v` cache-buster is the only thing left.
// @mutate src/lib/chunkReload.ts | if (state.count > 0 \|\| landedFromRecentRecoveryReload()) return declined( | if (state.count > 0) return declined(
// Q199: while a retry waits, the caller must get true (quiet state), not the error card.
// @mutate src/lib/chunkReload.ts | pendingRetry = setTimeout(fire, decision.delayMs);\n  }\n  return true; | pendingRetry = setTimeout(fire, decision.delayMs);\n  }\n  return false;
// Q199: the watchdog's own copy of the decision (the 10s give-up was the bug).
// @mutate index.html | var wait = count === 0 ? 0 : SCHEDULE[count] - (now - last); | var wait = count === 0 ? 0 : -1; return -1;
// The leaving gate (J8, WebKit run 41685221879): without it a hard navigation's
// cancelled imports reload the page being left and eat the navigation.
// @mutate src/lib/chunkReload.ts | if (pageLeaving) return declined("page_leaving", { count: 0, last: 0 }, Date.now());\n  const now = Date.now(); | const now = Date.now();
// The same gate re-checked after the purge (leaving began mid-recovery).
// @mutate src/lib/chunkReload.ts |   if (pageLeaving) {\n    refundAttempt(); |   if (false) {\n    refundAttempt();
// A scheduled retry firing while leaving waits instead of spending an attempt.
// @mutate src/lib/chunkReload.ts | if (pageLeaving) {\n        pendingRetry = setTimeout(fire, LEAVING_CLEAR_MS); | if (false) {\n        pendingRetry = setTimeout(fire, LEAVING_CLEAR_MS);
// pageshow clears the flag (bfcache restore / cancelled unload).
// @mutate src/lib/chunkReload.ts | window.addEventListener("pageshow", clearPageLeaving); | void clearPageLeaving;
// The flag clears on its own when the page is still alive.
// @mutate src/lib/chunkReload.ts | pageLeavingTimer = setTimeout(clearPageLeaving, LEAVING_CLEAR_MS); | pageLeavingTimer = null;
// Without the boot call no listener exists, and the gate never closes in the app.
// @mutate src/main.tsx | trackPageLeaving();\nwindow.addEventListener | window.addEventListener
