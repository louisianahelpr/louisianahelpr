import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { readdirSync } from "./helpers/trackedFiles";

/**
 * Q889 (2026-10-07): prod-audit held the shared test accounts for up to 180
 * minutes in one job, three times the hour any holder may take. prod-audit.yml
 * runs sequential legs, each a waiter + a lock job of at most 55 minutes.
 *
 * 2026-12-28: four legs of 55 is all that fits before the next prod-load slot,
 * and all four had timed out in every run since 12-04, so what stood at the end
 * of each list was never tried. The project is two halves on two days, eight
 * legs, and a dispatch runs both: messy-input in four parts on Sunday
 * (MESSY_INPUT_LEG=1..4, the last fed the others' credit files); every other
 * spec in three named lists, and the Web Vitals lab alone, on Thursday.
 *
 * The class this holds: every prod-audit spec is run by exactly one leg (the
 * messy-input file by legs 1 to 4, one part each, no part twice or missing),
 * every leg runs on exactly one of the two days, a skipped half never reads as
 * a pass, and every leg stays under the cap.
 */
const ROOT = resolve(__dirname, "..", "..");
type Step = { name?: string; run?: string; uses?: string; env?: Record<string, string>; with?: Record<string, string> };
type Job = { "timeout-minutes"?: number; concurrency?: { group?: string }; steps?: Step[]; needs?: string[]; if?: string };
const WF = parse(readFileSync(join(ROOT, ".github/workflows/prod-audit.yml"), "utf8")) as { jobs: Record<string, Job> };
const key = (n: number) => (n === 1 ? "prod-audit" : `prod-audit-${n}`);
const MESSY_LEGS = [1, 2, 3, 4].map(key);
const LEGS = [...MESSY_LEGS, ...[5, 6, 7].map(key)];
const LAB = key(8);
const SUNDAY = "17 1 * * 0", THURSDAY = "17 1 * * 4";
const MESSY = "e2e/prod-audit/messy-input.spec.ts";

/** The spec files a leg's prod-audit run step names (both of its grep/no-grep lines must agree). */
function legFiles(key: string): string[] {
  const step = (WF.jobs[key].steps ?? []).find((s) => /^Run the prod audit suites/.test(s.name ?? ""));
  expect(step, `${key} has no prod-audit run step`).toBeTruthy();
  const lines = (step!.run ?? "").split("\n").filter((l) => l.includes("--project=prod-audit"));
  expect(lines.length, `${key}: one command per grep branch`).toBe(2);
  const sets = lines.map((l) => l.split(/\s+/).filter((t) => /^e2e\/prod-audit\/.+\.spec\.ts$/.test(t)).sort());
  expect(sets[0], `${key}: the grep and no-grep commands name different files`).toEqual(sets[1]);
  return sets[0];
}

describe("prod-audit runs in legs under the shared-account cap (Q889)", () => {
  const specs = readdirSync(join(ROOT, "e2e/prod-audit")).filter((f) => f.endsWith(".spec.ts")).map((f) => `e2e/prod-audit/${f}`).sort();

  it("finds the specs (inventory floor)", () => {
    expect(specs.length).toBeGreaterThan(15);
    expect(specs).toContain(MESSY);
  });

  it("every prod-audit spec is run by exactly one leg; messy-input by legs 1 to 4, one part each", () => {
    const runs = new Map<string, string[]>();
    for (const leg of LEGS) for (const f of legFiles(leg)) runs.set(f, [...(runs.get(f) ?? []), leg]);
    const wrong = specs.filter((f) => {
      const by = runs.get(f) ?? [];
      return f === MESSY ? by.join(",") !== MESSY_LEGS.join(",") : by.length !== 1;
    });
    expect(wrong.map((f) => `${f}: ${runs.get(f)?.join(", ") ?? "no leg"}`)).toEqual([]);
    const legEnv = (k: string) => (WF.jobs[k].steps ?? []).find((s) => /^Run the prod audit suites/.test(s.name ?? ""))?.env?.MESSY_INPUT_LEG;
    expect(MESSY_LEGS.map(legEnv)).toEqual(["1", "2", "3", "4"]);
  });

  it("messy-input's four parts are the whole file: each part is asked for once, by a leg that exists", () => {
    const src = readFileSync(join(ROOT, MESSY), "utf8");
    const parts = [...src.matchAll(/^ {2}"([1-4])": new Set\(\[([^\]]*)\]\)/gm)].flatMap((m) => m[2].split(",").map((x) => x.trim().replace(/"/g, "")));
    // What the file asks for: its literal legHas("x") parts, and the explores dealt out by i % 3.
    const asked = [...[...src.matchAll(/legHas\("([a-z-]+)"\)/g)].map((m) => m[1]), ...[0, 1, 2].map((n) => `explore-${n}`)];
    expect(src).toContain("legHas(`explore-${i % 3}`)");
    expect(asked.length).toBeGreaterThan(5);
    expect([...parts].sort()).toEqual([...asked].sort());
  });

  it("each leg runs on one of the two days, a dispatch runs them all, and a half that did not run is never a pass", () => {
    const text = readFileSync(join(ROOT, ".github/workflows/prod-audit.yml"), "utf8");
    expect([...text.matchAll(/^ {4}- cron: "([^"]+)"/gm)].map((m) => m[1])).toEqual([SUNDAY, THURSDAY]);
    // What a leg's own waiter (and leg 1's job, which has its own condition) sits out.
    const out = (n: number) => /github\.event\.schedule != '([^']+)'/.exec(WF.jobs[n === 1 ? "wait-accounts" : `wait-accounts-${n}`].if ?? "")?.[1];
    expect([1, 2, 3, 4].map(out)).toEqual(Array(4).fill(THURSDAY));
    expect([5, 6, 7, 8].map(out)).toEqual(Array(4).fill(SUNDAY));
    expect(WF.jobs["prod-audit"].if).toContain(`github.event.schedule != '${THURSDAY}'`);
    const status = WF.jobs.notify.steps!.find((s) => s.with?.status)!.with!.status;
    // The notify expression, worked out for a fire (or "" for a dispatch) and the legs that passed.
    const verdict = (schedule: string, passed: (n: number) => boolean, budget = "success") => {
      let e = status.replace(/^\$\{\{|\}\}$/g, "").split("github.event.schedule").join(JSON.stringify(schedule)).split("inputs.vacuity_only").join('""').split("needs.budget.result").join(JSON.stringify(budget));
      for (let n = 8; n >= 1; n--) e = e.split(`needs.${key(n)}.result`).join(JSON.stringify(passed(n) ? "success" : "skipped"));
      return new Function(`return ${e}`)() as string;
    };
    expect(verdict(SUNDAY, (n) => n <= 4)).toBe("success");
    expect(verdict(THURSDAY, (n) => n >= 5)).toBe("success");
    expect(verdict("", () => true)).toBe("success");
    expect(verdict("", (n) => n <= 4)).toBe("failure");
    for (let gone = 1; gone <= 8; gone++) {
      expect(verdict(gone <= 4 ? SUNDAY : THURSDAY, (n) => n !== gone), `leg ${gone}`).toBe("failure");
      expect(verdict("", (n) => n !== gone), `leg ${gone}, dispatched`).toBe("failure");
    }
    expect(verdict(SUNDAY, (n) => n <= 4, "failure")).toBe("failure");
  });

  it("each leg holds the lock for at most 55 minutes", () => {
    for (const leg of [...LEGS, LAB]) {
      expect(WF.jobs[leg].concurrency?.group, leg).toBe("prod-lifecycle-shared-accounts");
      expect(WF.jobs[leg]["timeout-minutes"], leg).toBeLessThanOrEqual(55);
    }
    expect(readFileSync(join(ROOT, "src/test/sharedAccountLockJobsAreShort.test.ts"), "utf8")).not.toContain('"prod-audit.yml:prod-audit"');
  });

  it("leg 4's coverage check is handed the credit files of legs 1 to 3, one folder each", () => {
    for (const n of [1, 2, 3]) {
      const up = (WF.jobs[key(n)].steps ?? []).find((s) => (s.uses ?? "").startsWith("actions/upload-artifact") && s.with?.name === `messy-input-credits-leg-${n}`);
      expect(up?.with?.path, `leg ${n} uploads its credits`).toMatch(/messy-input-prod\/credits/);
    }
    const steps = WF.jobs["prod-audit-4"].steps ?? [];
    const down = steps.findIndex((s) => (s.uses ?? "").startsWith("actions/download-artifact") && s.with?.pattern === "messy-input-credits-leg-*");
    const run = steps.findIndex((s) => /^Run the prod audit suites/.test(s.name ?? ""));
    expect(down, "leg 4 downloads them").toBeGreaterThan(-1);
    expect(steps[down].with, "merged, one leg's missing files could not be told from another's").not.toHaveProperty("merge-multiple");
    expect(down, "before it runs").toBeLessThan(run);
    expect(steps[run].env?.MESSY_INPUT_PRIOR_CREDITS).toBe(steps[down].with?.path);
  });
});
// @mutate .github/workflows/prod-audit.yml | -g "$GREP" e2e/prod-audit/page-settle.spec.ts e2e/prod-audit/profile-title-alignment.spec.ts | -g "$GREP" e2e/prod-audit/profile-title-alignment.spec.ts
// @mutate .github/workflows/prod-audit.yml |     timeout-minutes: 55 # prod-audit leg 3 (Q889) |     timeout-minutes: 120 # prod-audit leg 3 (Q889)
// @mutate .github/workflows/prod-audit.yml |           MESSY_INPUT_PRIOR_CREDITS: messy-input-prior-credits |           MESSY_INPUT_PRIOR_CREDITS: elsewhere
// @mutate .github/workflows/prod-audit.yml | needs.prod-audit-8.result == 'success')) && needs.budget | true)) && needs.budget
// @mutate e2e/prod-audit/messy-input.spec.ts |   "3": new Set(["explore-1"]), |   "3": new Set(["explore-0"]),
