/**
 * Fix queue 12-03, packet Q4-29.
 *
 * FTU-1125 (first-time user audit 12-03): stale-chunk recovery gave up on the browser's raw navigator.onLine === false,
 * which connectivity.ts says is only a hint (owner saw it read false while online, 10-31). error_logs held 8
 * RouteErrorBoundary rows with chunkRecovery {reason: "offline", onLine: false} on /gift-guides/* and /holidays. Now
 * recovery gives up only on a CONFIRMED offline; a hint alone is settled with the backend probe first, and the
 * ErrorBoundary and SectionBoundary cards retry by themselves when a confirmed offline comes back online.
 *
 * FTU-1426: the delete-own-account fallback refusal said "funds held in escrow"; it now says "money held for a job".
 *
 * @mutate src/lib/chunkReload.ts | if (isConfirmedOffline()) return declined("offline" | if (isOffline()) return declined("offline"
 * @mutate src/components/SectionBoundary.tsx | if (showing && !this.stopReconnect) this.stopReconnect = onReconnect(this.retryOnReconnect); | if (showing && !this.stopReconnect) this.stopReconnect = () => {};
 * @mutate src/components/ErrorBoundary.tsx | if (showing && !this.stopReconnect) this.stopReconnect = onReconnect(this.handleReset); | if (showing && !this.stopReconnect) this.stopReconnect = () => {};
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import ErrorBoundary from "@/components/ErrorBoundary";
import SectionBoundary from "@/components/SectionBoundary";
import {
  __resetChunkReloadForTests,
  getChunkRecoveryDecline,
  hardReloadBypassCache,
  recoverFromChunkError,
} from "@/lib/chunkReload";
import { resetConnectivityForTests, setConnectivity } from "@/lib/connectivity";

const originalLocation = window.location;
let replace: ReturnType<typeof vi.fn>;
/** What the backend probe answers: the network as it really is, apart from the browser's hint. */
let backendAnswers = true;

const setHint = (online: boolean) => Object.defineProperty(window.navigator, "onLine", { value: online, configurable: true });
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(() => {
  sessionStorage.clear();
  __resetChunkReloadForTests();
  backendAnswers = true;
  resetConnectivityForTests(async () => backendAnswers);
  setHint(true);
  replace = vi.fn();
  Object.defineProperty(window, "location", {
    value: { href: "https://www.louisianahelpr.com/gift-guides/cyber-monday", pathname: "/gift-guides/cyber-monday", replace },
    configurable: true,
    writable: true,
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  __resetChunkReloadForTests();
  resetConnectivityForTests();
  setHint(true);
  vi.restoreAllMocks();
  Object.defineProperty(window, "location", { value: originalLocation, configurable: true, writable: true });
});

describe("FTU-1125: chunk recovery trusts a confirmed offline, not the browser's hint", () => {
  it("FTU-1125: the hint says offline but the backend answers: recovery reloads quietly instead of the error card", async () => {
    setHint(false);
    expect(recoverFromChunkError()).toBe(true);
    expect(getChunkRecoveryDecline()).toBeNull();
    await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1), { timeout: 2_000 });
    expect(String(replace.mock.calls[0][0])).toMatch(/_v=\d+/);
    expect(sessionStorage.getItem("helpr_chunk_reload_count")).toBe("1");
  });

  it("FTU-1125: really offline: no reload and no attempt spent, then the reload comes once the connection is back", async () => {
    setHint(false);
    backendAnswers = false;
    expect(recoverFromChunkError()).toBe(true);
    await flush();
    await new Promise((r) => setTimeout(r, 20));
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("helpr_chunk_reload_count")).toBeNull();

    // Back online, confirmed (connectivity.ts flips on its own re-probe or any answered request).
    backendAnswers = true;
    setHint(true);
    setConnectivity(true);
    await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1), { timeout: 2_000 });
  });

  it("FTU-1125: a confirmed offline still declines at once and names it", () => {
    setHint(false);
    setConnectivity(false);
    expect(recoverFromChunkError()).toBe(false);
    expect(getChunkRecoveryDecline()).toMatchObject({ reason: "offline" });
  });

  it("FTU-1125: Try again (hardReloadBypassCache) reloads when only the hint says offline", async () => {
    setHint(false);
    await hardReloadBypassCache();
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("FTU-1125: hardReloadBypassCache still keeps the offline cache when the backend does not answer either", async () => {
    sessionStorage.setItem("helpr_chunk_reload_count", "1");
    setHint(false);
    backendAnswers = false;
    await hardReloadBypassCache();
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("helpr_chunk_reload_count")).toBe("0");
  });
});

let broken = true;
const Flaky = () => {
  if (broken) throw new Error("render failed while offline");
  return <p>section back</p>;
};

describe("FTU-1125: error cards retry by themselves when the connection comes back", () => {
  beforeEach(() => {
    broken = true;
    setConnectivity(false);
  });

  it("FTU-1125: SectionBoundary's card clears on a confirmed offline to online flip", async () => {
    render(<SectionBoundary label="recent work"><Flaky /></SectionBoundary>);
    expect(screen.queryByText("section back")).toBeNull();
    broken = false;
    await act(async () => setConnectivity(true));
    expect(screen.getByText("section back")).toBeTruthy();
  });

  it("FTU-1125: a routed ErrorBoundary's card clears on a confirmed offline to online flip", async () => {
    render(<ErrorBoundary resetKey="/gift-guides/cyber-monday"><Flaky /></ErrorBoundary>);
    expect(screen.queryByText("section back")).toBeNull();
    broken = false;
    await act(async () => setConnectivity(true));
    expect(screen.getByText("section back")).toBeTruthy();
  });

  it("FTU-1125: control: staying offline keeps the card", async () => {
    render(<SectionBoundary label="recent work"><Flaky /></SectionBoundary>);
    broken = false;
    await act(async () => setConnectivity(false));
    expect(screen.queryByText("section back")).toBeNull();
  });
});

describe("FTU-1426: the delete refusal has no escrow jargon", () => {
  it("FTU-1426: delete-own-account's fallback refusal says money held for a job, not escrow", () => {
    const src = readFileSync(resolve(process.cwd(), "supabase/functions/delete-own-account/index.ts"), "utf8");
    expect(src).toContain('"You have an open job or money held for a job. Finish or cancel it and let the payment settle before you delete your account."');
    // No string literal on any line mentions escrow (the comments may: they are for developers).
    const lines = src.split("\n");
    expect(lines.length).toBeGreaterThan(200);
    expect(lines.filter((l) => /"[^"\n]*\bescrow\b[^"\n]*"/.test(l))).toEqual([]);
  });
});
