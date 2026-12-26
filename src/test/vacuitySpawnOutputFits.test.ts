/*
 * A CHILD THAT PRINTS A LOT IS NOT A CHILD THAT RAN OUT OF TIME (issue #2894).
 *
 * `spawnSync` keeps at most 1 MiB of output by default. Past that it kills the
 * child with SIGTERM and sets `error.code = "ENOBUFS"`. One `npm run build` here
 * prints about 1.9 MB (the prerender step's React and jsdom warnings), and the
 * vacuity runner captures that log twice over: from its own rebuild, and through
 * Playwright's webServer. So the runner killed Playwright 25 to 100 seconds in
 * and reported "KILLED at the 900s spawn budget". interruptions.spec.ts and
 * shell-spacing.spec.ts, with most other e2e guards, were red baselines without
 * having run a test (runs 50615683218 and 51704637925).
 *
 * The second half is worse than a red: a REBUILD killed the same way under a
 * mutation carried no "it never finished" flag, so it scored as `killed`, a
 * proof nothing had performed.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankNonCode } from "./helpers/blankNonCode";
// @ts-expect-error — plain .mjs script, no types
import { spawnCaptured, buildResult, rebuildFailed, killedWhy, timedOut } from "../../scripts/vacuity/run.mjs";

const CODE = blankNonCode(
  readFileSync(resolve(__dirname, "..", "..", "scripts", "vacuity", "run.mjs"), "utf8"),
);

/** What one build printed when measured (1,786,841 bytes of stderr), rounded up. */
const BUILD_LOG_BYTES = 2_000_000;
const noisy = `process.stderr.write("x".repeat(${BUILD_LOG_BYTES}))`;

const OVERFLOWED = { status: null, signal: "SIGTERM", error: { code: "ENOBUFS" }, stdout: "", stderr: "" };
const OUT_OF_TIME = { status: null, signal: "SIGTERM", error: { code: "ETIMEDOUT" }, stdout: "", stderr: "" };

describe("the vacuity runner's spawns hold a whole build log", () => {
  it("a child that prints a build log's worth of output finishes and is read whole", () => {
    const r = spawnCaptured(process.execPath, ["-e", noisy], { timeout: 30_000 });
    expect(r.error?.code).toBeUndefined();
    expect(r.status).toBe(0);
    expect(r.stderr).toHaveLength(BUILD_LOG_BYTES);
    expect(timedOut(r)).toBe(false);
  });

  it("every spawn in run.mjs goes through spawnCaptured", () => {
    // One raw call: the one inside the helper. A second one is back on the 1 MiB default.
    expect(CODE.match(/\bspawnSync\(/g) ?? []).toHaveLength(1);
    // Inventory floor: vitest, the rebuild and Playwright (plus the definition).
    expect((CODE.match(/\bspawnCaptured\(/g) ?? []).length).toBeGreaterThanOrEqual(4);
    // No caller may bring back a smaller buffer of its own.
    expect(CODE.match(/\bmaxBuffer\b/g) ?? []).toHaveLength(1);
  });
});

describe("a kill says which limit was hit", () => {
  it("names the output limit, and not the time budget, when output overflowed", () => {
    const why = killedWhy(OVERFLOWED, "KILLED at the 900s spawn budget");
    expect(why).toMatch(/ENOBUFS/);
    expect(why).not.toMatch(/900s/);
  });

  it("keeps the time-budget wording for a real timeout", () => {
    expect(killedWhy(OUT_OF_TIME, "KILLED at the 900s spawn budget")).toBe("KILLED at the 900s spawn budget");
  });
});

describe("a rebuild that was killed is not evidence", () => {
  it.each([["output overflow", OVERFLOWED], ["timeout", OUT_OF_TIME]])(
    "%s reaches the verdict as never-finished",
    (_name, r) => {
      const run = rebuildFailed(buildResult(r));
      expect(run.green).toBe(false);
      expect(run.timedOut).toBe(true);
    },
  );

  it("a build that failed by itself is still an ordinary failure", () => {
    const b = buildResult({ status: 1, signal: null, stdout: "", stderr: "Unexpected token" });
    expect(b.ok).toBe(false);
    expect(rebuildFailed(b).timedOut).toBe(false);
    expect(rebuildFailed(b).out).toContain("Unexpected token");
  });

  it("runPlaywright returns exactly that result", () => {
    expect(CODE).toMatch(/if \(!b\.ok\) return rebuildFailed\(b\);/);
    expect(CODE).toMatch(/return buildResult\(r\);/);
  });
});

// @mutate scripts/vacuity/run.mjs | const SPAWN_MAX_BUFFER = 64 * 1024 * 1024; | const SPAWN_MAX_BUFFER = 1024 * 1024;
// @mutate scripts/vacuity/run.mjs | return { ok: r.status === 0, timedOut: timedOut(r), | return { ok: r.status === 0, timedOut: false,
// @mutate scripts/vacuity/run.mjs | return r.error?.code === "ENOBUFS"; | return false;
