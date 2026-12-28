#!/usr/bin/env node
/**
 * Every place work can sit outside main, checked by CONTENT (docs/OPEN.md Q1146;
 * owner 2026-10-03: "nothing should ever be left stranded", "nothing should
 * ever be closed without merging", "it wasn't just local only work, it was
 * cloud and other places also").
 *
 *   node scripts/stranded-work.mjs                 # local + remote, human summary
 *   node scripts/stranded-work.mjs --local         # branches, worktrees (committed, uncommitted, untracked), stash entries
 *   node scripts/stranded-work.mjs --remote        # origin branches, PRs closed without merging, PRs open > 3 days
 *   node scripts/stranded-work.mjs --remote --check   # CI: exit 1 on anything not on main and not accepted
 *   node scripts/stranded-work.mjs --local --report ~/.lh-hygiene/stranded.json   # the session-start banner reads this
 *
 * "On main" is decided by scripts/lib/strandedContent.mjs (every significant
 * added line exists on main; deletions landed), never by SHA, patch-id or
 * subject. The remote half also counts a line main added after the ref forked
 * and has reworded since (withoutLandedLater): it landed. Cloud sessions and routines push `claude/*` branches and open PRs,
 * so the remote half covers them; work that never left a cloud container
 * cannot be seen from here, which is why every cloud prompt must push.
 *
 * Items that are deliberately not landed go in
 * docs/audit/stranded-accepted.json with the reason and the open item that
 * carries the decision; the list is exact both ways (an entry whose ref is gone
 * or moved fails too). Remote ids (pr:, remote:) are judged by CI; local ids
 * (branch:, worktree:...@HEAD) only by --local on the Mac that holds them
 * (splitAccepted). An uncommitted-file snapshot has no stable sha: commit it. PRs closed before --since (default 2026-10-03, the day
 * the rule started) were triaged by hand: docs/audit/stranded-triage-2026-10-03.md.
 * Exit: 0 clean, 1 stranded or a stale acceptance (--check), 2 could not look.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { buildMainIndex, buildRefsContentIndex, contentCoveredBy, gitLineStreamer, unlandedContent, withoutLandedLater } from "./lib/strandedContent.mjs";
import { STRANDED_AFTER_HOURS, waitingForTrain } from "./prune-stale-branches.mjs";

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const MAIN = opt("--main", "origin/main");
const SINCE = opt("--since", "2026-10-03T00:00:00Z");
const STALE_OPEN_PR_HOURS = Number(opt("--stale-hours", "72"));
const ACCEPTED_PATH = join(ROOT, "docs/audit/stranded-accepted.json");
const doLocal = flag("--local") || !flag("--remote");
const doRemote = flag("--remote") || !flag("--local");
/** Untracked files that are evidence or build output, never work. */
const UNTRACKED_NOISE = [/\.(png|jpe?g|webp|log|trace|zip)$/i, /(^|\/)\.DS_Store$/, /^node_modules$/, /(^|\/)test-results\//, /(^|\/)playwright-report\//, /(^|\/)dist\//];

export function makeGit(cwd) {
  return (argv, o = {}) => execFileSync("git", argv, {
    cwd, encoding: "utf8", maxBuffer: 1 << 30, input: o.input, env: { ...process.env, ...(o.env ?? {}), GIT_OPTIONAL_LOCKS: "0" },
    stdio: [o.input ? "pipe" : "ignore", "pipe", "pipe"],
  });
}

/** Branches, worktrees and stash entries on this machine. */
export function localInventory(git, mainIndex, { cwdOf = defaultCwds } = {}) {
  const out = [];
  const check = (kind, id, ref, extra = {}) => {
    const r = unlandedContent(git, ref, MAIN_REF(), mainIndex);
    if (r.stranded) out.push({ kind, id, sha: git(["rev-parse", ref]).trim(), missing: r.missing, removedStill: r.removedStill, files: r.files.map((f) => f.file), ...extra });
  };
  const branchTips = new Set();
  for (const name of git(["for-each-ref", "--format=%(refname:short)", "refs/heads"]).split("\n").filter(Boolean)) {
    if (name === "main" || name === "master") continue;
    branchTips.add(git(["rev-parse", name]).trim());
    if (Number(git(["rev-list", "--count", `${MAIN_REF()}..${name}`]).trim()) === 0) continue;
    check("branch", `branch:${name}`, name);
  }
  const active = cwdOf();
  for (const wt of parseWorktrees(git(["worktree", "list", "--porcelain"]))) {
    if (!existsSync(wt.path)) continue;
    const isActive = active.some((c) => c === wt.path || c.startsWith(wt.path + "/"));
    const wgit = makeGit(wt.path);
    if (wt.detached && !branchTips.has(wt.head) && Number(git(["rev-list", "--count", `${MAIN_REF()}..${wt.head}`]).trim()) > 0) {
      check("detached-head", `worktree:${wt.path}@HEAD`, wt.head, { active: isActive });
    }
    const status = wgit(["status", "--porcelain", "--untracked-files=all"]).split("\n").filter(Boolean);
    const untracked = status.filter((l) => l.startsWith("?? ")).map((l) => l.slice(3)).filter((f) => !UNTRACKED_NOISE.some((re) => re.test(f)));
    if (status.some((l) => !l.startsWith("?? "))) {
      const snap = snapshotTracked(wgit, wt.head, wt.path);
      if (snap.sha) check("uncommitted", `worktree:${wt.path}@uncommitted`, snap.sha, { active: isActive });
      // Could not snapshot: reported, never skipped (a skip is how staged-new files went unseen).
      else out.push({ kind: "uncommitted", id: `worktree:${wt.path}@uncommitted`, sha: null, missing: -1, removedStill: 0, files: status.filter((l) => !l.startsWith("?? ")).map((l) => l.slice(3)).slice(0, 20), active: isActive, note: `could not snapshot: ${snap.error}` });
    }
    if (untracked.length) out.push({ kind: "untracked", id: `worktree:${wt.path}@untracked`, sha: null, missing: untracked.length, removedStill: 0, files: untracked.slice(0, 20), active: isActive });
  }
  for (const line of git(["stash", "list", "--format=%H %gs"]).split("\n").filter(Boolean)) {
    const [sha, ...msg] = line.split(" ");
    check("stash", `stash:${sha.slice(0, 12)}`, sha, { note: msg.join(" ") });
  }
  return out;
}

/**
 * origin branches, PRs closed without merging since SINCE, PRs open too long.
 *
 * A branch whose tip was committed under STRANDED_AFTER_HOURS ago is a lane
 * still working (agents push after every item), not stranded work: it is
 * listed with `fresh: true` and judged only once it is that old, the same
 * rule prune-stale-branches.mjs applies before it opens an auto-land PR.
 * Q1274: without it, every lane push and every moved park branch turned
 * branch-prune red on the next push to main (runs 37253753256, 37255504600,
 * 37266968261, 37266988478, 2026-10-05) for work minutes old.
 */
export function remoteInventory(git, mainIndex, gh = defaultGh, { now = Date.now(), streamGit = gitLineStreamer(git(["rev-parse", "--show-toplevel"]).trim()) } = {}) {
  const out = [];
  const open = gh(["pr", "list", "--state", "open", "--limit", "1000", "--json", "number,headRefOid,headRefName,createdAt,title,author"]);
  // A branch an open PR carries is tracked by that PR (and by the stale-PR check below).
  const openHeads = new Set(open.map((p) => `origin/${p.headRefName}`));
  // ONE landing path (lead, 2026-10-13): lanes push ready/* and the landing
  // train lands them in a batch PR (land/train-*). A branch whose unlanded
  // content an open PR (a train) already carries is that PR's to land, not
  // stranded; the pooled index of every open PR head is built once, on first use.
  let openPrIndex = null;
  const carriedByOpenPr = (r) => {
    openPrIndex ??= buildRefsContentIndex(git, MAIN_REF(), [...openHeads].filter((h) => {
      try { git(["rev-parse", "--verify", "-q", h]); return true; } catch { return false; }
    }));
    return contentCoveredBy(r, openPrIndex);
  };
  const branches = [];
  for (const name of git(["for-each-ref", "--format=%(refname:short)", "refs/remotes/origin"]).split("\n").filter(Boolean)) {
    if (/^origin(\/HEAD|\/main)?$/.test(name) || openHeads.has(name)) continue;
    if (Number(git(["rev-list", "--count", `${MAIN_REF()}..${name}`]).trim()) === 0) continue;
    const r = unlandedContent(git, name, MAIN_REF(), mainIndex);
    if (r.stranded) branches.push(r);
  }
  const closed = closedPullRequests(gh).filter((p) => !p.mergedAt && p.closedAt >= SINCE && !/dependabot/i.test(p.author?.login ?? ""));
  fetchPullHeads(git, closed.map((pr) => pr.number));
  const closedResults = closed.map((pr) => {
    const ref = `refs/stranded/pr/${pr.number}`;
    try { return unlandedContent(git, ref, MAIN_REF(), mainIndex); } catch { return { ref, mergeBase: null, stranded: true, missing: -1, removedStill: 0, files: [] }; }
  });
  // One walk of main's history for every branch and closed PR still in question.
  const judged = withoutLandedLater(git, streamGit, MAIN_REF(), [...branches, ...closedResults.filter((r) => r.stranded)]);
  const byRef = new Map(judged.map((r) => [r.ref, r]));
  for (const { ref: name } of branches) {
    const r = byRef.get(name);
    if (!r.stranded) continue;
    if (carriedByOpenPr(r)) continue;
    const tipHours = (now - Number(git(["log", "-1", "--format=%ct", name]).trim()) * 1000) / 3_600_000;
    // A ready/* branch is the train's queue: judged once it has waited
    // READY_QUEUE_GRACE_HOURS (a stalled queue IS a finding), not before.
    const fresh = tipHours < STRANDED_AFTER_HOURS || waitingForTrain(name.replace(/^origin\//, ""), tipHours);
    out.push({ kind: "remote-branch", id: `remote:${name}`, sha: git(["rev-parse", name]).trim(), missing: r.missing, removedStill: r.removedStill, files: r.files.map((f) => f.file), ...(fresh ? { fresh: true } : {}) });
  }
  for (const pr of closed) {
    const r = byRef.get(`refs/stranded/pr/${pr.number}`);
    if (!r?.stranded) continue;
    // A PR the lead closed because its work reached main another way carries
    // a "Landed ..." note (owner rule 2026-10-04: close landed cloud/auto-land
    // copies with a 'landed in' comment). Its leftover lines are superseded
    // wording, not lost work: accepted, so closed PRs stop piling up here.
    let comments = [];
    try { comments = gh(["pr", "view", String(pr.number), "--json", "comments"]).comments ?? []; } catch { /* unreadable: judged as stranded */ }
    if (landedElsewhere(comments.map((c) => c.body ?? ""))) continue;
    out.push({ kind: "closed-unmerged-pr", id: `pr:${pr.number}`, sha: pr.headRefOid, missing: r.missing, removedStill: r.removedStill, files: r.files.map((f) => f.file), note: pr.title });
  }
  for (const pr of open) {
    const hours = (now - Date.parse(pr.createdAt)) / 3_600_000;
    if (hours > STALE_OPEN_PR_HOURS && !/dependabot/i.test(pr.author?.login ?? "")) {
      out.push({ kind: "stale-open-pr", id: `pr:${pr.number}`, sha: pr.headRefOid, missing: 0, removedStill: 0, files: [], note: `${pr.title} (open ${Math.round(hours)}h)` });
    }
  }
  return out;
}

/**
 * Fetch every closed PR's head into refs/stranded/pr/<n>, PULL_FETCH_BATCH
 * refspecs per `git fetch` (Q1816, nightly-red #2366). One fetch per PR was
 * ~1.2 s each (measured 2026-11-15 from a local clone), and 462 closed-unmerged
 * PRs since 2026-10-03 made that ~9 min of the stranded job's 15-min timeout:
 * every branch-prune run since 2026-11-13 was cancelled at the timeout. One
 * missing head (a deleted fork) fails a whole batched fetch, so a failed batch
 * falls back to one fetch per PR, and a head that still cannot be fetched is
 * judged stranded below, as before.
 */
export const PULL_FETCH_BATCH = 100;
export function fetchPullHeads(git, numbers) {
  const spec = (n) => `+refs/pull/${n}/head:refs/stranded/pr/${n}`;
  for (let i = 0; i < numbers.length; i += PULL_FETCH_BATCH) {
    const chunk = numbers.slice(i, i + PULL_FETCH_BATCH);
    try {
      git(["fetch", "-q", "origin", ...chunk.map(spec)]);
    } catch {
      for (const n of chunk) {
        try { git(["fetch", "-q", "origin", spec(n)]); } catch { /* deleted fork head: judged stranded by the caller */ }
      }
    }
  }
}

/**
 * Every closed PR, from the REST pulls list, never GitHub search: `gh pr list
 * --search closed:>=...` reads the search index, which silently left out 14 of
 * the 130 PRs closed unmerged since 2026-10-03 (#2444 and #2385 among them, so
 * their acceptances read "stale" and branch-prune stayed red; nightly-red #2366,
 * Q1376, measured 2026-10-12). The REST list is the repository's own record.
 * Shaped like `gh pr list --json` so the judging below is unchanged.
 */
export function closedPullRequests(gh, since = SINCE) {
  // gh's own jq trims each page to the fields used here and drops PRs merged
  // or closed before `since`, so the buffer holds a few KB per PR judged, not
  // the ~20 KB per PR the raw list carries (1959 closed PRs were 39.7 MB on
  // 2026-10-12; sentry review on #2813). One compact object per line.
  const jq = `.[] | select(.merged_at == null and .closed_at >= "${since}") | {number, headRefOid: .head.sha, headRefName: .head.ref, mergedAt: .merged_at, closedAt: .closed_at, title, author: {login: (.user.login // "")}}`;
  const out = gh(["api", "--paginate", "repos/{owner}/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100", "--jq", jq], { raw: true });
  if (typeof out !== "string") throw new Error("stranded-work: the closed-PR list did not come back as text");
  return out.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
}

/** A closed PR whose comments say its work landed on main another way. */
export function landedElsewhere(bodies) {
  return bodies.some((b) => /^\s*(Landed (on main |in |as |through )|Same work as .*already on main|Reopened automatically by branch-prune.*work is on main)/is.test(b));
}

/**
 * Acceptances split by where their ref lives. Remote ids (`pr:`, `remote:`) are
 * judged by the CI check; local ones (`branch:`, `worktree:`, `stash:`) only by
 * --local on the Mac that holds them, so a local entry never reads as a stale
 * REMOTE acceptance in branch-prune.yml.
 */
export function splitAccepted(accepted) {
  const isRemote = (a) => /^(pr|remote):/.test(a.id);
  return { remote: accepted.filter(isRemote), local: accepted.filter((a) => !isRemote(a)) };
}

/** Which items are not accepted, and which acceptances no longer match anything (exact both ways). */
export function judge(items, accepted) {
  const key = (x) => `${x.id}@${x.sha}`;
  const acceptedKeys = new Set(accepted.map(key));
  const itemKeys = new Set(items.map(key));
  // A fresh branch (pushed under STRANDED_AFTER_HOURS ago) is not judged yet:
  // neither stranded, nor the reason its own acceptance reads stale.
  const freshIds = new Set(items.filter((i) => i.fresh).map((i) => i.id));
  return {
    unaccepted: items.filter((i) => !i.fresh && !acceptedKeys.has(key(i))),
    stale: accepted.filter((a) => !itemKeys.has(key(a)) && !freshIds.has(a.id)),
    fresh: items.filter((i) => i.fresh && !acceptedKeys.has(key(i))),
  };
}

export function parseWorktrees(porcelain) {
  const wts = [];
  let cur = null;
  for (const line of porcelain.split("\n")) {
    if (line.startsWith("worktree ")) { cur = { path: line.slice(9), head: null, detached: false }; wts.push(cur); }
    else if (cur && line.startsWith("HEAD ")) cur.head = line.slice(5);
    else if (cur && line === "detached") cur.detached = true;
  }
  return wts;
}

/**
 * A commit object holding the worktree's uncommitted work as it is now: the
 * worktree's REAL index (so a file staged as new, or a staged deletion, is in
 * it), then every tracked change on disk on top (`add -u`). Built in a temp
 * copy of the index; the real one is untouched. Untracked files are their own
 * `untracked` item (below), never folded in here.
 *
 * stranded-staged-new (docs/OPEN.md, 2026-10-17): this used to start from `read-tree HEAD`,
 * so a file staged as NEW was not in the snapshot at all (`add -u` only updates
 * paths the index already has) and a worktree whose only change was a staged
 * new file was never reported.
 */
function snapshotTracked(wgit, head, wtPath) {
  const dir = mkdtempSync(join(tmpdir(), "lh-stranded-"));
  const env = { GIT_INDEX_FILE: join(dir, "index") };
  try {
    const realIndex = resolve(wtPath, wgit(["rev-parse", "--git-path", "index"]).trim());
    // Try the copy and handle ENOENT, never existsSync-then-copy (noCheckThenActInTooling):
    // a worktree with no index yet starts from HEAD's tree.
    try {
      copyFileSync(realIndex, env.GIT_INDEX_FILE);
    } catch (e) {
      if (e?.code !== "ENOENT") throw e;
      wgit(["read-tree", head], { env });
    }
    wgit(["add", "-u", "."], { env });
    const tree = wgit(["write-tree"], { env }).trim();
    const who = { GIT_AUTHOR_NAME: "stranded-work", GIT_AUTHOR_EMAIL: "stranded-work@localhost", GIT_COMMITTER_NAME: "stranded-work", GIT_COMMITTER_EMAIL: "stranded-work@localhost" };
    return { sha: wgit(["commit-tree", tree, "-p", head, "-m", "stranded-work snapshot (not on any ref)"], { env: { ...env, ...who } }).trim() };
  } catch (e) {
    return { sha: null, error: String(e?.message ?? e).split("\n")[0] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function defaultCwds() {
  try {
    return execFileSync("lsof", ["-a", "-d", "cwd", "-Fn"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .split("\n").filter((l) => l.startsWith("n")).map((l) => l.slice(1));
  } catch {
    return [];
  }
}
function defaultGh(argv, { raw = false } = {}) {
  const out = execFileSync("gh", argv, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "pipe"] });
  return raw ? out : JSON.parse(out);
}
let mainRefOverride = null;
const MAIN_REF = () => mainRefOverride ?? MAIN;
export function setMainRef(r) { mainRefOverride = r; }

function summarize(items) {
  return items.map((i) => `  ${i.kind.padEnd(19)} ${i.id}${i.active ? " (in use)" : ""}: ${i.kind === "untracked" ? `${i.missing} untracked file(s)` : i.kind === "stale-open-pr" ? i.note : `${i.missing} line(s) not on main${i.removedStill ? `, ${i.removedStill} deleted line(s) still there` : ""}`}${i.files.length ? ` [${i.files.slice(0, 4).join(", ")}${i.files.length > 4 ? ", …" : ""}]` : ""}`).join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const git = makeGit(ROOT);
  try {
    if (!flag("--no-fetch")) git(["fetch", "-q", "--prune", "origin"]);
    const index = buildMainIndex(git, MAIN);
    const local = doLocal ? localInventory(git, index) : [];
    const remote = doRemote ? remoteInventory(git, index) : [];
    const all = existsSync(ACCEPTED_PATH) ? JSON.parse(readFileSync(ACCEPTED_PATH, "utf8")).accepted ?? [] : [];
    const { remote: acceptedRemoteList, local: acceptedLocalList } = splitAccepted(all);
    const { unaccepted, stale: staleRemote, fresh } = judge(remote, acceptedRemoteList);
    // Local acceptances only mean something on the machine that holds those refs.
    const localJ = doLocal ? judge(local, acceptedLocalList) : { unaccepted: local, stale: [] };
    const stale = doRemote ? staleRemote : [];
    const acceptedLocal = local.length - localJ.unaccepted.length;
    const report = { checkedAt: new Date().toISOString(), main: git(["rev-parse", MAIN]).trim(), local: localJ.unaccepted, acceptedLocal, staleLocalAcceptances: localJ.stale, remote: unaccepted, acceptedRemote: remote.length - unaccepted.length - fresh.length, freshRemote: fresh, staleAcceptances: stale };
    const reportPath = opt("--report", null);
    if (reportPath) { mkdirSync(dirname(reportPath), { recursive: true }); writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n"); }
    if (flag("--json")) console.log(JSON.stringify(report, null, 2));
    else {
      const open = localJ.unaccepted;
      const idle = open.filter((i) => !i.active);
      console.log(`Stranded work (not on ${MAIN} by content):`);
      if (doLocal) console.log(`local: ${idle.length} item(s)${open.length > idle.length ? ` (+${open.length - idle.length} in a worktree something is using now)` : ""}, ${acceptedLocal} accepted, ${localJ.stale.length} stale acceptance(s)\n${summarize(open)}${localJ.stale.length ? `\n  stale local acceptances (ref gone or moved): ${localJ.stale.map((s) => s.id).join(", ")}` : ""}`);
      if (doRemote) console.log(`remote: ${unaccepted.length} not accepted, ${remote.length - unaccepted.length - fresh.length} accepted, ${stale.length} stale acceptance(s)\n${summarize(unaccepted)}${stale.length ? `\n  stale acceptances (ref gone or moved): ${stale.map((s) => s.id).join(", ")}` : ""}${fresh.length ? `\n  pushed under ${STRANDED_AFTER_HOURS}h ago, judged once older: ${fresh.map((f) => f.id).join(", ")}` : ""}`);
    }
    if (flag("--check") && (unaccepted.length || stale.length || (doLocal && (localJ.stale.length || localJ.unaccepted.some((i) => !i.active))))) {
      console.log("::error title=Stranded work::work that is not on main and not landed or accepted; land it (bash scripts/land.sh), or record why in docs/audit/stranded-accepted.json with its open item");
      process.exit(1);
    }
  } catch (e) {
    console.error(`stranded-work could not look: ${e.message.split("\n")[0]}`);
    process.exit(2);
  }
}
