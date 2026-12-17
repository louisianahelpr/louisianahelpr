/**
 * JOB-139 (audit 12-03): a journeys run that crosses UTC midnight kept one rotation in every process. rotationFor's
 * default date is the run's pinned SCENARIO_DATE, set on the first call (main process, before workers fork), so a
 * worker that starts after midnight deals the same rows the main process collected.
 *
 * @mutate e2e/journeys/scenarios.ts | export function rotationFor(journeyIndex: number, date = scenarioDate()): Rotation { | export function rotationFor(journeyIndex: number, date = new Date()): Rotation {
 * @mutate e2e/journeys/scenarios.ts |   process.env.SCENARIO_DATE = now.toISOString(); |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { rotationFor, rotationId, scenarioDate } from "../../e2e/journeys/scenarios";

const saved = { date: process.env.SCENARIO_DATE, rot: process.env.SCENARIO_ROTATION, sc: process.env.SCENARIO };

afterEach(() => {
  vi.useRealTimers();
  for (const [k, v] of [["SCENARIO_DATE", saved.date], ["SCENARIO_ROTATION", saved.rot], ["SCENARIO", saved.sc]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("JOB-139: one rotation date per run", () => {
  it("a call after UTC midnight deals the same rows as the first call before it", () => {
    delete process.env.SCENARIO_DATE;
    delete process.env.SCENARIO_ROTATION;
    delete process.env.SCENARIO;
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T23:47:00Z")); // a Tuesday
    const collected = [0, 1, 2, 3].map((i) => rotationId(rotationFor(i)));
    expect(process.env.SCENARIO_DATE).toBe("2026-12-01T23:47:00.000Z");
    vi.setSystemTime(new Date("2026-12-02T00:05:00Z")); // a worker starting after midnight (Wednesday)
    const worker = [0, 1, 2, 3].map((i) => rotationId(rotationFor(i)));
    expect(worker).toEqual(collected);
    // control: the Wednesday rows really differ, so the pin is what keeps them equal
    const wednesday = [0, 1, 2, 3].map((i) => rotationId(rotationFor(i, new Date("2026-12-02T00:05:00Z"))));
    expect(wednesday).not.toEqual(collected);
  });

  it("a SCENARIO_DATE set by the workflow wins; a bad one is replaced by now", () => {
    process.env.SCENARIO_DATE = "2026-11-30T12:00:00Z";
    expect(scenarioDate().toISOString()).toBe("2026-11-30T12:00:00.000Z");
    process.env.SCENARIO_DATE = "not a date";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T08:00:00Z"));
    expect(scenarioDate().toISOString()).toBe("2026-12-03T08:00:00.000Z");
    expect(process.env.SCENARIO_DATE).toBe("2026-12-03T08:00:00.000Z");
  });
});
