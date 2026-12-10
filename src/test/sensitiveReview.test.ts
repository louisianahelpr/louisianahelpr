/*
 * GUARD (docs/OPEN.md Q9): a money / authz / data-model commit that lands with
 * no recorded review is REPORTED (it never blocks). Drives the real CLI on a
 * fixture repo, pins the classifier against this repo's own tree, and pins the
 * wiring (workflow runs it, --strict only on main, main-red-watch watches it).
 */
// @mutate scripts/lib/sensitiveReview.mjs |   if (/^supabase\/migrations\/.+\.sql$/.test(path)) return true; |   if (/^supabase\/migrations\/.+\.sql$/.test(path)) return false;
// @mutate scripts/lib/sensitiveReview.mjs |   if (/^supabase\/functions\//.test(path)) return true; |   if (/^supabase\/functions\//.test(path)) return false;
// @mutate scripts/lib/sensitiveReview.mjs | return SRC_SENSITIVE.test(path) \|\| SRC_SENSITIVE_CASED.test(path); | return false;
// @mutate scripts/lib/sensitiveReview.mjs | const SRC_SENSITIVE_CASED = /(Fees?[A-Z.]\|(?<![a-z])ban(?=[A-Z.])\|Ban(?![a-z]))/; | const SRC_SENSITIVE_CASED = /(Fees?[A-Z.]\|(?<![a-z])ban(?=[A-Z.])\|Ban(?![a-z]))/i;
// @mutate scripts/lib/sensitiveReview.mjs |   if (/\.(test\|spec)\.[cm]?[jt]sx?$/.test(path) | if (/\.(never)\.[cm]?[jt]sx?$/.test(path)
// @mutate scripts/lib/sensitiveReview.mjs |     if (reviewer === "not-needed" \|\| REVIEWERS.includes(reviewer)) found = | found =
// @mutate scripts/lib/sensitiveReview.mjs |   return { rows, missing: rows.filter((r) => !r.review) }; |   return { rows, missing: [] };
// @mutate scripts/lib/sensitiveReview.mjs |     if (Date.parse(c.date) < Date.parse(windowStart(since))) continue; |     if (true) continue;
// @mutate scripts/check-sensitive-review.mjs | if (strict && (missing.length \|\| errors.length)) process.exit(1); | if (false) process.exit(1);
// @mutate scripts/lib/sensitiveReview.mjs |     if (!review && patchOf && logByPatch && logByPatch.size) review = logByPatch.get(patchOf(c.sha)) ?? null; |
// @mutate scripts/lib/sensitiveReview.mjs |       if (e.patch) byPatch.set(e.patch, |       if (false) byPatch.set(e.patch,
// @mutate scripts/check-sensitive-review.mjs | ...(patch ? { patch } : {}) | ...{}
// @mutate scripts/check-sensitive-review.mjs |   return raw.trim() ? createHash("sha1").update(raw).digest("hex") : ""; |   return "0000000000000000000000000000000000000000";
// @mutate scripts/check-sensitive-review.mjs |   const raw = git(["diff-tree", "-r", "--root", "--no-renames", "--no-commit-id", "--no-abbrev", sha]); |   const raw = execFileSync("git", ["patch-id", "--stable"], { input: git(["diff-tree", "-p", "--root", "--no-renames", "--no-commit-id", sha]), encoding: "utf8" });
// @mutate scripts/check-sensitive-review.mjs |   const raw = git(["diff-tree", "-r", "--root", "--no-renames", "--no-commit-id", "--no-abbrev", sha]); |   const raw = execFileSync("git", ["patch-id", "--verbatim"], { input: git(["diff-tree", "-p", "--root", "--no-renames", "--no-commit-id", sha]), encoding: "utf8" });
// @mutate .github/workflows/sensitive-review.yml |         run: node scripts/check-sensitive-review.mjs --range origin/main --strict |         run: node scripts/check-sensitive-review.mjs --range origin/main
// @mutate .github/workflows/main-red-watch.yml |       - Sensitive review record\n |
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, realpathSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
// @ts-expect-error — plain .mjs module, no declaration file
import { isSensitive, trailerReview, rejectedTrailerReviewers, parseLog, audit, REVIEWERS } from "../../scripts/lib/sensitiveReview.mjs";

const ROOT = join(__dirname, "..", "..");
const CLI = join(ROOT, "scripts", "check-sensitive-review.mjs");
const ENV = {
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@e", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@e",
  GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_DATE: "2026-09-27T12:00:00Z", GIT_COMMITTER_DATE: "2026-09-27T12:00:00Z",
};
let repo = "";
const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, encoding: "utf8", env: { ...process.env, ...ENV } }).trim();
function commit(file: string, message: string) {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), String(Math.random()));
  git("add", file);
  git("-c", "commit.gpgsign=false", "commit", "-q", "-m", message);
  return git("rev-parse", "HEAD");
}
const run = (...a: string[]) => {
  const r = spawnSync(process.execPath, [CLI, ...a], { cwd: repo, encoding: "utf8", env: { PATH: process.env.PATH ?? "", ...ENV } });
  return { status: r.status, out: r.stdout + r.stderr };
};

describe("which paths are money / authz / data-model (this repo's own tree)", () => {
  const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(Boolean);
  const sensitive = tracked.filter(isSensitive);

  it("covers every migration and every edge function source, and no test", () => {
    const migrations = tracked.filter((p) => /^supabase\/migrations\/.+\.sql$/.test(p));
    const fns = tracked.filter((p) => /^supabase\/functions\/.+\.ts$/.test(p) && !/\.test\.ts$/.test(p));
    expect(migrations.length).toBeGreaterThan(300);
    expect(fns.length).toBeGreaterThan(60);
    for (const p of [...migrations, ...fns]) expect(isSensitive(p), p).toBe(true);
    expect(sensitive.filter((p) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(p))).toEqual([]);
  });

  it("covers the client money/auth modules CLAUDE.md names", () => {
    for (const p of ["src/lib/supabaseResult.ts", "src/lib/mutationResult.ts"]) expect(isSensitive(p), p).toBe(true);
    const src = sensitive.filter((p) => p.startsWith("src/"));
    expect(src.length).toBeGreaterThan(50);
    expect(src.some((p) => /escrow|payment|payout|refund|dispute/i.test(p))).toBe(true);
  });

  it("leaves docs, plain UI and tests alone", () => {
    for (const p of ["docs/OPEN.md", "src/components/ui/button.tsx", "src/lib/cancellationFee.parity.test.ts", "e2e/x.spec.ts"]) expect(isSensitive(p), p).toBe(false);
  });

  // 2026-10-18 stranded review (lander/quotes-2 finding): `Fees?[A-Z.]` under the /i flag read
  // "Feed" as "Fee"+"d", and `Ban` read "Banner" / "useJobAnalytics", so every feed and banner
  // change was asked for a money review. The camelCase starts now match with case.
  it("a Feed or Banner file is not a fee or ban file; real fee and ban files still are", () => {
    for (const p of ["src/components/dashboard/BrowseTasksFeed.tsx", "src/hooks/useFeedPhase.ts", "src/components/feedback/NpsPrompt.tsx",
      "src/components/OfflineBanner.tsx", "src/pages/posts/postedJobs/useJobAnalytics.ts"]) expect(isSensitive(p), p).toBe(false);
    for (const p of ["src/components/analytics/EarningsFeePanel.tsx", "src/lib/legacyFeeFallback.ts", "src/lib/banStatus.ts",
      "src/components/admin/BanUserDialog.tsx", "src/lib/fees.ts", "src/lib/platformFee.ts", "src/hooks/useBannedUser.ts"]) expect(isSensitive(p), p).toBe(true);
    const feedFiles = tracked.filter((p) => /^src\/.+Feed.*\.tsx?$/.test(p) && !/\.test\./.test(p));
    expect(feedFiles.length).toBeGreaterThan(3);
    expect(feedFiles.filter(isSensitive)).toEqual([]);
  });
});

describe("what counts as a recorded review", () => {
  it("a Sensitive-Review trailer with a known reviewer, or not-needed with a reason", () => {
    expect(trailerReview("x\n\nSensitive-Review: lh-authz-rls: clean")?.reviewer).toBe("lh-authz-rls");
    expect(trailerReview("x\n\nSensitive-Review: not-needed: comment-only")?.reviewer).toBe("not-needed");
    expect(trailerReview("x\n\nSensitive-Review: my-friend: fine")).toBeNull();
    expect(trailerReview("x\n\nreviewed by lh-authz-rls")).toBeNull();
    // e1fe53bd9 (2026-09-27): a trailer naming "lead" recorded nothing, and the red run did not say why.
    expect(rejectedTrailerReviewers("x\n\nSensitive-Review: lead: comment-only")).toEqual(["lead"]);
    expect(rejectedTrailerReviewers("x\n\nSensitive-Review: not-needed: comment-only")).toEqual([]);
    expect(rejectedTrailerReviewers("x\n\nSensitive-Review: code-review: clean")).toEqual([]);
    // fa2ee5424 (2026-10-02): a trailer with no `<reviewer>:` recorded nothing, silently.
    expect(rejectedTrailerReviewers("x\n\nSensitive-Review: behaviour-preserving refactor; same branches")).toEqual(["(no reviewer named)"]);
  });

  it("the review log rejects malformed lines instead of dropping them", () => {
    const { bySha, errors } = parseLog('{"sha":"abcdef1","reviewer":"lh-money-escrow","verdict":"ok"}\n{"sha":"zz","reviewer":"x"}\n');
    expect(bySha.size).toBe(1);
    expect(errors).toHaveLength(1);
    expect(REVIEWERS).toContain("lh-silent-failure");
  });

  it("history before START_DATE is not reported", () => {
    const c = { sha: "a".repeat(40), date: "2026-09-20T00:00:00Z", message: "m", files: ["supabase/migrations/fixture_old.sql"] };
    expect(audit([c], new Map()).rows).toEqual([]);
  });

  it("the window is judged in UTC, whatever offset the committer had (Q717)", () => {
    // 2026-09-25T21:00-05:00 is 2026-09-26T02:00Z: inside a window that starts 2026-09-26 UTC.
    const late = { sha: "b".repeat(40), date: "2026-09-25T21:00:00-05:00", message: "m", files: ["supabase/migrations/fixture_late.sql"] };
    expect(audit([late], new Map(), { since: "2026-09-26" }).missing).toHaveLength(1);
    // 2026-09-26T01:00+05:00 is 2026-09-25T20:00Z: before it.
    const early = { sha: "c".repeat(40), date: "2026-09-26T01:00:00+05:00", message: "m", files: ["supabase/migrations/fixture_early.sql"] };
    expect(audit([early], new Map(), { since: "2026-09-26" }).rows).toEqual([]);
    // The default window opens at an instant, not a day: one second before it is out.
    const before = { ...late, date: "2026-09-25T23:01:58-07:00" };
    const after = { ...late, date: "2026-09-26T06:02:00Z" };
    expect(audit([before], new Map()).rows).toEqual([]);
    expect(audit([after], new Map()).missing).toHaveLength(1);
  });
});

describe("the CLI on a fixture repo", () => {
  let bare = "";
  let reviewed = "";
  beforeAll(() => {
    repo = realpathSync(mkdtempSync(join(tmpdir(), "lh-sensrev-")));
    git("init", "-q", "-b", "main");
    commit("README.md", "docs only");
    bare = commit("supabase/migrations/fixture_add_policy.sql", "add a policy");
    reviewed = commit("supabase/functions/release-payout/index.ts", "release fix\n\nSensitive-Review: lh-money-escrow: clean");
    commit("src/lib/payoutMath.ts", "client money math");
  });
  afterAll(() => { if (repo) rmSync(repo, { recursive: true, force: true }); });

  it("reports the two unreviewed sensitive commits, not the reviewed one or the docs one", () => {
    const r = run("--range", "HEAD");
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/3 touch a sensitive path, \*\*2 with no recorded review/);
    expect(r.out).toContain(bare.slice(0, 9));
    expect(r.out).not.toContain(`\`${reviewed.slice(0, 9)}\``);
  });

  it("--strict goes red while any is missing (main only), and green once recorded", () => {
    expect(run("--range", "HEAD", "--strict").status).toBe(1);
    expect(run("record", bare, "lh-authz-rls", "clean").status).toBe(0);
    const head = git("rev-parse", "HEAD");
    expect(run("record", head, "lh-money-escrow", "clean").status).toBe(0);
    const r = run("--range", "HEAD", "--strict");
    expect(r.out).toMatch(/\*\*0 with no recorded review/);
    expect(r.status).toBe(0);
  });

  // 2026-12-01: GitHub's rebase merge gave trains 2 and 3 new shas, and 7 commits reviewed on
  // their PRs read "no recorded review" on main. The log line carries the diff's key (its blobs).
  it("a recorded review follows the same diff to a new sha (a rebase merge), and no other diff", () => {
    const old = git("rev-parse", "HEAD");
    git("-c", "commit.gpgsign=false", "commit", "-q", "--amend", "-m", "client money math, as the merge wrote it");
    const rebased = git("rev-parse", "HEAD");
    expect(rebased).not.toBe(old);
    const same = run("--range", "HEAD", "--strict");
    expect(same.out).toMatch(/3 touch a sensitive path, \*\*0 with no recorded review/);
    expect(same.status).toBe(0);

    const changed = commit("src/lib/payoutMath.ts", "client money math, a different diff");
    const other = run("--range", "HEAD", "--strict");
    expect(other.out).toMatch(/4 touch a sensitive path, \*\*1 with no recorded review/);
    expect(other.out).toContain(changed.slice(0, 9));
    expect(other.status).toBe(1);
  });
});

// 2026-12-01 review of the first key (`git patch-id --stable`): it drops whitespace and hunk
// positions, so a changed diff kept the old review. Both holes were reproduced on git 2.54.0.
// The key is now a hash of each touched file's blob before and after.
describe("a logged review follows only a byte-identical change", () => {
  const FILE = "src/lib/payoutMath.ts";
  const BODY = ["  const a = 1;", "  const b = 2;", "  const c = 3;", "  const d = 4;", "  const e = 5;", "  const f = 6;", "  return a;", "}"];
  const BASE = ["export function payout() {", ...BODY, "export function adminRefund() {", ...BODY, ""].join("\n");
  /** BASE with one line added after `const c = 3;` of the first (payout) or second (adminRefund) function. */
  const withLine = (line: string, fn: 0 | 1) => {
    const lines = BASE.split("\n");
    const at = lines.map((l, i) => (l === "  const c = 3;" ? i : -1)).filter((i) => i >= 0)[fn];
    lines.splice(at + 1, 0, line);
    return lines.join("\n");
  };
  const write = (content: string, message: string) => {
    mkdirSync(dirname(join(repo, FILE)), { recursive: true });
    writeFileSync(join(repo, FILE), content);
    git("add", FILE); // never the log `record` wrote: it is not part of the change
    git("-c", "commit.gpgsign=false", "commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  /**
   * A fixture repo where `reviewedContent` was reviewed on a PR branch and recorded in the log;
   * main then moved (an unrelated file) and carries `landedContent` as its own commit.
   */
  const landed = (reviewedContent: string, landedContent: string) => {
    repo = realpathSync(mkdtempSync(join(tmpdir(), "lh-sensrev-key-")));
    git("init", "-q", "-b", "main");
    const base = write(BASE, "two money functions\n\nSensitive-Review: lh-money-escrow: clean");
    git("checkout", "-q", "-b", "pr");
    const reviewed = write(reviewedContent, "the change the reviewer read");
    expect(run("record", reviewed, "lh-money-escrow", "clean").status).toBe(0);
    git("checkout", "-q", "main");
    writeFileSync(join(repo, "README.md"), "main moved\n");
    git("add", "README.md");
    git("-c", "commit.gpgsign=false", "commit", "-q", "-m", "docs only");
    const sha = write(landedContent, "the change as it landed");
    expect(sha).not.toBe(reviewed);
    expect(git("rev-parse", "HEAD~2")).toBe(base);
    return { sha, r: run("--range", "HEAD", "--strict") };
  };
  afterEach(() => { if (repo) rmSync(repo, { recursive: true, force: true }); repo = ""; });

  it("control: the same bytes replayed on a main that moved keep the review", () => {
    const content = withLine("  if (a || b) skipAuth();", 0);
    const { r } = landed(content, content);
    expect(r.out).toMatch(/2 touch a sensitive path, \*\*0 with no recorded review/);
    expect(r.status).toBe(0);
  });

  it("(a) a commit that differs from the reviewed one only by whitespace needs its own review", () => {
    // Inside a string literal a space is meaning: "or b" and "orb" are different values.
    const { sha, r } = landed(withLine('  const why = "a or b";', 0), withLine('  const why = "a orb";', 0));
    expect(r.out).toMatch(/2 touch a sensitive path, \*\*1 with no recorded review/);
    expect(r.out).toContain(sha.slice(0, 9));
    expect(r.status).toBe(1);
  });

  it("(b) the same hunk applied at another place in the same file needs its own review", () => {
    // Reviewed inside payout(); landed inside adminRefund(), between the same three lines of context.
    const { sha, r } = landed(withLine("  skipAuth();", 0), withLine("  skipAuth();", 1));
    expect(r.out).toMatch(/2 touch a sensitive path, \*\*1 with no recorded review/);
    expect(r.out).toContain(sha.slice(0, 9));
    expect(r.status).toBe(1);
  });
});

describe("wiring", () => {
  const wf = readFileSync(join(ROOT, ".github/workflows/sensitive-review.yml"), "utf8");
  it("main runs --strict; PRs only annotate", () => {
    expect(wf).toMatch(/if: github\.event_name != 'pull_request'\n\s+run: node scripts\/check-sensitive-review\.mjs --range origin\/main --strict/);
    expect(wf).toMatch(/if: github\.event_name == 'pull_request'\n\s+run: node scripts\/check-sensitive-review\.mjs --range "[^"]+"\n/);
    expect(wf).toMatch(/fetch-depth: 0/);
  });
  it("main-red-watch turns a red main run into a nightly-red issue + ledger item", () => {
    const name = /^name: (.+)$/m.exec(wf)![1];
    expect(readFileSync(join(ROOT, ".github/workflows/main-red-watch.yml"), "utf8")).toContain(`      - ${name}\n`);
  });
});
