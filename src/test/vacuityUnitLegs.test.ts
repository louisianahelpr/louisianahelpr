import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import { UNIT_LEGS, collectMutations, legBudget, legEstimates, runMutations, selectKind, selectShard } from "../../scripts/vacuity/run.mjs";

/**
 * ERR-09: the weekly full set ran every vitest registration in ONE job. Run 52104096473 (2026-12-27) was cancelled at
 * 300 minutes with 1,044 of 32,908 mutations done, all from the front of the alphabet: about 97% of the guards had not
 * been shown able to fail in any weekly run, and the report could not say so. The set runs in UNIT_LEGS legs at once.
 *
 * CLASS GUARD: every unit registration is in exactly one leg, every leg the runner makes is a leg the workflow starts,
 * and no leg is sized past what it may run.
 */
const WF = readFileSync(resolve(__dirname, "../../.github/workflows/vacuity.yml"), "utf8");
const job = (parse(WF) as { jobs: Record<string, { "timeout-minutes": number; strategy: { "fail-fast": boolean; matrix: { leg: string } }; steps: { run?: string; with?: Record<string, string> }[] }> }).jobs.vacuity;
const gate = job.steps.map((s) => s.run ?? "").find((r) => r.includes("npm run vacuity:all"))!;
const full = gate.split("\n").find((l) => l.includes("npm run vacuity:all"))!;
const budget = Number(/--budget-minutes (\d+)/.exec(full)?.[1]);

describe("the full unit set runs in legs that finish (ERR-09)", () => {
  const unit = selectKind(collectMutations().mutations, "unit");
  const legs = Array.from({ length: UNIT_LEGS }, (_, i) => selectShard(unit, i + 1, UNIT_LEGS));

  it("every registration is in exactly one leg, and a guard file never splits", () => {
    expect(unit.length).toBeGreaterThan(20_000);
    expect(legs.reduce((n, l) => n + l.length, 0)).toBe(unit.length);
    expect(new Set(legs.flat()).size).toBe(unit.length);
    const home = new Map<string, number>();
    legs.forEach((l, i) => l.forEach((m) => {
      expect(home.get(m.guard) ?? i, m.guard).toBe(i);
      home.set(m.guard, i);
    }));
    expect(home.size).toBeGreaterThan(5_000);
  });

  it("the workflow starts every leg on a full run, one leg otherwise, and lets a red leg end alone", () => {
    const [, all, one] = /&& '(\[[\d,]+\])' \|\| '(\[1\])'/.exec(job.strategy.matrix.leg) ?? [];
    expect(JSON.parse(all)).toEqual(Array.from({ length: UNIT_LEGS }, (_, i) => i + 1));
    expect(JSON.parse(one)).toEqual([1]);
    expect(job.strategy.matrix.leg).toContain("github.event_name == 'schedule' || (inputs.full && inputs.only == '')");
    expect(full).toContain(`--shard \${{ matrix.leg }}/${UNIT_LEGS} `);
    expect(job.strategy["fail-fast"]).toBe(false);
    // Twelve legs uploading one name would leave eleven of them failing on the upload.
    expect(job.steps.find((s) => s.with?.path === "docs/audit/vacuity-report.json")?.with?.name).toContain("matrix.leg");
  });

  it("a leg's estimate is at most two thirds of its budget, and the budget ends before the job is cancelled", () => {
    const est = legEstimates(unit, UNIT_LEGS);
    expect(Math.min(...est)).toBeGreaterThan(60);
    expect(Math.max(...est)).toBeLessThanOrEqual((budget * 2) / 3);
    // Checkout to the gate took under 7 minutes; the budget is counted from the gate's own start.
    expect(budget + 15).toBeLessThanOrEqual(job["timeout-minutes"]);
  });

  it("a leg out of time runs nothing more and says so: inconclusive, which is red, never a pass", () => {
    const guard = "src/test/vacuityUnitLegs.test.ts";
    const r = runMutations([{ guard, target: "scripts/vacuity/run.mjs", find: "x", replace: "y" }] as never, { deadline: Date.now() - 1 });
    expect(r.map((x: { verdict: string }) => x.verdict)).toEqual(["inconclusive"]);
    expect((r[0] as { why: string }).why).toContain("--budget-minutes ran out");
    // Nor does it start a run (2.6 s measured) with one second left.
    expect(legBudget(1_000, () => 0).fits(guard)).toBe(false);
    expect(legBudget(60_000, () => 0).fits(guard)).toBe(true);
  });
});

// @mutate scripts/vacuity/run.mjs | export const UNIT_LEGS = 12; | export const UNIT_LEGS = 6;
// @mutate scripts/vacuity/run.mjs |   if (!isPlaywrightGuard(guard)) return isMutation ? UNIT_COST.mutationMinutes : UNIT_COST.baselineMinutes; |   if (!isPlaywrightGuard(guard)) return 0;
// @mutate .github/workflows/vacuity.yml | '[1,2,3,4,5,6,7,8,9,10,11,12]' | '[1,2,3,4,5,6,7,8,9,10,11]'
// @mutate .github/workflows/vacuity.yml | --no-e2e --shard ${{ matrix.leg }}/12 --budget-minutes 280 | --no-e2e --shard ${{ matrix.leg }}/12 --budget-minutes 295
