/**
 * e2e-journeys runs in legs (2026-12-27). Its one Chromium job met the 48-minute step limit at test 106 of 171 on run
 * 51782713182, so 65 journeys were never tried and the run could not be green whatever they would have said. The legs
 * name their specs, so a new spec that no leg names would be the same hole again, silently.
 *
 * Held here: in each browser every spec of e2e/journeys is run by exactly one leg; the three specs that wait on a
 * 10-minute cron are not all in one leg; the budget job sums every leg's own folder; and the nightly report needs them all.
 */
// @mutate .github/workflows/e2e-journeys.yml |  e2e/journeys/time-travel.spec.ts e2e/journeys/trailing-icon-fields.spec.ts e2e/journeys/visual-desktop-fill.spec.ts e2e/journeys/visual-responsive.spec.ts\n\n      # Plain on purpose, for the budget job: request counts by endpoint (SEC-01).\n      - name: Upload the request counts the budget job judges\n        if: always()\n        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2\n        with:\n          name: journeys-budget-journeys-3 |  e2e/journeys/trailing-icon-fields.spec.ts e2e/journeys/visual-desktop-fill.spec.ts e2e/journeys/visual-responsive.spec.ts\n\n      # Plain on purpose, for the budget job: request counts by endpoint (SEC-01).\n      - name: Upload the request counts the budget job judges\n        if: always()\n        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2\n        with:\n          name: journeys-budget-journeys-3
// @mutate .github/workflows/e2e-journeys.yml | --dir request-budget/journeys-2 --dir request-budget/journeys-3 | --dir request-budget/journeys-2
// @mutate .github/workflows/e2e-journeys.yml | && needs.journeys-3.result == 'success' && needs.journeys-webkit.result |  && needs.journeys-webkit.result
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { readdirSync } from "./helpers/trackedFiles";

const ROOT = resolve(__dirname, "..", "..");
type Step = { name?: string; run?: string; uses?: string; with?: Record<string, string> };
type Job = { env?: Record<string, string>; needs?: string[]; steps?: Step[] };
const jobs = (parse(readFileSync(join(ROOT, ".github/workflows/e2e-journeys.yml"), "utf8")) as { jobs: Record<string, Job> }).jobs;

const RUN = /npx playwright test --project=(journeys(?:-webkit)?) /;
const legs = Object.entries(jobs).flatMap(([key, job]) => {
  const run = (job.steps ?? []).map((s) => s.run ?? "").find((r) => RUN.test(r));
  return run ? [{ key, job, project: RUN.exec(run)![1], specs: run.split(/\s+/).filter((t) => t.endsWith(".spec.ts")) }] : [];
});
const specs = ["", "abuse", "notifications"].flatMap((d) =>
  readdirSync(join(ROOT, "e2e/journeys", d)).filter((f) => f.endsWith(".spec.ts")).map((f) => join("e2e/journeys", d, f)),
);

describe("e2e-journeys legs", () => {
  it("finds the specs and the legs (floors)", () => {
    expect(specs.length).toBeGreaterThan(25);
    expect(legs.length).toBeGreaterThan(3);
    // A new folder of journeys is not silently outside this inventory.
    const folders = readdirSync(join(ROOT, "e2e/journeys")).filter((f) => !f.includes("."));
    expect(folders.sort()).toEqual(["abuse", "notifications"]);
  });

  it.each(["journeys", "journeys-webkit"])("%s: every spec is run by exactly one leg", (project) => {
    const named = legs.filter((l) => l.project === project).flatMap((l) => l.specs);
    expect([...named].sort()).toEqual([...specs].sort());
  });

  it("the specs that wait on a 10-minute cron are not all in one leg", () => {
    // Card hold waits on card-hold-sweep once; Shops money on declutter-money up to three times.
    const of = (spec: string) => legs.find((l) => l.project === "journeys" && l.specs.includes(spec))?.key;
    expect(of("e2e/journeys/05-card-hold.spec.ts")).toBeTruthy();
    expect(of("e2e/journeys/05-card-hold.spec.ts")).not.toBe(of("e2e/journeys/06-shops-money.spec.ts"));
  });

  it("each leg meters into its own folder and uploads it; the budget job sums them all, by browser", () => {
    const budget = (jobs.budget.steps ?? []).map((s) => s.run ?? "").join("\n");
    for (const project of ["journeys", "journeys-webkit"]) {
      const line = budget.split("\n").find((l) => l.includes(`--label ${project} `)) ?? "";
      const dirs = [...line.matchAll(/--dir (\S+)/g)].map((m) => m[1]);
      expect(dirs.sort(), project).toEqual(legs.filter((l) => l.project === project).map((l) => l.job.env?.REQUEST_BUDGET_DIR).sort());
    }
    for (const l of legs) {
      expect((l.job.steps ?? []).some((s) => s.uses?.startsWith("actions/upload-artifact@") && s.with?.name === `journeys-budget-${l.key}`), l.key).toBe(true);
    }
  });

  it("the nightly report waits for every leg and the budget, and is green only when all are", () => {
    const status = (jobs.notify.steps ?? []).map((s) => s.with?.status ?? "").join("");
    for (const key of [...legs.map((l) => l.key), "budget"]) {
      expect(jobs.notify.needs, key).toContain(key);
      expect(status, key).toContain(`needs.${key}.result == 'success'`);
    }
  });
});
