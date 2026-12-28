/**
 * THE MUTATION RUNNER — "every check must be shown able to fail", mechanised.
 *
 * For each guard that registers a mutation, this breaks the code the guard is
 * supposed to protect, runs ONLY that guard, and fails if the guard stayed
 * green. A guard that survives its own mutation is not a guard.
 *
 * Why mutation and not more static analysis: classes (b), (c) and (e) are not
 * statically decidable. Whether `auto-release-payment` mentioning the literal
 * "in_progress" means the sweep COVERS in_progress is a semantic question; the
 * only honest way to ask it is to remove the behaviour and see who notices.
 *
 * SAFETY IN A SHARED TREE. Two other lanes edit src/** while this runs, so:
 *   - a target with uncommitted changes is SKIPPED, loudly, never mutated;
 *   - original bytes are captured before the write and restored in `finally`,
 *     on SIGINT, on SIGTERM and on process exit;
 *   - the restore is verified byte-for-byte and a failure to restore is a
 *     hard error that names the file and the backup path.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import os from "node:os";
import { REPO, guardFiles, parseDirectives, gitIsClean, c, applyMutation, skipCensus, LIVE_PAY_SKIP_PREFIX } from "./lib.mjs";

/**
 * Vitest's CLI entry, RESOLVED rather than guessed.
 *
 * This was `path.join(REPO, "node_modules", "vitest", "vitest.mjs")`. An agent
 * worktree under `.claude/worktrees/` has an (almost) empty `node_modules` and
 * resolves its dependencies up to the main checkout, so that path does not
 * exist there: every baseline run died with MODULE_NOT_FOUND, every guard
 * looked "RED before any mutation", and the mutation phase reported
 * `inconclusive` for all of them while still exiting 0. "Every check must be
 * shown able to fail" was therefore enforced on the main checkout and in CI
 * and silently skipped in the trees where most agent work happens (measured
 * 2026-09-20: three registrations in one worktree, each green on its own).
 *
 * It also red `src/test/vacuityGate.test.ts` in any worktree — a REQUIRED
 * check failing for an environment reason rather than a code one.
 */
const VITEST_BIN = (() => {
  const local = path.join(REPO, "node_modules", "vitest", "vitest.mjs");
  if (fs.existsSync(local)) return local;
  // Resolve the PACKAGE, then join the CLI entry: `vitest/vitest.mjs` is not
  // one of vitest's `exports` subpaths, so asking for it directly throws
  // ERR_PACKAGE_PATH_NOT_EXPORTED. `vitest/package.json` is.
  try {
    const pkg = createRequire(path.join(REPO, "package.json")).resolve("vitest/package.json");
    const hoisted = path.join(path.dirname(pkg), "vitest.mjs");
    if (fs.existsSync(hoisted)) return hoisted;
  } catch { /* fall through to the local path, so the spawn names what it looked for */ }
  return local;
})();

/**
 * Playwright's CLI entry, RESOLVED the same way VITEST_BIN is, for the same
 * reason: `path.join(REPO, "node_modules", "@playwright", "test", "cli.js")`
 * does not exist in an agent worktree's near-empty `node_modules`, where npm
 * hoists dependencies up to the main checkout instead. Every Playwright-guard
 * mutation then died with MODULE_NOT_FOUND, was reported "guard is RED before
 * any mutation", and scored `inconclusive` — the identical failure mode
 * VITEST_BIN above exists to fix, just on the e2e half of the gate. Measured
 * 2026-09-23: docs/OPEN.md Q297's registration (the only Playwright mutation
 * touched by that fix) came back `inconclusive` in a fresh agent worktree with
 * this exact MODULE_NOT_FOUND, and `killed` once resolved this way.
 */
const PLAYWRIGHT_CLI = (() => {
  const local = path.join(REPO, "node_modules", "@playwright", "test", "cli.js");
  if (fs.existsSync(local)) return local;
  try {
    const pkg = createRequire(path.join(REPO, "package.json")).resolve("@playwright/test/package.json");
    const hoisted = path.join(path.dirname(pkg), "cli.js");
    if (fs.existsSync(hoisted)) return hoisted;
  } catch { /* fall through to the local path, so the spawn names what it looked for */ }
  return local;
})();

const live = new Map(); // abs path -> original bytes

function restoreAll() {
  for (const [abs, bytes] of live) {
    try {
      fs.writeFileSync(abs, bytes);
    } catch (e) {
      process.stderr.write(`FAILED TO RESTORE ${abs}: ${e.message}\n`);
    }
  }
  live.clear();
}
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { restoreAll(); process.exit(130); });
process.on("exit", restoreAll);
process.on("uncaughtException", (e) => { restoreAll(); throw e; });

/**
 * A KILLED SPAWN IS NOT A VERDICT.
 *
 * `spawnSync({ timeout })` kills the child with SIGTERM when the budget runs
 * out, and the run then exits NON-ZERO. The mutation phase reads non-zero as
 * "the guard noticed", so a run that simply ran out of wall clock was scored
 * `killed` — a green verdict manufactured out of a timeout, with the guard
 * having observed nothing at all.
 *
 * Found 2026-09-21 on the Playwright path, where it is worst: a full overlay
 * sweep is ~22 minutes against a 900s budget, so EVERY mutation of it would
 * have "passed". The same channel exists on the vitest path at 180s. This is
 * the third way this gate has manufactured a proof it never performed, after
 * the unescaped-`||` parse bug and the batched-baseline/solo-mutation split —
 * all three shaped the same way: something that is not evidence being read as
 * evidence because it happened to be non-zero.
 *
 * A timeout is `inconclusive`, which is already a hard failure. The honest
 * answer when nothing was observed.
 */
export function timedOut(r) {
  return r.error?.code === "ETIMEDOUT" || r.signal === "SIGTERM" || r.signal === "SIGKILL";
}

/**
 * How much output one child may print. OUTPUT CAPACITY, NOT A TIME BUDGET.
 *
 * Node's default is 1 MiB, and a child that passes it is killed with SIGTERM.
 * One `npm run build` prints about 1.9 MB (measured 2026-12-25), and it reaches
 * this runner from the rebuild and again through Playwright's webServer. So
 * most e2e baselines died 25-100s in, reported as "KILLED at the 900s spawn
 * budget" with no test run (issue #2894).
 */
const SPAWN_MAX_BUFFER = 64 * 1024 * 1024;

/** The only way this file starts a child: src/test/vacuitySpawnOutputFits.test.ts. */
export function spawnCaptured(cmd, args, opts) {
  return spawnSync(cmd, args, { cwd: REPO, encoding: "utf8", ...opts, maxBuffer: SPAWN_MAX_BUFFER });
}

/** Killed for printing too much. `timedOut` is true for it as well: nothing was observed. */
export function overflowed(r) {
  return r.error?.code === "ENOBUFS";
}

/** Which limit killed the child. `budgetWhy` is the wording for a real time limit. */
export function killedWhy(r, budgetWhy) {
  return overflowed(r)
    ? `KILLED for printing more than ${SPAWN_MAX_BUFFER / 1024 / 1024} MiB of output (ENOBUFS), not for time: ` +
        `it did not finish, so nothing was observed either way. Find what prints that much.\n`
    : budgetWhy;
}

/**
 * The last `n` lines that can say WHY a run was red.
 *
 * `runPlaywright` returns stdout + stderr, and with PLAYWRIGHT_WEB_SERVER=1 the
 * webServer's build warnings arrive on stderr, AFTER the reporter's output. A
 * plain `.slice(-25)` therefore kept 25 lines of `[WebServer]` Tailwind/Vite
 * warnings and dropped the failing test's error: measured on PR #1809
 * (2026-09-26), where e2e/prod-audit/shell-spacing.spec.ts came back
 * "RED before any mutation" three runs in a row with no reason printed (OPEN.md
 * Q438; also Q432, run 36215687625). Server chatter is dropped first, so the
 * reason is what is kept.
 */
export function failureTail(out, n = 25) {
  const lines = String(out ?? "")
    .trim()
    .split("\n")
    .filter((l) => !/^\s*\[WebServer\]/.test(l));
  const tail = lines.slice(-n);
  // A Playwright failure prints its assertion first and then a long list of
  // attachment paths, so the last n lines can still be all paths (measured on
  // the next PR #1809 run: "2 failed" and screenshots, no Expected/Received).
  // Keep the first failure's own block too: from its "  1) [project] ›" header
  // up to the attachments.
  // Every failure's own block, not only the first: PR #1809's gate printed
  // shell-spacing.spec.ts:148's assertion and nothing at all for :297.
  const starts = lines.flatMap((l, i) => (/^\s*\d+\) \[[^\]]+\] ›/.test(l) ? [i] : []));
  if (!starts.length || lines.length - starts[0] <= n) return tail.join("\n");
  const blocks = [];
  for (const start of starts.slice(0, 4)) {
    for (const l of lines.slice(start, start + 40)) {
      if (/^\s*attachment #\d+:/.test(l)) break;
      blocks.push(l);
    }
  }
  return [...blocks, "      …", ...tail].join("\n");
}

function runVitest(guards, extraEnv = {}) {
  const list = Array.isArray(guards) ? guards : [guards];
  const r = spawnCaptured(
    process.execPath,
    [VITEST_BIN, "run", "--silent=true", "--maxWorkers=1", ...list],
    {
      env: { ...process.env, ...extraEnv, LH_VACUITY_TRACE: "", CI: "1" },
      timeout: 180_000,
    },
  );
  const out = (r.stdout || "") + (r.stderr || "");
  if (timedOut(r)) {
    return {
      green: false,
      timedOut: true,
      out: `vitest run of ${list.join(", ")}: ` +
        killedWhy(r, `KILLED at the 180s spawn budget — it did not finish, so nothing was observed either way.\n`) +
        out.slice(-2000),
    };
  }
  return { green: r.status === 0, out };
}

/**
 * PLAYWRIGHT GUARDS. `runVitest` cannot execute a spec under `e2e/` — vitest's
 * `include` does not match it, so the run dies with "No test files found",
 * exit 1, and every e2e registration came back `inconclusive`: the gate
 * reporting "nothing proven" for the 60 specs that cover the rendered app.
 * Registering a mutation the gate cannot run is the same "green while blind"
 * defect one level up, so e2e guards are dispatched to the Playwright CLI.
 *
 * THE TRAP THIS EXISTS TO AVOID. The happy-path project loads the app from
 * `vite preview` of `dist/`, NOT from `src/`. Mutating a source file and
 * running the spec therefore tests the PREVIOUS bundle, and every mutation
 * would report SURVIVED for a reason that has nothing to do with the spec.
 * So a mutation whose target is bundle-affecting (anything under `src/`)
 * forces `npm run build` before the spec runs. `PLAYWRIGHT_WEB_SERVER=1` with
 * CI unset means the config's webServer block reuses the already-running
 * preview instead of rebuilding a second time; vite preview stats each file
 * per request, so the fresh `dist/` is picked up without a restart.
 *
 * One browser at a time: e2e/globalSetup.ts takes ~/.lh-browser.lock, and
 * these runs are sequential by construction.
 */
export const isPlaywrightGuard = (rel) => rel.startsWith("e2e/");

/** Bundle-affecting: the browser only sees it after a rebuild. */
/**
 * Does mutating `target` change what `vite preview` serves out of `dist/`?
 *
 * A Playwright spec loads the built bundle, so a mutation that never reaches
 * `dist/` tests the PREVIOUS build and comes back SURVIVED — a confident wrong
 * answer, and the worst kind this gate can give.
 *
 * This was `target.startsWith("src/")`, which is most of the truth and not all
 * of it. `tailwind.config.ts`, `vite.config.ts`, `index.html` and the postcss
 * config all shape the bundle and none of them live under `src/`. Found
 * 2026-09-21 by a lane that went to register a dock-clearance mutation against
 * `tailwind.config.ts`, worked out it would have been scored false-SURVIVED,
 * and stopped rather than register a guess.
 *
 * Erring toward rebuilding is the safe direction: a needless rebuild costs
 * ~60-90s, a missed one invents a result.
 */
const BUNDLE_AFFECTING = [
  /^src\//,
  /^index\.html$/,
  /^tailwind\.config\.[cm]?[jt]s$/,
  /^vite\.config\.[cm]?[jt]s$/,
  /^postcss\.config\.[cm]?[jt]s$/,
  /^package(-lock)?\.json$/,
  /^public\//,
];
export const needsRebuild = (target) => BUNDLE_AFFECTING.some((re) => re.test(target));

/*
 * Which playwright project runs a guard: the FIRST project in
 * playwright.config.ts whose own testDir holds the spec, else "chromium".
 * Read from the config, not a hand list: the list missed
 * job-status-fixtures, canary and privacy, so their guards ran under
 * chromium, whose testIgnore drops them — "No tests found", a red baseline,
 * and an INCONCLUSIVE vacuity on main (nightly-red #1794 follow-up).
 */
export const projectsFromConfig = (src) => {
  const out = [];
  const re = /name:\s*"([^"]+)"|testDir:\s*"\.\/(e2e\/[^"]+)"/g;
  let name = null;
  for (const m of src.matchAll(re)) {
    if (m[1]) name = m[1];
    else if (name && m[2] !== "e2e") { out.push({ name, dir: m[2].replace(/\/$/, "") }); name = null; }
  }
  return out;
};
export const pwProjectFor = (rel, projects) =>
  projects.find((p) => rel.startsWith(p.dir + "/"))?.name ?? "chromium";
let projectsCache;
const PW_PROJECT = (rel) => {
  projectsCache ??= projectsFromConfig(fs.readFileSync(path.join(REPO, "playwright.config.ts"), "utf8"));
  return pwProjectFor(rel, projectsCache);
};

/*
 * The rebuild carries the VITE_* fallbacks ITSELF.
 *
 * `.env` is gitignored, so a fresh `git worktree add` — where every agent lane
 * works — does not have one. vite.config.ts throws from `buildStart` when
 * VITE_SUPABASE_URL is missing (a deliberate guard: without it supabase-js
 * throws and React never mounts, i.e. a white screen with no error). So a
 * rebuild that inherits only `process.env` FAILS in exactly the environment
 * this gate is supposed to work in, every `src/`-targeted e2e mutation comes
 * back with a red baseline, and the verdict is `inconclusive` for a reason
 * that has nothing to do with any guard.
 *
 * These are the same publishable/anon values playwright.config.ts already
 * hands its webServer block — public by design, in every shipped bundle, RLS
 * is the real boundary — so the two builds agree instead of one silently
 * having credentials the other lacks.
 */
const BUILD_ENV = {
  VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL || "https://fncmgoasalhdgfwzhsqa.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY:
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_iYs06Xj5G6Q_ezqzrSncTw_J1EiENRP",
};

function runBuild(timeoutMs = 600_000) {
  const r = spawnCaptured("npm", ["run", "build"], {
    timeout: Math.min(600_000, timeoutMs),
    env: { ...process.env, ...BUILD_ENV, CI: "" },
  });
  return buildResult(r);
}

export function buildResult(r) {
  const why = timedOut(r) ? killedWhy(r, "KILLED at its time budget: the build did not finish.\n") : "";
  return { ok: r.status === 0, timedOut: timedOut(r), why, out: (r.stdout || "") + (r.stderr || "") };
}

/**
 * The run result when the rebuild did not succeed. A build that was KILLED must
 * carry `timedOut`: without it the mutation phase read "not green" as "the guard
 * noticed" and scored `killed` for a spec that never started.
 */
export function rebuildFailed(b) {
  return {
    green: false,
    timedOut: b.timedOut,
    out: "npm run build FAILED before the spec ran:\n" + b.why + b.out.slice(-4000),
  };
}

/**
 * Env a spec needs before it will RUN ITS OWN TESTS.
 *
 * Several suites gate themselves behind a variable so they do not run on every
 * push — `const d = process.env.RUN_EMPTY_SWEEP ? test.describe :
 * test.describe.skip`. Without it they collect their tests and skip all of
 * them, and Playwright exits 0. To this gate a spec that skipped everything is
 * indistinguishable from a spec that passed, so a mutation against it comes
 * back SURVIVED for an environment reason and the guard looks hollow when it
 * is not.
 *
 * Measured 2026-09-21: `empty-state-sweep` (138 tests) and `error-state-sweep`
 * (276 tests) both do this, and both ARE wired into CI (ui-sweep.yml sets the
 * vars) — so the coverage was fine and only the PROVABILITY was missing. A
 * lane correctly refused to register a mutation it knew would be scored
 * wrongly, and equally refused to `@mutate-exempt` them, which would have
 * retired two real guards from the burn-down.
 *
 * `--list` cannot detect this: it collects identically with the gate on or off.
 */
function specGateEnv(guard) {
  const GATES = {
    "e2e/happy-path/empty-state-sweep.spec.ts": { RUN_EMPTY_SWEEP: "1" },
    // SCOPED, for the same reason overlay-sweep is. The full sweep is 276 tests
    // at --workers=1 and was measured reaching only 209 when spawnSync's 900s
    // timeout hit — so an unscoped mutation here is scored on the TIMEOUT, which
    // used to read as `killed` and is now `inconclusive`. One role and the error
    // pass exercise the same assertion code path as all four variants, which is
    // what the mutation proves.
    "e2e/happy-path/error-state-sweep.spec.ts": {
      RUN_ERROR_SWEEP: "1",
      ERROR_SWEEP_ROLES: "customer",
      ERROR_SWEEP_MODES: "error",
    },
    // Found 2026-09-21 by selfGatedSpecsAreRunnable, not by anyone reading the
    // tree: ~91 components in src/ render an overlay and none was ever audited
    // until this sweep existed.
    // …and SCOPED. A full overlay sweep is 66 routes at up to 40 button clicks
    // each — measured at ~70 minutes, which is FIVE TIMES the 900s spawnSync
    // timeout above. A timed-out run exits non-zero, and a non-zero run under
    // mutation scores as `killed`, so registering this spec unscoped would have
    // manufactured a green verdict out of a timeout without the guard having
    // noticed anything. The two routes below are the ones the registered
    // mutations act on; the assertion code path is identical at 2 routes and at
    // 66, which is what the mutation is proving.
    "e2e/happy-path/overlay-sweep.spec.ts": {
      RUN_OVERLAY_SWEEP: "1",
      OVERLAY_SWEEP_ROUTES: "/home,/browse",
    },
    "e2e/happy-path/appstore-screenshots.spec.ts": { RUN_APPSTORE_SHOTS: "1" },
    // SCOPED, third of its kind and for the same reason as the two sweeps
    // above. The full prod sweep is 149 tests (`--list`, 2026-09-21) — every
    // anon screen, then the whole authed catalog twice (poster and helper),
    // then job detail in all eight statuses, then the admin surface — each one
    // a fresh context, a sign-in, a page load against prod Supabase and a full
    // axe run.
    //
    // NOT SCOPED, and the claim that it had to be was WRONG. This carried
    // `SWEEP_ROUTES: "/login"` on the stated grounds that the spec "does not
    // finish inside the 900s spawnSync budget". Measured 2026-09-21 rather than
    // assumed: 148 of 149 tests pass in 552 SECONDS — comfortably inside the
    // budget. The scoping narrowed the proof from 148 screens to 1 for no
    // reason, which is its own small version of the defect this whole row
    // exists to remove: a guard weakened on an unmeasured belief.
    //
    // A runtime estimate is a measurement, not an intuition. `--list` gives the
    // test count and says nothing about wall clock; 149 axe runs sounded like
    // too many and were not.
    /* SCOPED, and unlike a11y-prod's the claim is MEASURED: the full spec takes
       3705 SECONDS — just over an hour — against the 900s spawnSync budget.
       Four times over, so a mutation run here would be scored on the timeout.
       (a11y-prod carried the same justification on an unmeasured belief and
       turned out to finish in 552s; its scoping is gone. Same sentence, one
       true and one false, which is the argument for measuring rather than
       estimating: `--list` gives a COUNT and says nothing about wall clock.)
       94 tests: 29 whole-form sweeps, 14 targeted rules, 51 explore passes,
       each a fresh context and a sign-in against prod. `MESSY_INPUT_SCOPE` is a
       regex on the test title, and the spec declares everything else SKIPPED so
       `--list` and the reported inventory are unchanged; this pins the one
       targeted rule the registered mutation acts on. */
    "e2e/prod-audit/messy-input.spec.ts": { MESSY_INPUT_SCOPE: "^login: " },
  };
  return GATES[guard] ?? {};
}

/** Playwright's per-run spawn budget; a leg's remaining time budget (Q1426) can only lower it. */
const PW_SPAWN_MS = 900_000;

function runPlaywright(guard, { rebuild = false, timeoutMs = PW_SPAWN_MS } = {}) {
  const startedAt = Date.now();
  const left = () => Math.max(1_000, timeoutMs - (Date.now() - startedAt));
  if (rebuild) {
    const b = runBuild(left());
    if (!b.ok) return rebuildFailed(b);
  }
  // The JSON report is read only to learn WHY tests skipped (Q1144). In CI the
  // output is a public log of a live-site run, so `line` is not used there (SEC-01).
  const jsonDir = fs.mkdtempSync(path.join(os.tmpdir(), "vacuity-pw-"));
  const jsonOut = path.join(jsonDir, "report.json");
  const r = spawnCaptured(
    process.execPath,
    [PLAYWRIGHT_CLI,
     "test", guard, `--project=${PW_PROJECT(guard)}`, process.env.CI ? "--reporter=./e2e/reporters/publicReporter.ts,json" : "--reporter=line,json", "--workers=1"],
    {
      timeout: Math.min(PW_SPAWN_MS, left()),
      env: {
        ...process.env,
        PLAYWRIGHT_JSON_OUTPUT_NAME: jsonOut,
        PLAYWRIGHT_WEB_SERVER: "1",
        ...BUILD_ENV,
        ...specGateEnv(guard),
        // NOT CI: `reuseExistingServer: !CI` is what stops a second build.
        CI: "",
        LH_VACUITY_TRACE: "",
      },
    },
  );
  // stderr FIRST: the webServer's build log arrives on stderr after the
  // reporter's lines, and every reader of `out` keeps only its tail, so the
  // other order reported 25 lines of vite warnings and not the failed
  // assertion (activity-loading-reserve.spec.ts, PR #1797, 2026-09-25).
  const out = (r.stderr || "") + (r.stdout || "");

  if (timedOut(r)) {
    // Q1426: a leg's --budget-minutes can cut the spawn below 900s; say which limit hit.
    const budgetWhy =
      timeoutMs < PW_SPAWN_MS
        ? `${guard} was KILLED when this e2e leg's --budget-minutes ran out (Q1426): it did not finish, so ` +
          `nothing was observed either way. The leg stopped before its job timeout so the shared accounts ` +
          `are released with a result; re-size the legs (run.mjs E2E_COST / E2E_LEGS) from the baseline timings above.\n`
        : `${guard} was KILLED at the 900s spawn budget — it did not finish, so nothing was ` +
          `observed either way. Scope it down in specGateEnv (the sweeps take ` +
          `OVERLAY_SWEEP_ROUTES / EMPTY_SWEEP_ROLES / ERROR_SWEEP_ROLES) so the mutated code path ` +
          `runs inside the budget. The assertion being proven is identical at 2 routes and at 66.\n`;
    return { green: false, timedOut: true, out: killedWhy(r, budgetWhy) + out.slice(-3000) };
  }

  /*
   * A RUN WHERE EVERYTHING SKIPPED IS NOT A PASS — and scored as one it
   * produces a FALSE SURVIVED, which convicts a good spec of being hollow.
   *
   * Playwright exits 0 when every test skips. Two ways that happens here, both
   * measured today:
   *   - a spec self-gates on an env var (handled by specGateEnv above);
   *   - a spec calls `test.skip()` because its fixture could not authenticate.
   *     `sessionsAvailable()` reads `.env`, which is gitignored, so a fresh
   *     `git worktree add` has none — and every session-gated spec skips. A
   *     lane hit exactly this: the registration came back SURVIVED in about a
   *     minute, and one `ln -s` of `.env` turned the identical directive into
   *     `killed`.
   *
   * The runner cannot otherwise tell "the guard did not notice" from "the
   * guard did not run". Reporting it as not-green makes the mutation phase
   * call it `inconclusive`, which is already a hard failure — the honest
   * answer when nothing was observed.
   */
  const m = /(\d+)\s+skipped/.exec(out);
  const ranSomething = /\b(\d+)\s+(passed|failed)\b/.test(out);
  let census = null;
  try {
    census = skipCensus(JSON.parse(fs.readFileSync(jsonOut, "utf8")));
  } catch {
    // No report (a build failure before Playwright started): nothing to read.
  } finally {
    fs.rmSync(jsonDir, { recursive: true, force: true });
  }
  if (r.status === 0 && m && !ranSomething && census?.allLivePay) {
    return {
      green: false,
      allSkipped: true,
      livePay: true,
      out:
        `EVERY test in ${guard} SKIPPED (${census.tests}) with the justified live-Stripe reason ` +
        `("${LIVE_PAY_SKIP_PREFIX}…"): its fixture needs a paid job, which cannot be minted before launch.`,
    };
  }
  if (r.status === 0 && m && !ranSomething) {
    return {
      green: false,
      allSkipped: true,
      out:
        `EVERY test in ${guard} SKIPPED (${m[1]}), and Playwright exits 0 when that happens — so this ` +
        `run observed nothing. Commonest cause in a fresh worktree: no .env, so the session fixture ` +
        `cannot authenticate and every session-gated test skips. Symlink .env from the main checkout ` +
        `and re-run.\n` + out.slice(-2000),
    };
  }
  return { green: r.status === 0, out };
}

/** Dispatch one guard to the engine that can actually execute it. */
function runGuard(guard, { rebuild = false, timeoutMs } = {}) {
  return isPlaywrightGuard(guard) ? runPlaywright(guard, { rebuild, timeoutMs }) : runVitest([guard]);
}

/** Collect every registered mutation, plus every registration error. */
/**
 * `--only <guard>[,<guard>...]` (index.mjs): exactly these guard files'
 * registrations. A named guard with no registration, or an empty list, is an
 * error: a filter that matched nothing must never read as a clean run.
 */
export function selectOnly(mutations, only) {
  const errors = [];
  if (!only.length) errors.push("--only was given no guard file");
  for (const g of only)
    if (!mutations.some((m) => m.guard === g)) errors.push(`--only names ${g}, which registers no @mutate line`);
  return { scoped: mutations.filter((m) => only.includes(m.guard)), errors };
}

/**
 * Which CI job runs a registration (Q551). A Playwright guard (a spec under
 * e2e/) signs in as the shared prod test accounts, so vacuity.yml runs it in
 * its own job that holds `prod-lifecycle-shared-accounts`; every other guard is
 * plain vitest and runs in the job that holds no credentials.
 */
export const kindOf = (m) => (isPlaywrightGuard(m.guard) ? "e2e" : "unit");

/** `kind` is "e2e", "unit" or "all" (no filter). */
export function selectKind(mutations, kind) {
  return kind === "all" ? mutations : mutations.filter((m) => kindOf(m) === kind);
}

/**
 * THE E2E LEGS (Q1270, re-sized Q1426). The job that runs the Playwright
 * registrations holds the shared test accounts, where no holder may take
 * longer than an hour (sharedAccountLockJobsAreShort.test.ts). So vacuity.yml
 * runs them in E2E_LEGS sequential legs, each its own lock job under 60
 * minutes, and each leg takes `--shard k/E2E_LEGS` of the set.
 *
 * Q1426: four legs were sized at "~98 s a registration" (a push-run average),
 * which no full run ever measured. The first full run in legs, scheduled run
 * 38145674494 on 2026-10-11, had legs 1-3 CANCELLED at their 57-minute timeout
 * with almost nothing proven: runMutations runs EVERY guard file's unmutated
 * BASELINE before the first mutation, and those baseline phases alone took
 * 52.9, 51.7 and 47.6 minutes (18, 20 and 19 guard files). So a leg's cost is
 * per guard FILE (a full green spec run) plus per registration (a mutated run,
 * which usually fails fast), not registrations x 98 s. E2E_COST below holds
 * those measurements; legs are balanced on them, and
 * src/test/vacuityE2eLegs.test.ts fails when any leg's estimate does not fit
 * its timeout with margin.
 *
 * A guard FILE never splits across legs (its registrations share one spec's
 * baseline, and a leg is easier to read by file). Files go to the lightest leg
 * by estimated minutes, costliest first, ties by name, ties in load to the
 * lower leg, so the same set always lands the same way and scope.mjs and the
 * gate agree.
 */
// 9 on 2026-10-12: the batch trains' new e2e registrations put leg 5 at ~38.6 min
// against a 37.4 limit (vacuityE2eLegs.test.ts); a ninth leg job was added.
export const E2E_LEGS = 9;

/**
 * Measured minutes (Q1426, vacuity run 38145674494, 2026-10-11, legs 1-3 job
 * logs). Refresh from the per-baseline timings index.mjs now prints
 * ("baseline <guard>: green in Ns") when a full run disagrees.
 */
export const E2E_COST = {
  // Checkout to the gate step: 1.3-1.5 min in each of legs 1-4 (2026-10-11).
  setupMinutes: 2,
  // One green baseline run of a guard file, first-run build included: on
  // 2026-10-11 the baseline phases took 51.7 min over 20 files (leg 2), 47.6 over 19 (leg 3)
  // and 36.9 over the 17 files beside a11y-prod (leg 1): 2.43 min a file.
  baselineMinutes: 2.5,
  // One mutated run: the 15 mutated runs those legs finished (2026-10-11) averaged 38 s
  // (8 to 118 s; a killed run stops at its first failing test).
  mutationMinutes: 0.65,
  // Specs measured far above the average: every run of them, baseline or
  // mutated, is costed at this. a11y-prod on 2026-10-11: 121 tests in 7.9 min (leg 1, which
  // ran it twice: red baseline and its retry).
  heavySpecMinutes: { "e2e/a11y-prod/a11y-prod.spec.ts": 8 },
};

/** Estimated minutes of ONE Playwright run of `guard` (a baseline or a mutation). */
export function e2eRunMinutes(guard, isMutation = false) {
  if (!isPlaywrightGuard(guard)) return isMutation ? UNIT_COST.mutationMinutes : UNIT_COST.baselineMinutes;
  const heavy = E2E_COST.heavySpecMinutes[guard];
  if (heavy) return heavy;
  return isMutation ? E2E_COST.mutationMinutes : E2E_COST.baselineMinutes;
}

/** Estimated minutes for a guard file's whole share of a leg: its baseline plus each registration's mutated run. */
export function e2eFileMinutes(guard, registrations) {
  return e2eRunMinutes(guard) + registrations * e2eRunMinutes(guard, true);
}

/**
 * THE UNIT LEGS (ERR-09). The weekly full set ran every vitest registration in
 * one job: run 52104096473 (2026-12-27, job 161111726454) spent 250 of its 300
 * minutes on the unmutated baselines and was cancelled 1,044 mutations into
 * 32,908, so twelve guards had gone vacuous unseen in the part it did reach and
 * nobody knew about the rest. They hold no shared account, so vacuity.yml runs
 * UNIT_LEGS legs at once, each `--shard k/UNIT_LEGS` with --budget-minutes: a leg
 * that runs long stops itself red, with its verdicts, instead of being cancelled.
 * src/test/vacuityUnitLegs.test.ts holds the estimate to the budget.
 */
export const UNIT_LEGS = 12;

/** Measured on that job (2026-12-27): 5,751 baselines in 250 min; 1,044 mutated runs in 48 min. */
export const UNIT_COST = { baselineMinutes: 0.044, mutationMinutes: 0.047 };

/** Estimated minutes of one guard file: its baseline run plus one run per registration. */
export function fileMinutes(guard, registrations) {
  if (isPlaywrightGuard(guard)) return e2eFileMinutes(guard, registrations);
  return UNIT_COST.baselineMinutes + registrations * UNIT_COST.mutationMinutes;
}

export function shardOf(mutations, n) {
  const byGuard = new Map();
  for (const m of mutations) byGuard.set(m.guard, (byGuard.get(m.guard) ?? 0) + 1);
  const files = [...byGuard.entries()]
    .map(([guard, count]) => [guard, fileMinutes(guard, count)])
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const load = Array.from({ length: n }, () => 0);
  const legOf = new Map();
  for (const [guard, minutes] of files) {
    let best = 0;
    for (let i = 1; i < n; i++) if (load[i] < load[best]) best = i;
    load[best] += minutes;
    legOf.set(guard, best + 1);
  }
  return legOf;
}

/** Estimated minutes of each of `n` legs' gate step (setup excluded), in leg order. */
export function legEstimates(mutations, n) {
  const legOf = shardOf(mutations, n);
  const byGuard = new Map();
  for (const m of mutations) byGuard.set(m.guard, (byGuard.get(m.guard) ?? 0) + 1);
  const out = Array.from({ length: n }, () => 0);
  for (const [guard, count] of byGuard) out[legOf.get(guard) - 1] += fileMinutes(guard, count);
  return out;
}

/** The registrations leg `k` (1-based) of `n` runs. */
export function selectShard(mutations, k, n) {
  if (!Number.isInteger(n) || n < 1 || !Number.isInteger(k) || k < 1 || k > n) throw new Error(`bad shard ${k}/${n}`);
  const legOf = shardOf(mutations, n);
  return mutations.filter((m) => legOf.get(m.guard) === k);
}

/**
 * The registrations a run mutates, before the e2e/unit split: `--only` names
 * exact guard files, `all` is the weekly full set, and otherwise what changed
 * (`changed` is lib.changedFiles(); null means no git/base, so the full set).
 * ONE function, called by index.mjs (the gate) and scope.mjs (the CI job that
 * decides whether the locked e2e job is needed at all), so they cannot disagree.
 */
export function scopeMutations(mutations, { all = false, only = null, report = false, changed = null } = {}) {
  if (only) {
    const sel = selectOnly(mutations, only);
    return { scoped: sel.scoped, errors: sel.errors };
  }
  if (all || report) return { scoped: mutations, errors: [] };
  return {
    scoped: changed ? mutations.filter((m) => changed.has(m.guard) || changed.has(m.target)) : mutations,
    errors: [],
  };
}

export function collectMutations(guards = guardFiles()) {
  const mutations = [];
  const errors = [];
  const exemptions = [];
  // One read per target file for this call (27k registrations hit a few hundred files; reading each target once per
  // registration made vacuityE2eIsLocked's three scope.mjs runs outlast its 20 s timeout in CI). Nothing is written
  // while this runs, so a cached copy is the file as it is.
  const sources = new Map();
  const readTarget = (abs) => {
    let src = sources.get(abs);
    if (src === undefined) {
      src = fs.readFileSync(abs, "utf8");
      sources.set(abs, src);
    }
    return src;
  };
  for (const g of guards) {
    const { mutations: ms, exemptions: es } = parseDirectives(g);
    exemptions.push(...es);
    for (const m of ms) {
      if (m.malformed) {
        errors.push(
          m.tooManyFields
            ? `${g}:${m.line} @mutate has an UNESCAPED "|" inside a field — escape every literal pipe as \\| . ` +
              `Left as-is the parser would keep only the text before the 2nd and 3rd pipes, splice unparseable ` +
              `code into the target, and score the guard's failure to load as "killed" — a proof that never ran: ${m.raw}`
            : `${g}:${m.line} malformed @mutate — need "<file> | <find> | <replace>": ${m.raw}`,
        );
        continue;
      }
      const abs = path.join(REPO, m.target);
      if (!fs.existsSync(abs)) {
        errors.push(`${g}:${m.line} @mutate target does not exist: ${m.target}`);
        continue;
      }
      if (m.find === m.replace) {
        errors.push(`${g}:${m.line} @mutate is a no-op (find === replace)`);
        continue;
      }
      const src = readTarget(abs);
      const n = src.split(m.find).length - 1;
      if (n === 0) {
        errors.push(`${g}:${m.line} @mutate find-string is not in ${m.target}: ${JSON.stringify(m.find)}`);
        continue;
      }
      if (n > 1) {
        errors.push(
          `${g}:${m.line} @mutate find-string occurs ${n}× in ${m.target} — ambiguous, make it unique: ${JSON.stringify(m.find)}`,
        );
        continue;
      }
      mutations.push(m);
    }
  }
  return { mutations, errors, exemptions };
}

/**
 * The e2e leg's time budget (Q1426). `fits(guard, isMutation)` says whether
 * that run's estimated minutes (E2E_COST) fit before `deadline` (ms epoch, null
 * = no budget); once one does not, nothing after it fits either, so a leg
 * stops in order rather than picking small runs out of the tail. `timeoutMs()`
 * caps a spawn so no run outlives the deadline.
 */
export function legBudget(deadline, now = Date.now) {
  const remainingMs = () => (deadline == null ? Infinity : deadline - now());
  let spent = false;
  return {
    fits(guard, isMutation = false) {
      if (!spent && remainingMs() < e2eRunMinutes(guard, isMutation) * 60_000) spent = true;
      return !spent;
    },
    timeoutMs: () => Math.min(PW_SPAWN_MS, remainingMs()),
  };
}

export function runMutations(mutations, { onResult, allowDirty = false, deadline = null } = {}) {
  const results = [];
  /*
   * A LEG THAT RUNS OUT OF TIME STOPS ITSELF (Q1426). vacuity.yml's e2e legs
   * hold the shared prod accounts; a leg GitHub cancels at its timeout holds
   * them for the whole hour and reports nothing (run 38145674494: three legs,
   * 57 min each, almost no verdicts). With `deadline` (ms epoch, index.mjs
   * --budget-minutes) no Playwright run starts unless its estimated minutes
   * (E2E_COST) fit before it, and no run may outlive it. Everything not run is
   * INCONCLUSIVE, which fails the gate: red, with every verdict it did reach,
   * and the accounts let go before the job timeout. Nothing is skipped quietly.
   */
  const { fits, timeoutMs: pwTimeout } = legBudget(deadline);
  const budgetWhy = () =>
    `not run: this leg's --budget-minutes ran out before this run could fit (Q1426); the leg stops before its job ` +
    `timeout so its verdicts are kept and the shared accounts released. Re-size the legs (run.mjs E2E_LEGS / UNIT_LEGS).`;
  const budgetOut = new Set();

  /*
   * THE BASELINE MUST RUN THE GUARD THE SAME WAY THE MUTATION WILL — ALONE.
   *
   * This used to take ONE batched vitest run over every guard and only narrow
   * to individual runs when that batch came back red, to avoid "running each
   * guard twice for no information". There IS information in the second run,
   * and skipping it manufactured fake kills:
   *
   *   baseline:  runVitest([...all guards])   <- batched, GREEN
   *   mutation:  runGuard(one guard)          <- ALONE,   red
   *   verdict:   killed
   *
   * A guard that is green in a batch and red on its own — a warm module cache
   * for a React.lazy import, a global another spec happens to set, an
   * ordering dependency — fails the mutated run for a reason that has nothing
   * to do with the mutation, and is scored as a proof. That is the same
   * "reported a proof it had not performed" defect as the unescaped-`||`
   * parse bug above, arriving through a different door.
   *
   * Measured 2026-09-21: src/components/admin/adminStalledJobsWiring.test.tsx
   * passes in the suite and fails standing alone (its lazily-mounted queue
   * needs longer than findBy's 1s default once the module cache is cold). Any
   * registration on it would have scored a fake kill.
   *
   * So: one solo run per guard, and the cost is accepted. The gate normally
   * mutates only the registrations changed since origin/main, where this is a
   * handful of runs; the full sweep is weekly and has the wall clock.
   */
  const guards = [...new Set(mutations.map((m) => m.guard))];
  const livePaySkipped = new Set();
  const baselineRed = new Set();
  const baselineWhy = new Map();
  // Playwright guards cannot be batched into one vitest invocation; each is
  // its own CLI run against the built preview.
  const pw = guards.filter(isPlaywrightGuard);
  const vt = guards.filter((g) => !isPlaywrightGuard(g));
  for (const g of vt) {
    if (!fits(g, false)) {
      budgetOut.add(g);
      continue;
    }
    const r = runVitest([g]);
    if (r.green) continue;
    baselineRed.add(g);
    baselineWhy.set(g, failureTail(r.out));
  }
  /*
   * A guard red ALONE but green TOGETHER is its own finding, not just a skip:
   * it means that guard's green in CI is borrowed from whatever else the suite
   * happened to load first. Name it, because it is invisible in a normal
   * `vitest run`.
   */
  if (baselineRed.size && vt.length > 1 && !budgetOut.size) {
    const together = runVitest(vt);
    if (together.green) {
      process.stderr.write(
        `\n! TEST ISOLATION: ${baselineRed.size} guard(s) are RED standing alone and GREEN in the\n` +
          `  batch, so their passing grade in CI depends on another spec running first:\n` +
          [...baselineRed].map((g) => `    ${g}`).join("\n") +
          `\n  Each is reported inconclusive below rather than scored. Fix the isolation —\n` +
          `  a guard that only passes with company cannot be trusted to fail on its own.\n`,
      );
    }
  }
  // The FIRST playwright baseline builds dist/ (the preview may be stale or
  // absent); the rest reuse it, since nothing is mutated yet.
  let builtOnce = false;
  for (const g of pw) {
    if (!fits(g, false)) {
      budgetOut.add(g);
      continue;
    }
    const t = Date.now();
    const r = runPlaywright(g, { rebuild: !builtOnce, timeoutMs: pwTimeout() });
    builtOnce = true;
    // Q1426: the measurement E2E_COST is sized from, printed for every baseline.
    process.stderr.write(`  baseline ${g}: ${r.green ? "green" : "red"} in ${Math.round((Date.now() - t) / 1000)}s\n`);
    if (r.green) continue;
    // Q1144: deterministic, and not a failure to observe the guard: its whole
    // fixture is unpayable before launch. Scored on its own, never retried.
    if (r.livePay) {
      livePaySkipped.add(g);
      continue;
    }
    /*
     * A RED BASELINE MUST SAY WHY. The verdict "guard is RED before any
     * mutation" was reported with the run's output thrown away, so an
     * environmental failure (a webServer that did not come up, a browser the
     * lock handed to someone else, one flaky test out of twenty) is
     * indistinguishable from a genuinely broken guard — and the operator has
     * nothing to act on. Measured 2026-09-21: activity-card-density.spec.ts
     * came back inconclusive in the gate and then passed 20/20 standing alone
     * two minutes later, with no evidence retained either way.
     *
     * Retried ONCE before being called red, for the same reason: the first
     * playwright run of a session pays the cold webServer build and is the
     * only one that can lose a race with it.
     */
    if (!fits(g, false)) {
      budgetOut.add(g);
      continue;
    }
    const t2 = Date.now();
    const again = runPlaywright(g, { rebuild: false, timeoutMs: pwTimeout() });
    process.stderr.write(`  baseline ${g} (retry): ${again.green ? "green" : "red"} in ${Math.round((Date.now() - t2) / 1000)}s\n`);
    if (again.green) {
      process.stderr.write(
        `\n! ${g} was RED on its first baseline and GREEN on retry.\n` +
          `  Read the tail below before blaming the spec: a failed rebuild or a webServer that did\n` +
          `  not come up looks identical here to a genuinely flaky test. If it IS the spec, that is a\n` +
          `  finding — a guard that needs a retry gets ignored, and a real failure ignored with it.\n` +
          `  First run's tail:\n${c.dim(failureTail(r.out))}\n`,
      );
      continue;
    }
    baselineRed.add(g);
    baselineWhy.set(g, failureTail(again.out));
  }

  for (const m of mutations) {
    const id = `${m.guard} ⟵ ${m.target}`;
    if (livePaySkipped.has(m.guard)) {
      results.push({ ...m, verdict: "live-stripe", why: "every test skipped: its fixture needs a paid job, unpayable while Stripe is live (Q1144)" });
      onResult?.(results.at(-1));
      continue;
    }
    if (budgetOut.has(m.guard) || (!baselineRed.has(m.guard) && !fits(m.guard, true))) {
      results.push({ ...m, verdict: "inconclusive", why: budgetWhy() });
      onResult?.(results.at(-1));
      continue;
    }
    if (baselineRed.has(m.guard)) {
      results.push({
        ...m,
        verdict: "inconclusive",
        why: "guard is RED before any mutation" + (baselineWhy.has(m.guard) ? `\n      ${baselineWhy.get(m.guard).replace(/\n/g, "\n      ")}` : ""),
      });
      onResult?.(results.at(-1));
      continue;
    }
    if (!allowDirty && !gitIsClean(m.target)) {
      results.push({ ...m, verdict: "skipped", why: `${m.target} has uncommitted changes (another lane may own it)` });
      onResult?.(results.at(-1));
      continue;
    }
    const abs = path.join(REPO, m.target);
    const original = fs.readFileSync(abs);
    live.set(abs, original);
    let verdict, why = "";
    const mutated = Buffer.from(applyMutation(original.toString("utf8"), m.find, m.replace));
    try {
      fs.writeFileSync(abs, mutated);
      const r = runGuard(m.guard, {
        rebuild: isPlaywrightGuard(m.guard) && needsRebuild(m.target),
        timeoutMs: isPlaywrightGuard(m.guard) ? pwTimeout() : undefined,
      });
      if (r.timedOut) {
        verdict = "inconclusive";
        why = r.out.trim().split("\n").slice(0, 3).join("\n      ");
      } else {
        verdict = r.green ? "SURVIVED" : "killed";
      }
      if (r.green) why = "guard stayed GREEN with the mutation applied";
    } finally {
      // Another lane may have written this file inside the mutation window.
      // Restoring blindly would clobber their work, so restore ONLY when what
      // is on disk is still exactly the bytes we wrote.
      const now = fs.readFileSync(abs);
      if (now.equals(mutated)) {
        fs.writeFileSync(abs, original);
        if (!fs.readFileSync(abs).equals(original)) throw new Error(`restore verification failed for ${m.target}`);
      } else if (!now.equals(original)) {
        const backup = path.join(REPO, "node_modules", ".vacuity-rescue-" + path.basename(m.target));
        fs.writeFileSync(backup, original);
        process.stderr.write(
          `\n!! ${m.target} was written by something else while mutated. NOT restoring over it.\n` +
            `   Pre-mutation bytes saved to ${backup}\n`,
        );
      }
      live.delete(abs);
    }
    results.push({ ...m, verdict, why, id });
    onResult?.(results.at(-1));
  }
  return results;
}

export { runVitest, runPlaywright, runGuard };
