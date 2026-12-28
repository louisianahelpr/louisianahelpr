/**
 * press-every-control could not be green on any night: six legs are 540 shard-minutes, and the rows need about twice to
 * three times that (51303077494, 2026-12-23: 316 rows never reached). A full dispatch, the run the release gate asks for, goes on
 * taking rows from the same queue; this holds that it can neither stop short of the end quietly nor run on a schedule.
 */
// @mutate .github/workflows/press-every-control.yml | PRESS_LAST_WAVE: ${{ github.event_name == 'workflow_dispatch' && inputs.routes == '' && '0' \|\| '1' }} | PRESS_LAST_WAVE: "0"
// @mutate .github/workflows/press-every-control.yml |           name: press-queue-leg-6\n |           name: press-queue-leg-six\n
// @mutate .github/workflows/press-every-control.yml | run: bash scripts/audit/press-wave.sh 35 36 | run: true
// @mutate .github/workflows/press-every-control.yml | && needs.press-18.result == 'success' | && true
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";

const ROOT = resolve(__dirname, "../..");
const FULL = "github.event_name == 'workflow_dispatch' && inputs.routes == ''";
type Step = { run?: string; env?: Record<string, string>; with?: Record<string, string> };
type Job = { if?: string; needs?: string[]; steps?: Step[] };
const { jobs } = parse(readFileSync(resolve(ROOT, ".github/workflows/press-every-control.yml"), "utf8")) as { jobs: Record<string, Job> };
const legs = Object.keys(jobs).filter((k) => /^press-\d+$/.test(k)).map((k) => Number(k.slice(6))).sort((a, b) => a - b);
const lastWave = (n: number) => (jobs[`press-${n}`].steps ?? []).find((s) => /press-wave\.sh/.test(s.run ?? ""))?.env?.PRESS_LAST_WAVE;
const NIGHT = 6;
const END = legs[legs.length - 1];

describe("press-every-control's release legs", () => {
  it("finds the legs, one after another", () => {
    expect(legs.length).toBeGreaterThan(NIGHT);
    expect(legs).toEqual(Array.from({ length: END }, (_, i) => i + 1));
    for (const n of legs.slice(1)) expect(jobs[`wait-${n}`].needs, `wait-${n}`).toEqual([`press-${n - 1}`]);
  });

  it("a night runs the first six only; a full dispatch runs them all", () => {
    for (const n of legs) expect(String(jobs[`wait-${n}`].if ?? "").includes(FULL), `wait-${n}`).toBe(n > NIGHT);
    for (const n of legs) expect(jobs[`press-${n}`].if, `press-${n}`).toContain(`needs.wait-${n}.result == 'success'`);
  });

  it("exactly one leg reports the rows nobody reached: the sixth on a night, the last on a full dispatch", () => {
    for (const n of legs) expect(lastWave(n), `press-${n}`).toBe(n === NIGHT ? `\${{ ${FULL} && '0' || '1' }}` : n === END ? "1" : "0");
  });

  it("each leg but the last hands its row queue on, so no leg presses another's rows again", () => {
    for (const n of legs) {
      const up = (jobs[`press-${n}`].steps ?? []).some((s) => s.with?.name === `press-queue-leg-${n}` && s.with?.path === `test-results/press-queue-leg-${n}.tar`);
      expect(up, `press-${n}`).toBe(n !== END);
    }
  });

  it("the summary and the report wait for every leg, and a full dispatch is green only when each one is", () => {
    const status = (jobs.notify.steps ?? []).map((s) => s.with?.status ?? "").join("");
    const summary = (jobs.summary.steps ?? []).map((s) => s.run ?? "").join("\n");
    for (const n of legs) {
      expect(jobs.summary.needs, `press-${n}`).toContain(`press-${n}`);
      expect(jobs.notify.needs, `press-${n}`).toContain(`press-${n}`);
      expect(status, `press-${n}`).toContain(`needs.press-${n}.result == 'success'`);
      for (const shard of [2 * n - 1, 2 * n]) expect(summary, `shard ${shard}`).toMatch(new RegExp(`--dir request-budget/shard-${shard}(\\s|$)`));
    }
  });
});
