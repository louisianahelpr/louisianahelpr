/**
 * CLASS GUARD (SEC-01, 2026-12-25): no workflow hands out what a live-site test
 * run saw.
 *
 * This repo is PUBLIC, so any GitHub account can download its Actions
 * artifacts. The browser suites run on the real backend, one persona an admin,
 * and uploaded their Playwright traces, videos and screenshots raw: artifact
 * journeys-results 17850156059 held all 370 member profiles (emails, phones,
 * birthdays, ZIPs) and a working admin login.
 *
 * Default deny, read from every workflow and every local action:
 *  1. An upload is either .github/actions/safe-evidence (encrypted, or counts
 *     only when the secret is missing) or an entry of PLAIN below: that exact
 *     job, artifact name and path, with the reason it holds nothing private.
 *     A new upload, or a wider path on an old one, fails here. Two-way.
 *  2. A PLAIN entry that is raw browser evidence is allowed only for a job with
 *     no way into the live site (`mocked`), and that is checked too.
 *  3. No step sends files anywhere another way (release, gist, curl upload).
 *  4. safe-evidence itself never uploads anything but the sealed file and the
 *     count, and the sealing works.
 *  5. What the press sweep and the WebKit diff print or upload in the clear
 *     carries no text read off a screen.
 */
// @mutate .github/workflows/e2e-journeys.yml |         uses: ./.github/actions/safe-evidence\n        with:\n          name: journeys-results\n          passphrase: ${{ secrets.E2E_EVIDENCE_PASSPHRASE }}\n |         uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2\n        with:\n          name: journeys-results\n
// @mutate .github/workflows/press-every-control.yml |             test-results/press-every-control/shard-*/coverage-counts.md\n            request-budget/\n          if-no-files-found: ignore\n          retention-days: 14\n\n      - name: Keep coverage reports, screenshots, snapshot and clean-up log (leg 3) |             test-results/press-every-control/\n            request-budget/\n          if-no-files-found: ignore\n          retention-days: 14\n\n      - name: Keep coverage reports, screenshots, snapshot and clean-up log (leg 3)
// @mutate .github/actions/safe-evidence/action.yml | /${{ inputs.name }}.sealed\n | /\n
// @mutate scripts/ci/seal-evidence.mjs | const usable = (passphrase ?? "").length >= MIN_PASSPHRASE; | const usable = true;
// @mutate scripts/ci/seal-evidence.mjs | if (!n.startsWith(".")) walk(join(p, n)); | walk(join(p, n));
// @mutate scripts/audit/pressFailureClass.mjs | return persona !== "anon" ? `control at ${path \|\| "unknown path"}` : `"${label}"`; | return `"${label}"`;
// @mutate scripts/audit/pressFailureClass.mjs | const said = persona !== "anon" ? | const said = persona === "admin" ?
// @mutate scripts/lib/publicText.mjs |     .replace(/[0-9a-f]{8}-(?:(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\|[0-9a-f-]{0,26}$)/gi, "…")\n |
// @mutate scripts/audit/press-every-control.mjs | `${OUT}/coverage-counts.md` | `${OUT}/coverage.md`
// @mutate scripts/audit/a11y-engine-diff.mjs | ${publicText(f.where ?? f.detail)} | ${f.detail}
// @mutate scripts/lib/publicText.mjs |   return dropElements(String(text ?? "")) |   return String(text ?? "").replace(/<[^>]*(?:>\|$)/g, "<…>")
// @mutate scripts/lib/publicText.mjs |   AFTER_ELEMENT.lastIndex = at;\n  return AFTER_ELEMENT.exec(t)?.index ?? t.length; |   return t.indexOf(">", at) + 1 \|\| t.length;
// @mutate scripts/audit/pressFailureClass.mjs | m[1].split(/ - (?=<[a-z])/i).pop() | m[1].split(" - ").pop()
// @mutate scripts/e2e/request-budget.mjs |     .replace(/([?&](?:access_\|refresh_)?token=)[^&]*/gi, "$1:token")\n |
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { readdirSync } from "./helpers/trackedFiles";
import { blankComments } from "./helpers/blankNonCode";
import { MIN_PASSPHRASE, open, seal } from "../../scripts/ci/seal-evidence.mjs";
import { publicText } from "../../scripts/lib/publicText.mjs";
import { clickFailureReason, rowDetailLines } from "../../scripts/audit/pressFailureClass.mjs";
import { shapeKey } from "../../scripts/e2e/request-budget.mjs";
import { RequestMeter } from "../../e2e/requestMeter.mjs";

const ROOT = resolve(__dirname, "../..");
const WF_DIR = join(ROOT, ".github/workflows");
const ACTIONS_DIR = join(ROOT, ".github/actions");
const SAFE = "./.github/actions/safe-evidence";

type Step = { name?: string; uses?: string; run?: string; with?: Record<string, unknown> };
type Job = { env?: unknown; steps?: Step[] };
type Workflow = { env?: unknown; jobs?: Record<string, Job> };

type Plain = { path: string; why: string; mocked?: true };
const MOCKED = "happy-path suites: every backend call is answered by the test itself, so no member's data is ever loaded";
/** Six legs a night, eighteen on a full dispatch (press-every-control.yml RELEASE LEGS). */
const PRESS_LEGS = Array.from({ length: 18 }, (_, i) => i + 1);
const press = Object.fromEntries(
  PRESS_LEGS.map((n) => [
    `press-every-control.yml:press-${n}:press-counts-leg-${n}`,
    { path: "test-results/press-every-control/shard-*/coverage-counts.md request-budget/", why: "numbers per route and request counts by endpoint shape; no control label" },
  ]),
);
const pressQueue = Object.fromEntries(
  PRESS_LEGS.slice(0, -1).map((n) => [
    `press-every-control.yml:press-${n}:press-queue-leg-${n}`,
    { path: `test-results/press-queue-leg-${n}.tar`, why: "empty folders named route and persona: which rows an earlier leg already took" },
  ]),
);
const budget = Object.fromEntries(
  [1, 2, 3, 4, 5, 6, 7, 8].map((n) => [
    `prod-audit.yml:prod-audit${n === 1 ? "" : `-${n}`}:prod-audit-budget-leg-${n}`,
    { path: "request-budget/", why: "request counts by endpoint shape (e2e/requestMeter.mjs)" },
  ]),
);

const journeysBudget = Object.fromEntries(
  ["journeys", "journeys-2", "journeys-3", "journeys-webkit", "journeys-webkit-2"].map((leg) => [
    `e2e-journeys.yml:${leg}:journeys-budget-${leg}`,
    { path: "request-budget/", why: "request counts by endpoint shape (e2e/requestMeter.mjs)" },
  ]),
);

const a11yBudget = Object.fromEntries(
  ["sweep", "sweep-webkit", "motion"].map((leg) => [
    `a11y-webkit-prod.yml:${leg}:budget-${leg}`,
    { path: "request-budget/", why: "request counts by endpoint shape (e2e/requestMeter.mjs)" },
  ]),
);

/** `workflow:job:artifact` -> its exact path and why it is safe in public. Two-way. */
const PLAIN: Record<string, Plain> = {
  ...press,
  ...pressQueue,
  ...budget,
  ...journeysBudget,
  ...a11yBudget,
  ...Object.fromEntries([1, 2, 3].map((n) => [`prod-audit.yml:prod-audit${n === 1 ? "" : `-${n}`}:messy-input-credits-leg-${n}`, { path: "test-results/messy-input-prod/credits/", why: "names of the forms and fields the leg covered" }])),
  "loading-states-refresh.yml:measure:loading-states-${{ github.run_id }}": {
    path: "docs/audit/loading-states/measurements.json docs/audit/loading-states/baseline.json",
    why: "the two files the land job commits to this repo; measured as the test poster, helper and a guest, never an admin",
  },
  "e2e-happy-path.yml:happy-path:playwright-report-happy-path": { path: "playwright-report/", why: MOCKED, mocked: true },
  "e2e-happy-path.yml:happy-path:playwright-test-results-happy-path": { path: "test-results/", why: MOCKED, mocked: true },
  "nightly-webkit.yml:webkit:nightly-webkit-report": { path: "playwright-report/ test-results/", why: MOCKED, mocked: true },
  "ui-sweep.yml:sweep:ui-sweep-evidence": {
    path: "~/.lh-shots/ui-review-empty/ ~/.lh-shots/ui-review/ ~/.lh-shots/ui-review-error/ playwright-report/",
    why: MOCKED,
    mocked: true,
  },
  "mobile-viewports.yml:mobile-spot-check:mobile-viewport-screenshots": { path: "test-results/mobile/", why: "signed-out public pages only; the job has no login", mocked: true },
  "lighthouse.yml:lighthouse:lighthouse-results": { path: "(uploadArtifacts)", why: "signed-out public pages only; the job has no login", mocked: true },
  "db-backup.yml:backup:db-backup-${{ env.STAMP }}": { path: "backup-${{ env.STAMP }}.tar.gz.gpg", why: "encrypted; its own guard is dbBackupNotPublic.test.ts" },
  "supabase-usage.yml:usage:storage-orphan-sweep-log": { path: "storage-orphan-sweep.log", why: "written with --redact-log: no file names" },
  "deploy.yml:deploy:helpr-${{ steps.resolve.outputs.lane }}-v${{ steps.meta.outputs.version }}-${{ steps.meta.outputs.build }}": { path: "build/*.ipa build/*.dSYM.zip", why: "the built app" },
  "deploy.yml:deploy:fastlane-logs-${{ github.run_number }}": { path: "~/Library/Logs/gym", why: "Xcode build log" },
  "ios-beta.yml:build-and-deploy:ios-sourcemaps-${{ github.sha }}": { path: "dist/assets/*.map", why: "source maps of a public repo" },
  "ios-beta.yml:build-and-deploy:fastlane-logs-${{ github.run_id }}-${{ github.run_attempt }}": {
    path: "~/Library/Logs/gym/** ~/Library/Logs/fastlane/** fastlane/report.xml build/**/*.log",
    why: "Xcode build log",
  },
  "morning-page.yml:page:morning-page": { path: "docs/morning/", why: "a page this repo already carries" },
  "scoreboard.yml:measure:scoreboard": { path: "docs/SCOREBOARD.md docs/OPEN.md docs/audit/open-feeds.json test-results/slo/", why: "files this repo already carries, and page-speed numbers" },
  "vacuity.yml:vacuity:vacuity-report-${{ matrix.leg }}": { path: "docs/audit/vacuity-report.json", why: "guard names and results" },
  "vitest.yml:coverage-shard:coverage-blob-${{ matrix.shard }}": { path: "coverage-blobs/blob-${{ matrix.shard }}-12.json", why: "unit-test coverage" },
  "write-contract-refresh.yml:refresh:write-contract-snapshot": { path: "scripts/audit/write-contract.snapshot.json", why: "table and column names, committed to this repo" },
};

/** Actions that read or set things up, never send files out. Anything else must be classified. */
const HARMLESS_USES =
  /^(actions\/(checkout|setup-node|setup-python|setup-java|download-artifact|github-script|cache)|supabase\/setup-cli|denoland\/setup-deno|ruby\/setup-ruby|maxim-lobanov\/setup-xcode|dorny\/paths-filter|lycheeverse\/lychee-action|getsentry\/action-release|github\/codeql-action\/[a-z-]+|\.\/\.github\/actions\/[a-z-]+)(@|$)/;
const words = (v: unknown) => String(v ?? "").split(/\s+/).filter(Boolean).join(" ");

const workflows = readdirSync(WF_DIR)
  .filter((f) => /\.ya?ml$/.test(f))
  .sort()
  .map((file) => ({ file, wf: parse(readFileSync(join(WF_DIR, file), "utf8")) as Workflow }));
const jobs = workflows.flatMap(({ file, wf }) => Object.entries(wf.jobs ?? {}).map(([key, job]) => ({ file, key, job, wfEnv: wf.env })));

/** Every plain upload in one workflow set: key -> path. */
function uploadsOf(list: typeof jobs) {
  const out = new Map<string, { path: string; job: (typeof jobs)[number] }>();
  for (const j of list) {
    for (const s of j.job.steps ?? []) {
      if (/^actions\/upload-artifact@/.test(s.uses ?? "")) out.set(`${j.file}:${j.key}:${s.with?.name}`, { path: words(s.with?.path), job: j });
      if (/^treosh\/lighthouse-ci-action@/.test(s.uses ?? "")) out.set(`${j.file}:${j.key}:lighthouse-results`, { path: "(uploadArtifacts)", job: j });
    }
  }
  return out;
}
const problemsOf = (list: typeof jobs) =>
  [...uploadsOf(list)].filter(([k, u]) => PLAIN[k]?.path !== u.path).map(([k, u]) => `${k} uploads ${u.path}`);

describe("SEC-01: evidence from a live-site run is never uploaded in the clear", () => {
  it("reads the real inventory (floors)", () => {
    expect(workflows.length).toBeGreaterThan(60);
    expect(uploadsOf(jobs).size).toBeGreaterThan(30);
    const sealed = jobs.flatMap((j) => (j.job.steps ?? []).filter((s) => s.uses === SAFE));
    expect(sealed.length).toBeGreaterThan(25);
  });

  it("every plain upload is listed with that exact path and its reason", () => {
    expect(
      problemsOf(jobs),
      "Artifacts of this repo are public. Evidence from the live site goes through ./.github/actions/safe-evidence; only a file with nothing private in it may be added to PLAIN.",
    ).toEqual([]);
  });

  it("the list is exact: an entry whose upload is gone is deleted", () => {
    const have = uploadsOf(jobs);
    expect(Object.keys(PLAIN).filter((k) => !have.has(k))).toEqual([]);
  });

  it("the check can fail: a new raw upload is reported", () => {
    const step = { uses: "actions/upload-artifact@x", with: { name: "new-trace", path: "test-results/" } };
    expect(problemsOf([{ file: "new.yml", key: "e2e", job: { steps: [step] }, wfEnv: undefined }])).toEqual(["new.yml:e2e:new-trace uploads test-results/"]);
  });

  it("a raw report is plain only in a job that cannot sign in to the live site", () => {
    const wrong: string[] = [];
    for (const [k, u] of uploadsOf(jobs)) {
      if (!PLAIN[k]?.mocked) continue;
      const text = JSON.stringify(u.job.wfEnv ?? {}) + JSON.stringify(u.job.job);
      if (/SERVICE_ROLE|service_role|service-role-key|secrets\.(PLAYWRIGHT_|SUPABASE_)/.test(text)) wrong.push(`${k}: the job holds a way to sign in`);
      const projects = [...text.matchAll(/--project=([\w-]+)/g)].map((m) => m[1]);
      if (projects.some((p) => !/^happy-path(-webkit)?$/.test(p))) wrong.push(`${k}: runs a live-site project (${projects.join(", ")})`);
    }
    expect(wrong).toEqual([]);
  });

  it("no step sends files out another way", () => {
    const uses = jobs.flatMap((j) => (j.job.steps ?? []).filter((s) => s.uses && !HARMLESS_USES.test(s.uses) && !/^(actions\/upload-artifact|treosh\/lighthouse-ci-action)@/.test(s.uses)).map((s) => `${j.file}:${j.key} ${s.uses!.split("@")[0]}`));
    expect(uses, "a new action: check it uploads nothing, then add it to HARMLESS_USES").toEqual([]);
    const runs = jobs.flatMap((j) =>
      (j.job.steps ?? []).filter((s) => /gh release (upload|create)|gh gist|transfer\.sh|curl[^\n]*(--upload-file|\s-T\s)/.test(s.run ?? "")).map(() => `${j.file}:${j.key}`),
    );
    // db-backup sends its encrypted archive to a release of the PRIVATE repo (dbBackupNotPublic.test.ts).
    expect([...new Set(runs)]).toEqual(["db-backup.yml:backup"]);
    const caches = jobs.flatMap((j) => (j.job.steps ?? []).filter((s) => /^actions\/cache@/.test(s.uses ?? "")).map((s) => words(s.with?.path)));
    expect(caches.filter((p) => /test-results|playwright-report|shots|request-budget|node_modules/.test(p))).toEqual([]);
  });

  it("safe-evidence is always given the secret, and uploads only the sealed file and the count", () => {
    const users = jobs.flatMap((j) => (j.job.steps ?? []).filter((s) => s.uses === SAFE));
    expect(users.filter((s) => s.with?.passphrase !== "${{ secrets.E2E_EVIDENCE_PASSPHRASE }}").map((s) => s.with?.name)).toEqual([]);
    const uploading = readdirSync(ACTIONS_DIR).flatMap((d) => {
      const file = join(ACTIONS_DIR, d, "action.yml");
      if (!existsSync(file)) return [];
      const steps = (parse(readFileSync(file, "utf8")) as { runs: { steps?: Step[] } }).runs.steps ?? [];
      return steps.filter((s) => s.uses && !HARMLESS_USES.test(s.uses)).map((s) => ({ d, path: words(s.with?.path) }));
    });
    const dir = "${{ runner.temp }}/sealed-evidence/${{ inputs.name }}/${{ inputs.name }}";
    expect(uploading).toEqual([{ d: "safe-evidence", path: words(`${dir}.sealed ${dir}.summary.json`) }]);
  });
});

describe("SEC-01: sealing", () => {
  const pass = "p".repeat(MIN_PASSPHRASE);
  function evidence() {
    const dir = mkdtempSync(join(tmpdir(), "seal-test-"));
    const run = join(dir, "run");
    mkdirSync(join(run, ".auth"), { recursive: true });
    writeFileSync(join(run, "Ban Jane Doe.png"), "jane@example.org");
    writeFileSync(join(run, ".auth", "admin.json"), "refresh-token");
    return { dir, run, out: join(dir, "out") };
  }

  it("keeps an unreadable file that only the passphrase opens, and skips session caches", async () => {
    const { dir, run, out } = evidence();
    const s = await seal({ paths: [run], outDir: out, name: "leg", passphrase: pass });
    expect(s).toMatchObject({ sealed: true, files: 1, byKind: { png: 1 } });
    expect(readdirSync(out).sort()).toEqual(["leg.sealed", "leg.summary.json"]);
    const raw = readFileSync(join(out, "leg.sealed"), "latin1") + readFileSync(join(out, "leg.summary.json"), "utf8");
    expect(raw).not.toMatch(/jane|refresh-token/i);
    await expect(open({ file: join(out, "leg.sealed"), into: join(dir, "no"), passphrase: "q".repeat(30) })).rejects.toThrow();
    await open({ file: join(out, "leg.sealed"), into: join(dir, "yes"), passphrase: pass });
    const back = join(dir, "yes", run);
    expect(readdirSync(back)).toEqual(["Ban Jane Doe.png"]);
  });

  it("without the secret, or with a guessable one, keeps the count and nothing else", async () => {
    for (const passphrase of ["", "short", "p".repeat(MIN_PASSPHRASE - 1)]) {
      const { run, out } = evidence();
      const s = await seal({ paths: [run], outDir: out, name: "leg", passphrase });
      expect(s.sealed).toBe(false);
      expect(readdirSync(out)).toEqual(["leg.summary.json"]);
      expect(readFileSync(join(out, "leg.summary.json"), "utf8")).not.toMatch(/jane/i);
    }
  });
});

describe("SEC-01: what is printed or uploaded in the clear carries no screen text", () => {
  it("a press-log line for an admin row names a place on the page, never a label or quoted text", () => {
    const [line] = rowDetailLines({
      route: "/admin?view=people",
      persona: "admin",
      documented: new Set<string>(),
      controls: [{ chain: ["Jane Doe Baton Rouge"], path: "main > button:nth-of-type(3)", result: "FAIL", why: 'error toast: "Could not ban Jane Doe"; network: 500 POST /rest/v1/rpc/ban' }],
    });
    expect(line).not.toMatch(/Jane/);
    expect(line).toContain("control at main > button:nth-of-type(3)");
    expect(line).toContain("500 POST /rest/v1/rpc/ban");
  });

  it("a row walked by any signed-in persona is redacted the same way; only the signed-out one keeps its labels", () => {
    const src = readFileSync(join(ROOT, "scripts/audit/press-every-control.mjs"), "utf8");
    const personas = [.../^\s*const PERSONAS\b[^\n]*/m.exec(src)![0].matchAll(/\b(anon|customer|helper|incomplete|admin)\b/g)].map((m) => m[1]);
    expect([...new Set(personas)].sort()).toEqual(["admin", "anon", "customer", "helper", "incomplete"]);
    for (const persona of new Set(personas)) {
      const [line] = rowDetailLines({
        route: "/messages",
        persona,
        documented: new Set<string>(),
        controls: [{ chain: ["Message Jane"], path: "main > a", result: "FAIL", why: 'error toast: "Jane is away"' }],
      });
      if (persona === "anon") expect(line).toContain('"Message Jane"');
      else expect(line, persona).not.toMatch(/Jane/);
    }
  });

  it("publicText removes account ids, whole or cut off, and keeps dates and hashes of other shapes", () => {
    const id = "4a980ec0-1b2c-4d5e-8f90-1234567890ab";
    for (const s of [`job ${id}: HTTP 403`, `GET /rest/v1/profiles?id=eq.${id}&select=x HTTP 403`, `a11y_${id.toUpperCase()} HTTP 403`, `${id}${id} HTTP 403`]) {
      expect(publicText(s), s).not.toMatch(/4a980ec0|1234567890ab/i);
      expect(publicText(s), s).toContain("HTTP 403");
    }
    for (let cut = 9; cut <= id.length; cut++) expect(publicText(`user ${id.slice(0, cut)}`), `cut at ${cut}`).toBe("user …");
    expect(publicText("run 2026-12-25 at bf4b8cb5fa")).toBe("run 2026-12-25 at bf4b8cb5fa");
  });

  it("publicText removes quoted text, markup, addresses and phone numbers", () => {
    const out = publicText(`waiting for <button aria-label="Ban Jane Doe">Jane</button> "Jane D." 'Jane' jane@example.org 225-555-0100 HTTP 403`);
    expect(out).not.toMatch(/Jane|aria-label|example\.org|555/);
    expect(out).toContain("HTTP 403");
  });

  it("a NOT CLICKABLE line names neither the element pressed nor the one covering it, wherever the message was cut", () => {
    const covering = '<p class="truncate">Jane Doe</p> from <div role="dialog">…</div> subtree intercepts pointer events';
    const admin = (why: string) =>
      rowDetailLines({ route: "/admin?view=people", persona: "admin", documented: new Set<string>(), controls: [{ chain: ["Ban"], path: "main > button", result: "FAIL", why }] })[0];
    expect(admin(covering)).not.toMatch(/Jane|Doe/);
    expect(admin(covering)).toContain("subtree intercepts pointer events");

    // Built the way press-every-control.mjs builds it, from Playwright's call log.
    const rows = ["Jane Doe", "Jane - Doe", "Jane <3 Doe", 'Jane "JD" Doe', "Jane > Doe"];
    let lines = 0;
    for (const who of rows) {
      const log = `locator.click: Timeout 16000ms exceeded.\nCall log:\n  - waiting for locator('main > button')\n    - locator resolved to <button title="Ban ${who}" type="button">${who}</button>\n  - attempting click action\n    - <p title="${who}" class="truncate">${who}</p> from <div role="dialog">${who}</div> subtree intercepts pointer events\n  - retrying click action\n    - waiting 500ms`;
      const reason = clickFailureReason(log);
      expect(reason).toMatch(/^covered: <p /);
      for (let cut = 0; cut <= log.length; cut++) {
        const line = admin(`NOT CLICKABLE (${reason}): ${log.replace(/\s+/g, " ").slice(0, cut)}`);
        expect(line, `cut at ${cut}`).not.toMatch(/Jane|Doe|JD/);
        lines++;
      }
      for (let cut = 0; cut <= covering.length; cut++) {
        const covered = `covered: ${covering.replace("Jane Doe", who).slice(0, cut)} intercepts pointer events`;
        expect(admin(`NOT CLICKABLE (${covered}): Timeout`), covered).not.toMatch(/Jane|Doe|JD/);
      }
      expect(admin(`NOT CLICKABLE (${reason}): `)).toContain("intercepts pointer events): ");
    }
    expect(lines).toBeGreaterThan(1500);
  });

  it("nested elements, a lost opening tag and quotes inside quotes leave no text either", () => {
    for (const s of [
      '<div class="row"><div>Jane</div>Doe<br>Jane</div> HTTP 403',
      "covered: Doe</p> from <div>…</div> HTTP 403",
      '<input placeholder="a > Jane" value="Doe"/> HTTP 403',
      'error toast: "Could not remove "Jane" now, Doe"; network: HTTP 403',
      'the gate did not class "Remove "Jane Doe"" as mutating, and it wrote: HTTP 403',
      "waiting for getByText('Jane O\\'Doe') HTTP 403",
      '“Jane Doe” HTTP 403',
    ]) {
      expect(publicText(s), s).not.toMatch(/Jane|Doe/);
      expect(publicText(s), s).toContain("HTTP 403");
    }
    expect(publicText('error toast: "Jane Doe is cut o')).toBe('error toast: "…"');
    // The harness's own words are untouched.
    const plain = "its record is no longer on the screen (main > button:nth-of-type(3)); 500 POST /rest/v1/rpc/ban";
    expect(publicText(plain)).toBe(plain);
  });

  it("the counts file is written before any control label is added to the report", () => {
    const src = blankComments(readFileSync(join(ROOT, "scripts/audit/press-every-control.mjs"), "utf8"));
    const counts = src.indexOf("coverage-counts.md`, lines.join");
    expect(counts).toBeGreaterThan(0);
    expect(counts).toBeLessThan(src.indexOf("## Failed presses"));
    expect(src.slice(0, counts).lastIndexOf("lines.push(`| ${r.route}")).toBeGreaterThan(0);
    // Every console line that names a control goes through logLabel.
    expect(src.split("\n").filter((l) => /console\.log\(.*"\$\{(g\.|step\.)?label\}"/.test(l))).toEqual([]);
  });

  it("the WebKit diff prints where a finding is, not the text it was read from", () => {
    const dir = mkdtempSync(join(tmpdir(), "engine-diff-"));
    const report = (name: string, screen: object) => {
      writeFileSync(join(dir, name), JSON.stringify({ screens: [{ name: "/admin", variant: "admin", status: "ok", ...screen }] }));
      return join(dir, name);
    };
    const c = report("c.json", {});
    const w = report("w.json", {
      contrastFailures: [{ text: "Jane Doe", ratio: 3.1, selector: "main > p" }],
      buttonGeometry: { siblingMismatch: ['"Message Jane" is 40px, its sibling 44px'] },
    });
    const out = join(dir, "out.json");
    const run = spawnSync("node", [join(ROOT, "scripts/audit/a11y-engine-diff.mjs"), c, w, "--out", out], { cwd: ROOT, encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("3.1:1 main > p");
    expect(run.stdout + run.stderr).not.toMatch(/Jane/);
    // The full text is kept for the encrypted artifact.
    expect(readFileSync(out, "utf8")).toMatch(/Jane Doe/);
  });

  it("request counts carry no signed-link token, address, phone number or account id", () => {
    const url = "https://x.supabase.co/storage/v1/object/sign/proof-photos/a.png?token=eyJhbGciOi.secret";
    const meter = new RequestMeter("t");
    meter.record(url, "GET", 1);
    meter.record(url, "GET", 2);
    meter.record("https://x.supabase.co/rest/v1/profiles?email=eq.jane%40example.org&phone=eq.%2B12255550100", "GET", 3);
    const text = JSON.stringify(meter.toJSON());
    expect(meter.toJSON().duplicates).toBe(1);
    expect(text).not.toMatch(/eyJ|jane|2255550100/);
    const once = shapeKey("GET /rest/v1/profiles?email=eq.jane@example.org");
    expect(once).toBe("GET /rest/v1/profiles?email=:email");
    expect(shapeKey(once)).toBe(once);
  });
});
