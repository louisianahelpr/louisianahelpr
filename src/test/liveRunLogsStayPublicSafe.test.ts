/**
 * CLASS GUARD (SEC-01, 2026-12-25): the public log of a live-site browser run
 * holds no text read off a screen.
 *
 * The uploads were sealed (liveEvidenceStaysPrivate.test.ts), but every live
 * suite still ran with `--reporter=list`, which prints a failed assertion as it
 * is, and skipReporter printed its first 700 characters. The admin screens
 * leave the test accounts out, so a name quoted there is a real member's:
 * admin-views.spec.ts puts the error screen's excerpt and squeezed row text in
 * its messages, sweepCore.ts the text of each finding, messy-input.spec.ts the
 * labels it pressed.
 *
 *  1. Every `playwright test` a workflow runs, directly or through an npm
 *     script, names exactly publicReporter + skipReporter, unless it runs only
 *     the mocked happy-path projects. Default deny: list, line, dot, github,
 *     html, json, a new one, or no flag at all (the config's `list`) fail.
 *  2. Each of those jobs uploads playwright-report/, where the full output is,
 *     encrypted. So does each vacuity leg, whose runner starts Playwright
 *     itself and picks the same reporter in CI.
 *  3. The reporters print nothing the page said, run on those three specs'
 *     message shapes; the whole error is in the file that gets sealed.
 *  4. What a spec writes to the run's public summary goes through publicText.
 */
// @mutate .github/workflows/nightly-live-smoke.yml | --reporter=./e2e/reporters/publicReporter.ts,./e2e/reporters/skipReporter.ts | --reporter=list,./e2e/reporters/skipReporter.ts
// @mutate .github/workflows/slow-network.yml | --reporter=./e2e/reporters/publicReporter.ts,./e2e/reporters/skipReporter.ts | --reporter=github,./e2e/reporters/publicReporter.ts,./e2e/reporters/skipReporter.ts
// @mutate .github/workflows/privacy-journey.yml |  --reporter=./e2e/reporters/publicReporter.ts,./e2e/reporters/skipReporter.ts |
// @mutate .github/workflows/a11y-webkit-prod.yml |             test-results/webkit/\n            playwright-report/\n |             test-results/webkit/\n
// @mutate scripts/vacuity/run.mjs | process.env.CI ? "--reporter=./e2e/reporters/publicReporter.ts,json" : "--reporter=line,json" | "--reporter=line,json"
// @mutate e2e/reporters/publicReporter.ts | (TOOL_WORDS.has(w.toLowerCase()) \|\| known.some((k) => k.has(w)) ? w : "…") | w
// @mutate e2e/reporters/publicReporter.ts |     .replace(/^- Expected\b | .replace(/^- NeverPrinted\b
// @mutate e2e/reporters/publicReporter.ts |     this.keep(text);\n    for |     console.log(text);\n    for
// @mutate e2e/reporters/skipReporter.ts |     .map((e) => publicError(e.message ?? e.value, test.location?.file, e.stack)) |     .map((e) => e.message ?? e.value ?? "")
// @mutate e2e/reporters/skipReporter.ts | const reason = publicError(ann.description, ann.location?.file); | const reason = ann.description ?? "";
// @mutate e2e/journeys/fixtures.ts | - **${title}.** ${publicText(detail)} | - **${title}.** ${detail}
import { afterEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { readdirSync } from "./helpers/trackedFiles";
import { blankComments, blankHashComments } from "./helpers/blankNonCode";
import PublicReporter, { publicError } from "../../e2e/reporters/publicReporter";
import { failureNote, judgeSkip } from "../../e2e/reporters/skipReporter";

const ROOT = resolve(__dirname, "../..");
const WF_DIR = join(ROOT, ".github/workflows");
const REPORTERS = "./e2e/reporters/publicReporter.ts,./e2e/reporters/skipReporter.ts";

type Step = { uses?: string; run?: string; with?: Record<string, unknown> };
type Workflow = { jobs?: Record<string, { steps?: Step[] }> };
const SCRIPTS = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;

/** Every Playwright command a step runs, npm scripts followed, one per entry. */
function commandsOf(run: string): string[] {
  return blankHashComments(run)
    .replace(/\\\n/g, " ")
    .split(/\n|&&|\|\||;/)
    .flatMap((c) => {
      if (/\bplaywright test\b/.test(c)) return [c.trim()];
      const script = SCRIPTS[/\bnpm (?:run |run-script )?([\w:-]+)/.exec(c)?.[1] ?? ""];
      return script && /\bplaywright test\b/.test(script) ? commandsOf(`${script} ${c.split(" -- ")[1] ?? ""}`) : [];
    });
}
const mocked = (cmd: string) => {
  const projects = [...cmd.matchAll(/--project[= ](\S+)/g)].map((m) => m[1]);
  return projects.length > 0 && projects.every((p) => /^happy-path(-webkit)?$/.test(p));
};
/** What is wrong with a command's reporters, or null. */
function reporterProblem(cmd: string): string | null {
  if (mocked(cmd)) return null;
  const given = [...cmd.matchAll(/--reporter(?:=|\s+)(\S+)/g)].map((m) => m[1]);
  return given.length === 1 && given[0] === REPORTERS ? null : `reporters: ${given.join(" + ") || "none named, so the config's `list`"}`;
}

const jobs = readdirSync(WF_DIR)
  .filter((f) => /\.ya?ml$/.test(f))
  .flatMap((file) =>
    Object.entries((parse(readFileSync(join(WF_DIR, file), "utf8")) as Workflow).jobs ?? {}).map(([key, job]) => {
      const steps = job.steps ?? [];
      return {
        id: `${file}:${key}`,
        commands: steps.flatMap((s) => commandsOf(s.run ?? "")),
        vacuityLeg: steps.some((s) => /npm run vacuity\S* [^\n]*--e2e\b/.test(s.run ?? "")),
        sealed: steps.filter((s) => s.uses === "./.github/actions/safe-evidence").flatMap((s) => String(s.with?.path).split(/\s+/)),
      };
    }),
  );
const live = jobs.filter((j) => j.commands.some((c) => !mocked(c)));

describe("SEC-01: a live-site job prints no assertion text to the public log", () => {
  it("finds the jobs (floors) and both kinds of command", () => {
    expect(live.length).toBeGreaterThan(15);
    expect(live.flatMap((j) => j.commands).length).toBeGreaterThan(20);
    expect(jobs.filter((j) => j.commands.length && !live.includes(j)).map((j) => j.id)).toEqual(expect.arrayContaining(["e2e-happy-path.yml:happy-path", "nightly-webkit.yml:webkit"]));
    expect(commandsOf("npm run test:journeys -- --reporter=line")[0]).toMatch(/--project=journeys .*--reporter=line/);
  });

  it("each names the public reporter and the skip reporter, and no other", () => {
    expect(live.flatMap((j) => j.commands.map((c) => [j.id, reporterProblem(c)] as const).filter(([, p]) => p).map(([id, p]) => `${id}: ${p}`)), `use --reporter=${REPORTERS}`).toEqual([]);
  });

  it("the check can fail: any built-in reporter, beside ours or alone, and none at all", () => {
    for (const r of ["list", "line", "dot", "github", "html", "json", `github,${REPORTERS}`, `${REPORTERS},html`, "./e2e/reporters/skipReporter.ts"]) {
      expect(reporterProblem(`npx playwright test --project=journeys --reporter=${r}`), r).not.toBeNull();
      expect(reporterProblem(`npx playwright test --project=journeys --reporter ${r}`), r).not.toBeNull();
    }
    expect(reporterProblem("npx playwright test --project=journeys")).not.toBeNull();
    expect(reporterProblem("npx playwright test --project=happy-path --project=journeys")).not.toBeNull();
    expect(reporterProblem(`npx playwright test --project=journeys --reporter=${REPORTERS} --reporter=list`)).not.toBeNull();
  });

  it("each uploads the full output encrypted, and so does each vacuity leg", () => {
    const legs = jobs.filter((j) => j.vacuityLeg);
    expect(legs.length).toBe(9);
    expect([...live, ...legs].filter((j) => !j.sealed.includes("playwright-report/")).map((j) => j.id)).toEqual([]);
  });

  it("no script CI runs starts Playwright itself except the vacuity runner, which uses the same reporter in CI", () => {
    const files = execFileSync("git", ["ls-files", "-z", "--", "scripts", ".github"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter((f) => /\.(?:[cm]?[jt]s|sh)$/.test(f));
    expect(files.length).toBeGreaterThan(200);
    const starts = files.filter((f) => {
      const src = readFileSync(join(ROOT, f), "utf8");
      const code = f.endsWith(".sh") ? blankHashComments(src) : blankComments(src);
      return /--reporter=[^\n]*\bline\b|PLAYWRIGHT_CLI,|spawn[^\n]*playwright[^\n]*\btest\b/.test(code);
    });
    // check-changed.mjs is the pre-push hook: its output stays on the machine that pushes.
    expect(starts).toEqual(["scripts/check-changed.mjs", "scripts/vacuity/run.mjs"]);
    const inCi = readdirSync(WF_DIR).filter((f) => /check-changed\.mjs|check:changed/.test(blankHashComments(readFileSync(join(WF_DIR, f), "utf8"))));
    expect(inCi).toEqual([]);
    const run = blankComments(readFileSync(join(ROOT, "scripts/vacuity/run.mjs"), "utf8"));
    expect(run.match(/PLAYWRIGHT_CLI,/g)).toHaveLength(1);
    expect(run).toContain('process.env.CI ? "--reporter=./e2e/reporters/publicReporter.ts,json" : "--reporter=line,json"');
  });
});

const spec = (f: string) => join(ROOT, "e2e", f);
const ADMIN = spec("prod-audit/admin-views.spec.ts");
/** The messages the three named specs build, with a member's text where the page's goes. */
const LEAKS: [string, string, string?][] = [
  [ADMIN, "/admin?view=people: could-not-load — Boudreaux Thibodeaux of Opelousas\nrefused at the wire: nothing\n\nexpect(received).toBeNull()\n\nReceived: {\"excerpt\": \"Boudreaux Thibodeaux\"}"],
  [ADMIN, '/admin?view=people at 375: text squeezed under 40px by its row:\n  12px wide, needs 90px: "Boudreaux Thibodeaux"\n\nexpect(received).toEqual(expected)\n\n- Expected  - 1\n+ Received  + 6\n\n- Array []\n+ Array [\n+   Object {\n+     text: Boudreaux Thibodeaux,\n+ ]'],
  [spec("a11y-prod/a11y-prod.spec.ts"), "button geometry: stacked or side-by-side buttons must be the same height:\n  - 3 admin (light) — Message Boudreaux is 40px, its sibling 44px", `Error\n    at assertSweepGate (${spec("happy-path/sweepCore.ts")}:577:5)`],
  [spec("prod-audit/messy-input.spec.ts"), "people: Ban Boudreaux › Confirm Thibodeaux: HTTP 500, born 1988-04-12, ZIP 70570"],
  [ADMIN, "locator.click: Timeout 20000ms exceeded.\nCall log:\n  - waiting for getByText('Boudreaux')\n    - locator resolved to <p>Thibodeaux</p>"],
];
const MEMBER = /Boudreaux|Thibodeaux|Opelousas|1988|70570/i;

describe("SEC-01: what the reporters print", () => {
  afterEach(() => vi.restoreAllMocks());
  const fakeTest = (file: string, over: object = {}) => ({
    expectedStatus: "passed",
    annotations: [],
    results: [] as unknown[],
    outcome: () => "unexpected",
    location: { file, line: 207, column: 1 },
    titlePath: () => ["", "prod-audit", "x.spec.ts", "the view renders"],
    ...over,
  });

  it("no message of the three specs leaks a name, a birthday or a ZIP, and the harness's words stay", () => {
    for (const [file, message, stack] of LEAKS) {
      expect(message).toMatch(MEMBER);
      expect(publicError(message, file, stack), message).not.toMatch(MEMBER);
      expect(failureNote(fakeTest(file), { status: "failed", retry: 0, errors: [{ message, stack }] }), message).not.toMatch(MEMBER);
    }
    expect(publicError(LEAKS[0][1], ADMIN)).toMatch(/^\/admin\?view=\S+ .*\nrefused at the wire: nothing\n\nexpect\(received\)\.toBeNull\(\)/);
    expect(publicError(LEAKS[1][1], ADMIN)).toMatch(/\(diff in the encrypted log\)$/);
    expect(publicError(LEAKS[2][1], LEAKS[2][0], LEAKS[2][2])).toMatch(/stacked or side-by-side buttons must be the same height/);
    expect(publicError(LEAKS[4][1], ADMIN)).toContain("Timeout 20000ms exceeded");
  });

  it("prints title, file:line and the public error; the whole error, code and spec output go to the sealed file", () => {
    const dir = mkdtempSync(join(tmpdir(), "public-reporter-"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const r = new PublicReporter({ dir });
    const [file, message] = LEAKS[0];
    const error = { message, stack: `Error: ${message}\n    at ${file}:207:5`, location: { file, line: 207, column: 5 } };
    const result = { status: "failed", retry: 0, duration: 1200, errors: [error] };
    const t = fakeTest(file, { results: [result] });
    r.onBegin({} as never, { allTests: () => [t] } as never);
    r.onStdOut("[messy-input] pressed Boudreaux\n::warning title=Job left::Thibodeaux: HTTP 500\n", t as never);
    r.onStdErr(Buffer.from("Boudreaux on stderr\n"));
    r.onTestEnd(t as never, result as never);
    r.onError({ message: "Thibodeaux broke the setup" });
    r.onEnd({ status: "failed" } as never);
    const said = log.mock.calls.flat().join("\n");
    expect(said).not.toMatch(MEMBER);
    expect(said).toContain("FAILED [prod-audit] › e2e/prod-audit/admin-views.spec.ts:207 › the view renders");
    expect(said).toMatch(/^::warning title=\S+ .*::.*HTTP 500$/m);
    // What scripts/vacuity/run.mjs reads.
    expect(said).toMatch(/^\s*1\) \[prod-audit\] ›/m);
    expect(said).toMatch(/\b1\s+failed\b/);
    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    const kept = readFileSync(join(dir, files[0]), "utf8");
    for (const part of ["could-not-load — Boudreaux Thibodeaux of Opelousas", "pressed Boudreaux", "Boudreaux on stderr", "Thibodeaux broke the setup"]) expect(kept).toContain(part);
    expect(r.printsToStdio()).toBe(true);
  });

  it("a skip's reason is made public the same way", () => {
    const j = judgeSkip([{ type: "skip", description: "GAP: no open job of Boudreaux", location: { file: ADMIN, line: 1 } }], () => [], false);
    expect(j.reason).not.toMatch(MEMBER);
  });

  it("what a spec writes to the public run summary goes through publicText", () => {
    const files = execFileSync("git", ["ls-files", "-z", "--", "e2e"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter((f) => /\.(?:ts|mjs)$/.test(f) && !f.startsWith("e2e/reporters/"));
    const writers = files.map((f) => [f, blankComments(readFileSync(join(ROOT, f), "utf8"))] as const).filter(([, s]) => s.includes("GITHUB_STEP_SUMMARY"));
    expect(writers.length).toBeGreaterThan(3);
    for (const [f, s] of writers) {
      const writes = s.split("\n").filter((l) => /\bappendFileSync\((?:summary|f),/.test(l));
      expect(writes.length, f).toBeGreaterThan(0);
      expect(writes.filter((l) => !l.includes("${publicText(")), f).toEqual([]);
    }
  });
});
