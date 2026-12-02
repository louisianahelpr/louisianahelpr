/**
 * Money / authz / data-model commits must carry a RECORDED review (docs/OPEN.md Q9).
 *
 * CLAUDE.md requires a review-only pass (lh-authz-rls, lh-money-escrow,
 * lh-silent-failure, /code-review, /security-review) before committing such a
 * diff. Agents skipped it; that is how the javascript: href reached main.
 * Measured 2026-09-26: of 145 non-merge commits on main touching
 * supabase/migrations since 2026-09-19, 110 mention no review at all.
 *
 * A review is recorded either
 *   - in the commit itself, as a trailer:  Sensitive-Review: lh-authz-rls: clean
 *     (or `Sensitive-Review: not-needed: <reason>` for e.g. a comment-only edit), or
 *   - after the fact, as a line in docs/reviews/sensitive-reviews.jsonl
 *     ({"sha", "reviewer", "verdict", "date", "patch"}), via
 *     `node scripts/check-sensitive-review.mjs record <sha> <reviewer> <verdict>`.
 *
 * A log line is found by its sha, or by its "patch": a hash of the commit's raw diff (per
 * touched file: modes, the blob before, the blob after, the path), which `record` stores.
 * GitHub's rebase merge gives every commit a new sha, so a review recorded on the PR's commits
 * was lost on main (2026-12-01: 7 reviewed commits of trains 2 and 3 read "no recorded
 * review"). The key is the same only while every touched file is byte-identical before and
 * after; one changed byte, whitespace included, or the same lines placed elsewhere in the file
 * gives another key and needs its own review. So does a rebase onto a main that changed the
 * same file. (`git patch-id` was the first key; it ignores whitespace and hunk positions.)
 * Only log lines that carry "patch" match this way.
 *
 * It REPORTS; it never blocks a push. Pure logic here, I/O in
 * scripts/check-sensitive-review.mjs, guard src/test/sensitiveReview.test.ts.
 */

/** Commits before this landed are history, measured once above, not a backlog. */
// The instant the gate landed on main (39451a470, 2026-09-26T06:01:59Z), in UTC. A bare
// date means 00:00Z that day. Earlier commits predate the rule (their reviews: Q718).
export const START_DATE = "2026-09-26T06:01:59Z";
/** "YYYY-MM-DD" or an ISO instant -> the UTC instant the window opens. */
export const windowStart = (since) => (since.includes("T") ? since : `${since}T00:00:00Z`);

export const REVIEWERS = ["lh-authz-rls", "lh-money-escrow", "lh-silent-failure", "code-review", "security-review", "owner"];

const SRC_SENSITIVE =
  /(escrow|payment|payout|refund|dispute|stripe|money|charge|wallet|credit|gift-?card|subscription|checkout|tip(s|ping)?\b|auto-?tip|fees?\b|cancellationFee|auth|rls|admin|banned|credential|verification|identity|supabaseResult|mutationResult)/i;
// camelCase word starts, matched WITH case: under the /i flag above, `Fees?[A-Z.]` matched
// "Feed" (BrowseTasksFeed.tsx, 2026-10-18 stranded review) and `Ban` matched "Banner" and
// "useJobAnalytics", so plain feed and banner files were asked for a money review.
const SRC_SENSITIVE_CASED = /(Fees?[A-Z.]|(?<![a-z])ban(?=[A-Z.])|Ban(?![a-z]))/;

/** Is this changed path a money / authz / data-model surface? */
export function isSensitive(path) {
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(path) || /\/__tests__\//.test(path)) return false;
  if (/^supabase\/migrations\/.+\.sql$/.test(path)) return true;
  if (/^supabase\/functions\//.test(path)) return true;
  if (/^src\/.+\.(ts|tsx)$/.test(path) && !/^src\/test\//.test(path)) return SRC_SENSITIVE.test(path) || SRC_SENSITIVE_CASED.test(path);
  return false;
}

/** The review a commit message records, or null. Last matching trailer wins. */
export function trailerReview(message) {
  let found = null;
  for (const m of String(message).matchAll(/^Sensitive-Review:\s*([\w-]+)\s*:\s*(\S.*)$/gim)) {
    const reviewer = m[1].toLowerCase();
    if (reviewer === "not-needed" || REVIEWERS.includes(reviewer)) found = { reviewer, verdict: m[2].trim(), via: "trailer" };
  }
  return found;
}

/** Reviewer names a Sensitive-Review trailer uses that the gate does not accept (they record nothing). */
export function rejectedTrailerReviewers(message) {
  return [...String(message).matchAll(/^Sensitive-Review:\s*([\w-]+)\s*:/gim)]
    .map((m) => m[1].toLowerCase())
    .filter((r) => r !== "not-needed" && !REVIEWERS.includes(r))
    // fa2ee5424 (2026-10-02): "Sensitive-Review: behaviour-preserving refactor; ..." names no
    // reviewer at all, so it recorded nothing and the red run gave no reason.
    .concat([...String(message).matchAll(/^Sensitive-Review:(?!\s*[\w-]+\s*:\s*\S)/gim)].map(() => "(no reviewer named)"));
}

/**
 * sha -> review from docs/reviews/sensitive-reviews.jsonl (bad lines are reported, not dropped);
 * byPatch: diff key (see above) -> review, for the lines that carry one.
 */
export function parseLog(text) {
  const bySha = new Map();
  const byPatch = new Map();
  const errors = [];
  String(text).split("\n").forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const e = JSON.parse(line);
      if (!/^[0-9a-f]{7,40}$/.test(e.sha ?? "") || !REVIEWERS.includes(e.reviewer) || !String(e.verdict ?? "").trim()) throw new Error("needs sha, a known reviewer and a verdict");
      if (e.patch !== undefined && !/^[0-9a-f]{40}$/.test(e.patch)) throw new Error("patch must be the 40-hex diff key that record writes");
      bySha.set(e.sha, { reviewer: e.reviewer, verdict: e.verdict, via: "log" });
      if (e.patch) byPatch.set(e.patch, { reviewer: e.reviewer, verdict: e.verdict, via: `log (same patch as ${e.sha.slice(0, 9)})` });
    } catch (err) {
      errors.push(`line ${i + 1}: ${err.message}`);
    }
  });
  return { bySha, byPatch, errors };
}

const logLookup = (bySha, sha) => {
  for (const [k, v] of bySha) if (sha.startsWith(k)) return v;
  return null;
};

/**
 * commits: [{ sha, date (ISO), message, files: [path] }] — non-merge commits.
 * Returns the sensitive ones, each with its review or null.
 * logByPatch + patchOf(sha): the same blobs under a new sha (a rebase merge) keep the logged
 * review. patchOf is only asked about a sensitive commit that has no review by trailer or sha.
 */
export function audit(commits, logBySha, { since = START_DATE, logByPatch = null, patchOf = null } = {}) {
  const rows = [];
  for (const c of commits) {
    // Compared as instants, never as the committer's local date string: the same commit must
    // land on the same side of the window on every machine (Q717: 0 missing on the Mac, 2 in CI).
    if (Date.parse(c.date) < Date.parse(windowStart(since))) continue;
    const sensitive = c.files.filter(isSensitive);
    if (!sensitive.length) continue;
    let review = trailerReview(c.message) ?? logLookup(logBySha, c.sha);
    if (!review && patchOf && logByPatch && logByPatch.size) review = logByPatch.get(patchOf(c.sha)) ?? null;
    rows.push({ ...c, sensitive, review });
  }
  return { rows, missing: rows.filter((r) => !r.review) };
}
