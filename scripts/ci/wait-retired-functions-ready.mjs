#!/usr/bin/env node
/**
 * Holds retired-functions.yml until deleting an edge function from prod is safe.
 *
 * Two things must be true first:
 *   1. Every migration in this commit is on prod. The migration that retires a
 *      function also unschedules its cron job; deleting the function first
 *      leaves a cron job calling nothing. Proof is a db-deploy.yml run that
 *      succeeded on a commit holding the newest migration commit (db-deploy
 *      pushes everything pending, so that covers earlier failed runs too).
 *      This commit's own db-deploy run, when it has one, must also succeed.
 *   2. No functions-deploy.yml run for an earlier commit is still going. It
 *      deploys from its own checkout, so it could put a deleted function back.
 *
 * A push that changes no migration may have no db-deploy run. That is told
 * apart from "not started yet" two ways: the newest migration commit must have
 * its own successful run whatever this push changed, and a missing run for this
 * commit is only believed after RUN_APPEARS_SECONDS.
 *
 * Unlike wait-commit-deploys.mjs this fails closed: a failed deploy, unreadable
 * runs or a spent budget all exit 1, and nothing is deleted.
 *
 * Needs a full-history checkout and `actions: read`.
 * Env: GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_TOKEN. For tests:
 * LH_GITHUB_API_BASE (loopback only), LH_WAIT_BUDGET_SECONDS, LH_WAIT_POLL_SECONDS.
 * Exit: 0 safe to delete · 1 not safe, or could not tell.
 */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { apiBase } from "../lib/apiBase.mjs";

export const RUN_APPEARS_SECONDS = 90;

const running = (r) => r.status !== "completed";
const passed = (r) => r.status === "completed" && r.conclusion === "success";
const say = (r) => `${r.head_sha.slice(0, 10)} ${r.conclusion ?? r.status} ${r.html_url ?? ""}`.trim();

/**
 * Pure. Runs are newest first, as the API lists them.
 * `hasMigrations(sha)`: that commit holds this commit's newest migration commit.
 * `hasThisCommit(sha)`: that commit is this one or a later one.
 * @returns {{ action: "go" | "wait" | "stop", why: string }}
 */
export function decide({ sha, dbRuns, fnRuns, waited, hasMigrations, hasThisCommit }) {
  const own = dbRuns.find((r) => r.head_sha === sha);
  if (own && running(own)) return { action: "wait", why: `this commit's db-deploy: ${say(own)}` };
  // GitHub cancels a queued run when a newer one queues. The newer one then pushes these migrations, so look for it below.
  if (own && !passed(own) && own.conclusion !== "cancelled") return { action: "stop", why: `this commit's db-deploy did not succeed: ${say(own)}` };
  if (!own && waited < RUN_APPEARS_SECONDS) return { action: "wait", why: "no db-deploy run for this commit yet" };

  const covering = dbRuns.filter((r) => hasMigrations(r.head_sha));
  if (!covering.some(passed)) {
    const going = covering.find(running);
    if (going) return { action: "wait", why: `db-deploy holding the newest migration: ${say(going)}` };
    if (covering.length) return { action: "stop", why: `the newest migration has no successful db-deploy; last: ${say(covering[0])}` };
    return { action: "wait", why: "no db-deploy run holds the newest migration yet" };
  }

  const earlier = fnRuns.find((r) => running(r) && !hasThisCommit(r.head_sha));
  if (earlier) return { action: "wait", why: `functions-deploy for another commit: ${say(earlier)}` };
  return { action: "go", why: "migrations are on prod and no earlier functions-deploy is running" };
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

/** True when `sha` has `ancestor` in its history. A commit pushed after this checkout is fetched; one that cannot be read is false. */
function contains(ancestor, sha) {
  try {
    git("cat-file", "-e", `${sha}^{commit}`);
  } catch {
    try {
      git("fetch", "--quiet", "origin", sha);
    } catch {
      console.log(`could not fetch ${sha}; treating it as not holding ${ancestor.slice(0, 10)}`);
      return false;
    }
  }
  try {
    git("merge-base", "--is-ancestor", ancestor, sha);
    return true;
  } catch {
    // Exit 1 is "no". Anything else is "cannot tell", which must also not count as proof.
    return false;
  }
}

function remembered(ancestor) {
  const seen = new Map();
  return (sha) => {
    if (!seen.has(sha)) seen.set(sha, contains(ancestor, sha));
    return seen.get(sha);
  };
}

async function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GITHUB_TOKEN: token } = process.env;
  const stop = (why) => {
    console.log(`::error title=retired functions::nothing deleted: ${why}. Once db-deploy is green on main, run this workflow by hand (workflow_dispatch).`);
    return 1;
  };
  if (!repo || !sha || !token) return stop("GITHUB_REPOSITORY, GITHUB_SHA and GITHUB_TOKEN are required");
  const newestMigration = git("log", "-1", "--format=%H", sha, "--", "supabase/migrations");
  if (!newestMigration) return stop("no migration commit in this checkout (it needs full history)");

  const budget = Number(process.env.LH_WAIT_BUDGET_SECONDS || 50 * 60);
  const poll = Number(process.env.LH_WAIT_POLL_SECONDS || 30);
  const api = `${apiBase(process.env.LH_GITHUB_API_BASE, "https://api.github.com")}/repos/${repo}/actions/workflows`;
  const runs = async (query) => {
    const res = await fetch(`${api}/${query}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`GET ${query} ${res.status}`);
    const body = await res.json();
    if (!Array.isArray(body?.workflow_runs)) throw new Error(`GET ${query} returned no run list`);
    return body.workflow_runs;
  };
  const hasMigrations = remembered(newestMigration);
  const hasThisCommit = remembered(sha);
  const started = Date.now();
  let why = "";
  for (;;) {
    const waited = (Date.now() - started) / 1000;
    try {
      const dbRuns = await runs("db-deploy.yml/runs?branch=main&per_page=100");
      const fnRuns = await runs("functions-deploy.yml/runs?per_page=100");
      const d = decide({ sha, dbRuns, fnRuns, waited, hasMigrations, hasThisCommit });
      why = d.why;
      console.log(`${d.action}: ${why}`);
      if (d.action === "go") return 0;
      if (d.action === "stop") return stop(why);
    } catch (e) {
      why = `could not read the deploy runs (${e.message})`;
      console.log(`wait: ${why}`);
    }
    if (waited + poll > budget) return stop(`gave up after ${Math.round(waited)}s; ${why}`);
    await new Promise((r) => setTimeout(r, poll * 1000));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (c) => process.exit(c),
    (e) => {
      console.log(`::error title=retired functions::nothing deleted: ${e.message}`);
      process.exit(1);
    },
  );
}
