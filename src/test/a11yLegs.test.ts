/**
 * a11y-webkit-prod names its specs per leg (2026-12-27): the webkit sweep never reached the end of its one job (556, 566
 * and 641 of 694 tests on runs 50874115158, 51382883944 and 51814910379). A spec no leg names would simply not run.
 *
 * Held here: in each engine every spec of e2e/a11y-prod runs in exactly one leg, each with one worker (the request meter
 * splits the ceiling between the CONFIGURED workers, so a spare one halves the pace), and the budget sums every leg.
 */
// @mutate .github/workflows/a11y-webkit-prod.yml | --output=test-results/motion-webkit --workers=1 --reporter=./e2e/reporters/publicReporter.ts,./e2e/reporters/skipReporter.ts e2e/a11y-prod/reduced-motion.spec.ts | --output=test-results/motion-webkit --workers=1 --reporter=./e2e/reporters/publicReporter.ts,./e2e/reporters/skipReporter.ts
// @mutate .github/workflows/a11y-webkit-prod.yml | --output=test-results/webkit --workers=1 | --output=test-results/webkit
// @mutate .github/workflows/a11y-webkit-prod.yml | --label a11y-prod --dir request-budget/sweep --dir request-budget/motion | --label a11y-prod --dir request-budget/sweep
// @mutate .github/workflows/a11y-webkit-prod.yml | needs.motion.result == 'success' && needs.budget.result | needs.budget.result
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { readdirSync } from "./helpers/trackedFiles";

const ROOT = resolve(__dirname, "..", "..");
type Step = { run?: string; with?: Record<string, string> };
type Job = { env?: Record<string, string>; needs?: string[]; steps?: Step[] };
const jobs = (parse(readFileSync(join(ROOT, ".github/workflows/a11y-webkit-prod.yml"), "utf8")) as { jobs: Record<string, Job> }).jobs;
const runs = Object.entries(jobs).flatMap(([key, job]) =>
  (job.steps ?? []).flatMap((s) => {
    const project = /npx playwright test --project=(a11y-prod(?:-webkit)?) /.exec(s.run ?? "")?.[1];
    return project ? [{ key, job, project, run: s.run!, specs: s.run!.split(/\s+/).filter((t) => t.endsWith(".spec.ts")) }] : [];
  }),
);
const specs = readdirSync(join(ROOT, "e2e/a11y-prod")).filter((f) => f.endsWith(".spec.ts")).map((f) => `e2e/a11y-prod/${f}`).sort();

describe("a11y-webkit-prod legs", () => {
  it("finds the specs and the runs (floors)", () => {
    expect(specs.length).toBeGreaterThan(2);
    expect(runs.length).toBeGreaterThan(3);
  });

  it.each(["a11y-prod", "a11y-prod-webkit"])("%s: every spec runs in exactly one leg, with one worker", (project) => {
    const mine = runs.filter((r) => r.project === project);
    expect(mine.flatMap((r) => r.specs).sort()).toEqual(specs);
    for (const r of mine) expect(r.run, `${r.key} ${project}`).toMatch(/ --workers=1 /);
  });

  it("the budget sums every leg an engine ran in, and the report needs every leg", () => {
    const budget = (jobs.budget.steps ?? []).map((s) => s.run ?? "").join("\n");
    for (const project of ["a11y-prod", "a11y-prod-webkit"]) {
      const line = budget.split("\n").find((l) => l.includes(`--label ${project} `)) ?? "";
      expect([...line.matchAll(/--dir (\S+)/g)].map((m) => m[1]).sort(), project)
        .toEqual(runs.filter((r) => r.project === project).map((r) => r.job.env?.REQUEST_BUDGET_DIR).sort());
    }
    const status = (jobs.notify.steps ?? []).map((s) => s.with?.status ?? "").join("");
    for (const key of [...new Set(runs.map((r) => r.key)), "budget", "fixtures", "diff"]) {
      expect(jobs.notify.needs, key).toContain(key);
      expect(status, key).toContain(`needs.${key}.result == 'success'`);
    }
  });
});
