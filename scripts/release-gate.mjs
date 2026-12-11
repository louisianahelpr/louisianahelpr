#!/usr/bin/env node
/**
 * `npm run release:gate -- <sha>` — the pre-release gate.
 *
 * WHY THIS EXISTS
 * ---------------
 * `bundle exec fastlane ios beta` (local, the way TestFlight builds are cut)
 * and .github/workflows/ios-beta.yml both archived whatever the checkout held
 * and uploaded it. Nothing between "the audits are green" and "this build is
 * on a tester's phone" checked that the audits were green FOR THIS COMMIT:
 * Test was red at HEAD on 2026-09-12 and nothing in the release path would
 * have said so. A local `npm run typecheck` is not evidence either — it is
 * one machine's opinion of one check.
 *
 * So this script asks GitHub Actions, for the exact sha being shipped, whether
 * every required workflow ran to green. It trusts NOTHING local: no vitest
 * output, no "it was green yesterday", no run on a neighbouring commit.
 *
 * WHAT COUNTS AS GREEN
 * --------------------
 * A run counts only when, for that exact head sha:
 *   · its conclusion is `success` (not cancelled, not skipped, not in flight);
 *   · at least one job matching the check's `job` pattern itself concluded
 *     `success`. Several of these workflows have a cheap gatekeeper job that
 *     skips the real one (a11y-axe skips its legs on a docs-only diff; the
 *     journeys skip when the account secrets are missing) — and a run whose
 *     only successes are the gatekeeper is a green run in which the audit did
 *     not happen. That is the hole this clause closes.
 * The newest completed run for the sha decides; an older red is superseded by
 * a later green re-run, which is what a re-run is for.
 *
 * USAGE
 *   node scripts/release-gate.mjs <sha>            report; exit 1 unless all green
 *   node scripts/release-gate.mjs <sha> --dispatch  also start every workflow
 *                                                   that is missing or red for
 *                                                   that sha, then exit 1 (the
 *                                                   gate is still not met —
 *                                                   re-run once they finish)
 *   node scripts/release-gate.mjs <sha> --json      machine-readable result
 *   node scripts/release-gate.mjs <sha> --wait      poll until nothing is in
 *                                                   flight, then decide
 *   node scripts/release-gate.mjs <sha> --waive=<id,id>
 *                                                   skip checks the owner waived
 *                                                   for this version only
 *                                                   (OWNER_WAIVERS; or env
 *                                                   LH_RELEASE_GATE_WAIVE)
 *
 * `--dispatch` uses `workflow_dispatch`, which takes a branch or tag, never a
 * sha. When the sha is the tip of origin/main it dispatches on `main`;
 * otherwise it pushes a lightweight tag `release-gate/<sha7>` at the sha and
 * dispatches on that, so the run's head sha is the one being gated.
 *
 * REQUIRES `gh` authenticated for the repo (`gh auth status`). No other
 * credentials; nothing is written except the optional tag.
 */
import { execFileSync, spawnSync } from "node:child_process";

/**
 * The audits a build must pass. `workflow` is the workflow name as GitHub
 * reports it (the `name:` key of the file); `file` is what `gh workflow run`
 * takes; `job` must match at least one job that concluded success.
 *
 * Every entry here is a workflow that runs against PROD or the real bundle:
 * the owner's standing order is that mocked results never count as
 * verification, and press-every-control / the a11y sweeps are being moved to
 * prod by their owning lanes — the gate keys on the workflow names, so it
 * picks those up the day they land.
 */
export const REQUIRED_CHECKS = [
  { id: "test", workflow: "Test", file: "test.yml", job: /^Lint, type-check, build, test/ },
  // ownJobOnly (owner 11-03): the run also carries the money-loop and gift-card legs; a red in those
  // legs must not hide or fake this check. It is judged by its own job alone.
  { id: "e2e-real-backend", workflow: "E2E real backend", file: "e2e-real-backend.yml", job: /^Authenticated journeys/, ownJobOnly: true },
  { id: "journeys", workflow: "E2E user journeys", file: "e2e-journeys.yml", job: /^Journeys \(/ },
  { id: "press-every-control", workflow: "Press every control", file: "press-every-control.yml", job: /^Press every control/ },
  // The ONE a11y sweep: prod, Chromium + WebKit, then the engine diff. The
  // mocked a11y-axe.yml was deleted 2026-09-14 (its spec went in 605df3d6f;
  // owner: mocked results never count as verification).
  { id: "a11y-prod", workflow: "A11y in WebKit (prod)", file: "a11y-webkit-prod.yml", job: /^WebKit-only violations/ },
  { id: "write-contract", workflow: "Write contract snapshot refresh", file: "write-contract-refresh.yml", job: /^refresh$/ },
];

/**
 * Owner-approved waivers, keyed by the app version they cover. A waiver only
 * applies when (a) `--waive <id,id>` (or LH_RELEASE_GATE_WAIVE) names it, (b)
 * every named id is listed here for (c) the MARKETING_VERSION the sha ships
 * (ios/App/App.xcodeproj/project.pbxproj at that sha). Anything else is
 * refused, so a waiver can never widen to another check or another version.
 * A waived check is still read and printed with its real state.
 * Add an entry only with the owner's own words and date (OWNER-DECISIONS.md).
 */
export const OWNER_WAIVERS = {
  "1.0.4": {
    checks: ["press-every-control", "a11y-prod", "test", "e2e-real-backend", "journeys", "write-contract"],
    decision:
      'owner pop-up 11-03 ~11:50 AM: "Waive those two, submit today"; owner pop-up 11-03 ~6:21 PM: "Waive GitHub checks, build now" ' +
      "(1.0.4 App Store submit only; the app code is b9efb07, which passed test, write-contract and Authenticated journeys; " +
      "Journeys failed only on a wrong test line, fixed in the same commit; OWNER-DECISIONS.md 11-03)",
  },
  "1.0.5": {
    checks: ["press-every-control", "a11y-prod", "test", "e2e-real-backend", "journeys", "write-contract"],
    decision:
      'owner pop-up 11-23 ~11:33 AM: "Waive for 1.0.5 (Recommended)" (1.0.5 App Store submit only, gift guides; same day as "Submit today" 11-23 ~11:15 AM; ' +
      "e2e-real-backend red all day on the Q104 anon request budget, press-every-control and the prod a11y sweep take 5-17 h and are red since 11-15; " +
      "OWNER-DECISIONS.md 11-23)",
  },
  "1.0.6": {
    checks: ["e2e-real-backend", "journeys", "press-every-control", "a11y-prod"],
    decision:
      'owner pop-up Mon 11-30 ~4:35 AM CST: "Waive for 1.0.6" (1.0.6 App Store submit only; the four robot checks red for days: ' +
      "e2e-real-backend last 3 runs to 11-30, journeys 11-24/26/27, press-every-control 11-23/25/28, a11y-prod 11-23/25/27; " +
      "test and write-contract stay enforced; OWNER-DECISIONS.md 11-30)",
  },
  "1.0.7": {
    checks: ["journeys", "a11y-prod", "press-every-control"],
    decision:
      'owner pop-up Thu 12-10 ~11:25 AM CST: "Waive for 1.0.7 (Recommended)" (1.0.7 App Store submit only; journeys red since 11-26, ' +
      "a11y-prod red since 12-04 and cancelled on queue, press-every-control red/slow; test, write-contract and e2e-real-backend " +
      "enforced and green on 76f1518eae)",
  },
};

/** Throws unless every requested id is waivable for this version; returns the waived id set. */
export function resolveWaivers(requested, version) {
  const ids = requested.filter(Boolean);
  if (!ids.length) return new Set();
  const entry = OWNER_WAIVERS[version];
  if (!entry) throw new Error(`no owner waiver exists for version ${version || "(unknown)"}; refusing --waive ${ids.join(",")}`);
  const bad = ids.filter((id) => !entry.checks.includes(id));
  if (bad.length) throw new Error(`--waive ${bad.join(",")} is not an owner-approved waiver for ${version} (allowed: ${entry.checks.join(",")})`);
  return new Set(ids);
}

/** The MARKETING_VERSION the sha ships (every build configuration must agree). */
function versionAt(sha) {
  const pbx = git(["show", `${sha}:ios/App/App.xcodeproj/project.pbxproj`]);
  const vs = [...new Set([...pbx.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map((m) => m[1].trim()))];
  if (vs.length !== 1) throw new Error(`MARKETING_VERSION at ${sha.slice(0, 7)} is not one value: ${vs.join(", ") || "none"}`);
  return vs[0];
}

function gh(args, opts = {}) {
  return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
}

function ghJson(args) {
  return JSON.parse(gh(args));
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

export function resolveSha(ref) {
  const sha = git(["rev-parse", "--verify", `${ref}^{commit}`]);
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`could not resolve ${ref} to a commit`);
  return sha;
}

/** Newest completed run per workflow name for this sha, plus anything still running. */
function runsForSha(sha) {
  const runs = ghJson([
    // Land queue and Main red watch fire once per push anywhere, so a sha on main
    // collects hundreds of runs; 100 pushed f932f73e62's green Test out of the page
    // (185 runs) and the gate called it missing.
    "run", "list", "--commit", sha, "--limit", "1000",
    "--json", "databaseId,workflowName,displayTitle,conclusion,status,event,createdAt,url,headSha",
  ]);
  // gh's --commit filter is exact on headSha, but make the contract explicit.
  return runs.filter((r) => r.headSha === sha).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

function jobsForRun(id) {
  return ghJson(["run", "view", String(id), "--json", "jobs"]).jobs ?? [];
}

/**
 * One verdict per required check:
 *   green   – newest completed run succeeded and the real job ran
 *   red     – newest completed run did not succeed (failure/cancelled/…)
 *   hollow  – run succeeded but every audit job was skipped
 *   running – nothing completed yet, a run is in flight
 *   missing – no run at all for this sha
 */
export function evaluate(sha, runs, jobsFor = jobsForRun) {
  return REQUIRED_CHECKS.map((check) => {
    const mine = runs
      .filter((r) => r.workflowName === check.workflow)
      // A main batch (scripts/ci/main-batch.mjs, 2026-10-02) is the anon tier by
      // design; it must not supersede a full run of the same sha as "hollow".
      .filter((r) => !String(r.displayTitle ?? "").includes("(main batch "))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const inFlight = mine.find((r) => r.status !== "completed");
    const done = mine.find((r) => r.status === "completed");
    if (!done) {
      return { ...check, state: inFlight ? "running" : "missing", run: inFlight ?? null };
    }
    const ownJobVerdict = check.ownJobOnly && done.conclusion === "failure";
    if (done.conclusion !== "success" && !ownJobVerdict) {
      return { ...check, state: inFlight ? "running" : "red", run: done, conclusion: done.conclusion };
    }
    const jobs = jobsFor(done.databaseId);
    const auditJobs = jobs.filter((j) => check.job.test(j.name));
    if (ownJobVerdict) {
      // Green only when every one of its own jobs ran and succeeded; anything else stays red.
      const ownGreen = auditJobs.length > 0 && auditJobs.every((j) => j.conclusion === "success");
      return ownGreen
        ? { ...check, state: "green", run: done, jobs: auditJobs.map((j) => `${j.name}=${j.conclusion}`), otherLegs: "failed (not this check)" }
        : { ...check, state: inFlight ? "running" : "red", run: done, conclusion: done.conclusion };
    }
    const ran = auditJobs.some((j) => j.conclusion === "success");
    return { ...check, state: ran ? "green" : "hollow", run: done, jobs: auditJobs.map((j) => `${j.name}=${j.conclusion}`) };
  });
}

/**
 * A waived check that is not green reads "waived" (it keeps its real state in
 * realState). Waived checks that are green stay green; only a still-running
 * waived check stops counting as running, so --wait never waits on it.
 */
export function applyWaivers(verdicts, waived, waiverText) {
  return verdicts.map((v) =>
    waived.has(v.id) && v.state !== "green" ? { ...v, state: "waived", realState: v.state, waiver: waiverText } : v,
  );
}

function dispatchRef(sha) {
  let mainTip = "";
  try {
    mainTip = git(["rev-parse", "--verify", "origin/main^{commit}"]);
  } catch {
    /* no origin/main locally — fall through to the tag */
  }
  if (mainTip === sha) return "main";
  const tag = `release-gate/${sha.slice(0, 7)}`;
  const exists = spawnSync("git", ["ls-remote", "--exit-code", "--tags", "origin", tag], { encoding: "utf8" }).status === 0;
  if (!exists) {
    execFileSync("git", ["tag", "-f", tag, sha], { stdio: "inherit" });
    execFileSync("git", ["push", "origin", `refs/tags/${tag}`], { stdio: "inherit" });
  }
  return tag;
}

function dispatch(sha, verdicts) {
  const todo = verdicts.filter((v) => v.state === "missing" || v.state === "red" || v.state === "hollow");
  if (!todo.length) return [];
  const ref = dispatchRef(sha);
  const started = [];
  for (const v of todo) {
    try {
      gh(["workflow", "run", v.file, "--ref", ref]);
      started.push(`${v.workflow} (${v.file} @ ${ref})`);
    } catch (e) {
      started.push(`${v.workflow}: DISPATCH FAILED — ${String(e.stderr || e.message).trim().split("\n")[0]}`);
    }
  }
  return started;
}

function describe(v) {
  const where = v.run?.url ? ` ${v.run.url}` : "";
  switch (v.state) {
    case "green": return `  ✓ ${v.id.padEnd(20)} green${where}`;
    case "waived": return `  ~ ${v.id.padEnd(20)} WAIVED (real state: ${v.realState}${v.conclusion ? `, ${v.conclusion}` : ""}) — ${v.waiver}${where}`;
    case "red": return `  ✗ ${v.id.padEnd(20)} RED (${v.conclusion})${where}`;
    case "hollow": return `  ✗ ${v.id.padEnd(20)} HOLLOW — run is green but no audit job ran [${(v.jobs ?? []).join(", ") || "no matching job"}]${where}`;
    case "running": return `  … ${v.id.padEnd(20)} still running${where}`;
    case "missing": return `  ✗ ${v.id.padEnd(20)} MISSING — no run of "${v.workflow}" for this sha`;
    default: return `  ? ${v.id} ${v.state}`;
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const ref = argv.find((a) => !a.startsWith("--")) ?? "HEAD";
  const sha = resolveSha(ref);
  const wantJson = flags.has("--json");

  const waiveArg = argv.find((a) => a.startsWith("--waive="))?.slice("--waive=".length) ?? process.env.LH_RELEASE_GATE_WAIVE ?? "";
  const requested = waiveArg.split(",").map((x) => x.trim()).filter(Boolean);
  const version = requested.length ? versionAt(sha) : "";
  const waived = resolveWaivers(requested, version);
  const waiverText = waived.size ? OWNER_WAIVERS[version].decision : "";

  const pollMs = 60_000;
  let verdicts;
  for (;;) {
    verdicts = applyWaivers(evaluate(sha, runsForSha(sha)), waived, waiverText);
    const running = verdicts.some((v) => v.state === "running");
    if (!flags.has("--wait") || !running) break;
    if (!wantJson) console.error(`release-gate: ${sha.slice(0, 7)} still has runs in flight — polling again in ${pollMs / 1000}s`);
    await new Promise((r) => setTimeout(r, pollMs));
  }

  const blocking = verdicts.filter((v) => v.state !== "green" && v.state !== "waived");
  const started = flags.has("--dispatch") ? dispatch(sha, verdicts) : [];
  if (waived.size && !wantJson) console.log(`RELEASE GATE WAIVER for ${version}: ${[...waived].join(", ")} — ${waiverText}`);

  if (wantJson) {
    console.log(JSON.stringify({ sha, ok: blocking.length === 0, checks: verdicts.map(({ job: _job, ...v }) => v), dispatched: started }, null, 2));
  } else {
    console.log(`release-gate: ${sha} — ${REQUIRED_CHECKS.length} required checks on GitHub Actions`);
    for (const v of verdicts) console.log(describe(v));
    if (started.length) {
      console.log("\ndispatched:");
      for (const s of started) console.log(`  → ${s}`);
    }
    if (blocking.length) {
      console.log(
        `\nRELEASE BLOCKED: ${blocking.length} of ${REQUIRED_CHECKS.length} checks not green for ${sha.slice(0, 7)} ` +
          `(${blocking.map((v) => `${v.id}:${v.state}`).join(", ")}).` +
          (started.length ? " Re-run this gate once the dispatched workflows finish." : " Pass --dispatch to start the missing ones."),
      );
    } else {
      console.log(
        waived.size
          ? `\nrelease-gate: ${REQUIRED_CHECKS.length - waived.size} checks green and ${waived.size} waived (${[...waived].join(", ")}) for ${sha.slice(0, 7)} — clear to ship.`
          : `\nrelease-gate: all ${REQUIRED_CHECKS.length} checks green for ${sha.slice(0, 7)} — clear to ship.`,
      );
    }
  }
  process.exit(blocking.length ? 1 : 0);
}

const invokedDirectly = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  main().catch((e) => {
    console.error(`release-gate: ${e.message}`);
    process.exit(2);
  });
}
